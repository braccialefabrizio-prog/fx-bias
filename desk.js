// Solo presentazione. La griglia decide la selezione, l'asta fornisce i livelli e il trigger.
import { esc, fmtPair, dIt, rome } from './format.js';

const number = (v, d = 1) => Number.isFinite(v)
  ? v.toLocaleString('it-IT', { minimumFractionDigits:d, maximumFractionDigits:d, useGrouping:false }) : '–';
const signed = (v, d) => (v > 0 ? '+' : '') + number(v, d);
const clock = iso => iso ? new Date(iso).toLocaleTimeString('it-IT', { timeZone:'Europe/Rome', hour:'2-digit', minute:'2-digit' }) : '';
const shortDate = day => day ? new Date(day + 'T12:00:00Z').toLocaleDateString('it-IT', {day:'numeric', month:'short', year:'numeric', timeZone:'Europe/Rome'}) : '–';
const direction = d => d ? `<span class="direction ${d>0?'up':'dn'}">${d>0?'↗ Long':'↘ Short'}</span>` : '–';
const status = r => r.h?.[5]?.status ?? r.horizons?.[5]?.status;
const labels = {active:'Selezionata', watch:'In osservazione', dislocation:'Dislocazione', avoid:'Esclusa', missing:'Dati insufficienti'};
const amtLabels = {with:'Concorde', against:'Contrario', flat:'Tassi neutrali', missing:'Tassi n.d.'};
const groups = {active:'Selezionate', watch:'In osservazione', dislocation:'Dislocazioni'};
const amtGroups = {with:'Concordi con i tassi', against:'Contrari ai tassi', flat:'Tassi neutrali', missing:'Tassi insufficienti'};

export function watchState(r,h=5) {
  const s = r.h?.[h]?.status ?? r.horizons?.[h]?.status;
  return !s || s==='dati_insufficienti' ? 'missing' : (r.watch?.[h]?.group || 'avoid');
}

// Il confronto della pagina AMT usa il bias grezzo dei tassi come in Ricerca.
// Il desk, invece, confronta il trigger con il verso della strategia selezionata.
export function matchRates(r) {
  const trigger = r.auction?.read?.dir;
  if (!trigger) return null;
  const s=status(r);
  if (s==='neutrale') return 'flat';
  if (s!=='rialzista' && s!=='ribassista') return 'missing';
  return trigger === (s==='rialzista' ? 1 : -1) ? 'with' : 'against';
}

export function deskGroups(rows, amt=false) {
  const entries = Object.entries(amt ? amtGroups : groups);
  const groupOf = amt ? matchRates : r=>watchState(r);
  return entries.map(([key,title])=>{
    const items = rows.filter(r=>groupOf(r)===key).sort((a,b)=>{
      const merit = r=>key==='active' ? r.quality?.[5]?.points ?? 0 : 0;
      return merit(b)-merit(a) || a.pair.localeCompare(b.pair);
    });
    return {key, title:!amt && key==='active' && items.length===1 ? 'Selezionata' : title, items};
  }).filter(g=>g.items.length);
}

const countText = (n,one,many)=>`${n} ${n===1?one:many}`;
const numPairs = n=>countText(n,'coppia','coppie');
const profiles = rows=>rows.filter(r=>r.auction?.profile).length;

export function editionStamp(L) {
  const mode=L.briefing?.mode;
  const label=L.intraday ? 'Anteprima intraday' : ({
    'Anteprima':'Anteprima', 'Riesame dello stesso fixing':'Riesame',
    'Dati arretrati':'Dati arretrati', 'Edizione confermata':'Confermata'
  })[mode] || 'Dati al fixing';
  const time=mode==='Edizione confermata' && !L.intraday && L.signal_instant ? ' · '+clock(L.signal_instant) : '';
  return `<b>${shortDate(L.as_of)}</b><span>${label}${time}</span>`;
}

