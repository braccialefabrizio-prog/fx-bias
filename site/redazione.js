import {bindJournal} from './giornale.js?v=giornale2';
import {articleStory,magazine} from './articoli.js?v=giornale2';
import {esc,rome} from './format.js';
import {channels,day,clock,newsStory,deskStories,drafts,cards,urlOK,duration,percent,periods} from './redazione-model.js?v=giornale2';
import {draw,letter,editionZip,makePDF,save,savePng} from './redazione-export.js?v=giornale2';

const feedURL='https://raw.githubusercontent.com/braccialefabrizio-prog/fx-bias/redazione-data/redazione.json';
const archive=new Map();
async function lookup(id){
  if(!/^[a-zA-Z0-9_-]{1,140}$/.test(id))return;
  if(archive.has(id))return archive.get(id);
  try{
    const r=await fetch(new URL('articoli/'+id+'.json',feedURL),{signal:AbortSignal.timeout(9000)});
    if(!r.ok)return;
    const a=await r.json();
    if(a?.id===id&&Array.isArray(a.intro)&&Array.isArray(a.sections)&&Array.isArray(a.refs)&&
      Array.isArray(a.tickers)&&Number.isFinite(Date.parse(a.at))&&typeof a.title==='string'){
      archive.set(id,{...a,archived:true});return archive.get(id);
    }
  }catch{return;}
}
const storage='ef-redazione-v1';
const empty={notes:{},review:{},archive:{}};
let session={onlyAI:false,selected:'',channel:'Telegram',section:'Notizie',search:''},stop;
let memory,latestFeed,checkedAt=0;
function readState(){
  try{return memory??=JSON.parse(localStorage.getItem(storage))||structuredClone(empty);}
  catch{return memory??=structuredClone(empty);}
}
const valid=f=>f?.version===1&&Number.isFinite(Date.parse(f.generated_at))&&f.markets&&Array.isArray(f.sources)&&
  Array.isArray(f.groups)&&f.groups.every(g=>g?.id&&typeof g.title==='string'&&Number.isFinite(Date.parse(g.at))&&
    g.windows&&Array.isArray(g.refs)&&g.refs.length&&g.refs.every(r=>typeof r?.source==='string'&&urlOK(r.url)));
