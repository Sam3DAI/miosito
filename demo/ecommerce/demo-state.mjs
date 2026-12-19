// Dimostrazione locale. Le scelte e il carrello si azzerano a ogni ricarica.
export const PRICE_TABLE = Object.freeze({
  models: Object.freeze({restyle: 18000, zip: 22000}),
  finishes: Object.freeze({similpelle: 0, grip: 1200, carbon: 1800, prisma: 2200, replica: 1600, sphere: 2000})
});
export const MODEL_ZONES = Object.freeze({
  restyle: Object.freeze(['seatColor', 'borderColor', 'ribsColor', 'ribsMiniColor']),
  zip: Object.freeze(['seatColor', 'borderColor', 'stripesColor'])
});
export const looks = [
  {name:'Corsa', colors:['rosso','nero','nero','bianco'], finishes:['similpelle','grip','similpelle','similpelle']},
  {name:'Polare', colors:['bianco','nero','elettrico','nero'], finishes:['similpelle','grip','grip','similpelle']},
  {name:'Notte', colors:['notte','nero','grigio','bianco'], finishes:['prisma','carbon','grip','similpelle']},
  {name:'Lava', colors:['nero','grigio_scuro','arancione','rosso'], finishes:['carbon','grip','grip','sphere']}
];
export function zonesFor(id) {
  if (!Object.hasOwn(MODEL_ZONES,id)) throw Error('Modello non disponibile');
  return MODEL_ZONES[id];
}
export function withLook(current,look) {
  const slots = Object.fromEntries(zonesFor(current.seatModelId).map((key,i) => [key, {color:look.colors[i],finish:look.finishes[i]}]));
  return {...current,slots};
}
export function initialSelection(seatModelId='restyle') {
  return withLook({family:'Enduro',bikeModel:'E 250',bikeYear:'2026',seatModelId},looks[0]);
}
export function colorsFor(key,finish,catalog) {
  const palette = key === 'borderColor' ? 'borderAllowed' : key === 'seatColor' ? 'seatAllowed' : 'ribsAllowed';
  return catalog.finishCatalog[finish].allowedColors.filter(k=>catalog.palettes[palette].includes(k));
}
export function assertSelection(selected,catalog,model,compat) {
  if (!model || selected.seatModelId!==model.id) throw Error('Modello non coerente');
  const zones=zonesFor(model.id);
  if (Object.keys(selected.slots || {}).sort().join()!==[...zones].sort().join()) throw Error('Zone non pertinenti al modello');
  for (const key of zones) {
    const slot=selected.slots[key];
    if (!slot || !model.finishSlots[key].allowedFinishes.includes(slot.finish) || !colorsFor(key,slot.finish,catalog).includes(slot.color)) throw Error('Colore e materiale non compatibili');
  }
  if (compat && !compat.index[selected.family]?.[selected.bikeModel]?.includes(selected.bikeYear)) throw Error('Abbinamento non disponibile');
}
export function transitionModel(selected,model,catalog) {
  const next=initialSelection(model.id),retained=[],reset=[];
  for (const key of ['family','bikeModel','bikeYear']) next[key]=selected[key];
  for (const key of zonesFor(model.id)) {
    const old=selected.slots[key],allowed=model.finishSlots[key].allowedFinishes;
    if (old && allowed.includes(old.finish) && colorsFor(key,old.finish,catalog).includes(old.color)) {
      next.slots[key]=structuredClone(old);
      retained.push(key);
    } else reset.push(key);
  }
  const removed=Object.keys(selected.slots).filter(key=>!zonesFor(model.id).includes(key));
  assertSelection(next,catalog,model);
  return {selected:next,retained,reset,removed};
}
export function priceSelection(selected) {
  const zones=zonesFor(selected.seatModelId);
  if (Object.keys(selected.slots||{}).sort().join()!==[...zones].sort().join()) throw Error('Zone mancanti');
  const materials=zones.map(key=>{
    const finish=selected.slots[key]?.finish;
    if (!Object.hasOwn(PRICE_TABLE.finishes,finish)) throw Error('Prezzo non disponibile');
    return {key,finish,cents:PRICE_TABLE.finishes[finish]};
  });
  const baseCents=PRICE_TABLE.models[selected.seatModelId];
  const materialCents=materials.reduce((sum,x)=>sum+x.cents,0),totalCents=baseCents+materialCents;
  if (!Number.isSafeInteger(totalCents)||totalCents<0) throw Error('Totale non valido');
  return {baseCents,materialCents,totalCents,materials};
}
export function createSelectionStore() {
  let entries=[],sequence=0;
  return {
    add(selected,catalog,model,compat) {
      assertSelection(selected,catalog,model,compat);
      const entry={id:String(++sequence),selected:structuredClone(selected),price:priceSelection(selected)};
      entries.push(entry);
      return structuredClone(entry);
    },
    remove(id) {entries=entries.filter(item=>item.id!==id);},
    list() {return structuredClone(entries);},
    reset() {entries=[];sequence=0;}
  };
}