function heading(L, amt) {
  const active=L.rows.filter(r=>watchState(r)==='active');
  const aligned=active.filter(r=>r.watch?.[5]?.dir && r.watch[5].dir===r.auction?.read?.dir).length;
  const triggers=L.rows.filter(matchRates);
  const summary=amt
    ? `${triggers.length} trigger · ${triggers.filter(r=>matchRates(r)==='with').length} concordi con i tassi`
    : `${countText(active.length,'idea selezionata','idee selezionate')} · ${aligned} con conferma AMT concorde`;
  return `<div class="desk-heading">
    <div><h1>${amt?'Trigger AMT':'Desk valutario'}</h1><p>${summary}</p></div>
    <div class="links">${amt?'<a class="btn" href="#classifica">Torna al desk</a>':'<a class="btn" href="#idee">Registro idee</a><a class="btn pri" href="#briefing">Briefing <span aria-hidden="true">↗</span></a>'}</div>
  </div>`;
}

function commonTheme(rows) {
  const counts=new Map();
  for (const r of rows) {
    const d=r.watch?.[5]?.dir;
    if (!d) continue;
    const a=d>0?r.base:r.quote, b=d>0?r.quote:r.base;
    for (const k of ['long '+a,'short '+b]) counts.set(k,(counts.get(k)||0)+1);
  }
  const [key,n]=[...counts].sort((a,b)=>b[1]-a[1])[0] || [];
  return n>1 ? `<span>Tema ricorrente</span><strong>${n} su ${rows.length} ${esc(key)}</strong>` : '';
}

function compactState(auction) {
  const t=auction?.read;
  if (!t) return 'AMT n.d.';
  if (t.dir) return t.dir>0?'Da VAL ↗':'Da VAH ↘';
  return ({'Nel valore, nessun trigger':'Nel valore','Sotto la VAL':'Sotto VAL','Sopra la VAH':'Sopra VAH','Accettazione sopra la VAH':'Accettato sopra','Accettazione sotto la VAL':'Accettato sotto',
    'Attesa conferma del rientro':'In attesa','Barre recenti insufficienti':'Barre n.d.'})[t.state] || (auction.manual?'Manuale':'AMT n.d.');
}

export function desk(L, amt=false, selected='') {
  const gs=deskGroups(L.rows,amt), rows=gs.flatMap(g=>g.items);
  const current=rows.find(r=>r.pair===selected) || rows[0];
  const total=L.rows.length, available=total-L.rows.filter(r=>watchState(r)==='missing').length;
  const note=amt ? 'Confronto con il bias tassi a 5 sedute. Un trigger tecnico può comparire anche su una coppia esclusa.'
    : L.intraday ? 'Anteprima intraday. La selezione definitiva segue il controllo serale.' : '';
  const footer=`<div class="desk-foot">
      <a href="#fonti">Tassi utilizzabili ${available}/${total} <span>·</span> Profili AMT ${profiles(L.rows)}/${total} →</a>
      <span>Elaborazione del ${rome(L.generated_at)} · Roma</span>
    </div>`;
  const start=heading(L,amt)+(note?`<p class="desk-note">${note}</p>`:'');
  if (!current) return start+`<div class="empty desk-empty"><h2>${amt?'Nessun trigger AMT disponibile':'Nessuna idea in selezione o in osservazione'}</h2>
    <p>${amt?'L’ultima lettura tecnica è disponibile per ciascuna coppia nella watchlist.':'Consulta le motivazioni e lo stato delle fonti per le singole coppie.'}</p>
    <a class="btn" href="#watchlist">Apri watchlist</a></div>`+footer;
  const getDir=r=>amt?r.auction.read.dir:r.watch[5].dir;
  const row=r=>`<button type="button" class="desk-row" data-pair="${r.pair}" aria-pressed="${r===current}" aria-controls="desk-detail">
    <b>${fmtPair(r.pair)}</b>${direction(getDir(r))}
    <span class="location">${amt?amtLabels[matchRates(r)]:compactState(r.auction)}</span><span class="chev" aria-hidden="true">›</span></button>`;
  const theme=amt?`<span>Rientri dalla VAL / VAH</span><strong>${rows.filter(r=>getDir(r)>0).length} / ${rows.filter(r=>getDir(r)<0).length}</strong>`:commonTheme(rows);
  return start+`<div class="desk-split" data-desk="${amt?'amt':'desk'}">
    <section class="pair-picker surface" aria-label="Elenco delle coppie">
      <div class="pair-list">${gs.map(g=>`<div class="pair-group"><h2>${g.title}<small>${numPairs(g.items.length)}</small></h2>${g.items.map(row).join('')}</div>`).join('')}</div>
      ${theme?`<div class="pair-theme">${theme}</div>`:''}
      <a class="full-list" href="#watchlist">Watchlist completa · ${total} coppie <span aria-hidden="true">→</span></a>
    </section>
    <label class="pair-switch">${amt?'Trigger M15':'Idee a 5 sedute'}
      <select id="desk-select" aria-controls="desk-detail">${gs.map(g=>`<optgroup label="${g.title}">${g.items.map(r=>`<option value="${r.pair}" ${r===current?'selected':''}>${fmtPair(r.pair)} ${getDir(r)>0?'↗ Long':'↘ Short'}</option>`).join('')}</optgroup>`).join('')}</select>
    </label>
    <article id="desk-detail" class="surface desk-detail" aria-live="polite">${deskDetail(current,amt)}</article>
    ${theme?`<div class="pair-theme mobile-theme">${theme}</div>`:''}
  </div>`+footer;
}

