(() => {
  'use strict';
  const root = document.querySelector('[data-sx]');
  if (!root) return;
  const by = id => document.getElementById('sx-'+id);
  const get = name => root.querySelector('input[name="sx-'+name+'"]:checked').value;
  const amounts = new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR',useGrouping:'always',maximumFractionDigits:2,minimumFractionDigits:0});
  const euro = value => amounts.format(value);
  let current = '';
  function setView(code, alt) {
    if(code === current) return;
    current=code;
    const source='/assets/studio/'+code+'.webp', image=by('picture');
    if(image.getAttribute('src')===source){image.alt=alt;return;}
    const next=new Image();
    next.onload=()=>{ if(code!==current)return;image.src=source;image.alt=alt;
      if(image.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) image.animate([{opacity:.7},{opacity:1}],{duration:280}); };
    next.onerror=()=>{ if(code===current){ image.alt=alt;image.src=source;current=''; } };
    next.src=source;
  }
  if(root.dataset.sx==='cpq'){
    const sink=by('sink'), dialog=by('invoice'), light=root.querySelector('.sx-light');
    let keep=sink.checked;
    function calculate() {
      const size=+get('size'), wood=get('wood'), qty=+by('qty').value, pct=+by('list').value;
      if(!sink.disabled) keep=sink.checked;
      sink.disabled=size===120;
      sink.checked=keep && !sink.disabled;
      by('rule').hidden=!sink.disabled;
      by('cost').textContent=sink.disabled?'Da 180 cm':'+360 €';
      const finish=wood==='N'?'Noce':'Grafite', modules=size/60;
      const code=modules+wood+Number(sink.checked);
      const ref='IS–'+size+' '+wood+' · 0'+modules;
      const details=finish+' · '+(sink.checked?'Con lavello':'Senza lavello');
      const base=600+600*modules, extra=wood==='N'?180:0, water=sink.checked?360:0;
      const subtotal=(base+extra+water)*qty, discount=subtotal*(100-pct)/100, total=subtotal-discount;
      by('ref').textContent=ref;
      by('price').textContent=by('final').textContent=euro(total);
      by('name').textContent='Isola '+size+' cm × '+qty;
      by('details').textContent=details;
      const rows=[['Composizione da '+modules+' moduli',base*qty],['Finitura '+finish,extra*qty]];
      if(water)rows.push(['Lavello e miscelatore',water*qty]);
      if(discount)rows.push(['Sconto rivenditore 15%',-discount]);
      by('items').replaceChildren(...rows.map(([name,amount])=>{
        const div=document.createElement('div'), t=document.createElement('dt'), d=document.createElement('dd');
        t.textContent=name;d.textContent=amount?euro(amount):'Inclusa';div.append(t,d);return div;
      }));
      setView(code,'Cucina Isola da '+size+' cm. '+details);
    }
    root.addEventListener('change',calculate);
    root.querySelector('.sx-choice').hidden=false;
    const zoom=root.querySelector('.sx-zoom');
    zoom.hidden=by('quote').hidden=false;
    for(const d of [dialog,light]){
      d.querySelector('.sx-close').onclick=()=>d.close();
      d.addEventListener('click',e=>{if(e.target===d)d.close();});
    }
    zoom.onclick=()=>{ by('large').src='/assets/studio/'+current+'.webp';by('large').alt=by('name').textContent+' '+by('details').textContent;light.showModal(); };
    by('quote').onclick=()=>{ by('thumb').src='/assets/studio/'+current+'.webp';dialog.showModal(); };
    by('print').onclick=()=>window.print();
    calculate();
  } else if(root.dataset.sx==='planner'){
    const controls=root.querySelector('.sx-choice');
    controls.hidden=false;
    controls.addEventListener('change',()=>{
      const w=+get('wall'), modules=Math.min(Math.floor(w/60),4), fill=modules*60;
      by('plan').textContent=modules+' moduli da 60 cm · '+(w-fill)+' cm liberi';
      setView(modules+'N0','Isola in noce da '+fill+' cm');
      by('meter').style.width=(fill/w*100)+'%';
    });
  } else if(root.dataset.sx==='ai') {
    const examples=[
      ['“Ci servono 12 tavoli da 180 cm con piano in noce. Riuscite a consegnarli a fine marzo?”','12 tavoli · 180 cm · Noce','Chiedere la larghezza e il luogo di consegna. Verificare la disponibilità prima di confermare la data.'],
      ['“Potete aggiornare il preventivo per 8 sedie in grafite e includere il trasporto a Padova?”','8 sedie · Grafite · Padova','Collegare la richiesta al preventivo originale. Controllare modello e costo del trasporto prima di aggiornare l’offerta.']
    ];
    root.querySelector('.sx-choice').hidden=false;
    root.addEventListener('change',()=>{ const ex=examples[+get('case')];['email','extract','check'].forEach((el,i)=>by(el).textContent=ex[i]); });
  }
})();
