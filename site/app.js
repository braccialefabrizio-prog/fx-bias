import { watchPage, researchPage, detail } from './watch.js?v=desk1';
import { bindDesk, coverageView, desk, editionStamp, watchState } from './desk.js?v=desk1';
// Dashboard statica: legge i JSON prodotti dal job e non calcola nulla di nuovo, così ogni numero resta riconducibile agli input.
import { esc, rome, dIt, fmtPair } from './format.js';
import { briefingPage, pairBriefings, scenarioText } from './briefing.js?v=desk1';
import { SPECS, detectType, validate, templateCsv } from './importspec.js';
import { profilesPage, bindProfiles } from './profiles.js?v=prof1';
import { telegramPage, bindTelegram } from './telegram.js?v=tg3';

const $ = s => document.querySelector(s);
const sg = (v, d = 1, u = '') => v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + u;
const LAB = { rialzista: 'Rialzista', ribassista: 'Ribassista', neutrale: 'Neutrale', dati_insufficienti: 'Dati insufficienti' };
const CLS = { rialzista: 'up', ribassista: 'dn', neutrale: '', dati_insufficienti: 'na' };
const chip = st => `<span class="chip ${CLS[st] || ''}">${LAB[st] || esc(st)}</span>`;
const CCY = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
let cache = {};
async function get(path) {
  const edition = cache;
  if (edition[path]) return edition[path];
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(path + ' ' + r.status);
  return edition[path] = await r.json();
}
const state = { watchH: '5', watchGroup: '', watchCCY: '', sample:'all', ccy: '', h: '5', dir: '', div: false, ctx: false, sMode: '5', sWin: 60, sHi: '' };
try { Object.assign(state, JSON.parse(localStorage.getItem('fxb-filters') || '{}')); } catch {}

const selectedPairs = {desk:'',amt:''};
const more = $('#more');
const theme = $('#theme');
function themeLabel() {
  const title = document.documentElement.dataset.theme === 'dark' ? 'Attiva tema chiaro' : 'Attiva tema scuro';
  theme.title = title;
  theme.setAttribute('aria-label',title);
}
themeLabel();
theme.onclick = () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('fxb-theme',root.dataset.theme); } catch {}
  themeLabel();
};
document.addEventListener('click', e => {
  if (!more.contains(e.target) || e.target.closest('a')) more.open=false;
});
document.addEventListener('keydown', e => {
  if (e.key==='Escape' && more.open) { more.open=false; more.querySelector('summary').focus(); }
});
function mobileLabels(root) {
  for (const table of root.querySelectorAll('table.stack')) {
    const labels = [...table.rows[0].cells].map(th=>th.textContent);
    for (const row of table.tBodies[0].rows) {
      let i=0;
      for (const td of row.cells) { td.dataset.l=td.colSpan===1?labels[i]||'':''; i+=td.colSpan; }
    }
  }
}

