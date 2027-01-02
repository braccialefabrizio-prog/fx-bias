import {esc,rome} from './format.js';
import {day,percent,urlOK} from './redazione-model.js?v=giornale2';
import {slug,themes} from './temi.js?v=giornale2';
import {magazine,body,credit,lineValues,signed,num} from './articoli.js?v=giornale2';
import {bindChart,linePath} from './grafici.js?v=giornale2';

const root='#redazione';
const route=a=>root+'/art-'+a.id;
const topic=t=>t?root+'/tema-'+slug(t):root;
const studio='<a class="mg-btn hot" href="#redazione/studio">Studio contenuti <span>↗</span></a>';
const photoCredit='<small class="mg-credit">Sofia · <a target="_blank" rel="noopener" href="https://commons.wikimedia.org/wiki/File:Alexander_Nevsky_Cathedral,_Sofia_at_night_20180224-4.jpg">Suicasmo</a> / <a target="_blank" rel="noopener" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></small>';
const mins=a=>Math.max(1,Math.ceil(body(a).split(/\s+/).length/190))+' min';
const link=(a,html,cl='')=>'<a class="'+cl+'" href="'+esc(route(a))+'">'+html+'</a>';
const tickers=a=>a.tickers.map(([name,v,unit])=>'<span class="mg-ticker" title="'+esc(a.period)+'">'+esc(name)+' <b class="'+(v>0?'up':v<0?'dn':'')+'">'+
  (unit?signed(v,1)+' '+esc(unit):a.id==='sofia-2026'?signed(v,1)+'%':percent(v))+'</b></span>').join('');