export function levelGeometry(auction,quote) {
  const p=auction?.profile, price=auction?.read?.price;
  if (!p || ![p.val,p.poc,p.vah].every(Number.isFinite) || !(p.val>0 && p.val<=p.poc && p.poc<=p.vah && p.val<p.vah)) return null;
  const hasPrice=Number.isFinite(price)&&price>0;
  const min=hasPrice?Math.min(p.val,price):p.val, max=hasPrice?Math.max(p.vah,price):p.vah;
  const at=v=>8+84*(v-min)/(max-min);
  const ref=!hasPrice?null:price<=p.val?'VAL':price>=p.vah?'VAH':'POC';
  const diff=hasPrice?(price-p[ref.toLowerCase()])*(quote==='JPY'?100:10000):null;
  return {marks:[p.val,p.poc,p.vah].map(at), price:hasPrice?at(price):null, ref, diff};
}

export function profileView(auction,quote) {
  const g=levelGeometry(auction,quote);
  if (!g) return '<div class="profile profile-empty"><b>Profilo AMT non disponibile</b><span>Livelli assenti o incompleti. Nessuna conferma tecnica.</span></div>';
  const p=auction.profile, read=auction.read||{}, d=quote==='JPY'?3:5;
  const [lo,mid,hi]=g.marks;
  const side=g.diff<0?'sotto':'sopra', prep=g.ref==='POC'?'il':'la';
  const dist=g.price==null?'Nessun prezzo M15':Math.abs(g.diff)<0.05?'Sul livello '+g.ref:`${number(Math.abs(g.diff))} pip ${side} ${prep} ${g.ref}`;
  const session=/^\d{4}-\d\d-\d\d$/.test(p.session)?dIt(p.session):esc(p.session || 'n.d.');
  const span=p.sessions>1&&p.from?`Equilibrio dal ${dIt(p.from)} al ${session} (${p.sessions} sedute NY)`:p.balance===false?`Nessun equilibrio · seduta ${session}`:`Profilo ${session}`;
  const source=auction.manual ? 'Manuale · '+esc(p.source || 'CSV') : 'Dukascopy · volume bid stimato';
  return `<div class="profile">
    <div class="profile-top"><b>Area di valore</b><span>${read.bar_end?'Ultima M15 · '+rome(read.bar_end):'Livelli del profilo'}</span></div>
    <div class="prices">${['VAL','POC','VAH'].map(k=>`<div><span>${k}</span><b>${number(p[k.toLowerCase()],d)}</b></div>`).join('')}</div>
    <div class="ruler" aria-hidden="true">
      <svg viewBox="0 0 100 20" preserveAspectRatio="none">${g.marks.map((x,i)=>`<path d="M${[8,50,92][i]} 0v5L${x} 16v4" vector-effect="non-scaling-stroke"/>`).join('')}</svg>
      <div class="track"><div class="zone" style="left:${lo}%;width:${hi-lo}%"></div>${[lo,mid,hi].map(x=>`<i style="left:${x}%"></i>`).join('')}
      ${g.price==null?'':`<span class="mark" style="left:${g.price}%"></span>`}</div>
    </div>
    <div class="quote-line">${g.price!=null?`<b>${number(read.price,d)}</b>`:''}<span>${dist}</span></div>
    <div class="profile-source">${span} · ${source}</div>
  </div>`;
}