async function read(url,manual=false){
  if(!manual&&latestFeed&&Date.now()-checkedAt<60000)return latestFeed;
  try{
    const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10500)});
    if(!r.ok)return;
    const f=await r.json();
    if(!valid(f))return null;
    if(!latestFeed||Date.parse(f.generated_at)>Date.parse(latestFeed.generated_at))latestFeed=f;
    checkedAt=Date.now();return latestFeed;
  }catch{return;}
}
const hl=(text,more='')=>'<span class="ef-rubric '+more+'">'+esc(text)+'</span>';
const btn=(a,t,c='')=>'<button type="button" class="ef-btn '+c+'" data-act="'+a+'">'+esc(t)+'</button>';
const tabs=(kind,items,chosen)=>'<div class="ef-tabs">'+items.map(n=>'<button type="button" data-'+kind+'="'+esc(n)+'" aria-pressed="'+(n===chosen)+'">'+esc(n)+'</button>').join('')+'</div>';
function changes(s) {
  if(!s.rows.length)return '';
  const row=r=>'<div class="ef-tr"><strong>'+esc(r.label)+'</strong>'+r.values.map((v,i)=>{
    const w=s.g.windows[periods[i]];
    const hint=!w?'Finestra da completare':rome(w.from)+' – '+rome(w.to)+(v==null?' · Nessun prezzo confrontabile':'');
    return '<span class="'+(v>0?'up':v<0?'dn':'mut')+'" title="'+esc(hint)+'">'+(w?percent(v):'···')+'</span>';
  }).join('')+'</div>';
  return '<div class="ef-market"><div class="ef-tr ef-th"><b>Dal lancio</b>'+periods.map(k=>'<span>'+duration(k)+'</span>').join('')+'</div>'+
    s.rows.slice(0,5).map(row).join('')+'<details><summary>Altri '+(s.rows.length-5)+' strumenti e metodo</summary>'+
    s.rows.slice(5).map(row).join('')+'<p>Variazione dal minuto chiuso alle '+esc(clock(s.date))+' di Roma, prima o in corrispondenza della pubblicazione indicata. L’ora del fatto e quella della prima notizia possono precederla. Prezzi bid M1 Dukascopy, inclusi strumenti su indici e materie prime. I puntini indicano una finestra in corso, il trattino un prezzo assente o non attendibile. Non si usano barre successive per riempire un vuoto.</p></details></div>';
}
function links(s){
  if(s.article)return '<a href="#redazione/art-'+esc(s.article.id)+'">Leggi l’articolo e consulta le fonti →</a>';
  if(!s.g)return '<a href="#telegram">Apri le bozze Telegram e i grafici originali →</a>';
  const items=s.refs.filter(r=>urlOK(r.url)).map(r=>'<a href="'+esc(urlOK(r.url))+'" target="_blank" rel="noopener noreferrer" title="'+esc(r.at?rome(r.at):r.source)+'">'+esc(r.source)+' ↗</a>');
  const note=s.g.it||s.g.refs[0]?.source==='BBC'||s.g.primary?'<p>'+esc(s.g.title)+'</p>':'';
  return '<div class="ef-links"><a href="#redazione/art-news-'+esc(s.id)+'">Leggi l’articolo →</a> '+items.join(' ')+'</div>'+note;
}
const collected=f=>f?.collected_at||f?.generated_at;
const ageMinutes=f=>Math.max(0,Math.floor((Date.now()-Date.parse(collected(f)))/60000));
function lagNote(f){
  const age=ageMinutes(f);
  if(!f||!(age>=45))return '';
  const late=age<60?age+' min':Math.floor(age/60)+' h '+(age%60)+' min';
  return '<div class="ef-warn">Ultima raccolta '+late+' fa. GitHub può ritardare gli avvii. Il pulsante «Aggiorna» ricarica l’ultima edizione pubblicata. '+
    '<a href="https://github.com/braccialefabrizio-prog/fx-bias/actions/workflows/redazione.yml" target="_blank" rel="noopener noreferrer">Controlla la raccolta su GitHub ↗</a></div>';
}
function feedStatus(f){
  if(!f)return 'Flussi non disponibili';
  const n=f.sources.filter(f=>f.ok).length;
  return rome(collected(f))+' · '+n+'/'+f.sources.length+' flussi';
}
function health(f){
  if(!f)return '';
  const names=f.sources.map(v=>'<span class="'+(v.ok?'':'dn')+'">'+esc(v.name)+' · '+(v.ok?esc(v.items)+' recenti':'non disponibile')+'</span>');
  return '<details class="ef-health"><summary>Stato delle fonti</summary><div>'+names.join('')+'</div><p>Articoli letti nelle ultime 72 ore prima del filtro. Ogni riga corrisponde a un flusso. I riferimenti a uno stesso tema possono riguardare fatti diversi. Controlla sempre gli originali.</p>'+
    (f.missing?.length?'<p>Quotazioni non aggiornate per '+esc(f.missing.join(', '))+'</p>':'')+'</details>';
}
function priority(g,now){
  const age=(now-Date.parse(g.at))/3600000;
  if(g.caseStudy)return -500;
  return (g.rank||0)+Math.max(0,8-age/3)+(g.topic==='Mercati'?0:1);
}

