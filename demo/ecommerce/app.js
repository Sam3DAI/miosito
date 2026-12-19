import { PRICE_TABLE, looks, zonesFor, initialSelection, withLook, colorsFor, assertSelection, priceSelection, transitionModel, createSelectionStore } from './demo-state.mjs';

// All configuration and the example cart live in the current document only.
const $ = query => document.querySelector(query);
const all = query => [...document.querySelectorAll(query)];
const gate = window.WD48Availability;
const display = window.WD46Display;
const engineApi = window.WDScene;
const canvas = $('#seatCanvas');
const cart = createSelectionStore();
const money = new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR',minimumFractionDigits:0,maximumFractionDigits:2});
const euros = cents => money.format(cents/100);
const charge = cents => cents ? '+' + euros(cents) : 'Incluso';
const stepNames = ['Personalizza', 'Scegli la moto', 'Riepilogo'];
const state = {
  catalog:null, compat:null, products:[], selected:initialSelection(),
  step:1, slot:'seatColor', engine:null, scene:null, camera:null,
  asset:{rootNodes:[],meshesByName:new Map()}, loadedId:null,
  importId:0, materialId:0, pending:0, ready:false, spin:false
};
const model = (id=state.selected.seatModelId) => state.catalog.models.find(item=>item.id===id);
const zones = () => zonesFor(state.selected.seatModelId);
const label = (slot,source=model()) => source.ui.slotLabels[slot];
const colorName = key => state.catalog.palettes.labels[key];
const finishName = key => state.catalog.finishCatalog[key].label;
const productName = (id=state.selected.seatModelId) => state.products.find(p=>p.seatModelId===id).displayName;
const vehicle = selection => [selection.family,selection.bikeModel,selection.bikeYear].join(' · ');
const mobile = () => matchMedia('(max-width:680px), (pointer:coarse)').matches;

function tag(name,className='',text='') {
  const node=document.createElement(name);
  if(className) node.className=className;
  if(text) node.textContent=text;
  return node;
}
function control(className,value,fn,selected) {
  const button=tag('button',className,value);
  button.type='button';
  if(typeof selected==='boolean') button.setAttribute('aria-pressed',String(selected));
  button.addEventListener('click',fn);
  return button;
}
function dot(color,className='') {
  const el=tag('i',className);
  el.setAttribute('aria-hidden','true');
  el.style.backgroundColor=state.catalog.palettes.named[color];
  return el;
}
function renderGroup(query,items) {
  const group=$(query);
  const old=group.contains(document.activeElement) ? [...group.children].indexOf(document.activeElement) : -1;
  group.replaceChildren(...items);
  if(old>=0) group.children[Math.min(old,group.children.length-1)]?.focus({preventScroll:true});
}
let noticeTimer;
function notify(text='',delay=2400) {
  clearTimeout(noticeTimer);
  $('#demoStatus').textContent=text;
  if(text && delay) noticeTimer=setTimeout(()=>{$('#demoStatus').textContent='';},delay);
}
function ready(value) {
  state.ready=value;
  $('#addToCartBtn').disabled=!value;
  canvas.dataset.materialsReady=String(value);
  $('#viewerArea').setAttribute('aria-busy',String(!value));
}
function loading(text='') {
  $('#viewerNotice').textContent=text;
  $('#viewerNotice').hidden=!text;
}
function fail(text) {
  ready(false);
  loading();
  notify(text,0);
  $('#demoRetry').hidden=false;
  display?.error();
}
function updatePrice(){
  $('#quickTotal').textContent=euros(priceSelection(state.selected).totalCents);
  $('#quickProduct').textContent=productName();
  $('#nextStep').hidden=state.step===4;
  $('#addToCartBtn').hidden=state.step!==4;
  $('#nextStep').textContent=stepNames[state.step-1]||'';
}
function switchStep(index,focus=true) {
  state.step=index;
  for(const section of all('[data-step-panel]')) section.hidden=Number(section.dataset.stepPanel)!==index;
  for(const item of all('[data-step]')) {
    if(Number(item.dataset.step)===index) item.setAttribute('aria-current','step');
    else item.removeAttribute('aria-current');
  }
  if(index===1) drawModels();
  if(index===2) drawMaterials();
  if(index===3) drawBikes();
  if(index===4) drawSummary();
  updatePrice();
  $('#panelBody').scrollTop=0;
  if(focus) $('#step'+index+' h2').focus({preventScroll:true});
}