function explanation(r,amt) {
  const t=r.auction?.read, w=r.watch?.[5]||{}, sel=w.group==='active', trigger=t?.dir, up=w.dir>0;
  const block=(title,text)=>`<div class="next-check"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
  if (amt) {
    const why={
      with:['Trigger concorde con i tassi','Il rientro segue il bias tassi a 5 sedute. Verifica anche lo stato della strategia.'],
      against:['Trigger contrario ai tassi','Il rientro tecnico va in direzione opposta al bias tassi a 5 sedute.'],
      flat:['Tassi neutrali','Il differenziale dei tassi non indica una direzione a 5 sedute.'],
      missing:['Tassi insufficienti','Mancano i dati per verificare la concordanza con i tassi a 5 sedute.']
    }[matchRates(r)];
    return block(...why);
  }
  if (!sel) return block(w.group==='dislocation'?'Dislocazione in osservazione':'Perché resta in osservazione',w.reason || 'La strategia non ha superato i filtri di selezione.');
  if (!t || !r.auction?.profile) return block('Conferma AMT assente','Il profilo non è disponibile. Verifica la coppia sul grafico.');
  if (trigger) return block(trigger===w.dir?'Trigger concorde con la strategia':'Trigger contrario alla strategia',
    [t.state,t.trigger,t.at && rome(t.at),'Verifica sul grafico prima di decidere.'].filter(Boolean).join(' · '));
  if (!Number.isFinite(t.price)) return block('Verifica tecnica in attesa',t.state || 'Ultima barra non disponibile.');
  return block(t.state==='Attesa conferma del rientro'?'Rientro da confermare':'In attesa del rientro dalla '+(up?'VAL':'VAH'),
    'Servono due chiusure M15 nel valore e un engulfing o una rottura delle quattro barre precedenti prima di raggiungere il POC.');
}

function deskDetail(r,amt) {
  const w=r.watch?.[5]||{}, q=r.quality?.[5], t=r.auction?.read, h=r.h?.[5]||{}, b=r.briefings?.[5];
  const title=amt?'Trigger tecnico · M15':labels[watchState(r)]+' · 5 sedute';
  const note=amt?amtLabels[matchRates(r)]:(q?.dir?'Convinzione '+q.level:'Fuori selezione');
  const source=r.method==='proxy2y'?'Differenziale a 2 anni (proxy)':'Differenziale a 1 anno';
  const sub=amt?[t.state,t.trigger,clock(t.at)].filter(Boolean).map(esc).join(' · '):
    `${w.method && !/^Tassi/.test(w.method)?esc(w.method)+' · ':''}${source} <b>${signed(h.delta)} pb</b> in 5 sedute`;
  const state=amt?`<div class="desk-fact"><span>Selezione a 5 sedute</span><strong>${labels[watchState(r)]}</strong></div>`:
    `<div class="desk-fact"><span>${esc(w.method || r.method_label || 'Tassi')}</span>
      <strong>${h.z!=null?'z '+signed(h.z,2):''}${q?.score!=null?' · Score '+q.score:''}${r.macro_regime?.name?' · '+esc(r.macro_regime.name):''}</strong></div>`;
  const event=r.next_event;
  return `<div class="desk-id">
    <div class="kicker"><b>${title}</b><span>${esc(note)}</span></div>
    <div class="desk-pair"><h2>${fmtPair(r.pair)}</h2>${direction(amt?t.dir:w.dir)}</div>
    <p>${sub}</p>
  </div>
  ${profileView(r.auction,r.quote)}
  ${explanation(r,amt)}
  ${!amt && q?.warnings?.length?q.warnings.map(x=>`<div class="warn">${esc(x.t)}</div>`).join(''):''}
  <div class="desk-bottom">${state}
  ${event?`<div class="desk-fact"><span>${esc(event.ccy)} · ${esc(event.title)}</span><strong>${rome(event.time_utc)}</strong></div>`:''}
  <div class="desk-actions"><a class="detail-link" href="#${r.pair}">Scheda completa <span aria-hidden="true">→</span></a>
  ${b?.active?`<a href="#${r.pair}/5">Briefing della coppia</a>`:''}</div></div>`;
}

export function bindDesk(L,memory) {
  const root=document.querySelector('[data-desk]');
  if (!root) return;
  const kind=root.dataset.desk, menu=root.querySelector('select');
  const buttons=[...root.querySelectorAll('button[data-pair]')];
  function choose(pair) {
    const r=L.rows.find(x=>x.pair===pair);
    if (!r) return;
    memory[kind]=pair;
    menu.value=pair;
    for (const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.pair===pair));
    root.querySelector('#desk-detail').innerHTML=deskDetail(r,kind==='amt');
  }
  menu.onchange=()=>choose(menu.value);
  for (const b of buttons) b.onclick=()=>choose(b.dataset.pair);
}

export function coverageView(L) {
  const keys=['active','watch','dislocation','avoid','missing'];
  const groups=Object.fromEntries(keys.map(k=>[k,L.rows.filter(r=>watchState(r)===k)]));
  const blocked=groups.missing, n=L.rows.length-blocked.length;
  const line=(name,rows)=>`<div class="coverage-row"><div>${esc(name)}<div class="small mut">${rows.map(r=>`<a href="#${r.pair}">${fmtPair(r.pair)}</a>`).join(', ')}</div></div><b>${rows.length}</b></div>`;
  const titles={active:'Selezione',watch:'Watchlist',dislocation:'Dislocazioni',avoid:'Escluse dai filtri'};
  const byReason=new Map();
  for (const r of blocked) {
    const raw=r.watch?.[5]?.reason || 'Dati insufficienti';
    const reason=/^manca il tasso/i.test(raw)?'Tasso mancante o in ritardo':raw;
    if (!byReason.has(reason)) byReason.set(reason,[]);
    byReason.get(reason).push(r);
  }
  return `<section class="surface coverage">
    <div class="split-title"><h2>Copertura dei tassi · 5 sedute</h2><a href="#watchlist">Apri watchlist →</a></div>
    <div class="coverage-bar" aria-hidden="true">${Array.from({length:L.rows.length},(_,i)=>`<i class="${i<n?'available':''}"></i>`).join('')}</div>
    <div class="coverage-cols"><div><h3>${n} ${n===1?"valutabile":"valutabili"}</h3>
      ${Object.keys(titles).filter(k=>groups[k].length).map(k=>line(titles[k],groups[k])).join('')}</div>
      <div><h3>${blocked.length} con dati insufficienti</h3>
        ${[...byReason].sort((a,b)=>b[1].length-a[1].length).map(([k,rs])=>line(k,rs)).join('') || '<p class="mut">Copertura completa.</p>'}</div>
    </div>
    <div class="wl-feeds"><b>Ultimo dato 2 anni</b>${Object.entries(L.coverage||{}).map(([k,v])=>`<span class="${v.fresh?'':'delayed'}">${esc(k)} ${dIt(v.date)}${v.fresh?'':' · in ritardo'}</span>`).join('')}</div>
    <div class="small mut">Profili AMT disponibili per ${profiles(L.rows)} coppie su ${L.rows.length}. L’idoneità dei tassi dipende dal metodo della coppia e dallo storico utilizzabile.</div>
  </section>`;
}

export function strategyHistory(L) {
  const active=L.rows.filter(r=>watchState(r)==='active' && r.estimate?.[5]?.status==='ok');
  if (!active.length) return '';
  const interval=(ci,f)=>ci?.length===2 && ci.every(Number.isFinite) ? `<small>${f(ci[0])} – ${f(ci[1])}</small>` : '';
  return `<details class="ctx hist" ${active.length===1?'open':''}><summary>Storico delle strategie selezionate · 5 sedute</summary>
    ${active.map(r=>{
      const e=r.estimate[5], pct=v=>number(v*100,1)+'%', R=v=>signed(v,2)+' R';
      return `<div class="hist-row"><div><a href="#${r.pair}">${fmtPair(r.pair)}</a> · ${esc(r.quality?.[5]?.strategy || e.strategy)}
        <small>${e.n} idee storiche · ${e.groups} gruppi di esposizione</small></div>
        <div>${e.source_p==='modello'?'Stima del modello':'Idee positive'}<b>${Number.isFinite(e.p)?pct(e.p):'–'}</b>${interval(e.p_ci,pct)}</div>
        <div>${e.source_r==='modello'?'R stimato':'Media netta'}<b>${Number.isFinite(e.r)?R(e.r):'–'}</b>${interval(e.r_ci,R)}</div></div>`;
    }).join('')}
    <p class="small mut">Campione storico su più coppie con ingresso al fixing successivo. Gli intervalli esprimono l’incertezza della stima. <a href="#validazione">Apri la validazione</a></p>
  </details>`;
}
