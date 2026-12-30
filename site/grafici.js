import {esc} from './format.js';
import {lineValues,num,signed} from './articoli.js?v=giornale2';
import {ranking} from './sofia.js';
import {day,percent} from './redazione-model.js?v=giornale2';

const tabs=(list,value,action)=>'<div class="mg-switch">'+list.map(([key,label])=>'<button type="button" data-'+action+'="'+esc(key)+'" aria-pressed="'+(String(key)===String(value))+'">'+esc(label)+'</button>').join('')+'</div>';
const colors=['var(--mg-a)','var(--mg-b)'];
function bounds(values){
  const min=Math.min(...values,0),max=Math.max(...values,0);
  return min===max?[-1,1]:[min,max];
}
export function linePath(rows,w=700,h=224,pad=12){
  const [lo,hi]=bounds(rows.flatMap(r=>r.slice(1)));
  const x=i=>pad+i*(w-2*pad)/(rows.length-1);
  const y=v=>pad+(hi-v)*(h-2*pad)/(hi-lo);
  const path=j=>rows.map((r,i)=>(i?'L':'M')+x(i).toFixed(2)+' '+y(r[j]).toFixed(2)).join('');
  return {x,y,path,lo,hi};
}
function timeline(c,n){
  const rows=lineValues(c.points,n,c.rate),{x,y,path,lo,hi}=linePath(rows);
  const i=rows.length-1;
  return tabs([5,20,60].filter(k=>c.points.length>k).map(k=>[k,k+' intervalli']),n,'range')+
    '<div class="mg-legend">'+c.names.map((name,j)=>'<span style="--series:'+colors[j]+'">'+esc(name)+' <b data-line="'+j+'"></b></span>').join('')+'</div>'+
    '<div class="mg-plot"><svg aria-hidden="true" viewBox="0 0 700 224" preserveAspectRatio="none">'+
    [hi,(hi+lo)/2,lo,0].map((v,j)=>'<path d="M12 '+y(v)+'H688" stroke="'+(j===3?'var(--mut)':'var(--line)')+'" stroke-dasharray="'+(j===3?'4 5':'none')+'"/>').join('')+
    [1,2].map(j=>'<path d="'+path(j)+'" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6" stroke="'+colors[j-1]+'"/>').join('')+
    '</svg><span class="mg-axis top">'+signed(hi)+(c.rate?' pb':'%')+'</span><span class="mg-axis bottom">'+signed(lo)+(c.rate?' pb':'%')+'</span>'+
    '<div class="mg-vline"></div><i class="mg-dot"></i><i class="mg-dot"></i></div>'+
    '<div class="mg-dates"><span>'+esc(day(rows[0][0]))+'</span><strong id="mg-pointer"></strong><span>'+esc(day(rows.at(-1)[0]))+'</span></div>'+
    '<input aria-label="Esplora le date del grafico" type="range" min="0" max="'+i+'" value="'+i+'" step="1" id="mg-slider">'+
    '<p class="mg-hint">Scorri sul grafico o usa le frecce sulla barra per leggere i valori.</p>';
}
function lineCursor(el,c,n,index){
  const rows=lineValues(c.points,n,c.rate),{x,y}=linePath(rows);
  const i=Math.max(0,Math.min(rows.length-1,index)),row=rows[i];
  const left=x(i)/7+'%',date=day(row[0]),out=[];
  el.querySelector('.mg-vline').style.left=left;
  el.querySelector('#mg-pointer').textContent=date;
  el.querySelectorAll('.mg-dot').forEach((dot,j)=>{
    dot.style.left=left;
    dot.style.top=100*y(row[j+1])/224+'%';
    dot.style.background=colors[j];
    const value=c.rate?signed(row[j+1],1)+' pb':percent(row[j+1]);
    el.querySelector('[data-line="'+j+'"]').textContent=value;
    out.push(c.names[j]+' '+value);
  });
  const slider=el.querySelector('#mg-slider');
  slider.value=i;slider.setAttribute('aria-valuetext',date+' · '+out.join(', '));
}
function bars(rows,index,macro){
  const [lo,hi]=bounds(rows.map(r=>r[1])),zero=100*(-lo)/(hi-lo);
  return '<div class="mg-bars">'+rows.map(([name,v,sub],i)=>{
    const span=Math.abs(v)*100/(hi-lo);
    const color=macro?i===2?'var(--mg-a)':'var(--mut)':v<0?'var(--dn)':'var(--mg-a)';
    return '<button data-bar="'+i+'" type="button" aria-pressed="'+(i===index)+'" style="--z:'+zero+'%;--col:'+color+'">'+
      '<span>'+esc(name)+(sub?'<small>'+esc(sub)+'</small>':'')+'</span><i><b style="left:'+(v<0?zero-span:zero)+'%;width:'+span+'%"></b></i><strong>'+
      (macro?num(v)+'%':sub?signed(v,1)+'%':percent(v))+'</strong></button>';
  }).join('')+'</div>';
}
export function bindChart(el,c){
  if(!el||!c)return;
  let n=20,euro=false,amount=1000,frame=c.defaultFrame||c.windows?.at(-1)?.m,index=c.type==='macro'?2:0;
  const q=selector=>el.querySelector(selector);
  const readout=()=>{
    if(c.type==='sofia'){
      const r=ranking(euro)[index];
      const unit=euro?'EUR':r.currency;
      return '<b>'+esc(r.name)+' · '+esc(r.label)+'</b><span>'+num(amount)+' '+unit+' diventano '+num(amount*(1+r.value/100))+' '+unit+'.</span>'+
        (r.currency!=='EUR'&&r.eur!=null?'<span>In valuta locale '+signed(r.local,1)+'% · In euro circa '+signed(r.eur,1)+'%</span>':'');
    }
    if(c.type==='macro'){
      const [name,v]=c.rows[index];
      const bp=(c.rows[2][1]-v)*100;
      return '<b>'+esc(name)+' · '+num(v)+'%</b><span>'+(index===2?'Scarto rispetto al consenso di '+signed(100*(v-c.rows[1][1]),1)+' punti base.':'Differenza fra dato effettivo e valore scelto di '+signed(bp,1)+' punti base.')+'</span>';
    }
    const w=c.windows.find(w=>w.m===frame),[label]=w.rows[index];
    return '<b>'+esc(label)+'</b><span>'+c.windows.map(d=>esc(d.label)+' &nbsp;'+percent(d.rows.find(([k])=>k===label)?.[1])).join(' &nbsp;·&nbsp; ')+'</span>';
  };
  function render(){
    let graph='';
    if(c.type==='line')graph=timeline(c,n);
    else if(c.type==='sofia'){
      const list=ranking(euro);
      graph='<div class="mg-chart-tools">'+tabs([['local','Valuta locale'],['eur','In euro']],euro?'eur':'local','currency')+tabs([[1000,'1.000'],[10000,'10.000']],amount,'amount')+'</div>'+
      '<p class="mg-hint">Scegli una piazza e un capitale iniziale. '+(euro?'Solo i mercati con dati in euro.':'Ogni simulazione parte nella moneta del listino.')+'</p>'+
      bars(list.map(r=>[r.name,r.value,euro?'EUR':r.currency]),index,false);
    }
    else if(c.type==='macro')graph=bars(c.rows,index,true);
    else graph=tabs(c.windows.map(w=>[w.m,w.label]),frame,'frame')+bars(c.windows.find(w=>w.m===frame).rows,index,false);
    el.innerHTML='<figcaption>'+esc(c.title)+'</figcaption>'+graph+
      (c.type!=='line'?'<div class="mg-insight" aria-live="polite">'+readout()+'</div>':'')+
      '<p class="mg-caption">'+esc(c.caption)+'</p>';
    if(c.type==='line')lineCursor(el,c,n,n);
  }
  el.onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const d=button.dataset;
    if(d.bar!=null){
      index=+d.bar;
      el.querySelectorAll('[data-bar]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
      q('.mg-insight').innerHTML=readout();
      return;
    }
    if(d.currency){
      const selected=ranking(euro)[index].name;
      euro=d.currency==='eur';
      index=Math.max(0,ranking(euro).findIndex(r=>r.name===selected));
    }
    if(d.amount)amount=+d.amount;
    if(d.frame){frame=+d.frame;index=0;}
    if(d.range)n=+d.range;
    render();
    const key=Object.keys(d)[0];
    q('[data-'+key+'="'+d[key]+'"]')?.focus({preventScroll:true});
  };
  if(c.type==='line'){
    el.oninput=e=>{if(e.target.id==='mg-slider')lineCursor(el,c,n,+e.target.value);};
    el.onpointermove=el.onpointerdown=e=>{
      const plot=e.target.closest('.mg-plot');
      if(!plot)return;
      const box=plot.getBoundingClientRect();
      lineCursor(el,c,n,Math.round(n*((e.clientX-box.left)*700/box.width-12)/676));
    };
  }
  render();
}