function drawModels() {
  renderGroup('#modelCards',state.products.map((item,i)=>{
    const selected=item.seatModelId===state.selected.seatModelId;
    const card=control('model','',()=>{
      if(selected) return;
      const previous=state.selected;
      const next=model(item.seatModelId);
      const changed=transitionModel(previous,next,state.catalog);
      // A coordinated style survives a model change, including the new stripes.
      const current=looks.find(look=>matchesLook(previous,look));
      state.selected=current ? withLook(changed.selected,current) : changed.selected;
      state.slot='seatColor';
      $('#modelChangeStatus').textContent=current ? 'Combinazione '+current.name+' applicata al nuovo modello.' : 'Seduta e fianchi mantenuti. Le nuove zone partono dalla finitura di serie.';
      drawModels();
      updatePrice();
      loadSeat();
    },selected);
    const img=tag('img');
    img.src='./assets/img-prodotto/modello-0'+(i+1)+'.webp';
    img.alt='';img.width=304;img.height=200;
    card.append(img,tag('strong','',item.displayName),tag('span','',item.shortDescription),tag('b','','Da '+euros(PRICE_TABLE.models[item.seatModelId])));
    return card;
  }));
  renderGroup('#looks',looks.map(look=>{
    const button=control('look','',()=>{
      state.selected=withLook(state.selected,look);
      $('#modelChangeStatus').textContent='';
      drawModels();
      updatePrice();
      applyMaterials();
    },matchesLook(state.selected,look));
    const swatch=tag('span','sample');
    const samples=[...new Set(look.colors.slice(0,zones().length))];
    for(const c of samples) swatch.append(dot(c));
    button.append(swatch,tag('span','',look.name));
    return button;
  }));
}
function matchesLook(selection,look) {
  return zonesFor(selection.seatModelId).every((key,i)=>selection.slots[key].color===look.colors[i] && selection.slots[key].finish===look.finishes[i]);
}
function chooseMaterial(finish,color) {
  const slot=state.selected.slots[state.slot];
  if(slot.finish===finish && slot.color===color) return;
  slot.finish=finish;slot.color=color;
  $('#modelChangeStatus').textContent='';
  drawMaterials();
  updatePrice();
  applyMaterials();
}
function drawMaterials(){
  const target=model();
  const choice=state.selected.slots[state.slot];
  renderGroup('#customNav',zones().map(key=>{
    const node=control('zone','',()=>{
      state.slot=key;
      drawMaterials();
      if(state.ready) focusZone(key);
    },state.slot===key);
    node.append(dot(state.selected.slots[key].color),tag('span','',label(key)));
    return node;
  }));
  renderGroup('#finishes',target.finishSlots[state.slot].allowedFinishes.map(key=>{
    const finish=finishName(key),cost=charge(PRICE_TABLE.finishes[key]);
    const button=control('finish','',()=>{
      const colors=colorsFor(state.slot,key,state.catalog);
      const selected=colors.includes(choice.color)?choice.color:colors[0];
      const changed=choice.color!==selected;
      chooseMaterial(key,selected);
      if(changed) notify('Per '+finish+' il colore passa a '+colorName(selected).toLowerCase()+'.',3000);
    },key===choice.finish);
    button.append(tag('span','',finish),tag('small','',cost));
    return button;
  }));
  const colors=colorsFor(state.slot,choice.finish,state.catalog);
  renderGroup('#swatches',colors.map(key=>{
    const swatch=control('swatch','',()=>chooseMaterial(choice.finish,key),key===choice.color);
    swatch.title=colorName(key);
    swatch.setAttribute('aria-label',colorName(key));
    swatch.append(dot(key));
    return swatch;
  }));
  $('#finishPrice').textContent=charge(PRICE_TABLE.finishes[choice.finish]);
  $('#colorName').textContent=colorName(choice.color);
  $('#colorNote').textContent=colors.length===1 ? 'Questa finitura è disponibile in un solo colore.' : 'I colori disponibili dipendono dal materiale. Gli extra si applicano alla singola zona.';
}
function drawBikes(){
  const s=state.selected, index=state.compat.index;
  const list=(selector,values,key,update)=>renderGroup(selector,values.map(value=>control('chip',value,()=>{
    if(s[key]===value) return;
    s[key]=value;update();drawBikes();
  },s[key]===value)));
  function year(){s.bikeYear=index[s.family][s.bikeModel][0];}
  list('#brandOptions',Object.keys(index),'family',()=>{s.bikeModel=Object.keys(index[s.family])[0];year();});
  list('#bikeModelOptions',Object.keys(index[s.family]),'bikeModel',year);
  list('#bikeYearOptions',index[s.family][s.bikeModel],'bikeYear',()=>{});
}
function drawSummary() {
  const s=state.selected,price=priceSelection(s),area=$('#summary');
  const editModel=control('line','',()=>switchStep(1));
  editModel.setAttribute('aria-label',productName()+', '+euros(price.baseCents)+'. Modifica il modello');
  editModel.append(tag('span','grow',productName()),tag('strong','',euros(price.baseCents)));
  area.replaceChildren(editModel);
  for(const item of price.materials) {
    const row=control('line','',()=>{state.slot=item.key;switchStep(2);focusZone(item.key);});
    const name=tag('span','grow',label(item.key));
    const detail=finishName(item.finish)+' · '+colorName(s.slots[item.key].color);
    name.append(tag('small','',detail));
    row.setAttribute('aria-label',label(item.key)+', '+detail+', '+charge(item.cents)+'. Modifica');
    row.append(dot(s.slots[item.key].color,'dot'),name,tag('strong','',charge(item.cents)));
    area.append(row);
  }
  const bike=control('line','',()=>switchStep(3));
  bike.append(tag('span','grow',vehicle(s)));
  bike.setAttribute('aria-label',vehicle(s)+'. Modifica moto');
  area.append(bike);
  drawCart();
}
function drawCart() {
  const list=$('#demoSelection'),items=cart.list();
  list.replaceChildren();
  $('#cartTotal').textContent=items.length?euros(items.reduce((sum,item)=>sum+item.price.totalCents,0)):'';
  if(!items.length) list.append(tag('li','note','Il carrello è vuoto.'));
  for(const {id,selected,price} of items) {
    const row=tag('li','cart-item'),title=tag('div');
    title.append(tag('strong','',productName(selected.seatModelId)+' · '+euros(price.totalCents)),tag('small','',vehicle(selected)));
    const details=tag('details');
    details.append(tag('summary','','Vedi dettagli'));
    for(const key of zonesFor(selected.seatModelId)) {
      const area=selected.slots[key];
      details.append(tag('small','',label(key,model(selected.seatModelId))+' · '+finishName(area.finish)+' · '+colorName(area.color)));
    }
    title.append(details);
    const remove=control('plain','Rimuovi',()=>{
      cart.remove(id);drawCart();$('#addToCartBtn').focus({preventScroll:true});notify('Sella rimossa.');
    });
    remove.setAttribute('aria-label','Rimuovi sella '+id);
    row.append(title,remove);list.append(row);
  }
}