function editorialPanel(s) {
  if(!s.g)return '';
  const d=s.desk;
  const mode=s.availableAI?tabs('mode',['Lettura IA','Solo dati'],s.ai?'Lettura IA':'Solo dati'):'';
  const desk=d?'<div class="ef-fx"><div class="ef-row"><b>'+esc(d.heading)+'</b><a href="#'+esc(s.g.desk.pair)+'">Scheda '+esc(d.pair)+' ↗</a></div>'+
    [d.bias,d.related,d.position,d.auction].filter(Boolean).map(t=>'<p>'+esc(t)+'</p>').join('')+
    '<small>Edizione del desk aggiornata il '+esc(rome(s.g.desk.generated))+'. Il confronto con la notizia è descrittivo.</small></div>':'';
  const copy=s.ai?'<div class="ef-ai"><div class="ef-row">'+hl('Ipotesi da verificare')+
    '<small>'+esc(s.g.ai.model)+' · '+({domanda:'Domanda IA',lettura:'Testo IA',entrambe:'Domanda e testo IA'}[s.g.ai.generated]||'Bozza IA')+' · '+esc(rome(s.g.ai.at))+'</small></div><h3>'+esc(s.ai.domanda)+'</h3>'+
    '<p>'+esc(s.focus)+'</p><div class="ef-test"><strong>Cosa guardo</strong><p>'+esc(s.ai.verifica)+'</p>'+
    (s.evidence?'<strong>Riscontro sui prezzi</strong><p>'+esc(s.evidence)+'</p>':'<p>In attesa di due prezzi confrontabili.</p>')+'</div>'+
    (s.g.caseStudy?'<p>'+esc(s.context)+'</p>':'')+'<small>'+esc(s.note)+'</small></div>':
    '<div class="ef-interpret"><b>'+(s.availableAI?'Riscontro sui prezzi':'Scheda dati')+'</b><p>'+esc([s.reversal,s.context].filter(Boolean).join(' '))+'</p><small>'+esc(s.note)+'</small></div>';
  return '<div class="ef-edition">'+mode+copy+desk+'</div>';
}
function editorialStatus(stories,section,view,feed){
  if(section!=='Notizie')return '';
  const count=stories.filter(s=>s.availableAI).length;
  return '<button type="button" class="ef-filter" data-act="filter" aria-pressed="'+view+'" '+(!count?'disabled':'')+'>'+
    '<span>IA editoriale <b>'+count+'</b></span><span>'+(count?(view?'Tutte le notizie ↗':'Filtra bozze ↗'):'Solo schede dati')+'</span></button>'+
    '<details class="ef-explain"><summary>Come nasce la lettura</summary>'+
    '<p>Il modello sul server usa i titoli e le brevi sintesi disponibili nei flussi. Propone una domanda e un’ipotesi economica. '+
    'Il generatore aggiunge il controllo sui prezzi e il quadro FX, indipendente dal testo. Le schede in coda o senza una bozza valida restano consultabili.</p>'+
    (feed?.editorial?'<p>'+esc(feed.editorial.model)+' · '+esc(feed.editorial.queued)+' in coda</p>':'')+
    '<p>Controlla le fonti prima di condividere. Le note e le correzioni personali non vengono inviate al modello.</p></details>';
}