const meta=a=>'<div class="mg-byline"><span>'+esc(a.by)+'</span><span>'+esc(a.stamp)+'</span><span>'+mins(a)+' di lettura</span></div>';
const eyebrow=a=>'<div class="mg-type">'+esc(a.theme)+' <span>· &nbsp;'+esc(a.kind)+'</span></div>';
const icon='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15L22 22"/></svg>';
function row(a){
  return link(a,eyebrow(a)+'<h3>'+esc(a.title)+'</h3><div class="mg-row-meta"><span>'+esc(a.by)+' · '+esc(a.stamp)+'</span>'+tickers(a)+(a.tickers.length?'<span class="mg-period">'+esc(a.chart?.type==='line'?'20 intervalli':a.period)+'</span>':'')+'</div>','mg-item');
}
function art(a){
  if(a.id==='sofia-2026')return '<img src="sofia.jpg" width="1280" height="853" alt="La cattedrale di Aleksandăr Nevski illuminata a Sofia">';
  const c=a.chart;
  let svg='';
  if(c?.type==='line'){
    const points=lineValues(c.points,20,c.rate),{path,x,y}=linePath(points,600,160,8);
    svg=[1,2].map(j=>'<path d="'+path(j)+'" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke="var(--cover'+j+')"/><circle cx="'+x(20)+'" cy="'+y(points.at(-1)[j])+'" r="5" fill="var(--cover'+j+')"/>').join('');
  }else if(c){
    const rows=c.type==='macro'?c.rows:(c.windows.find(w=>w.m===c.defaultFrame)||c.windows.at(-1)).rows.slice(0,8);
    const max=Math.max(...rows.map(([,v])=>Math.abs(v)),.00001);
    svg=rows.map(([,v],i)=>'<rect x="'+(i*592/rows.length+7)+'" y="'+(v>0?80-76*v/max:80)+'" width="'+(592/rows.length-8)+'" height="'+Math.abs(76*v/max)+'" fill="var(--cover'+(v<0?2:1)+')"/>').join('');
  }
  const [name,v,unit]=a.tickers[0]||[a.theme,null,null];
  return '<div class="mg-data-art" data-theme-name="'+esc(a.theme)+'"><div><span>'+esc(name)+'</span><strong>'+(v==null?'':unit?signed(v,1)+' '+unit:percent(v))+'</strong></div>'+
    '<svg viewBox="0 0 600 160" aria-hidden="true"><path stroke="currentColor" opacity=".3" stroke-dasharray="4 5" d="M0 80H600"/>'+svg+'</svg>'+
    '<small>'+esc(a.period||a.stamp)+'</small></div>';
}
function feature(a){
  return '<article class="mg-lead">'+link(a,'<div class="mg-cover">'+art(a)+'<span class="mg-ribbon">'+esc(a.theme)+'</span></div><h2>'+esc(a.title)+'</h2><p>'+esc(a.deck)+'</p>'+meta(a)+
    '<div class="mg-row-meta">'+tickers(a)+' <span class="mg-more">Leggi '+(a.chart?'e interagisci':'l’articolo')+' →</span></div>')+
    (a.id==='sofia-2026'?photoCredit:'')+'</article>';
}
const recent=items=>items.slice().sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
function select(stories,section,term,now){
  const all=stories.filter(a=>(!section||a.theme===section)&&(!term||[a.title,a.theme,a.deck,a.by,a.tickers.flat().join(' '),a.period].join(' ').toLowerCase().includes(term)));
  const fresh=recent(all);
  const primary=all.filter(a=>!a.original);
  const active=a=>now-Date.parse(a.at)<4*86400000;
  const preferred=section==='Geopolitica'?all.find(a=>a.original==='cuba-20261228'):section==='Curiosità'&&!active(primary[0]||{})?recent(primary)[0]:primary[0];
  const lead=preferred&&(active(preferred)||!fresh.some(active)||section==='Macroeconomia'&&now-Date.parse(preferred.at)<7*86400000)?preferred:
    fresh.find(a=>a.chart&&active(a)&&(a.ai||!a.original))||fresh.find(a=>a.chart)||fresh[0];
  const picked=new Set([lead]);
  const pick=a=>{if(a&&picked.size<7)picked.add(a);};
  if(!section&&!term){
    pick(fresh.find(a=>a.ai&&a.chart&&a!==lead&&active(a)));
    for(const theme of themes){
      if([...picked].some(a=>a?.theme===theme))continue;
      pick(primary.find(a=>a.theme===theme&&now-Date.parse(a.at)<10*86400000)||fresh.find(a=>a.theme===theme&&a.chart));
    }
  }
  for(const a of fresh)pick(a);
  return {lead,more:[...picked].slice(1),rest:fresh.filter(a=>!picked.has(a)),count:all.length};
}
function reader(a,articles){
  const more=recent(articles.filter(t=>t!==a)).sort((x,y)=>Number(y.theme===a.theme)-Number(x.theme===a.theme)).slice(0,3);
  const p=t=>'<p>'+esc(t)+'</p>';
  const list=a.refs.filter(([,url])=>urlOK(url)).map(([title,url])=>'<a href="'+esc(urlOK(url))+'" target="_blank" rel="noopener noreferrer">'+esc(title)+' ↗</a>').join('');
  return '<div class="mg-return"><a href="'+root+'">← Prima pagina</a><a href="'+topic(a.theme)+'">'+esc(a.theme)+'</a>'+
    '<a class="mg-btn hot" href="#redazione/post-'+esc(a.id)+'">Prepara newsletter e social ↗</a></div>'+
    '<article class="mg-reader"><header>'+eyebrow(a)+'<h1>'+esc(a.title)+'</h1><p>'+esc(a.deck)+'</p>'+meta(a)+'</header>'+
    '<div class="mg-actions"><button type="button" class="mg-btn" data-copy="url">Copia link</button><button type="button" class="mg-btn" data-copy="body">Copia articolo</button><button type="button" class="mg-btn" data-print>Stampa / PDF</button><span id="mg-feedback" role="status"></span></div>'+
    (a.id==='sofia-2026'?'<div class="mg-photo">'+art(a)+photoCredit+'</div>':'')+
    '<div class="mg-prose">'+a.intro.filter(t=>t!==a.deck).map(p).join('')+
    (a.chart?'<figure class="mg-figure" aria-label="'+esc(a.chart.title)+'"></figure>':'')+
    a.sections.map(([head,paras])=>'<section><h2>'+esc(head)+'</h2>'+paras.map(p).join('')+'</section>').join('')+
    '<div class="mg-sign"><b>Easy Finance</b><span>Dietro il cambio</span></div>'+
    '<section class="mg-sources"><h2>Fonti e metodo</h2>'+list+
    '<p>'+(a.ai?'Lettura assistita da IA, da verificare sulle fonti. ':a.id!=='sofia-2026'?'Elaborazione automatica su dati pubblici. ':'')+
    'Contenuto informativo. I risultati storici non garantiscono quelli futuri.</p></section>'+
    '<div class="mg-return"><a href="'+root+'">← Prima pagina</a>'+
    (a.original&&!a.archived?'<a href="'+root+'/'+esc(a.original)+'">Dati della notizia</a>':'')+
    '<a href="'+root+'/post-'+esc(a.id)+'" class="mg-btn hot">Apri nello Studio ↗</a></div></div></article>'+
    '<section class="mg-related"><h2>Per approfondire</h2><div>'+more.map(row).join('')+'</div></section>';
}
export function bindJournal(node,initial,backup,deepLink,fetchFeed,lookup){
  const target=deepLink?.startsWith('art-')?deepLink.slice(4):'';
  const theme=themes.find(t=>deepLink==='tema-'+slug(t));
  let active=true,feed=initial,term='',limit=16,ready=false,loading=false,selected;
  const $=sel=>node.querySelector(sel);
  let articles=magazine(feed,backup,target);
  node.classList.add('mg');
  function listing(){
    const {lead,more,rest,count}=select(articles,theme,term,Date.now());
    $('#mg-content').innerHTML=lead?
      (term?'<p class="mg-results">'+count+' risultati</p>':'')+
      '<div class="mg-grid '+(more.length?'':'mg-solo')+'">'+feature(lead)+(more.length?'<section class="mg-stream">'+more.map(row).join('')+'</section>':'')+'</div>'+
      (rest.length?'<section class="mg-latest"><h2>'+(theme?'Altri articoli':'Ultime notizie')+'</h2><div class="mg-rest">'+rest.slice(0,limit).map(row).join('')+'</div>'+
       (rest.length>limit?'<button type="button" class="mg-btn" id="mg-more">Mostra altri articoli ('+(rest.length-limit)+')</button>':'')+'</section>':''):
      '<p class="mg-no">Nessun articolo trovato. <a href="'+root+'">Torna in prima pagina</a></p>';
  }
  function status(issue=false){
    if(!$('#mg-time'))return;
    const t=feed?.collected_at||feed?.generated_at;
    const late=!t||Date.now()-Date.parse(t)>45*60000;
    $('#mg-time').innerHTML='<span class="'+(late||issue?'mg-old':'')+'">'+(issue?'Edizione salvata · ':'')+(t?'Raccolta '+esc(rome(t))+' · Roma':'Flusso in attesa')+'</span>';
  }
  function render(issue=false){
    if(target){
      selected=articles.find(a=>a.id===target);
      if(!selected){
        node.innerHTML='<div class="mg-no">'+(ready?'Questo articolo non è disponibile nell’edizione corrente. <a href="#redazione">Torna in prima pagina</a>':'Apro l’articolo…')+'</div>';return;
      }
      document.title=selected.title+' | Easy Finance';
      node.innerHTML=reader(selected,articles);
      bindChart($('.mg-figure'),selected.chart);
      return;
    }
    document.title=(theme||'Dietro il cambio')+' | Easy Finance';
    node.innerHTML='<header class="mg-mainhead"><div><div class="mg-type">Easy Finance &nbsp; / &nbsp; Redazione</div><h1>Dietro il cambio<span>.</span></h1></div>'+
      '<div class="mg-headside"><small id="mg-time"></small><button type="button" id="mg-refresh" class="mg-btn">Aggiorna</button>'+studio+'</div></header>'+
      '<div class="mg-nav"><nav aria-label="Sezioni del giornale">'+[undefined,...themes].map(t=>'<a href="'+topic(t)+'" '+(t===theme?'aria-current="page"':'')+'>'+(t||'Tutti')+'</a>').join('')+'</nav>'+
      '<label>'+icon+'<input type="search" id="mg-search" placeholder="Cerca articoli" aria-label="Cerca negli articoli"></label></div>'+
      '<div id="mg-content"></div>';
    status(issue);listing();
    if(!ready)$('#mg-time').textContent='Verifico l’ultima edizione…';
  }
  async function refresh(manual=false){
    if(!active||loading)return;
    loading=true;
    const button=$('#mg-refresh');
    if(button)button.textContent='Verifico…';
    try{
      const data=await fetchFeed(manual);
      if(!active)return;
      ready=true;
      if(data&&(!feed||Date.parse(data.generated_at)>Date.parse(feed.generated_at))){
        feed=data;articles=magazine(feed,backup,target);
        if(!target){listing();status();}
        else if(!selected||selected.original&&window.scrollY<100&&!$('.mg-figure')?.contains(document.activeElement))render();
      }else if(!target)status(!data);
      if(target&&!selected){
        const archived=await lookup(target);
        if(!active)return;
        if(archived)articles.push(archived);
        render();
      }
    }finally{loading=false;if(button)button.textContent='Aggiorna';}
  }
  node.oninput=e=>{
    if(e.target.id!=='mg-search')return;
    term=e.target.value.toLowerCase().trim();limit=16;listing();
  };
  node.onclick=async e=>{
    const button=e.target.closest('button');
    if(!button)return;
    if(button.id==='mg-refresh')return refresh(true);
    if(button.id==='mg-more'){limit+=16;listing();return;}
    if(button.hasAttribute('data-print')){window.print();return;}
    if(!button.dataset.copy||!selected)return;
    const url=button.dataset.copy==='url';
    const value=url?location.href:[selected.title,body(selected),'Fonti',credit(selected),'Easy Finance · '+selected.stamp,location.href].join('\n\n');
    try{await navigator.clipboard.writeText(value);$('#mg-feedback').textContent=url?'Link copiato':'Testo copiato';}
    catch{if(active){const field=document.createElement('textarea');field.readOnly=true;field.value=value;$('#mg-feedback').replaceChildren(field);field.select();}}
  };
  render();refresh();
  const timer=target?null:setInterval(()=>{if(!document.hidden)refresh();},300000);
  return ()=>{active=false;clearInterval(timer);node.oninput=null;node.onclick=null;};
}