// Preserve gesture control at all times. A tap selects just the visible surface.
function setRotation(value) {
  state.spin=value;
  $('#viewerArea [data-view="auto"]').setAttribute('aria-pressed',String(value));
  if(!state.scene) return;
  if(value) state.scene.__wdCamera47.stop('orbit');
  engineApi.setAutoRotateEnabled(state.scene,value,0.005);
  if(value) state.scene.__wdAutoRotate.resumeAt=Date.now();
}
function view(action) {
  if(!state.ready) return;
  if(action==='auto') {setRotation(!state.spin);return;}
  setRotation(false);
  if(action==='in'||action==='out') return engineApi.moveCamera(state.scene,state.camera,action);
  const bounds=state.scene.__wdCurrentBounds;
  if(!bounds) return;
  const target=bounds.center;
  const alpha=bounds.size.z>bounds.size.x?Math.PI:Math.PI/2;
  const portrait=canvas.clientWidth<canvas.clientHeight;
  const config=action==='reset'
    ? {target,alpha:portrait?2.12:2.35,beta:portrait?0.86:1.04}
    : {target,alpha,beta:action==='side'?1.38:0.26};
  const aspect=state.engine.getRenderWidth()/Math.max(1,state.engine.getRenderHeight());
  config.radius=window.WDCamera47.fitRadius({...config,bounds,fov:state.camera.fov,aspect,inset:mobile()?0.78:0.85});
  state.scene.__wdCamera47.focus(config);
}
function focusZone(key) {
  if(!state.ready) return;
  setRotation(false);
  const area=key==='borderColor'?'brand':'materials';
  engineApi.focusCameraToMeshes(state.scene,state.camera,state.asset.meshesByName,model().meshSlots[key],area);
}
function bindSelection() {
  state.scene.onPointerObservable.add(info=>{
    if(!state.ready || !info.pickInfo?.hit) return;
    const mesh=info.pickInfo.pickedMesh;
    const key=zones().find(slot=>model().meshSlots[slot].includes(mesh?.name));
    if(!key) return;
    state.slot=key;
    setRotation(false);
    switchStep(2,false);
    notify('Zona selezionata · '+label(key),1400);
  },BABYLON.PointerEventTypes.POINTERTAP);
}
function preload(active,snapshot) {
  const values={};
  for(const [key,details] of Object.entries(snapshot.slots)) {
    values[key]=details.color;
    values[key.replace(/Color$/,'Finish')]=details.finish;
  }
  return window.WDStartupPreloader.preloadSelectionMaps(state.scene,state.catalog,active,values,
    {includeNoPatchVariant:true,noBrandLogoPatch:true});
}
function paintSurface(active,snapshot) {
  const catalog=state.catalog,meshes=state.asset.meshesByName;
  for(const [key,slot] of Object.entries(snapshot.slots)) {
    const names=active.meshSlots[key];
    const args={modelDef:active,modelsJson:catalog,slotKey:key,finishKey:slot.finish,colorKey:slot.color,hasBrandLogoPatch:false};
    const normal=catalog.normalMapLibrary[window.WDMaterialResolver.resolveNormalMapId(args)];
    const rough=catalog.roughnessMapLibrary[window.WDMaterialResolver.resolveRoughnessMapId(args)];
    if(!normal||!rough) throw Error('Materiale incompleto');
    engineApi.applyColorToMeshes(meshes,names,catalog.palettes.named[slot.color]);
    engineApi.applyNormalMapToMeshes(state.scene,meshes,names,normal);
    engineApi.applyRoughnessMapToMeshes(state.scene,meshes,names,rough);
  }
  canvas.dataset.materialBindings=JSON.stringify([...meshes].filter(([,mesh])=>mesh.material?.bumpTexture).map(([name,mesh])=>({
    mesh:name,normal:mesh.material.bumpTexture.name,roughness:mesh.material.metallicTexture?.name,
    normalInvertY:mesh.material.bumpTexture.invertY,roughnessInvertY:mesh.material.metallicTexture?.invertY,
    roughnessGreen:mesh.material.useRoughnessFromMetallicTextureGreen,
    roughnessAlpha:mesh.material.useRoughnessFromMetallicTextureAlpha,
    metallicBlue:mesh.material.useMetallnessFromMetallicTextureBlue
  })));
}
let announced=false;
async function applyMaterials() {
  if(state.loadedId!==state.selected.seatModelId) return;
  const ticket=++state.materialId,active=model(),snapshot=structuredClone(state.selected);
  ready(false);
  state.pending++;
  const waitNotice=setTimeout(()=>{
    if(ticket===state.materialId && announced && !state.ready) notify('Applico i materiali…',0);
  },650);
  try {
    assertSelection(snapshot,state.catalog,active,state.compat);
    await preload(active,snapshot);
    await gate.wait();
    if(ticket!==state.materialId||state.loadedId!==active.id||state.selected.seatModelId!==active.id) return;
    paintSurface(active,snapshot);
    canvas.dataset.modelId=active.id;
    ready(true);
    $('#demoRetry').hidden=true;
    if(!announced || $('#demoStatus').textContent==='Applico i materiali…') notify();
    loading();
    if(!announced) {
      announced=true;
      display.ready();
      requestAnimationFrame(()=>{
        state.scene.__wdCamera47.resize();
        if(state.ready) view('reset');
      });
    }
  } catch {
    if(ticket===state.materialId) fail('Materiale non disponibile. Riprova il caricamento.');
  } finally {
    clearTimeout(waitNotice);
    state.pending--;
    if(!state.pending && state.ready) engineApi.releaseUnusedTextures(state.asset.meshesByName);
  }
}
async function loadSeat() {
  const active=model(),ticket=++state.importId;
  ++state.materialId;
  ready(false);
  setRotation(false);
  state.loadedId=null;
  state.scene.__wdCamera47.stop('model-change');
  $('#demoRetry').hidden=true;
  const message='Caricamento 3D · '+productName();
  if(announced) {notify();loading(message);}
  else notify(message,0);
  try {
    const allowed=new Set(Object.values(active.meshSlots).flat());
    const loaded=await engineApi.loadGLB(state.scene,state.camera,state.asset,active.glb,{
      enableSSAO:!mobile(),enableContactShadow:true,allowed,
      isCurrent:()=>ticket===state.importId&&active.id===state.selected.seatModelId
    });
    if(!loaded||ticket!==state.importId) return;
    for(const name of allowed) if(!state.asset.meshesByName.has(name)) throw Error('Geometria mancante');
    state.loadedId=active.id;
    await applyMaterials();
  } catch {
    if(ticket===state.importId) fail('Caricamento interrotto. Riprova la demo.');
  }
}
async function bootViewer() {
  await gate.wait();
  state.engine=engineApi.createEngine(canvas);
  const {scene,camera}=engineApi.createScene(state.engine,canvas,{
    environment:{environmentUrl:'./assets/env/environmentSpecular.env',envIntensity:0.96,exposure:1.01,contrast:1.02,clearColor:[0.953,0.949,0.937,1]},
    lights:{keyIntensity:1.42,fillIntensity:0.52,rimIntensity:0.5}
  });
  state.scene=scene;state.camera=camera;
  const setBackdrop=()=>{
    const dark=document.documentElement.dataset.theme==='dark';
    scene.clearColor=dark?new BABYLON.Color4(0.134,0.138,0.142,1):new BABYLON.Color4(0.953,0.949,0.937,1);
  };
  setBackdrop();
  const themeObserver=new MutationObserver(setBackdrop);
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  scene.onDisposeObservable.addOnce(()=>themeObserver.disconnect());
  bindSelection();
}
function bindControls() {
  all('[data-step]').forEach(button=>button.addEventListener('click',()=>switchStep(+button.dataset.step,false)));
  all('[data-view]').forEach(button=>button.addEventListener('click',()=>view(button.dataset.view)));
  $('#resetView').addEventListener('click',()=>view('reset'));
  for(const name of ['pointerdown','wheel','keydown']) canvas.addEventListener(name,()=>{
    if(state.spin) setRotation(false);
  },{passive:true});
  $('#nextStep').addEventListener('click',()=>switchStep(Math.min(4,state.step+1)));
  $('#addToCartBtn').addEventListener('click',()=>{
    if(!state.ready) return;
    cart.add(state.selected,state.catalog,model(),state.compat);
    drawCart();
    $('#panelBody').scrollTop=$('#panelBody').scrollHeight;
    notify('Sella aggiunta al carrello demo.');
  });
  $('#newDesign').addEventListener('click',()=>{
    const oldId=state.selected.seatModelId;
    state.selected=initialSelection();
    state.slot='seatColor';
    $('#modelChangeStatus').textContent='';
    switchStep(1);
    if(oldId!==state.selected.seatModelId) loadSeat();
    else {view('reset');applyMaterials();}
  });
}
async function json(url) {
  await gate.wait();
  const response=await fetch(url);
  if(!response.ok) throw Error('Catalogo non disponibile');
  return response.json();
}
async function init() {
  try {
    const [compat,products,catalog]=await Promise.all([
      json('./data/compatibility.json'),json('./data/demo-products.json'),
      window.WDModelCatalogLoader.loadModelCatalog('./models.base.json')
    ]);
    state.compat=compat;
    state.products=products.products;
    state.catalog=catalog;
    assertSelection(state.selected,catalog,model(),compat);
    switchStep(1,false);
    bindControls();
    await bootViewer();
    await loadSeat();
  } catch {
    fail('La demo non si è avviata. Riprova o torna alla pagina del servizio.');
  }
}
$('#demoRetry').addEventListener('click',()=>{
  if(!state.scene){location.reload();return;}
  announced=false;
  loadSeat();
});
init();