export function stopRedazione(){stop?.();stop=null;}
export function bindRedazione(node,T,initial,deepLink,backup){
  stopRedazione();
  initial=latestFeed||initial;
  if(!deepLink||/^(art-|tema-)/.test(deepLink)){
    stop=bindJournal(node,valid(initial)?initial:null,backup,deepLink,manual=>read(feedURL,manual),lookup);
    return;
  }
  if(deepLink==='studio')deepLink=null;
  const target=deepLink?.startsWith('post-')?deepLink.slice(5):'';
  const e=readState();
  let active=true,feed=valid(initial)?initial:null,stories=[],story,index=0,currentPages=[],requesting=false,newFeed,whenSaved='';
  const q=sel=>node.querySelector(sel);
  const known=()=>stories.find(s=>s.id===session.selected);
  const write=()=>{
    try{localStorage.setItem(storage,JSON.stringify(e));whenSaved='Salvato su questo dispositivo';}
    catch{whenSaved='Salvataggio locale non disponibile. Scarica il pacchetto.';}
    if(q('#ef-saved'))q('#ef-saved').textContent=whenSaved;
  };
  const variant=s=>s.ai?e.notes[s.id]?.ai:e.notes[s.id];
  const reviewed=s=>e.review[s.id]===s.version;
  const dataVersion=s=>s.availableAI&&!s.ai?newsStory(s.g,feed?.markets||initial?.markets||{},true).version:s.version;
  const changed=s=>e.archive[s.id]&&e.archive[s.id].version!==dataVersion(s);
  const timeBox=()=>'<small>Ora di Roma · '+esc(feedStatus(feed))+'</small>';
  const nowLink=()=>'<a href="#redazione">← Prima pagina</a> &nbsp; <a href="#telegram">Archivio Telegram ↗</a>';
  function build(){
    const now=Date.now();
    const arr=(feed?.groups||[]).filter(g=>g.refs?.length&&g.at&&g.windows).slice().sort((a,b)=>priority(b,now)-priority(a,now));
    const example=initial?.groups?.find(g=>g.caseStudy);
    if(example&&!arr.some(g=>g.id===example.id))arr.push(example);
    stories=[...arr.map(g=>newsStory(g,feed?.markets||initial?.markets||{},!e.notes[g.id]?.basic)),...deskStories(T),
      ...magazine(feed,backup,target).map(articleStory)];
    if(target&&archive.has(target)&&!stories.some(s=>s.id==='post-'+target))stories.push(articleStory(archive.get(target)));
    if(deepLink&&stories.some(s=>s.id===deepLink)){session.selected=deepLink;session.onlyAI=false;session.section=known().g?'Notizie':known().article?'Articoli':'Rubriche';
      if(known().article)session.channel='Newsletter';
      session.search='';deepLink=null;}
  }
  function filtered(){
    return stories.filter(s=>session.section==='Articoli'?!!s.article:session.section==='Rubriche'?!s.g&&!s.article:session.section==='Da riprendere'?changed(s):!!s.g&&(!session.onlyAI||s.availableAI))
      .filter(s=>[s.topic,s.g?.area,s.g?.title,s.title,s.base,s.desk?.pair,s.ai?.domanda,s.original?.text,...s.rows.filter(r=>r.values.some(Number.isFinite)).map(r=>r.label)].join(' ').toLowerCase().includes(session.search.trim().toLowerCase()));
  }
  function renderList(){
    const list=filtered();
    q('#ef-queue').innerHTML=list.map(s=>'<button class="ef-item" data-id="'+esc(s.id)+'" aria-current="'+(story?.id===s.id)+'">'+
      '<span>'+esc(s.g?.caseStudy?'Caso guida':s.topic)+(s.g?.area?' · '+esc(s.g.area):'')+(s.availableAI?' <i class="ef-tag">IA</i>':'')+'</span>'+
      '<strong>'+esc(s.title)+'</strong><small>'+esc(s.g?day(s.date).slice(0,6)+' · '+clock(s.date):s.status)+' · '+
      (changed(s)?'Nuovi dati':reviewed(s)?'Rivista':s.g?s.refs.length+' '+(s.refs.length===1?'articolo':'articoli'):'Bozza')+'</small></button>').join('')||
      '<p class="ef-empty">'+(session.section==='Da riprendere'?'Quando arrivano nuove misure per una storia salvata, la ritrovi qui.':'Nessun risultato. Prova un altro filtro.')+'</p>';
  }
  function render(){
    build();
    if(target&&deepLink){node.innerHTML='<p id="ef-alert">Cerco l’articolo nell’ultima edizione…</p><a href="#redazione">← Prima pagina</a>';return;}
    if(!known())session.selected=filtered()[0]?.id;
    story=known();
    const old=Object.entries(e.archive).sort((a,b)=>b[1].at.localeCompare(a[1].at));
    node.innerHTML='<header class="ef-header"><div><div class="ef-label">EASY FINANCE &nbsp; / &nbsp; CONTENUTI</div><h1>Studio contenuti<span>.</span></h1>'+
      '<p>Notizie, letture IA e riscontri del desk FX.</p></div><div class="ef-side"><div>'+timeBox()+' '+btn('refresh','Aggiorna')+'</div>'+
      '<div>'+nowLink()+' '+health(feed)+'</div></div></header>'+
      '<div id="ef-lag">'+lagNote(feed)+'</div><p id="ef-alert" role="status"></p>'+
      '<div class="ef-columns"><aside><div class="ef-top">'+tabs('section',['Notizie','Articoli','Rubriche','Da riprendere'],session.section)+
      editorialStatus(stories,session.section,session.onlyAI,feed)+
      '<input id="ef-search" type="search" placeholder="Cerca una storia o una valuta" aria-label="Cerca" value="'+esc(session.search)+'">'+
      '<div class="ef-guide">'+(stories.some(s=>s.g?.caseStudy)?btn('guide','Caso guida · USA e Cuba ↗'):'')+
      '<span>'+stories.filter(changed).length+' da riprendere</span></div></div><div id="ef-queue"></div>'+
      '<details class="ef-history"><summary>Archivio locale ('+old.length+')</summary>'+old.map(([id,item])=>'<details><summary>'+esc(item.title)+'</summary>'+
        '<div class="ef-arch">'+esc(item.text)+'</div>'+btn('delete-'+esc(id),'Rimuovi dalla cronologia')+'</details>').join('')+'</details></aside>'+
      '<article id="ef-main"></article></div>';
    renderList();renderStory();
  }
  function renderStory(){
    const s=story;
    if(!s){q('#ef-main').innerHTML='<p class="ef-empty">Nessuna storia disponibile per questa selezione.</p>';return;}
    const related=s.g?.overlaps?.length?'<p class="ef-warn">Nella finestra di ±30 min · '+esc(s.g.overlaps.join(' • '))+'</p>':'';
    const saved=variant(s);
    const prior=saved?.forVersion&&saved.forVersion!==s.version&&Object.keys(saved.edits||{}).length?
      '<details class="ef-previous"><summary>Testi modificati nella versione precedente</summary>'+
      Object.entries(saved.edits).map(([k,v])=>'<b>'+esc(k)+'</b><div class="ef-arch">'+esc(v)+'</div>').join('')+'</details>':'';
    const old=changed(s)?'<details class="ef-previous"><summary>Ci sono nuovi dati. Confronta con la copia salvata</summary><div class="ef-arch">'+esc(e.archive[s.id].text)+'</div></details>':'';
    q('#ef-main').innerHTML='<section class="ef-sheet"><div class="ef-meta">'+hl(s.topic)+(s.g?.area?hl(s.g.area):'')+'<span>'+esc(s.stamp)+'</span>'+
      '<span class="ef-status">'+esc(s.status)+'</span></div><h2>'+esc(s.title)+'</h2>'+
      '<p class="ef-intro">'+esc(s.base)+'</p>'+links(s)+related+changes(s)+
      editorialPanel(s)+old+prior+'</section>'+
      '<section class="ef-studio"><div class="ef-row"><h3>Prepara l’uscita</h3>'+btn('zip','Scarica tutto · ZIP','primary')+'</div>'+
      '<small>'+(s.ai?'Bozza assistita da IA. Rileggi prima di condividere.':'Bozza da verificare.')+' Nessun invio automatico. Note e modifiche rimangono in questo browser.</small>'+
      '<div class="ef-voice"><label for="ef-note">La tua lettura</label><textarea rows="2" maxlength="510" id="ef-note" placeholder="Una frase personale da aggiungere a tutti i formati…">'+esc(e.notes[s.id]?.personal||'')+'</textarea></div>'+
      tabs('channel',channels,session.channel)+'<div id="ef-composer"></div>'+
      '<div class="ef-row ef-actions">'+btn('review',reviewed(s)?'Annulla revisione':'Segna come rivista')+btn('save','Salva per la verifica')+'<small id="ef-saved" role="status"></small></div></section>';
    compose();
  }
  const getAll=()=>{
    const s=story,n=e.notes[s.id]||{};
    const v=variant(s);
    const custom=v?.forVersion===s.version?v.edits||{}:{};
    return {texts:{...drafts(s,n.personal),...custom},visuals:cards(s,n.personal)};
  };
  function compose(){
    const s=story,ch=session.channel,{texts}=getAll(),aux=ch==='TikTok'?'Voce':ch==='Telegram'&&s.follow?'Verifica':null;
    const field=(k,rows)=>'<textarea rows="'+rows+'" aria-label="Modifica testo '+k+'" data-text="'+k+'">'+esc(texts[k])+'</textarea>';
    const help=ch==='Storie'?'Aggiungi il sondaggio e il link nell’app.':ch==='Newsletter'?'Lettera PDF, pronta per la revisione.':'Il testo è modificabile. Le grafiche usano i dati della scheda e la tua lettura.';
    q('#ef-composer').innerHTML='<div class="ef-compose"><div class="ef-poster"><div id="ef-preview"></div>'+
      '<div class="ef-row">'+btn('prev','←')+'<small id="ef-pageno"></small>'+btn('next','→')+'</div>'+
      btn('download',ch==='Newsletter'?'Scarica PDF':'Scarica PNG')+'</div><div class="ef-copy"><div class="ef-row"><b>'+esc(ch==='Newsletter'?'Lettera':ch==='Telegram'?'Post':'Didascalia')+'</b>'+
      btn('copy','Copia testo')+'</div>'+field(ch,11)+'<div class="ef-row"><small id="ef-count"></small>'+btn('reset','Ripristina bozza')+'</div><small>'+help+'</small>'+
      (aux?'<details><summary>'+(aux==='Voce'?'Traccia per il vocale':'Aggiornamento per il post originale')+'</summary>'+field(aux,6)+btn('extra','Copia '+aux.toLowerCase())+'</details>':'')+
      '</div></div>';
    index=0;preview();
  }
  function preview(){
    const {texts,visuals}=getAll(),ch=session.channel,slides=visuals[ch];
    currentPages=ch==='Newsletter'?letter(story,texts.Newsletter):[];
    const n=currentPages.length||slides.length;
    index=(index+n)%n;
    const canvas=currentPages[index]||draw(story,ch,slides[index],index,n);
    canvas.setAttribute('aria-label',ch+' · '+story.title+' · '+(index+1)+' di '+n);
    q('#ef-preview').replaceChildren(canvas);
    q('#ef-pageno').textContent=(index+1)+' / '+n;
    q('[data-act=prev]').disabled=q('[data-act=next]').disabled=n<2;
    q('#ef-count').textContent=texts[ch].length+' caratteri';
  }
  function info(msg){const out=q('#ef-saved')||q('#ef-alert');if(out)out.textContent=msg;}
  const result=m=>{if(q('#ef-alert'))q('#ef-alert').textContent=m;};
  async function refresh(manual=false){
    if(!active||requesting||!node.isConnected)return;
    if(q('#ef-lag'))q('#ef-lag').innerHTML=lagNote(feed);
    requesting=true;
    try{
      const data=newFeed||await read(feedURL,manual);
      if(!active||!node.isConnected)return;
      if(data&&(!feed||Date.parse(data.generated_at)>Date.parse(feed.generated_at))){
        if(!manual&&((node.contains(document.activeElement)&&document.activeElement.matches('textarea,input'))||
          (story&&Object.keys(variant(story)?.edits||{}).length))){
          newFeed=data;result('Nuova edizione disponibile. Premi Aggiorna per visualizzarla.');return;
        }
        newFeed=null;feed=data;render();result('Notizie aggiornate. Le tue copie salvate rimangono nell’archivio locale.');
      }else if(!data)result('Flusso rapido non raggiungibile. '+(feed?'Mostro l’edizione del '+rome(feed.generated_at)+'.':'Le rubriche del desk restano disponibili.'));
      else if(manual)result('Stai leggendo l’ultima edizione disponibile.');
    }finally{
      if(active&&target&&deepLink&&await lookup(target)&&active)render();
      if(active&&target&&deepLink)result('Articolo non trovato nell’edizione disponibile. Riapri la prima pagina per scegliere un altro articolo.');
      requesting=false;
    }
  }
  node.oninput=ev=>{
    const t=ev.target;
    if(t.id==='ef-search'){session.search=t.value;renderList();return;}
    if(!story)return;
    const id=story.id,n=e.notes[id]??={};
    if(t.id==='ef-note'){
      n.personal=t.value;
      const txt=getAll().texts;
      node.querySelectorAll('[data-text]').forEach(x=>{x.value=txt[x.dataset.text];});
    }else if(t.dataset.text){
      const v=story.ai?(n.ai??={}):n;
      if(v.forVersion!==story.version){v.edits={};v.forVersion=story.version;}
      v.edits[t.dataset.text]=t.value;
    }else return;
    delete e.review[id];q('[data-act=review]').textContent='Segna come rivista';write();preview();renderList();
  };
  node.onclick=async ev=>{
    const b=ev.target.closest('button');
    if(!b||!node.contains(b))return;
    const {section,id,act,channel,mode}=b.dataset;
    if(act==='filter'){
      session.onlyAI=!session.onlyAI;session.search='';
      if(!story?.availableAI)session.selected='';
      render();return;
    }
    if(mode&&story?.availableAI){
      const n=e.notes[story.id]??={};
      n.basic=mode==='Solo dati';
      write();build();story=known();renderList();renderStory();return;
    }
    if(section){session.onlyAI=false;session.section=section;session.search='';session.selected='';render();return;}
    if(id||act==='guide'){
      session.selected=id||stories.find(s=>s.g?.caseStudy)?.id;
      if(act==='guide'){session.onlyAI=false;session.section='Notizie';session.search='';render();}
      else{story=known();renderList();renderStory();}
      if(matchMedia('(max-width: 860px)').matches)q('#ef-main').scrollIntoView({block:'start'});
      return;
    }
    if(act==='refresh'){await refresh(true);return;}
    if(act?.startsWith('delete-')){
      if(confirm('Rimuovere la copia da questo dispositivo?')){delete e.archive[act.slice(7)];write();render();}return;
    }
    if(!story)return;
    if(channel){session.channel=channel;node.querySelectorAll('[data-channel]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));compose();return;}
    const s=story,ch=session.channel,{texts,visuals}=getAll();
    const name='Easy-Finance-'+s.date.slice(0,10)+'-'+s.id.replace(/[^\w-]/g,'').slice(0,32);
    if(act==='next'||act==='prev'){index+=act==='next'?1:-1;preview();return;}
    if(act==='reset'){
      const edits=variant(s)?.edits;
      if(edits&&Object.hasOwn(edits,ch)&&!confirm('Ripristinare la bozza generata per questo canale?'))return;
      if(edits)delete edits[ch];delete e.review[s.id];write();renderList();renderStory();return;
    }
    if(act==='review'){if(reviewed(s))delete e.review[s.id];else e.review[s.id]=s.version;write();renderList();b.textContent=reviewed(s)?'Annulla revisione':'Segna come rivista';return;}
    if(act==='save'){
      if(e.archive[s.id]&&!confirm('Sostituire la copia locale salvata per questa storia?'))return;
      e.archive[s.id]={at:new Date().toISOString(),title:s.title,text:texts.Telegram,version:dataVersion(s)};
      write();render();info(whenSaved);return;
    }
    b.disabled=true;
    try{
      if(act==='copy'||act==='extra'){
        const t=q('[data-text="'+(act==='copy'?ch:ch==='Telegram'?'Verifica':'Voce')+'"]');
        try{await navigator.clipboard.writeText(t.value);info('Testo copiato.');}
        catch{t.select();info('Testo selezionato. Usa Copia sul dispositivo.');}
      }
      if(act==='download'){
        if(ch==='Newsletter')save(await makePDF(currentPages,s.refs),name+'.pdf');
        else await savePng(q('#ef-preview canvas'),name+'-'+ch+'-'+(index+1));
        info('File pronto.');
      }
      if(act==='zip'){
        info('Preparazione di testi, immagini e lettera…');
        save(await editionZip(s,texts,visuals),name+'.zip');info('Pacchetto pronto.');
      }
    }catch{info('Esportazione non riuscita. Riprova scaricando il singolo formato.');}
    finally{b.disabled=false;}
  };
  render();
  refresh();
  const timer=setInterval(()=>{if(!document.hidden)refresh();},300000);
  stop=()=>{active=false;clearInterval(timer);node.oninput=null;node.onclick=null;};
}