let resizeChart, redazione;
let renderVersion = 0;
async function route(keepPosition = false) {
  const version = ++renderVersion;
  const hash = location.hash.slice(1) || 'classifica';
  const pairRoute = /^([A-Z]{6})(?:\/(\d+))?$/.exec(hash);
  const h = pairRoute ? pairRoute[1] : /^redazione(?:\/[\w-]+)?$/.test(hash) ? 'redazione' : ['classifica','amt','profili','telegram','watchlist','ricerca','briefing','idee','fonti','banche','validazione','import'].includes(hash) ? hash : 'classifica';
  const nav = pairRoute ? (pairRoute[2] ? 'briefing' : 'classifica') : h;
  document.querySelectorAll('#nav a:not(.brand)').forEach(a => {
    if (a.getAttribute('href') === '#' + nav) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const current = $('#nav a[aria-current]');
  more.classList.toggle('current',more.contains(current));
  more.open=false;
  const m = $('#main');
  const section=keepPosition && $('#main [data-section][aria-pressed=true]')?.dataset.section;
  const focusID=keepPosition ? document.activeElement?.id : null;
  const openPanels=keepPosition ? [...m.querySelectorAll('details[id][open]')].map(el=>el.id) : [];
  m.setAttribute('aria-busy','true');
  try {
    const L = await get('data/latest.json').catch(error=>{
      if(h!=='redazione') throw error;
      return {as_of:null,model:{version:'Desk in aggiornamento'}};
    });
    let html;
    if (pairRoute) html = await viewPair(h, L, pairRoute[2]);
    else if (h === 'amt') html = `<section class="band">${desk(L,true,selectedPairs.amt)}</section>`;
    else if (h === 'profili') html = profilesPage(await get('data/profiles.json').catch(() => null));
    else if (h === 'redazione') {
      [redazione] = await Promise.all([import('./redazione.js?v=giornale1'),get('data/telegram.json').catch(()=>null),get('data/redazione.json').catch(()=>null),get('data/giornale.json').catch(()=>null)]);
      html='<section class="band ef" id="ef-room" aria-label="Redazione Easy Finance"></section>';
    }
    else if (h === 'telegram') html = telegramPage(await get('data/telegram.json').catch(() => null));
    else if (h === 'watchlist') html = watchPage(L,state.watchH,state.watchGroup,state.watchCCY);
    else if (h === 'ricerca') html = researchPage(await get('data/research.json'),state.watchH,state.sample,L);
    else if (h === 'briefing') html = briefingPage(L);
    else if (h === 'idee') html = await viewIdeas();
    else if (h === 'fonti') html = await viewSources(L);
    else if (h === 'banche') html = await viewBanks();
    else if (h === 'validazione') html = await viewBacktest(L);
    else if (h === 'import') html = viewImport();
    else html = viewRanking(L);
    if (version !== renderVersion) return;
    redazione?.stopRedazione();
    $('#stamp').innerHTML = L.as_of ? editionStamp(L) : 'Desk in aggiornamento';
    $('#version').textContent = ' · ' + L.model.version + ' · Aggiornato ' + rome(L.generated_at);
    document.title = (pairRoute ? fmtPair(h) : current?.textContent || 'Desk') + ' · Bias FX G10 | Easy Finance';
    resizeChart?.disconnect();
    m.dataset.page=pairRoute?'pair':h;
    $('#demo').hidden = !L.demo;
    m.innerHTML = html;
    for (const id of openPanels) { const el=document.getElementById(id); if (el) el.open=true; }
    mobileLabels(m);
    after(h, L);
    if (section) m.querySelector(`[data-section="${section}"]`)?.click();
    if (focusID) document.getElementById(focusID)?.focus({preventScroll:true});
    if (!keepPosition) scrollTo(0, 0);
  } catch (e) {
    if (version === renderVersion) {
      m.innerHTML = `<section class="band"><div class="empty" role="alert"><h1>Dati non disponibili</h1><p>${esc(e.message)}</p><button class="btn" id="retry">Riprova</button> <a class="btn" href="#classifica">Desk</a></div></section>`;
      $('#retry').onclick=()=>route();
    }
  } finally {
    if (version===renderVersion) m.removeAttribute('aria-busy');
  }
}
let checkingEdition = false;
async function refreshEdition() {
  if (location.hash.startsWith('#redazione') && document.activeElement.matches('textarea,input')) return;
  if (document.hidden || checkingEdition || location.hash === '#import') return;
  checkingEdition = true;
  try {
    const old = cache['data/latest.json'];
    if (!old) return;
    const response = await fetch('data/latest.json', { cache: 'no-cache' });
    if (!response.ok) return;
    const latest = await response.json();
    if (latest.generated_at > old.generated_at && location.hash !== '#import') {
      cache = { 'data/latest.json': latest };
      await route(true);
    }
  } catch { /* L'edizione visibile resta leggibile durante un'interruzione. */ }
  finally { checkingEdition = false; }
}
addEventListener('hashchange', () => route());
document.addEventListener('visibilitychange', refreshEdition);
setInterval(refreshEdition, 5 * 60 * 1000);
route();

/* ---------- classifica ---------- */
function viewRanking(L) {
  const H = L.model.horizons, h = H.includes(+state.h) ? state.h : String(H[0]);
  let rows = L.rows.filter(r => (!state.ccy || r.base === state.ccy || r.quote === state.ccy) && (!state.dir || r.h[h].status === state.dir) && (!state.div || r.divergent));
  rows.sort((a, b) => Math.abs(b.h[h].z ?? -1) - Math.abs(a.h[h].z ?? -1));
  const cnt = st => L.rows.filter(r => r.h[h].status === st).length;
  const zb = z => { if (z == null) return '<span class="zbar"></span>'; const w = Math.min(50, Math.abs(z) / 2 * 50); return `<span class="zbar" title="z ${z}"><i class="${z >= 0 ? 'up' : 'dn'}" style="${z >= 0 ? 'left' : 'right'}:50%;width:${w}%"></i></span>`; };
  const ev = e => e ? `<b>${esc(e.ccy)}</b> ${esc(e.title)}<br><span class="mut small">${rome(e.time_utc)}${e.consensus ? ' · cons. ' + esc(e.consensus) : ' · consenso n.d.'}</span>` : '<span class="mut">nessuno in calendario</span>';
  return `<section class="band">
  ${desk(L,false,selectedPairs.desk)}
  <details class="ctx" id="selection"><summary>Dettagli della selezione <span class="mut small">Strategie, storico e livelli al fixing</span></summary>${quadro(L,5)}</details>
  <details class="ctx" id="updates"><summary>Novità dall’ultimo aggiornamento</summary><div id="changes"><p class="small mut">Nessun confronto disponibile.</p></div></details>
  ${L.uor?.strength_path ? `<div class="surface strength" id="sbox"></div>` : ''}
  <details class="ctx" id="ctx"${state.ctx ? ' open' : ''}><summary><b>Contesto · ${L.rows.length} coppie</b> <span class="mut small">Tassi, banche e flussi a 5 e 20 sedute</span></summary>
  <p class="mut small">Ordinate per intensità del repricing dei tassi attesi a ${h} sedute (z = variazione del differenziale divisa per la sua deviazione standard a ${L.model.volWindow} sedute; soglie ±${L.model.thresholds.bullish}). Seguire da sola la lettura dei tassi non ha dato vantaggio nel backtest: lo score indica l’edge storico del segnale tassi su ogni coppia.</p>
  <div class="sum"><div><b class="up">${cnt('rialzista')}</b><span>rialziste a ${h} sedute</span></div><div><b class="dn">${cnt('ribassista')}</b><span>ribassiste</span></div><div><b>${cnt('neutrale')}</b><span>neutrali</span></div><div><b>${cnt('dati_insufficienti')}</b><span>dati insufficienti</span></div></div>
  ${strengthPanel(L, h)}
  <div class="filters">
   <label>Valuta<select id="f-ccy"><option value="">Tutte</option>${CCY.map(c => `<option${state.ccy === c ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
   <label>Orizzonte<select id="f-h">${H.map(x => `<option value="${x}"${String(x) === h ? ' selected' : ''}>${x} sedute</option>`).join('')}</select></label>
   <label>Direzione<select id="f-dir"><option value="">Tutte</option>${Object.entries(LAB).map(([k, v]) => `<option value="${k}"${state.dir === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
   <label style="display:flex;gap:8px;align-items:center;min-height:44px;color:var(--ink)"><input type="checkbox" id="f-div" style="min-height:0;width:20px;height:20px"${state.div ? ' checked' : ''}> solo orizzonti divergenti</label>
   <span class="mut small" style="margin-left:auto">${rows.length} coppie</span>
  </div>
  <div class="scroll"><table class="stack"><thead><tr><th>Coppia</th>${H.map(x => `<th title="Lettura grezza del differenziale tassi, non un segnale operativo">Tassi ${x}</th>`).join('')}<th>Banche tattico</th><th>Banche 1–3m</th><th class="n">Diff. bp</th><th class="n">Δ${h} bp</th><th>z ${h}</th><th class="n" title="Edge storico del segnale tassi su questa coppia nel regime attuale (Netto Number, The Global Macro Edge). 0-25 edge negativo, 26-50 marginale, oltre 50 utilizzabile.">Score ${h}</th><th class="n" title="Variazione del cambio in multipli di rischio (Roney Ratio)">Flussi ${h}</th><th>Driver principale</th><th>Prossimo evento</th><th>Dati tassi al</th></tr></thead><tbody>
  ${rows.map(r => `<tr class="rowlink" data-go="${r.pair}"><td class="pair"><a href="#${r.pair}">${fmtPair(r.pair)}</a>${r.method === 'proxy2y' ? ' <span class="chip px" title="Proxy rendimenti governativi a 2 anni">proxy 2y</span>' : ''}${r.divergent ? '<br><span class="flag">divergenti</span>' : ''}</td>${H.map(x => `<td>${chip(r.h[x].status)}</td>`).join('')}<td>${bchip(r.bank?.tattico)}</td><td>${bchip(r.bank?.m1_3)}</td><td class="n">${sg(r.h[h].D, 0)}</td><td class="n ${r.h[h].delta > 0 ? 'up' : r.h[h].delta < 0 ? 'dn' : ''}">${sg(r.h[h].delta)}</td><td>${zb(r.h[h].z)} <span class="small">${sg(r.h[h].z, 2)}</span></td><td class="n">${scoreCell(r.score?.[h])}</td><td class="n">${r.flows?.[h]?.roney != null ? sg(r.flows[h].roney, 2) : '–'}${r.driver_broken ? ' <span class="flag" title="Correlazione cambio-differenziale rotta nelle ultime 20 sedute">driver?</span>' : ''}</td><td>${esc(r.driver)}${(r.bank_ideas || []).map(x => `<br><span class="small"><b>${esc(x.bank)}</b> ${x.dir > 0 ? '<span class="up">long</span>' : '<span class="dn">short</span>'} · ${x.status === 'nuova' ? 'nuova' : 'confermata'}${x.source === 'modello' ? ' · modello' : ''}</span>`).join('')}${(r.banks || []).map(x => `<br><span class="small"><b>${esc(x.bank)}</b> ${x.dir > 0 ? '<span class="up">long</span>' : '<span class="dn">short</span>'} · ${x.status === 'nuova' ? 'nuova' : 'confermata'} ${esc(x.date.split('-').reverse().join('/'))}</span>`).join('')}</td><td>${ev(r.next_event)}</td><td class="n">${dIt(r.updated)}</td></tr>`).join('') || `<tr><td colspan="11" class="mut">Nessuna coppia con questi filtri.</td></tr>`}
  </tbody></table></div></details></section>`;
}

/* ---------- registro idee ---------- */
async function viewIdeas() {
  let I; try { I = await get('data/ideas.json'); } catch { return '<section class="band"><h1>Idee</h1><p class="mut">Registro non ancora disponibile: si crea con il primo fixing ufficiale della sera.</p></section>'; }
  const P = p => p.slice(0, 3) + '/' + p.slice(3), side = d => d > 0 ? '<b class="up">LONG</b>' : '<b class="dn">SHORT</b>';
  const st = n => `<span class="stars">${'★'.repeat(n || 0)}<span class="off">${'★'.repeat(4 - (n || 0))}</span></span>`;
  const R = v => v == null ? '–' : `<b class="${v > 0 ? 'up' : v < 0 ? 'dn' : ''}">${v > 0 ? '+' : ''}${v.toFixed(2)}R</b>`;
  const card = x => { const c = x.card || {}; return `<article class="idea">
    <header>${side(x.dir)} <a href="#${x.pair}">${P(x.pair)}</a> · ${x.h} sedute · ${st(c.stars)} <span class="mut small">${esc(x.label)} · segnale del ${dIt(x.signal_day)}</span></header>
    <p class="th">${esc(c.thesis || '')}</p>
    ${x.update ? `<p class="upd v-${esc(x.update.verdict)}"><b>Aggiornamento:</b> ${esc(x.update.text)}</p>` : ''}
    ${x.estimate ? estLine(x.estimate) + `<div class="small mut">stima salvata alla nascita dell’idea (${esc(x.estimate.version || '')}${x.estimate.at ? ', ' + rome(x.estimate.at) : ''})</div>` : ''}
    <dl class="kv">
     ${c.priced ? `<dt>Già nel prezzo</dt><dd>${c.priced.map(esc).join('<br>')}</dd>` : ''}
     ${c.catalyst ? `<dt>Catalizzatore</dt><dd>${esc(c.catalyst.ccy)} ${esc(c.catalyst.title)} · ${rome(c.catalyst.time_utc)}</dd>` : ''}
     ${c.positioning ? `<dt>Posizionamento</dt><dd>${esc(c.positioning)}</dd>` : ''}
     ${c.surprise ? `<dt>Sorprese macro</dt><dd>${esc(c.surprise)}</dd>` : ''}
     <dt>Livelli</dt><dd>${x.status === 'in attesa' ? 'ingresso al prossimo fixing' : `ingresso ${x.entry} (${dIt(x.entry_day)}) · invalidazione ${x.stop} · riferimento 2R ${x.target_2r}`}</dd>
     <dt>Stato</dt><dd>${esc(x.status)}${x.status === 'aperta' ? ` · ${x.sessions}/${x.h} sedute · ora ${R(x.last_r)} (peggio ${R(x.mae_r)}, meglio ${R(x.mfe_r)})` : ''}${x.withdrawn_day ? ` · ritirata dalla griglia il ${dIt(x.withdrawn_day)}, resta valutata con le sue regole` : ''}</dd>
    </dl>
    ${(c.warnings || []).map(w => `<div class="warn">⚠ ${esc(w.t)}</div>`).join('')}
    <details class="brief-details"><summary>Testo da copiare</summary><pre class="itxt">${esc(x.text || '')}</pre><button class="copy" data-copy="${esc(x.text || '')}">Copia</button></details>
   </article>`; };
  const S = I.scorecard || {}, row = g => `<tr><td>${esc(g.k)}</td><td class="n">${g.n}</td><td class="n">${g.hit}%</td><td class="n">${R(g.avg_r)}</td><td class="n">${R(g.total_r)}</td><td class="n">${g.stops}</td></tr>`;
  const tbl = (title, gs) => gs?.length ? `<h3>${title}</h3><div class="scroll"><table><thead><tr><th></th><th class="n">Idee</th><th class="n">Positive</th><th class="n">Media</th><th class="n">Totale</th><th class="n">Stop</th></tr></thead><tbody>${gs.map(row).join('')}</tbody></table></div>` : '';
  return `<section class="band">
   <div class="head"><div><h1>Registro idee</h1><p>Simulazioni a partire dal primo fixing successivo alla selezione serale. Risultati netti in R, con costi stimati.</p></div><a class="btn" href="#ricerca">Confronta i metodi →</a></div>
   <details class="wl-method"><summary>Regole del registro</summary><p>Invalidazione a ${I.rules?.stopRange ?? 1.5} range medi. Verifica ai fixing, con possibile superamento della soglia. Uscita a scadenza, invalidazione o inversione prevista dalle regole del modello. Il ritiro dalla griglia resta visibile.</p></details>
   <h2>Aperte (${I.open.length})</h2>
   ${I.open.length ? `<div class="ideas">${I.open.map(card).join('')}</div>` : '<p class="mut">Nessuna idea aperta.</p>'}
   <h2>Pagella</h2>
   ${S.all ? `<p>${S.all.n} idee chiuse · ${S.all.hit}% positive · media ${R(S.all.avg_r)} · totale ${R(S.all.total_r)} · ${S.all.stops} chiuse allo stop.</p>
   ${tbl('Per stelle', S.by_stars)}${tbl('Per strategia', S.by_strategy)}${tbl('Per orizzonte', S.by_h)}${tbl('Per ramo della checklist', S.by_branch)}${tbl('Per avviso presente', S.by_warning)}
   <p class="small mut">Servono almeno 30-50 idee per gruppo prima di trarre conclusioni: con pochi casi le differenze sono soprattutto rumore.</p>` : '<p class="mut">Ancora nessuna idea chiusa.</p>'}
   <h2>Chiuse</h2>
   ${I.closed.length ? `<div class="scroll"><table><thead><tr><th>Coppia</th><th>Verso</th><th>Orizz.</th><th>Strategia</th><th>Stelle</th><th>Ingresso</th><th>Uscita</th><th>Motivo</th><th class="n">Risultato</th></tr></thead><tbody>${I.closed.map(x => `<tr><td><a href="#${x.pair}">${P(x.pair)}</a></td><td>${side(x.dir)}</td><td>${x.h}</td><td>${esc(x.label)}</td><td>${st(x.card?.stars)}</td><td>${dIt(x.entry_day)} · ${x.entry}</td><td>${dIt(x.exit_day)} · ${x.exit}</td><td>${esc(x.exit_why)}</td><td class="n">${R(x.r)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Nessuna.</p>'}
  </section>`;
}

/* ---------- scheda coppia ---------- */
async function viewPair(p, L, focusH) {
  const c = await get(`data/pairs/${p}.json`), H = L.model.horizons;
  const list = (a, empty) => a?.length ? `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="mut">${empty}</p>`;
  const h0 = c.horizons[H[0]];
  const verdict = c.method && h0.status!=='dati_insufficienti' ? H.map((h, k) => `${k ? 'b' : 'B'}ias macro ${LAB[c.horizons[h].status].toLowerCase()} a ${h} sedute`).join(', ') + '.' : 'Dati insufficienti: ' + esc(h0.reason || '') + '.';
  const ev = e => e.none ? `<li><b>${esc(e.ccy)}</b>: nessun evento ad alto o medio impatto in calendario.</li>` : `<li><b>${esc(e.ccy)} · ${esc(e.title)}</b>, ${rome(e.time_utc)}. ${e.consensus ? `Consenso ${esc(e.consensus)}, precedente ${esc(e.previous ?? 'n.d.')}.` : '<span class="st-warn">Consenso non disponibile.</span>'} ${c.briefings ? '' : `Rafforza la tesi: ${esc(e.strengthen)}.`}</li>`;
  const cot = Object.values(c.cot || {});
  return `<section class="band">
  <div class="breadcrumb"><a href="#classifica">← Desk</a><a href="#watchlist">Watchlist</a><a href="#amt">Trigger AMT</a></div>
  <div class="ph"><h1>${fmtPair(p)}</h1>${H.map(h => `<span>Tassi ${h}s ${chip(c.horizons[h].status)}</span>`).join('')}${c.divergent ? '<span class="flag">Orizzonti divergenti: leggi entrambe le motivazioni</span>' : ''}${c.method_label ? `<span class="chip ${c.method === 'proxy2y' ? 'px' : ''}">${esc(c.method_label)}</span>` : ''}</div>
  ${c.quality ? `<p class="small">${H.map(h => { const q = c.quality[h]; return q?.dir ? `<span class="conv ${q.level}">${starsHtml(q)}&nbsp;${h} sedute: ${CONV[q.level]}</span> ` : ''; }).join('')}</p>${H.map(h => (c.quality[h]?.warnings || []).map(w => `<p class="warn">⚠ ${h} sedute · ${esc(w.t)}</p>`).join('')).join('')}` : ''}
  ${detail(c)}
  <div class="pair-tabs" role="group" aria-label="Sezioni della scheda">
    ${[['tesi','Tesi e briefing'],['banks','Banche'],['macro','Macro e COT'],['grid','Strategie e dati']].map(([key,title])=>`<button type="button" data-section="${key}" aria-controls="section-${key}" aria-pressed="${key==='tesi'}">${title}</button>`).join('')}
  </div>
  <div id="section-tesi" data-content="tesi">
  ${pairBriefings(c, L, focusH)}
  <p class="verdict"><span class="small mut">Lettura del motore tassi</span><br>${verdict}</p>
  <div class="g2"><div>
   <div class="blk"><h2>Differenziale ${esc(c.base)} e ${esc(c.quote)}</h2>${list(c.why, 'Dati insufficienti per il differenziale.')}</div>
   <div class="blk"><h2>Cosa è cambiato e cosa è già avvenuto</h2>${list(c.changed, 'Primo report per questa coppia o nessun movimento rilevante.')}</div>
   <div class="blk"><h2>Cambio e differenziale</h2><p class="mut small">Sopra il cambio ${fmtPair(p)} (fixing BCE), sotto il differenziale ${esc(c.base)}−${esc(c.quote)} in punti base. Stesse date.</p><div class="fig" id="fig"><div class="tip" id="tip"></div></div></div>
  </div><div>
   <div class="blk"><h2>Prossimi eventi</h2><ul>${c.events.map(ev).join('')}</ul>${c.weaken ? `<p class="small">Riesame del segnale tassi: ${esc(c.weaken)}.</p>` : ''}</div>
   <div class="blk"><h2>Cosa invalida il driver</h2>${list(c.invalid, 'Nessun bias direzionale: niente da invalidare.')}</div>
   ${c.context?.length ? `<div class="blk"><h2>Contesto</h2>${list(c.context)}</div>` : ''}
   ${scenBlock(c, H)}
    </div></div>
   <div class="g2" style="gap:16px;margin-top:4px"><div class="blk"><h2>Sostegno al bias dei tassi</h2><div class="pros">${list(c.supports, 'Nessun elemento di contesto a favore.')}</div></div><div class="blk"><h2>Dubbi sul bias dei tassi</h2><div class="cons">${list(c.doubts, 'Nessun elemento di contesto contrario.')}</div></div></div>
  </div>
  <div id="section-banks" data-content="banks" hidden>
    <div class="g2"><div>
   ${bankLayerBlock(c)}
   ${bankBlock(c)}
  </div><div>
   ${(c.reer && Object.values(c.reer).some(Boolean)) || (c.bank_agreement && Object.values(c.bank_agreement).some(Boolean)) ? `<div class="blk"><h2>Valutazione e accordo tra banche</h2>${Object.entries(c.reer || {}).map(([k, x]) => x ? `<p><b>${esc(k)}</b>: cambio reale effettivo al <b>${x.pct}° percentile</b> della sua storia dal 2000 (BIS, dato di ${x.month})</p>` : '').join('')}${Object.entries(c.bank_agreement || {}).map(([k, a]) => a ? `<p>${['tattico', 'm1_3', 'm6_12'].map(h => agreementTxt(k, h, a[h])).filter(Boolean).map(esc).join('<br>')}</p>` : '').join('')}<p class="small mut">Solo contesto. Il percentile dice se la valuta è cara (alto) o a buon mercato (basso) rispetto a sé stessa; l’accordo conta l’ultima view di ogni banca, non i report. Il loro peso nel bias si decide dopo averlo misurato.</p></div>` : ''}
   ${c.cb_tone && Object.values(c.cb_tone).some(Boolean) ? `<div class="blk"><h2>Banche centrali: tono</h2>${Object.entries(c.cb_tone).filter(([, t]) => t).map(([k, t]) => `<p><b>${esc(t.cb)}</b> · ${esc(t.doc)} del ${dIt(t.date)} · tono <b class="${t.tone > 0 ? 'up' : t.tone < 0 ? 'dn' : ''}">${sg(t.tone, 0)}</b>${t.change ? ` (<b>${t.change > 0 ? 'più falco' : 'più colomba'}</b> di ${Math.abs(t.change)})` : t.change === 0 ? ' (invariato)' : ''}${t.decision_bp != null ? ` · decisione ${sg(t.decision_bp, 0)} pb` : ''}<br>${esc(t.sintesi)}${t.evidenza ? `<br><span class="small mut">Nel testo: ${esc(t.evidenza)}</span>` : ''} <a class="small" href="${esc(t.source)}" target="_blank" rel="noopener">fonte</a></p>`).join('')}<p class="small mut">Tono da −2 (molto colomba) a +2 (molto falco), letto dal documento ufficiale con una scala fissa. Il cambio rispetto al documento precedente pesa più del livello.</p></div>` : ''}
    </div></div>
  </div>
  <div id="section-macro" data-content="macro" hidden>
    <div class="g2"><div>
   ${c.surprise && Object.values(c.surprise).some(Boolean) ? `<div class="blk"><h2>Sorprese macro (ultimi 90 giorni)</h2>${Object.entries(c.surprise).map(([k, x]) => x ? `<p><b>${esc(k)}</b>: indice <b class="${x.value > 0 ? 'up' : x.value < 0 ? 'dn' : ''}">${sg(x.value, 2)}</b> su ${x.n} dati${x.n_sigma_estimated ? ` · ${x.n_sigma_estimated} con σ ancora stimata` : ''}${x.n_sigma < x.n ? ` · ${x.n - x.n_sigma} solo come sopra/sotto attese` : ''}<br><span class="small mut">${x.items.map(i => `${esc(i.indicator)} ${i.score > 0 ? '+' : ''}${i.score}`).join(' · ')}</span></p>` : `<p><b>${esc(k)}</b>: nessun dato con effettivo e consenso</p>`).join('')}<p class="small mut">Positivo = dati migliori delle attese, in σ e pesati di più se recenti. Finché un indicatore ha poche uscite la σ parte da una stima per tipo di dato e si sostituisce con quella misurata dopo 12 uscite. Solo contesto: entrerà nelle stelle quando il registro avrà misurato se aiuta.</p></div>` : ''}
   ${c.tot && Object.values(c.tot).some(Boolean) ? `<div class="blk"><h2>Materie prime per valuta</h2><p>${Object.entries(c.tot).filter(([, x]) => x).map(([k, x]) => `<b>${esc(k)}</b>: ${sg(x.chg_pct, 1)}% in ${x.lookback} sedute${x.z != null ? ` (${sg(x.z, 1)}σ)` : ''} · ${Object.entries(x.weights).map(([n, w]) => `${({ oil: 'petrolio', metals: 'rame', gold: 'oro' })[n] || n} ${Math.round(w * 100)}%`).join(', ')}`).join('<br>')}</p><p class="small mut">Solo contesto: nel backtest 2016-2026 l’andamento delle materie prime non ha anticipato le valute, quindi non entra nelle stelle.</p></div>` : ''}
   <div class="blk"><h2>Retail</h2>${c.retail ? `<dl class="kv"><dt>Long / short</dt><dd>${c.retail.long_pct}% / ${c.retail.short_pct}%</dd><dt>Fonte</dt><dd>${esc(c.retail.source)}</dd><dt>Orario</dt><dd>${rome(c.retail.time_utc)}${c.retail.time_note ? ` <span class="mut small">(${esc(c.retail.time_note)})</span>` : ''}</dd></dl><p class="mut small">Sbilanciamento letto come informazione sul campione del provider; la lettura contrarian si usa solo se migliora i risultati in <a href="#validazione">Validazione</a>.</p>` : '<p class="mut">Retail non disponibile: il bias dei tassi resta valido.</p>'}</div>
  </div><div>
   ${c.cot_tff && Object.values(c.cot_tff).some(Boolean) ? `<div class="blk"><h2>COT TFF: hedge fund e asset manager</h2><div class="scroll"><table><thead><tr><th></th>${Object.keys(c.cot_tff).map(k => `<th class="n">${esc(k)}</th>`).join('')}</tr></thead><tbody>
    ${[['Hedge fund netti (% OI)', x => x ? sg(x.lev_pct_oi, 1) + '%' : '–'], ['Percentile 3 anni', x => x ? x.lev_percentile : '–'], ['Variazione 4 sett. (pt)', x => x?.lev_chg4w != null ? sg(x.lev_chg4w, 1) : '–'], ['Asset manager netti (% OI)', x => x ? sg(x.am_pct_oi, 1) + '%' : '–'], ['Percentile 3 anni', x => x ? x.am_percentile : '–'], ['Variazione 4 sett. (pt)', x => x?.am_chg4w != null ? sg(x.am_chg4w, 1) : '–']].map(([l, f]) => `<tr><td>${l}</td>${Object.values(c.cot_tff).map(x => `<td class="n">${f(x)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div><p class="small mut">Report del ${dIt(Object.values(c.cot_tff).find(Boolean)?.report_date)}. Gli hedge fund sono il denaro veloce che si affolla; gli asset manager quello lento che sostiene i trend.</p></div>` : ''}
   <div class="blk"><h2>COT non-commercial</h2>${cot.filter(Boolean).length ? `<div class="scroll"><table><thead><tr><th></th>${cot.map(x => `<th class="n">${esc(x?.ccy || '')}</th>`).join('')}</tr></thead><tbody>${[['Long', 'long'], ['Short', 'short'], ['Netto', 'net'], ['Netto % OI', 'net_pct_oi'], ['Δ long', 'd_long'], ['Δ short', 'd_short'], ['Percentile', 'percentile']].map(([l, k]) => `<tr><td>${l}</td>${cot.map(x => `<td class="n">${x?.[k] == null ? '–' : typeof x[k] === 'number' ? x[k].toLocaleString('it-IT') : esc(x[k])}</td>`).join('')}</tr>`).join('')}<tr><td>Report</td>${cot.map(x => `<td class="n">${x ? dIt(x.report_date) : '–'}</td>`).join('')}</tr><tr><td>Pubblicato</td>${cot.map(x => `<td class="n small">${x ? rome(x.available_at) : '–'}</td>`).join('')}</tr></tbody></table></div>${cot.filter(x => x?.proxy).map(x => `<p class="small mut">${esc(x.ccy)}: ${esc(x.proxy)}.</p>`).join('')}` : '<p class="mut">COT non disponibile.</p>'}</div>
    </div></div>
  </div>
  <div id="section-grid" data-content="grid" hidden>
   ${stratBlock(c, H)}
  <div class="g2"><div>
   <div class="blk"><h2>Numeri del segnale</h2><div class="scroll"><table><thead><tr><th>Orizz.</th><th class="n">Diff. bp</th><th class="n">prima</th><th class="n">Δ bp</th><th class="n">dev. std.</th><th class="n">z</th><th class="n">Cambio</th></tr></thead><tbody>${H.map(h => { const x = c.horizons[h]; return `<tr><td>${h}s</td><td class="n">${sg(x.D, 1)}</td><td class="n">${sg(x.D_prev, 1)}</td><td class="n">${sg(x.delta, 1)}</td><td class="n">${x.sd ?? '–'}</td><td class="n">${sg(x.z, 2)}</td><td class="n">${sg(x.fx_move_pct, 2, '%')}</td></tr>`; }).join('')}</tbody></table></div><p class="mut small">Tassi osservati al ${dIt(c.rates_obs_date)} · metodo: ${esc(c.method_label || 'nessuno')}.</p></div>
   <div class="blk"><h2>Regime</h2>${c.regime ? `<div class="scroll"><table><thead><tr><th>Driver</th><th class="n">ρ ${c.regime.window}s</th><th class="n">1ª metà</th><th class="n">2ª metà</th><th>Stabile</th></tr></thead><tbody>${c.regime.drivers.map(d => `<tr><td>${esc(d.label)}</td><td class="n">${d.r ?? '–'}</td><td class="n">${d.r_first ?? '–'}</td><td class="n">${d.r_second ?? '–'}</td><td>${d.stable ? '<span class="st-ok">sì</span>' : 'no'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Non calcolabile.</p>'}</div>
  </div><div>
   ${uorBlock(c, H)}
   ${c.missing?.length ? `<div class="blk"><h2>Informazioni non disponibili</h2>${list(c.missing)}</div>` : ''}
    </div></div>
  </div></section>`;
}
const HL = { tattico: 'Tattico', m1_3: '1–3 mesi', m6_12: '6–12 mesi' };
const bchip = b => !b || b.label === 'dati_insufficienti' ? '<span class="mut small">–</span>' : `<span class="chip ${CLS[b.label]}" title="${esc(b.basis || '')}">${LAB[b.label]} ${sg(b.score, 1)}</span>`;
const vtxt = v => v == null ? '–' : (v > 0 ? '+' : '') + v;
function bankLayerBlock(c) {
  const L = c.bank_layer; if (!L) return '';
  const dd = d => d ? d.split('-').reverse().join('/') : '–';
  const hasBias = Object.values(L.bias).some(b => b.label !== 'dati_insufficienti');
  return `<div class="blk"><h2>Consenso banche</h2>
   ${hasBias ? `<div class="scroll"><table><thead><tr><th>Orizzonte</th><th>Bias banche</th><th>Base del calcolo</th></tr></thead><tbody>${Object.entries(L.bias).map(([h, b]) => `<tr><td>${HL[h]}</td><td>${bchip(b)}</td><td class="small">${esc(b.basis || 'nessuna view recente')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Nessuna view recente delle banche sulle due valute.</p>'}
   ${L.ideas.open.length ? `<h3 style="margin:12px 0 6px;font:600 16px Outfit,sans-serif">Idee aperte</h3><ul>${L.ideas.open.map(i => `<li><b>${esc(i.bank)}</b> ${i.pair_dir > 0 ? '<span class="up">long</span>' : '<span class="dn">short</span>'} ${esc(i.pair.slice(0, 3) + '/' + i.pair.slice(3))}${i.source === 'modello' ? ` <span class="chip">modello${i.model_name ? ' ' + esc(i.model_name) : ''}</span>` : ''} · ${esc(i.status_text)}${i.instrument === 'opzione' ? ' · opzione' : ''} · ${[i.entry != null && 'ingresso ' + i.entry, i.target != null && 'target ' + i.target, i.stop != null && 'stop ' + i.stop, i.expiry && 'scadenza ' + i.expiry].filter(Boolean).map(esc).join(', ') || 'livelli non indicati'} · orizzonte: ${esc(i.horizon || 'non dichiarato')} <span class="small mut">(${esc(i.report || '')} del ${dd(i.report_date)})</span></li>`).join('')}</ul>` : ''}
   ${L.revisions.length ? `<h3 style="margin:12px 0 6px;font:600 16px Outfit,sans-serif">View cambiate</h3><ul>${L.revisions.map(r => `<li>${esc(r.text)}</li>`).join('')}</ul>` : ''}
   ${L.conf.length ? `<div class="pros" style="margin-top:8px"><b>Tassi e COT confermano</b><ul>${L.conf.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
   ${L.contra.length ? `<div class="cons" style="margin-top:8px"><b>Tassi e COT contrastano</b><ul>${L.contra.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
   ${L.ideas.closed.length ? `<p class="small mut" style="margin-top:8px">Idee chiuse in archivio: ${L.ideas.closed.map(i => esc(`${i.bank} ${i.direction} ${i.pair}${i.result ? ' (' + i.result + ')' : ''}`)).join(' · ')}</p>` : ''}
   <p class="small mut" style="margin-top:6px">View estratte dai report caricati su Drive e riformulate; i PDF non vengono pubblicati. Scala da −2 a +2 per valuta; il bias di coppia è la differenza tra le due valute.</p></div>`;
}
async function viewBanks() {
  let B; try { B = await get('data/banks.json'); } catch { return `<section class="band"><p class="empty">View delle banche non ancora disponibili.</p></section>`; }
  const C = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'], Hs = B.horizons || ['tattico', 'm1_3', 'm6_12'];
  let count=0;
  const cell = x => {
    if (!x?.n) return '<td class="mut small">–</td>';
    const cls = x.mean >= 0.75 ? 'up' : x.mean <= -0.75 ? 'dn' : '';
    const id='bank-note-'+count++;
    const names=x.items.map(i=>{
      const label=`${esc(i.bank)} ${vtxt(i.v)}${i.prev!=null && i.prev!==i.v ? ` <span class="st-warn">(era ${vtxt(i.prev)})</span>` : ''}`;
      return i.note ? `<button type="button" class="bank-toggle" data-note="${esc(i.note)}" aria-controls="${id}" aria-expanded="false">${label}</button>` : `<span>${label}</span>`;
    });
    return `<td><span class="chip ${cls}">${sg(x.mean, 1)}</span> <span class="small mut">${x.n} ${x.n === 1 ? 'banca' : 'banche'}</span>
      <div class="bank-opinions">${names.join('')}<p id="${id}" hidden></p></div></td>`;
  };
  return `<section class="band"><div class="head"><div><h1>Consenso delle banche</h1><p>Le valutazioni vanno da −2 (ribassista) a +2 (rialzista) e derivano dall’ultimo report valido per banca e orizzonte. Seleziona un nome sottolineato per leggere la nota. “Era” indica la valutazione precedente.</p></div></div>
  <div class="scroll"><table class="stack"><thead><tr><th>Valuta</th>${Hs.map(h => `<th>${HL[h]}</th>`).join('')}</tr></thead><tbody>${C.map(c => `<tr><td><b>${c}</b></td>${Hs.map(h => cell(B.currencies[c]?.[h])).join('')}</tr>`).join('')}</tbody></table></div>
  <h2 style="font-size:22px;margin:24px 0 8px">Ultimo report per banca</h2>
  <div class="scroll"><table class="stack"><thead><tr><th>Banca</th><th>Report</th><th>Data</th><th>Sintesi</th><th class="n">Report in archivio</th></tr></thead><tbody>${(B.banks || []).map(b => `<tr><td><b>${esc(b.bank)}</b></td><td>${esc(b.title)}</td><td>${dIt(b.last_date)}</td><td class="small">${esc(b.summary)}</td><td class="n">${b.reports}</td></tr>`).join('')}</tbody></table></div>
  <p class="small mut" style="margin-top:12px">Dati aggiornati ogni domenica sera dai report caricati su Drive. Aggiornato il ${rome(B.generated_at)}.${B.export?.file ? ` Esportazione in uso: ${esc(B.export.file)}${B.export.updated_at ? ` (generata il ${rome(B.export.updated_at)})` : ''}.` : ''}</p></section>`;
}
function bankBlock(c) {
  const B = c.banks || []; if (!B.length) return `<div class="blk"><h2>Report istituzionali</h2><p class="mut">Nessun report recente su ${esc(c.base)} o ${esc(c.quote)}.</p></div>`;
  const dd = d => d.split('-').reverse().join('/');
  return `<div class="blk"><h2>Report istituzionali</h2>${B.map(b => { const i = b.idea; return `<div class="bank${b.stale ? ' stale' : ''}">
   <p style="margin:0 0 6px"><b>${esc(b.bank)} · ${esc(b.series)}</b> del <a href="${esc(b.url)}" target="_blank" rel="noopener">${dd(b.date)}</a>${b.stale ? ` <span class="st-warn">datato (${b.age_days} giorni)</span>` : ''}</p>
   ${i ? `<p style="margin:0 0 6px"><span class="chip ${i.pair_dir > 0 ? 'up' : 'dn'}">${esc(i.direction === 'long' ? 'Long' : 'Short')} ${esc(i.pair.slice(0, 3) + '/' + i.pair.slice(3))}</span> ${esc(i.status_text)} · orizzonte: ${esc(i.horizon)} · ${[i.entry && 'ingresso ' + i.entry, i.target && 'target ' + i.target, i.stop && 'stop ' + i.stop].filter(Boolean).map(esc).join(', ') || 'livelli non indicati dalla banca'}</p>` : `<p class="small mut" style="margin:0 0 6px">Nessuna idea di trade sulla coppia: lettura ricavata dalle view sulle due valute.</p>`}
   ${Object.entries(b.views).filter(([, v]) => v).map(([k, v]) => `<p class="small" style="margin:2px 0"><b>${esc(k)}</b> ${v.bias > 0 ? '<span class="up">positiva</span>' : v.bias < 0 ? '<span class="dn">negativa</span>' : 'neutrale'}: ${esc(v.note || '')}</p>`).join('')}
   ${b.theses.length ? `<ul style="margin-top:6px">${b.theses.map(t => `<li>${esc(t.text)} <span class="small mut">(${esc(b.bank)}, ${dd(b.date)}; orizzonte: ${esc(t.horizon)})</span></li>`).join('')}</ul>` : ''}
   ${b.diverge.length ? `<div class="cons" style="margin-top:8px"><b>Dove le letture divergono</b><ul>${b.diverge.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
   ${b.agree.length ? `<div class="pros" style="margin-top:8px"><b>Dove concordano</b><ul>${b.agree.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
   <p class="small mut" style="margin:6px 0 0">Sintesi riformulata dalla pagina pubblica della banca, letta il ${rome(b.retrieved_at)}. Non è un parere della banca riprodotto testualmente.</p></div>`; }).join('')}</div>`;
}
async function renderChanges() {
  const box = $('#changes'); if (!box) return;
  let C; try { C = await get('data/changes.json'); } catch { return; }
  const LABX = s => LAB[s] || s;
  box.innerHTML = `<div class="changes">
   <p class="small mut" style="margin:0 0 8px">Da ${rome(C.from.generated_at)} (dati al ${dIt(C.from.as_of)}) a ${rome(C.to.generated_at)} (dati al ${dIt(C.to.as_of)}).${C.to.run ? ` <a href="${esc(C.to.run.url)}" target="_blank" rel="noopener">Run</a>` : ''}</p>
   <ul>${C.status_changes.length ? C.status_changes.map(x => `<li><a href="#${x.pair}">${fmtPair(x.pair)}</a> ${x.h} sedute: ${LABX(x.from)} → <b>${LABX(x.to)}</b> (z ${sg(x.z_from, 2)} → ${sg(x.z_to, 2)})</li>`).join('') : '<li>Nessun cambio di bias.</li>'}
   ${C.big_moves.slice(0, 6).map(x => `<li><a href="#${x.pair}">${fmtPair(x.pair)}</a> ${x.h} sedute: z ${sg(x.z_from, 2)} → ${sg(x.z_to, 2)}, differenziale ${sg(x.D_from, 0)} → ${sg(x.D_to, 0)} bp</li>`).join('')}
   <li>Nuove osservazioni: ${C.new_obs.reduce((a, x) => a + x.added, 0)} su ${C.new_obs.length} serie${C.new_obs.some(x => x.revised) ? `, ${C.new_obs.reduce((a, x) => a + x.revised, 0)} revisioni` : ''}.</li>
   <li>COT: ${C.cot.from === C.cot.to ? 'nessun report nuovo (ultimo ' + dIt(C.cot.to) + ')' : 'nuovo report del ' + dIt(C.cot.to)}.</li>
   <li>Report istituzionali nuovi: ${C.reports_added.length ? C.reports_added.map(r => esc(r.bank + ' ' + r.series + ' ' + r.date.split('-').reverse().join('/'))).join(', ') : 'nessuno'}.</li>
   <li>Duplicati: ${Object.values(C.integrity || {}).reduce((a, x) => a + x, 0) === 0 ? 'nessuno' : esc(JSON.stringify(C.integrity))}.</li></ul></div>`;
}
function drawChart(c) {
  const box = $('#fig'); if (!box) return;
  const ch = c.chart, n = ch?.dates?.length;
  if (!n) { box.textContent='Storico non disponibile.'; return; }
  const draw = () => {
    if (!box.clientWidth || !box.isConnected) return;
    const W = box.clientWidth, Hh = box.clientHeight, padL = 10, padR = 64, top = 12, gap = 26, bottom = 26;
    const h1 = (Hh - top - gap - bottom) * 0.58, h2 = (Hh - top - gap - bottom) * 0.42, y2top = top + h1 + gap;
    const x = i => padL + i / Math.max(1, n - 1) * (W - padL - padR);
    const rng = a => { const v = a.filter(Number.isFinite); if (!v.length) return [0,1]; const mn = Math.min(...v), mx = Math.max(...v); const p = (mx - mn) * 0.06 || 1; return [mn - p, mx + p]; };
    const [pa, pb] = rng(ch.price), [da, db] = rng(ch.D);
    const yP = v => top + (1 - (v - pa) / (pb - pa)) * h1, yD = v => y2top + (1 - (v - da) / (db - da)) * h2;
    const path = (a, y) => { let d = '', pen = false; a.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; }); return d; };
    const ticks = (a, b, k = 4) => Array.from({ length: k + 1 }, (_, i) => a + (b - a) * i / k);
    const months = []; ch.dates.forEach((d, i) => { if (i && d.slice(5, 7) !== ch.dates[i - 1].slice(5, 7)) months.push(i); });
    const step = Math.ceil(months.length / (W < 520 ? 3 : 7));
    const dec = Math.max(0, 4 - Math.floor(Math.log10(Math.abs(pb) || 1)));
    let s = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Cambio e differenziale">`;
    for (const t of ticks(pa, pb)) s += `<line x1="${padL}" x2="${W - padR}" y1="${yP(t)}" y2="${yP(t)}" stroke="var(--line)"/><text x="${W - padR + 6}" y="${yP(t) + 4}" font-size="12" fill="var(--mut)">${t.toFixed(dec)}</text>`;
    if (!ch.D.some(Number.isFinite)) s+=`<text x="${padL}" y="${y2top+44}" font-size="12" fill="var(--mut)">Differenziale non disponibile</text>`;
    else for (const t of ticks(da, db, 3)) s += `<line x1="${padL}" x2="${W - padR}" y1="${yD(t)}" y2="${yD(t)}" stroke="var(--line)"/><text x="${W - padR + 6}" y="${yD(t) + 4}" font-size="12" fill="var(--mut)">${Math.round(t)} bp</text>`;
    months.filter((_, k) => k % step === 0).forEach(i => { s += `<line x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${Hh - bottom}" stroke="var(--line)" stroke-dasharray="2 4"/><text x="${x(i) + 3}" y="${Hh - 8}" font-size="12" fill="var(--mut)">${new Date(ch.dates[i] + 'T12:00:00Z').toLocaleDateString('it-IT', { month: 'short', year: '2-digit' })}</text>`; });
    s += `<text x="${padL + 2}" y="${top + 12}" font-size="12" fill="var(--mut)">${fmtPair(c.pair)}</text><text x="${padL + 2}" y="${y2top + 12}" font-size="12" fill="var(--mut)">Differenziale ${c.base}−${c.quote}</text>`;
    s += `<path d="${path(ch.price, yP)}" fill="none" stroke="var(--ink)" stroke-width="1.6"/><path d="${path(ch.D, yD)}" fill="none" stroke="var(--or)" stroke-width="1.8"/>`;
    s += `<line id="cx" x1="0" x2="0" y1="${top}" y2="${Hh - bottom}" stroke="var(--mut)" visibility="hidden"/></svg>`;
    box.querySelector('svg')?.remove(); box.insertAdjacentHTML('afterbegin', s);
    const svg = box.querySelector('svg'), tip = $('#tip'), cx = svg.querySelector('#cx');
    const move = e => { const r = svg.getBoundingClientRect(); const px = (e.touches?.[0]?.clientX ?? e.clientX) - r.left; const i = Math.max(0, Math.min(n - 1, Math.round((px - padL) / (W - padL - padR) * (n - 1)))); cx.setAttribute('x1', x(i)); cx.setAttribute('x2', x(i)); cx.setAttribute('visibility', 'visible'); tip.style.display = 'block'; tip.textContent = `${dIt(ch.dates[i])} · ${ch.price[i] ?? '–'} · ${ch.D[i] == null ? '–' : ch.D[i] + ' bp'}`; tip.style.left = Math.min(W - tip.offsetWidth - 6, Math.max(6, x(i) + 10)) + 'px'; tip.style.top = '8px'; };
    svg.addEventListener('mousemove', move); svg.addEventListener('touchmove', move, { passive: true }); svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; cx.setAttribute('visibility', 'hidden'); });
  };
  draw(); resizeChart = new ResizeObserver(draw); resizeChart.observe(box);
}

/* ---------- fonti ---------- */
async function viewSources(L) {
  const H = await get('data/health.json');
  const st = s => ['ok', 'aggiornato', 'mensile', 'manuale', 'non usata (2 anni)'].includes(s) ? `<span class="st-ok">${esc(s)}</span>` : /errore|mancante/.test(s) ? `<span class="st-ko">${esc(s)}</span>` : `<span class="st-warn">${esc(s)}</span>`;
  return `<section class="band"><div class="head"><div><h1>Fonti e dati</h1><p>Copertura delle coppie, stato delle serie e ultimo aggiornamento delle fonti.</p></div><a class="btn" href="#import">Import CSV ↗</a></div>
  ${coverageView(L)}
  <h2 style="font-size:22px;margin:8px 0">Ultimo download · ${rome(H.generated_at)}${H.run ? ` · <a href="${esc(H.run.url)}" target="_blank" rel="noopener">run GitHub #${esc(H.run.id)}</a> (${esc(H.run.event)})` : ''}</h2>
  ${H.integrity ? `<p class="small">Controllo duplicati: osservazioni ${H.integrity.duplicate_obs}, COT ${H.integrity.duplicate_cot}, report ${H.integrity.duplicate_reports}, eventi ${H.integrity.duplicate_events}.</p>` : ''}
  <div class="scroll"><table class="stack"><thead><tr><th>Fonte</th><th>Esito</th><th class="n">Righe</th><th>Ultimo dato</th><th>Nota</th></tr></thead><tbody>${(H.sources || []).map(s => `<tr><td><b>${esc(s.source)}</b></td><td>${st(s.status)}</td><td class="n">${s.rows ?? '–'}</td><td>${esc(s.last ?? '–')}</td><td class="small">${esc(s.message || '')}${s.fallback ? ` <span class="mut">→ alternativa: ${esc(s.fallback)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>
  <h2 style="font-size:22px;margin:24px 0 8px">Serie</h2>
  <div class="scroll"><table class="stack"><thead><tr><th>Serie</th><th>Fonte</th><th>Unità</th><th>Ultima oss.</th><th>Disponibile da</th><th>Aggiornata</th><th>Stato</th><th>Tipo</th></tr></thead><tbody>${(H.series || []).map(s => `<tr><td><b>${esc(s.id)}</b><br><span class="small mut">${esc(s.desc)}</span></td><td class="small">${esc(s.source || '–')}</td><td class="small">${esc(s.unit || '–')}</td><td>${dIt(s.last_obs)}</td><td class="small">${rome(s.available_at)}</td><td class="small">${rome(s.updated)}</td><td>${st(s.status)}${s.lag_sessions ? ` <span class="small mut">(${s.lag_sessions} sed.)</span>` : ''}</td><td class="small">${[s.proxy && 'proxy', s.imported && 'import CSV', s.verifica].filter(Boolean).map(esc).join(' · ') || '–'}</td></tr>`).join('')}</tbody></table></div>
  <h2 style="font-size:22px;margin:24px 0 8px">Report istituzionali</h2>
  ${H.reports?.count ? `<div class="scroll"><table class="stack"><thead><tr><th>Banca</th><th>Report</th><th>Data</th><th class="n">Idee</th><th>Letto</th></tr></thead><tbody>${H.reports.last.map(r => `<tr><td><b>${esc(r.bank)}</b></td><td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.series)}</a></td><td>${dIt(r.date)}</td><td class="n">${r.ideas}</td><td class="small">${rome(r.retrieved_at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Nessun report in archivio.</p>'}
  ${(H.reports?.errors || []).map(e => `<p class="err">${esc(e.file)}: ${esc(e.errors.join('; '))}</p>`).join('')}
  <h2 style="font-size:22px;margin:24px 0 8px">Altri dati</h2>
  <dl class="kv"><dt>Ultimo COT</dt><dd>${dIt(H.records?.cot_last_report)}</dd><dt>Eventi futuri in calendario</dt><dd>${H.records?.events_next ?? 0}</dd><dt>Rilasci macro con effettivo</dt><dd>${H.records?.macro_releases ?? 0}</dd><dt>Ultimo retail</dt><dd>${rome(H.records?.retail_last)}</dd><dt>Livelli AMT</dt><dd>${H.records?.amt_levels ?? 0}</dd></dl>
  <h2 style="font-size:22px;margin:24px 0 8px">Import CSV</h2>
  ${(H.imports || []).length ? `<div class="scroll"><table class="stack"><thead><tr><th>File</th><th>Tipo</th><th>Esito</th><th class="n">Valide</th><th class="n">Scartate</th><th>Quando</th></tr></thead><tbody>${H.imports.map(i => `<tr><td>${esc(i.file)}</td><td>${esc(i.title || i.type || '–')}</td><td>${st(i.status)}${i.message ? `<br><span class="small">${esc(i.message)}</span>` : ''}</td><td class="n">${i.rows_ok ?? '–'}</td><td class="n">${i.rows_error ?? '–'}</td><td class="small">${rome(i.at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">Nessun import finora.</p>'}
  </section>`;
}

/* ---------- validazione ---------- */
async function calibSection() {
  let C; try { C = await get('data/calibration.json'); if (C.unavailable) return '<p>Calibrazione in attesa di dati coerenti con questa versione.</p>'; } catch { return ''; }
  const pct = v => v == null ? '–' : Math.round(v * 100) + '%', rr = v => v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(2), ci = (c, f) => c && c[0] != null ? `<span class="mut">[${f(c[0])}; ${f(c[1])}]</span>` : '';
  return `<div class="blk"><h2>Ricostruzione storica e calibrazione</h2>
   <p>Idee ricostruite sera per sera dal 2017 con le sole informazioni di quella sera (archivio troncato, griglia con i soli esiti già chiusi) e valutate con le regole del registro. Verifica fuori campione a blocchi annuali: ogni anno usa solo le idee chiuse prima del 1° gennaio. Periodo ${esc(C.period_note)}. Le incertezze ricampionano i <b>gruppi di esposizione</b> (stessa valuta comprata o venduta nello stesso blocco di tempo), non le singole idee.</p>
   ${Object.entries(C.horizons).map(([h, R]) => `<h3>${h} sedute · ${R.n} idee, ${R.groups} gruppi di esposizione</h3>
    ${R.summary?`<p>Fuori campione · ${(R.summary.hit*100).toFixed(1)}% positive · media ${sg(R.summary.r,3)}R · intervallo al 95% da ${sg(R.summary.r_ci[0],3)} a ${sg(R.summary.r_ci[1],3)}R.</p>`:''}
    <div class="scroll"><table><thead><tr><th>Anno</th><th class="n">Idee</th><th class="n">Prob. modello</th><th class="n">Frequenza storica</th><th class="n">Positive realizzate</th><th class="n">R modello</th><th class="n">R medio storico</th><th class="n">R realizzato</th></tr></thead><tbody>
    ${R.by_year.map(y => `<tr><td>${esc(y.year)}</td><td class="n">${y.n} <span class="mut">(${y.groups})</span></td><td class="n">${pct(y.p_model)}</td><td class="n">${pct(y.p_base)}</td><td class="n">${pct(y.hit)} ${ci(y.hit_ci, pct)}</td><td class="n">${rr(y.r_model)}</td><td class="n">${rr(y.r_base)}</td><td class="n">${rr(y.r_real)} ${ci(y.r_ci, rr)}</td></tr>`).join('')}</tbody></table></div>
    <p class="small">Il ranking serve? Idee divise in terzi per R atteso dal modello: ${R.terciles.map(t => `${t.tercile} ${rr(t.real)}R`).join(' · ')}; differenza alto − basso ${rr(R.top_minus_bottom.diff)}R ${ci(R.top_minus_bottom.ci, rr)}. Scegliere ogni sera l'idea con R atteso più alto rispetto alle altre della stessa sera: ${rr(R.same_evening.diff)}R ${ci(R.same_evening.ci, rr)} su ${R.same_evening.evenings} sere. Per stelle: ${R.by_stars.map(s => `${s.stars}★ ${rr(s.r)}R (${s.n})`).join(' · ')}.</p>
    <p class="small">Per strategia: ${R.by_strategy.map(s => s.insufficient ? `${esc(s.strategy)}: campione insufficiente (${s.n} idee)` : `${esc(s.strategy)}: ${pct(s.hit)} positive ${ci(s.hit_ci, pct)}, R ${rr(s.r)} ${ci(s.r_ci, rr)} su ${s.n} idee`).join(' · ')}.</p>`).join('')}
   <p class="small mut">Scheda: ${Object.entries(C.live.use_model).map(([h, u]) => `${h} sedute ${u.p ? 'modello' : 'frequenza storica'}`).join(', ')} (il modello si mostra solo se batte il riferimento fuori campione). La previsione sperimentale del modello si registra comunque in ogni idea, per verificarla dal vivo. Banche, sorprese macro e tono delle banche centrali non hanno storico: si misurano dal vivo.</p></div>`;
}
async function viewBacktest(L) {
  const B = await get('data/backtest.json');
  const VN = { rates: 'Solo tassi', cot: '+ COT', retail: '+ retail', macro: '+ macro' }, MN = { proxy2y: 'Proxy 2y', ois: 'Breve 1 anno' };
  const pairs = [...new Set(B.detail.map(d => d.pair))];
  const sel = state.btPair || '';
  const det = B.detail.filter(d => !sel || d.pair === sel);
  const CS = await calibSection();
  return `<section class="band"><div class="head"><div><h1>Validazione walk-forward</h1><p>Ogni segnale usa solo dati disponibili alla sua data; l'esito è il movimento del cambio dal primo fixing dopo il segnale a 5 e 20 sedute. Un segnale ogni h sedute, così gli esiti non si sovrappongono. Periodo ${dIt(B.period.from)} – ${dIt(B.period.to)}.</p></div><a class="btn" href="#ricerca">Ricerca →</a></div>${CS?`<details class="ctx" id="calibration"><summary>Calibrazione storica e confronto annuale</summary>${CS}</details>`:""}
  <dl class="kv" style="margin-bottom:16px"><dt>Modello</dt><dd>${esc(B.model_version)}</dd><dt>Finestra volatilità</dt><dd>${L.model.volWindow} sedute (minimo ${L.model.minVolObs})</dd><dt>Soglie</dt><dd>z ≥ ${L.model.thresholds.bullish} rialzista, z ≤ ${L.model.thresholds.bearish} ribassista</dd><dt>Dove si cambiano</dt><dd><code>config/model.json</code> (aggiorna anche <code>version</code>)</dd></dl>
  <h2 style="font-size:22px;margin:8px 0">Tutte le coppie</h2>
  <div class="scroll"><table><thead><tr><th>Metodo</th><th>Orizz.</th><th>Variante</th><th class="n">Coppie</th><th class="n">Osservazioni</th><th class="n">Direzionali</th><th class="n">Direzione corretta</th><th class="n">Movimento medio a favore</th><th class="n">Neutrali</th></tr></thead><tbody>
  ${B.aggregate.map(a => `<tr><td>${MN[a.method]}</td><td>${a.h}s</td><td>${VN[a.variant]}</td><td class="n">${a.pairs}</td><td class="n">${a.n.toLocaleString('it-IT')}</td><td class="n">${a.n_dir.toLocaleString('it-IT')}</td><td class="n"><b>${a.hit_rate ?? '–'}%</b></td><td class="n">${sg(a.avg_move_pct, 3, '%')}</td><td class="n">${a.neutral_share ?? '–'}%</td></tr>`).join('')}
  </tbody></table></div>
  ${['retail', 'macro'].map(v => { const u = B.detail.find(d => d.variant === v && d.unavailable); return u ? `<p class="small mut">${VN[v]}: non valutabile, ${esc(u.unavailable)}.</p>` : ''; }).join('')}
  <h2 style="font-size:22px;margin:24px 0 8px">Per coppia e orizzonte</h2>
  <div class="filters"><label>Coppia<select id="bt-pair"><option value="">Tutte</option>${pairs.map(p => `<option value="${p}"${sel === p ? ' selected' : ''}>${fmtPair(p)}</option>`).join('')}</select></label></div>
  <div class="scroll"><table class="stack"><thead><tr><th>Coppia</th><th>Metodo</th><th>Orizz.</th><th>Variante</th><th class="n">Oss.</th><th class="n">Direzionali</th><th class="n">Corrette</th><th class="n">Mov. medio</th><th class="n">Neutrali</th></tr></thead><tbody>
  ${det.filter(d => !d.unavailable).slice(0, 400).map(d => `<tr><td>${fmtPair(d.pair)}</td><td>${MN[d.method]}</td><td>${d.h}s</td><td>${VN[d.variant]}</td><td class="n">${d.n}</td><td class="n">${d.n_dir}</td><td class="n">${d.hit_rate ?? '–'}%</td><td class="n">${sg(d.avg_move_pct, 3, '%')}</td><td class="n">${d.neutral_share ?? '–'}%</td></tr>`).join('')}
  </tbody></table></div>
  <div class="blk"><h2>Ipotesi</h2><ul>${B.notes.map(n => `<li>${esc(n)}</li>`).join('')}<li>Lo z misura l'intensità del repricing, non una probabilità: per pubblicare probabilità serve una calibrazione separata fuori campione.</li></ul></div></section>`;
}

/* ---------- import ---------- */
function viewImport() {
  const t = state.imp || 'amt_levels', s = SPECS[t];
  return `<section class="band"><div class="head"><div><h1>Import CSV</h1><p>Controlla il file e scarica le righe valide prima di caricarlo sul repository.</p></div><a class="btn" href="#fonti">Fonti e dati →</a></div><details class="ctx" id="guide"><summary>Guida al caricamento e serie NZD</summary><p>Puoi integrare le fonti automatiche con curve OIS, effettivi macro, retail, livelli AMT e materie prime. Il file viene controllato qui; poi lo carichi nella cartella <code>data/imports/</code> del repository e il job lo acquisisce subito. <b>NZD:</b> la RBNZ blocca i download automatici, quindi scarica dal browser il file <a href="https://www.rbnz.govt.nz/statistics/series/exchange-and-interest-rates/wholesale-interest-rates" target="_blank" rel="noopener">B2 Daily close (hb2-daily-close.xlsx)</a> e caricalo così com’è in <code>data/imports</code>: il run ne ricava i titoli di Stato a 1 e 2 anni.</p></details>
  <div class="filters"><label>Tipo di dato<select id="imp-type">${Object.entries(SPECS).map(([k, v]) => `<option value="${k}"${k === t ? ' selected' : ''}>${esc(v.title)}</option>`).join('')}</select></label><a class="btn" id="tpl" href="templates/${t}.csv" download="${t}.csv">Scarica il modello</a></div>
  <p class="small mut">Colonne: <code>${s.cols.join(', ')}</code> · unità: ${esc(s.unit)} · orari in UTC (ISO, es. 2026-11-27T21:00:00Z).</p>
  ${t === 'amt_levels' ? `<div class="blk"><h2>Inserimento manuale livelli AMT</h2><div class="filters"><label>Coppia<input id="a-pair" placeholder="EURUSD" maxlength="7" style="width:8em"></label><label>Sessione<input id="a-ses" placeholder="settimanale 23-27/11"></label><label>VAH<input id="a-vah" inputmode="decimal" style="width:7em"></label><label>POC<input id="a-poc" inputmode="decimal" style="width:7em"></label><label>VAL<input id="a-val" inputmode="decimal" style="width:7em"></label><label>Fonte<input id="a-src" placeholder="MT5 volume profile"></label><button class="btn" id="a-add">Aggiungi riga</button></div></div>` : ''}
  <label class="drop" style="margin-top:14px"><input type="file" id="imp-file" accept=".csv,text/csv" class="visually-hidden"><b>Scegli o trascina il CSV</b><br><span class="small mut">anteprima e controllo prima del caricamento</span></label>
  <div id="imp-out" style="margin-top:14px"></div></section>`;
}
let impRows = [];
function showImport(type, objs) {
  const { ok, errors } = validate(type, objs); impRows = ok;
  const s = SPECS[type];
  $('#imp-out').innerHTML = `<p><b>${ok.length}</b> righe valide${errors.length ? `, <span class="err">${errors.length} con errori</span>` : ''} · tipo <b>${esc(s.title)}</b></p>
  ${errors.length ? `<ul class="err">${errors.slice(0, 15).map(e => `<li>Riga ${e.line}: ${esc(e.errors.join('; '))}</li>`).join('')}</ul>` : ''}
  ${ok.length ? `<div class="scroll"><table><thead><tr>${s.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${ok.slice(0, 20).map(r => `<tr>${s.cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <p style="margin-top:12px"><a class="btn pri" id="imp-dl" download="${type}_${new Date().toISOString().slice(0, 10)}.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent([s.cols.join(','), ...ok.map(r => s.cols.map(c => /[",\n]/.test(r[c]) ? '"' + r[c].replace(/"/g, '""') + '"' : r[c]).join(','))].join('\n') + '\n')}">Scarica il CSV controllato</a></p>
  <p class="small mut">Caricalo nel repository in <code>data/imports/</code> (GitHub → Add file → Upload files). Il job parte da solo e il dato compare in Fonti e dati.</p>` : ''}`;
}
function csvToObjs(text) {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim()).map(l => { const out = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ',' || ch === ';') { out.push(c); c = ''; } else c += ch; } out.push(c); return out; });
  const h = rows.shift()?.map(x => x.trim()) || []; return { h, objs: rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))) };
}

/* ---------- eventi ---------- */
function after(h, L) {
  if (/^[A-Z]{6}$/.test(h)) drawChart(cache[`data/pairs/${h}.json`]);
  if (h === 'classifica') renderChanges();
  if (h === 'profili') bindProfiles(cache['data/profiles.json']);
  if (h === 'redazione') {
    redazione.bindRedazione($('#ef-room'),cache['data/telegram.json'],cache['data/redazione.json'],location.hash.split('/')[1],cache['data/giornale.json']);
    return;
  }
  if (h === 'telegram') bindTelegram(cache['data/telegram.json']);
  bindDesk(L,selectedPairs);
  for (const button of document.querySelectorAll('.bank-toggle')) {
    button.onclick=()=>{
      const note=document.getElementById(button.getAttribute('aria-controls'));
      const open=button.getAttribute('aria-expanded')!=='true';
      for (const item of note.parentElement.querySelectorAll('button')) item.setAttribute('aria-expanded',String(open && item===button));
      note.textContent=button.dataset.note;
      note.hidden=!open;
    };
  }
  for (const button of document.querySelectorAll('[data-section]')) {
    button.onclick=()=>{
      for (const tab of document.querySelectorAll('[data-section]')) tab.setAttribute('aria-pressed',String(tab===button));
      for (const content of document.querySelectorAll('[data-content]')) content.hidden=content.dataset.content!==button.dataset.section;
    };
  }
  const save = () => { try { localStorage.setItem('fxb-filters', JSON.stringify({ ccy: state.ccy, h: state.h, dir: state.dir, div: state.div, ctx: state.ctx, sMode: state.sMode, sWin: state.sWin })); } catch {} };
  const on = (id, ev, f) => $(id)?.addEventListener(ev, f);
  on('#wl-h','change',e=>{state.watchH=e.target.value; state.sample='all'; route(true);});
  on('#wl-sample','change',e=>{state.sample=e.target.value; route(true);});
  on('#wl-ccy','change',e=>{state.watchCCY=e.target.value; route(true);});
  for (const el of document.querySelectorAll('button[data-group]')) el.onclick=()=>{
    state.watchGroup=el.dataset.group===state.watchGroup?'':el.dataset.group;
    route(true).then(()=>document.querySelector('button[data-group="'+el.dataset.group+'"]')?.focus({preventScroll:true}));
  };
  on('#f-ccy', 'change', e => { state.ccy = e.target.value; save(); route(true); });
  on('#f-h', 'change', e => { state.h = e.target.value; save(); route(true); });
  on('#f-dir', 'change', e => { state.dir = e.target.value; save(); route(true); });
  on('#f-div', 'change', e => { state.div = e.target.checked; save(); route(true); });
  document.querySelectorAll('button.copy').forEach(b => b.addEventListener('click', () => { navigator.clipboard?.writeText(b.dataset.copy).then(() => { b.textContent = 'Copiato'; }); }));

  on('#ctx', 'toggle', e => { state.ctx = e.target.open; save(); });
  if ($('#sbox')) drawStrength(L, save);
  on('#bt-pair', 'change', e => { state.btPair = e.target.value; route(true); });
  document.querySelectorAll('tr[data-go]').forEach(tr => tr.addEventListener('click', e => { if (!e.target.closest('a')) location.hash = tr.dataset.go; }));
  on('#imp-type', 'change', e => { state.imp = e.target.value; impRows=[]; route(true); });
  on('#imp-file', 'change', async e => { const f = e.target.files[0]; if (!f) return; const { h: head, objs } = csvToObjs(await f.text()); const t = detectType(head); if (!t) { $('#imp-out').innerHTML = `<p class="err">Intestazioni non riconosciute. Usa il modello: ${esc(SPECS[state.imp || 'amt_levels'].cols.join(', '))}.</p>`; return; } if (state.imp!==t) { state.imp=t; await route(true); } if ($('#imp-out')) showImport(t, objs); });
  on('#a-add', 'click', () => { const v = id => $(id).value.trim(); const row = { pair: v('#a-pair'), session: v('#a-ses'), vah: v('#a-vah'), val: v('#a-val'), poc: v('#a-poc'), source: v('#a-src') || 'inserimento manuale', updated_at_utc: new Date().toISOString().slice(0, 19) + 'Z' }; showImport('amt_levels', [...impRows, row]); });
  const drop = document.querySelector('.drop');
  if (drop) { drop.addEventListener('dragover', e => e.preventDefault()); drop.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { const dt = new DataTransfer(); dt.items.add(f); $('#imp-file').files = dt.files; $('#imp-file').dispatchEvent(new Event('change')); } }); }
}
export { templateCsv };

/* ---------- moduli Unit-of-Risk (The Global Macro Edge) ---------- */
function scoreCell(x) {
  if (!x) return '<span class="mut small">–</span>';
  const cls = x.score >= 51 ? 'up' : x.score <= 25 ? 'dn' : '';
  return `<span class="chip ${cls}" title="Edge ${x.edge} (Netto Number medio ${x.netto_avg}), ${x.hit_rate}% segnali giusti su ${x.n}, regime ${esc(x.regime)}${x.fallback ? ' (storia insufficiente nel regime attuale: media della coppia)' : ''}">${x.score}${x.fallback ? '*' : ''}</span>`;
}
function strengthPanel(L, h) {
  const U = L.uor; if (!U) return '';
  const st = U.strength?.[h] || [], r = U.risk || {};
  const cot = Object.entries(U.cot || {}).filter(([, v]) => v && v.state !== 'normale');
  const LABC = { affollato_che_gira: 'estremo che gira', affollato_che_estende: 'estremo che si estende', affollato: 'estremo', neutrale_che_si_muove: 'da neutrale si muove' };
  const hv = Object.entries(U.havens || {}).filter(([, v]) => v?.broken);
  return `<div class="g2" style="gap:16px;margin:8px 0 16px">
   <div class="blk" style="margin-top:0"><h2>Forza delle valute a ${h} sedute</h2><p class="mut small">Media dei multipli di rischio (Roney Ratio) delle 7 coppie di ogni valuta: dove entrano ed escono i flussi.</p>
    <div class="scroll"><table><tbody>${st.map(x => `<tr><td><b>${esc(x.ccy)}</b></td><td class="n ${x.roney > 0 ? 'up' : x.roney < 0 ? 'dn' : ''}">${sg(x.roney, 2)}</td></tr>`).join('')}</tbody></table></div></div>
   <div class="blk" style="margin-top:0"><h2>Regime di mercato</h2>
    <dl class="kv"><dt>Rischio globale</dt><dd>${esc(r.state || 'n.d.')}${r.vix != null ? ` · VIX ${r.vix} (${r.vix_pct}° perc.) · S&amp;P ${sg(r.spx20, 1, '%')} in 20 sedute` : ''}</dd>
    <dt>COT da guardare</dt><dd>${cot.length ? cot.map(([c, v]) => `${esc(c)} ${LABC[v.state]} (z ${sg(v.z, 2)}, ${sg(v.chg4_pt, 1)} pt in 4 sett.)`).join('<br>') : 'nessun estremo'}</dd>
    <dt>Banche vs pricing</dt><dd>${Object.values(U.mpp || {}).filter(v => v.score != null || v.asimmetria).map(v => `${esc(v.ccy)} ${v.score != null ? (v.score > 0.25 ? 'banche più hawkish' : v.score < -0.25 ? 'banche più dovish' : 'in linea') + ' (' + sg(v.score, 2) + ', ' + v.n + ')' : ''}${v.asimmetria ? ` · prossima mossa prezzata al ${v.prob_mercato_prossima}%` : ''}`).join('<br>') || 'nessun confronto esplicito nei report recenti'}</dd>
    <dt>Rifugi</dt><dd>${hv.length ? hv.map(([c, v]) => `${esc(c)} non reagisce (${v.up}/${v.days} giorni di stress)`).join('<br>') : 'JPY e CHF reagiscono come rifugi'}</dd></dl>
    <p class="mut small">Score = edge storico del segnale tassi sulla coppia nel regime attuale, scala del Netto Number. * = regime senza storia sufficiente, si usa la media della coppia.</p></div></div>`;
}
function uorBlock(c, H) {
  const u = c.uor; if (!u) return '';
  return `<div class="blk"><h2>Unit-of-Risk</h2><div class="scroll"><table><thead><tr><th>Orizz.</th><th class="n">Roney</th><th class="n">Netto Number</th><th class="n">Range medio %</th><th class="n">Score</th></tr></thead><tbody>
   ${H.map(h => { const f = u.flows[h] || {}; return `<tr><td>${h} sedute</td><td class="n">${sg(f.roney, 2)}</td><td class="n">${sg(f.netto, 2)}</td><td class="n">${f.risk_unit_pct ?? '–'}</td><td class="n">${scoreCell(c.score?.[h])}</td></tr>`; }).join('')}</tbody></table></div>
   <dl class="kv" style="margin-top:8px"><dt>Regime prezzo</dt><dd>${esc(u.state?.state || 'n.d.')} · volatilità ${esc(u.vol?.state || 'n.d.')}${u.vol?.pct != null ? ` (${u.vol.pct}° perc.)` : ''}</dd>
   <dt>Driver tassi</dt><dd>${u.driver ? `ρ ${u.driver.short} a 20 sedute, ${u.driver.long} a 100${u.driver.broken ? ' · <b class="dn">scollegato</b>' : ''}` : 'n.d.'}</dd>
   ${u.breakout ? `<dt>Breakout</dt><dd>${sg(u.breakout.r1, 2)} range medi nell'ultima seduta dopo una fase compressa</dd>` : ''}</dl></div>`;
}

/* ---------- stima calibrata e contesto (BIS, accordo tra banche) ---------- */
const HLAB = { tattico: 'tattico', m1_3: '1–3 mesi', m6_12: '6–12 mesi' };
function estLine(e) {
  if (!e) return '';
  if (e.status !== 'ok') return `<div class="est mut small">Esito storico della strategia: <b>${e.status === 'campione insufficiente' ? `campione insufficiente${e.n ? ` (${e.n} idee storiche)` : ''}` : 'non ancora calibrato'}</b></div>`;
  const pct = v => Math.round(v * 100) + '%', rr = v => (v > 0 ? '+' : '') + v.toFixed(2) + 'R';
  const lab = e.source_p === 'modello' ? 'Probabilità stimata dal modello' : 'Frequenza storica di idee positive';
  return `<div class="est small" title="Con le regole del registro: ingresso al fixing successivo, invalidazione a 1,5 range, uscita a scadenza o all'invalidazione, costi inclusi. Il tuo ingresso su VAL, VAH o VWAP cambia probabilità e rapporto rischio/rendimento.">${lab} (regole del registro): <b>${pct(e.p)}</b>${e.p_ci ? ` <span class="mut">[${pct(e.p_ci[0])}–${pct(e.p_ci[1])}]</span>` : ''} · R medio <b>${rr(e.r)}</b>${e.r_ci ? ` <span class="mut">[${rr(e.r_ci[0])}; ${rr(e.r_ci[1])}]</span>` : ''} <span class="mut">· ${e.n} idee, ${e.groups} gruppi di esposizione</span></div>`;
}
function ctxLine(r) {
  const parts = [];
  for (const [k, x] of Object.entries(r.reer || {})) if (x) parts.push(`${esc(k)} reale al ${x.pct}° percentile (BIS, ${x.month})`);
  for (const [k, a] of Object.entries(r.bank_agreement || {})) { const t = a?.m1_3 ? agreementTxt(k, 'm1_3', a.m1_3) : a?.tattico ? agreementTxt(k, 'tattico', a.tattico) : null; if (t) parts.push(esc(t)); }
  return parts.length ? `<div class="ctx-line small mut">Contesto: ${parts.join(' · ')}</div>` : '';
}
function agreementTxt(ccy, h, a) {
  if (!a?.n) return null;
  const [lab, v, p] = a.bull >= a.bear ? ['rialziste', a.bull, a.prev?.bull] : ['ribassiste', a.bear, a.prev?.bear];
  return `${ccy} ${HLAB[h]}: ${v} banche su ${a.n} ${lab}${a.prev?.n ? ` (erano ${p} su ${a.prev.n})` : ''}`;
}

/* ---------- forza delle valute nel tempo (grafico a linee) ---------- */
const CCY_COL = Object.fromEntries(CCY.map(c=>[c,'var(--'+c+')']));
function drawStrength(L, save) {
  const box = $('#sbox'), P = L.uor.strength_path; if (!box || !P) return;
  const modes = [...Object.keys(P.roll).map(h => [h, `Forza a ${h} sedute`]), ['cum', 'Percorso cumulato']];
  const render = () => {
    const n = Math.min(+state.sWin, P.dates.length), off = P.dates.length - n, dates = P.dates.slice(off);
    const data = Object.fromEntries(Object.keys(CCY_COL).map(c => {
      let v = (state.sMode === 'cum' ? P.cum[c] : P.roll[state.sMode]?.[c]) || [];
      v = v.slice(off); if (state.sMode === 'cum' && v.length) { const b = v[0] ?? 0; v = v.map(x => x == null ? null : +(x - b).toFixed(2)); }
      return [c, v];
    }));
    const all = Object.values(data).flat().filter(x => x != null), lo = Math.min(0, ...all), hi = Math.max(0, ...all), pad = (hi - lo) * 0.08 || 0.5;
    const W = Math.max(235, box.querySelector('.schart')?.clientWidth || box.clientWidth - 40), Hh = W < 500 ? 265 : 310, l = 37, r = 70, t = 12, b = 26;
    const x = i => l + (W - l - r) * (n > 1 ? i / (n - 1) : 0), y = v => t + (Hh - t - b) * (1 - (v - (lo - pad)) / ((hi + pad) - (lo - pad)));
    const step = Math.max(1, Math.ceil((n-1) / Math.max(2,Math.floor((W-l-r)/68))));
    let s = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Forza delle valute">`;
    for (const v of [lo, hi].filter(v => Math.abs(v) > (hi - lo) * 0.08)) s += `<line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${l - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="var(--mut)">${v.toFixed(1)}</text>`;
    s += `<line x1="${l}" x2="${W - r}" y1="${y(0)}" y2="${y(0)}" stroke="var(--mut)" stroke-width="1"/><text x="${l - 6}" y="${y(0) + 4}" font-size="11" text-anchor="end" fill="var(--mut)">0</text>`;
    dates.forEach((d, i) => { if ((i % step === 0 && n-1-i>=step*.65) || i === n - 1) s += `<text x="${x(i)}" y="${Hh - 8}" font-size="11" text-anchor="middle" fill="var(--mut)">${d.slice(8, 10)}/${d.slice(5, 7)}</text>`; });
    const ends = [];
    for (const [c, v] of Object.entries(data)) {
      const pts = v.map((val, i) => val == null ? null : `${x(i).toFixed(1)},${y(val).toFixed(1)}`).filter(Boolean); if (!pts.length) continue;
      const dim = state.sHi && state.sHi !== c;
      s += `<polyline points="${pts.join(' ')}" fill="none" stroke="${CCY_COL[c]}" stroke-width="${state.sHi === c ? 3 : 2}" opacity="${dim ? 0.15 : 1}" stroke-linejoin="round"/>`;
      const lv = [...v].reverse().find(z => z != null); ends.push({ c, y: y(lv), v: lv, dim });
    }
    ends.sort((a, b) => a.y - b.y); for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 12) ends[k].y = ends[k - 1].y + 12;
    for (let k=ends.length-1;k>=0;k--) ends[k].y=Math.min(ends[k].y,(ends[k+1]?.y ?? Hh-b+12)-12);
    for (const e of ends) s += `<text x="${W - r + 6}" y="${e.y + 4}" font-size="11" font-weight="600" fill="${CCY_COL[e.c]}" opacity="${e.dim ? 0.3 : 1}" data-c="${e.c}" style="cursor:pointer">${e.c} ${e.v > 0 ? '+' : ''}${e.v.toFixed(1)}</text>`;
    s += `<line id="sx" x1="0" x2="0" y1="${t}" y2="${Hh - b}" stroke="var(--mut)" visibility="hidden"/></svg>`;
    box.innerHTML = `<h2>Forza delle valute</h2>
      <div class="seg">${modes.map(([k, lab]) => `<button data-m="${k}" class="${state.sMode === k ? 'on' : ''}">${lab}</button>`).join('')}
       <span class="sep"></span>${[20, 60].map(w => `<button data-w="${w}" class="${+state.sWin === w ? 'on' : ''}">${w} sedute</button>`).join('')}</div>
      <div class="schart">${s}<div class="stip" hidden></div></div>
      <p class="small mut">${state.sMode === 'cum' ? 'Percorso: somma dei movimenti giornalieri di ogni valuta contro le altre 7, in range medi, da inizio finestra. Mostra chi ha guadagnato terreno e quando.' : `Forza a ${state.sMode} sedute calcolata giorno per giorno (media del Roney Ratio delle 7 coppie): sopra zero la valuta è comprata, sotto è venduta. Segui l’inclinazione per vedere se la forza cresce o si esaurisce.`} Clic sul nome di una valuta per evidenziarla. Solo contesto: il flusso a 5 o 20 sedute da solo non ha dato vantaggio nel backtest.</p>`;
    box.querySelectorAll('[data-m]').forEach(bt => bt.onclick = () => { state.sMode = bt.dataset.m; save(); render(); });
    box.querySelectorAll('[data-w]').forEach(bt => bt.onclick = () => { state.sWin = +bt.dataset.w; save(); render(); });
    box.querySelectorAll('text[data-c]').forEach(tx => tx.onclick = () => { state.sHi = state.sHi === tx.dataset.c ? '' : tx.dataset.c; render(); });
    const svg = box.querySelector('svg'), tip = box.querySelector('.stip'), sx = svg.querySelector('#sx');
    svg.addEventListener('pointermove', ev => {
      const rc = svg.getBoundingClientRect(), px = (ev.clientX - rc.left) * W / rc.width, i = Math.max(0, Math.min(n - 1, Math.round((px - l) / ((W - l - r) / Math.max(1, n - 1)))));
      sx.setAttribute('x1', x(i)); sx.setAttribute('x2', x(i)); sx.setAttribute('visibility', 'visible');
      const rows = Object.entries(data).map(([c, v]) => [c, v[i]]).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
      tip.innerHTML = `<b>${dIt(dates[i])}</b><br>${rows.map(([c, v]) => `<span style="color:${CCY_COL[c]}">■</span> ${c} ${v > 0 ? '+' : ''}${v.toFixed(2)}`).join('<br>')}`;
      tip.hidden = false; tip.style.left = Math.min(rc.width - 150, (ev.clientX - rc.left) + 12) + 'px';
    });
    svg.addEventListener('pointerleave', () => { sx.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  };
  render();
  let width = box.clientWidth;
  resizeChart = new ResizeObserver(()=>{ if (width!==box.clientWidth) { width=box.clientWidth; render(); } });
  resizeChart.observe(box);
}

/* ---------- quadro dei bias: lettura in pochi secondi ---------- */
const CONV = { alta: 'convinzione alta', media: 'convinzione media', bassa: 'convinzione bassa' };
const starsHtml = q => `<span class="stars" aria-label="${q.stars ?? 0} stelle su 5">${'★'.repeat(q.stars ?? 0)}<span class="off">${'★'.repeat(4 - (q.stars ?? 0))}</span><span class="you" title="La quinta stella è tua">☆</span></span>`;
function quadro(L, h) {
  const rows = L.rows.filter(r => watchState(r,h)==='active' && r.quality?.[h]?.dir);
  rows.sort((a, b) => b.quality[h].points - a.quality[h].points || Math.abs(b.h[h].z) - Math.abs(a.h[h].z));
  const card = r => {
    const q = r.quality[h], up = q.dir > 0, brief = r.briefings?.[h], lv = brief ? brief.levels : r.levels, ev = (r.scenarios || [])[0];
    const [ok, ko] = lv ? (up ? [lv.up, lv.down] : [lv.down, lv.up]) : [];
    return `<a class="qc ${up ? 'up' : 'dn'}" href="#${r.pair}/${h}">
     <div class="qh"><span class="pr">${fmtPair(r.pair)}</span><span class="dir">${up ? '▲ Long' : '▼ Short'}</span><span class="conv ${q.level}" title="${(q.branches || []).map(b => `${b.label}: ${b.v > 0 ? 'a favore' : b.v < 0 ? 'contro' : 'neutro'}`).join(' · ')}">${starsHtml(q)}</span></div>
     <div class="lv">Strategia con più edge nel regime attuale: <b>${esc(q.strategy)}</b> · score ${q.score}${q.regime ? ` · regime ${esc(q.regime)}` : ''}</div>
     ${estLine(r.estimate?.[h])}
     ${ctxLine(r)}
     <div class="fx">${q.factors.map(f => `<span class="${f.v > 0 ? 'p' : 'm'}">${f.v > 0 ? '+' : '−'} ${esc(f.t)}</span>`).join('') || '<span>nessun fattore oltre ai tassi</span>'}</div>
     ${(q.warnings || []).map(w => `<div class="warn">⚠ ${esc(w.t)}</div>`).join('')}
     ${lv ? `<div class="lv">Conferma ${up ? 'sopra' : 'sotto'} <b>${ok}</b> · in dubbio ${up ? 'sotto' : 'sopra'} <b>${ko}</b> <span class="small">(fixing ${dIt(lv.ref_date)}: ${lv.ref})</span></div>` : ''}
     ${ev ? `<div class="ev"><b>${esc(ev.ccy)} ${esc(ev.title)}</b>, ${rome(ev.time_utc)}<br>${scenarioText(ev, h)}</div>` : ''}
     ${brief ? `<div class="brief-link">Briefing a ${h} sedute · riesame ${dIt(brief.due)}</div>` : ''}
    </a>`;
  };
  return `<h2>Quadro a ${h} sedute</h2>
  <p class="qlegend">La griglia confronta tassi (a breve a 1 anno o a 2 anni), flussi, ritorno alla media, shock dei tassi, dislocazione dai driver e COT. Per ogni coppia mostra la strategia ammessa con lo score più alto nel regime attuale. L’edge include spread e swap stimati. La selezione richiede almeno 30 segnali e un edge positivo sia nel regime aggregato sia nel campione aggregato dal 2021. Le stelle riassumono fondamentali, prezzo e cross-asset, posizionamento ed edge storico. Un evento chiave riduce il punteggio. Il modello assegna fino a quattro stelle. La quinta è riservata alla tua lettura del grafico.${L.intraday ? ' <b>Aggiornamento intraday dopo il fixing BCE con i tassi della sera precedente.</b>' : ''}</p>
  ${rows.length ? `<div class="qd">${rows.map(card).join('')}</div>` : '<p class="qnone">Nessuna coppia con un bias direzionale su questo orizzonte.</p>'}
  <a class="detail-link" href="#watchlist">Tutti i motivi di esclusione →</a>`;
}

function scenBlock(c, H) {
  if (!c.scenarios?.length) return '';
  return `<div class="blk"><h2>Scenari sugli eventi della settimana</h2><div class="scroll"><table><thead><tr><th>Evento</th><th>Quando</th><th>Consenso</th>${H.map(h => `<th>Tesi a ${h} sedute</th>`).join('')}</tr></thead><tbody>
   ${c.scenarios.map(e => `<tr><td>${esc(e.ccy)} ${esc(e.title)}</td><td>${rome(e.time_utc)}</td><td>${esc(e.consensus ?? 'n.d.')}</td>${H.map(h => `<td>${c.strategy?.[h]?.operativo ? scenarioText(e, h) : 'Nessuna tesi operativa'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}

function stratBlock(c, H) {
  if (!c.strategy) return '';
  const row = (h, k) => `<tr><td>${h} sedute</td><td>${esc(k.label)}${c.strategy[h].operativo && c.strategy[h].best?.strategy === k.strategy ? ' <span class="flag">scelta</span>' : ''}</td><td>${k.dir > 0 ? '▲ Long' : '▼ Short'}</td><td class="n">${k.score ?? '–'}</td><td class="n">${k.edge ?? '–'}</td><td class="n">${k.n ?? '–'}</td><td>${k.robust ? 'sì' : 'no'}${k.fallback ? ' <span class="mut small">(media coppia)</span>' : ''}</td></tr>`;
  const rows = H.flatMap(h => (c.strategy[h].candidates || []).map(k => row(h, k)));
  return `<div class="blk"><h2>Strategy Grid</h2>${rows.length ? `<div class="scroll"><table><thead><tr><th>Orizz.</th><th>Strategia</th><th>Segnale</th><th class="n">Score</th><th class="n">Edge</th><th class="n">Segnali</th><th>Robusta</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<p class="mut">Nessuna strategia dà un segnale oggi.</p>'}
   <p class="small mut">Robusta = edge positivo anche su tutte le coppie nello stesso regime e almeno 30 segnali storici. Si sceglie la robusta con lo score più alto; sotto 26 la coppia non è operativa.</p></div>`;
}
