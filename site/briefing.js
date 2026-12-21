import { esc, dIt, fmtPair, rome } from './format.js';

const side = dir => dir > 0 ? 'Long' : 'Short';
const number = (v, digits = 2) => Number.isFinite(v) ? v.toLocaleString('it-IT', { maximumFractionDigits: digits, useGrouping: false }) : 'n.d.';
const link = (pair, h) => `#${pair}/${h}`;
const clock = s => s?.next ? `Prossimo aggiornamento previsto il ${rome(s.next.at)} (${s.next.intraday ? 'intraday' : 'serale'}, ora di Roma).` : '';

export function scenarioText(event, h) {
  const s = event.by_horizon?.[h];
  if (!s) return event.consensus == null || event.consensus === '' ? 'Consenso assente. Rivaluta la reazione dopo la pubblicazione.' : 'Osserva il comunicato e la reazione del cambio.';
  const verb = label => label === 'rafforza' ? 'rafforzare' : 'indebolire';
  return `Un dato sopra il consenso può ${verb(s.above)} la tesi. Sotto il consenso può ${verb(s.below)} la tesi.`;
}
function digestRow(r, h) {
  const b = r.briefings[h], q = r.quality[h];
  return `<article class="brief-summary"><div><h3><a href="${link(r.pair,h)}">${fmtPair(r.pair)} · ${side(q.dir)}</a></h3>
    <span class="brief-meta">${esc(q.strategy)} · convinzione ${'★'.repeat(q.stars ?? 0)}${'☆'.repeat(4 - (q.stars ?? 0))} (${esc(q.level)})</span></div>
    <div><p>${esc(b.reason)}</p><p><strong>${esc(b.state)}.</strong> ${esc(b.action)}</p>
    <a class="brief-link" href="${link(r.pair,h)}">Leggi il briefing · riesame ${dIt(b.due)}</a></div></article>`;
}
export function briefingPage(L) {
  if (!L.briefing) return '<section class="band"><h1>Briefing operativo</h1><p>In attesa della prima edizione della griglia.</p></section>';
  const ordered = [...L.rows].sort((a,b) => a.pair.localeCompare(b.pair));
  const groups = L.model.horizons.map(h => {
    const active = ordered.filter(r => r.strategy?.[h]?.operativo && r.briefings?.[h]?.active);
    const ended = ordered.filter(r => r.briefings?.[h]?.state && !r.briefings[h].active);
    if (+h===20 && !active.length && !ended.length) return '<p class="wl-empty">Le 20 sedute restano nel contesto. <a href="#watchlist">Consulta la watchlist</a></p>';
    return `<section class="brief-group"><h2>${h} sedute <span class="brief-meta">${active.length} ${active.length === 1 ? 'coppia selezionata' : 'coppie selezionate'} su ${L.rows.length}</span></h2>
      ${active.map(r => digestRow(r,h)).join('') || '<p class="mut">Nessuna coppia supera i criteri della griglia su questo orizzonte.</p>'}
      ${ended.length ? `<h3 class="review-title">Idee precedenti da riesaminare</h3><ul>${ended.map(r => `<li><a href="${link(r.pair,h)}">${fmtPair(r.pair)}</a> · ${esc(r.briefings[h].state)}. ${esc(r.briefings[h].change)}</li>`).join('')}</ul>` : ''}</section>`;
  });
  return `<section class="band briefing"><div class="head"><div><h1>Briefing operativo</h1><p>${esc(L.briefing.mode)} del ${rome(L.generated_at)} · dati al ${dIt(L.as_of)}. ${clock(L.briefing)} Il diario conserva la prima edizione serale di ciascun fixing.</p></div><a class="btn" href="#idee">Registro idee →</a></div>${groups.join('')}</section>`;
}
function history(rows) {
  if (!rows.length) return '<p class="brief-meta">Il diario inizierà con la prima edizione confermata.</p>';
  return `<details class="brief-details"><summary>Diario serale (${rows.length})</summary><ol>${rows.slice().reverse().map(v => `<li><strong>${dIt(v.day)}</strong> · ${side(v.dir)} · ${esc(v.strategy)} · ${esc(v.state)}. ${esc(v.change)} <span class="brief-meta">Registrato il ${rome(v.at)}.</span></li>`).join('')}</ol></details>`;
}
function levels(rec, c) {
  const l = rec.levels;
  if (!l) return '<p>Livelli iniziali non disponibili.</p>';
  const dec = c.quote === 'JPY' ? 3 : 5, up = rec.dir > 0;
  const fix = rec.fix ? ` Ultimo fixing del ${dIt(rec.fix.day)} a ${number(rec.fix.price, dec)}.` : '';
  return `<p>Conferma ${up ? 'sopra' : 'sotto'} <strong>${number(up ? l.up : l.down, dec)}</strong>. Tesi in dubbio ${up ? 'sotto' : 'sopra'} <strong>${number(up ? l.down : l.up, dec)}</strong>.</p><p class="brief-meta">Livelli fissati dal cambio di riferimento del ${dIt(l.ref_date)} a ${number(l.ref, dec)}.${fix}</p>`;
}
function events(c, h, rec) {
  const upcoming = (c.scenarios || []).filter(e => e.time_utc.slice(0,10) <= rec.window.due);
  if (!upcoming.length) return '<p>Nel calendario disponibile per i prossimi sette giorni non risultano eventi ad alto impatto prima del riesame.</p>';
  const first = upcoming[0].time_utc;
  return `<p>${rome(first)} · ora di Roma</p><ul>${upcoming.filter(e => e.time_utc === first).map(e => `<li><strong>${esc(e.ccy)} ${esc(e.title)}</strong>${e.consensus != null && e.consensus !== '' ? ` · consenso ${esc(e.consensus)}` : ''}. ${scenarioText(e,h)}</li>`).join('')}</ul>`;
}
function pairBrief(c, L, h) {
  const b = c.briefings[h], r = b.record;
  if (!r) return `<article class="brief-card"><h3>Ultima idea a ${h} sedute</h3><p>La griglia non seleziona una strategia su questo orizzonte.</p>${history(b.history)}</article>`;
  const evidence = c.quality?.[h]?.factors || [], plus = evidence.filter(f => f.v > 0).map(f => f.t), minus = evidence.filter(f => f.v < 0).map(f => f.t);
  const expired = r.state === 'Ritirata' || r.state === 'Finestra conclusa';
  return `<article class="brief-card"><header><div><h3>${h} sedute · ${side(r.dir)} · ${esc(r.label)}</h3><p class="brief-meta">${esc(L.briefing?.mode)} · ${esc(r.state)}${b.active ? ` · convinzione ${esc(r.conviction)}` : ' · idea precedente'}</p></div></header>
    <p class="brief-thesis">${esc(r.reason)}</p>
    <p class="brief-change"><strong>Dall’ultimo controllo.</strong> ${esc(r.change)}</p>
    <div class="brief-plan"><section><h4>Finestra di valutazione</h4>
      <p>Prima osservazione il ${rome(r.opened_at)}. Primo fixing di riferimento previsto il <strong>${dIt(r.window.first)}</strong>. Riesame finale il <strong>${dIt(r.window.due)}</strong>.</p>
      <p class="brief-meta">${expired ? 'Finestra da riesaminare.' : `${b.remaining} sedute residue al fixing del ${dIt(c.as_of)}.`} Il conteggio segue il calendario BCE, a partire dal primo fixing successivo all’osservazione. Date previste.</p></section>
    <section><h4>Cosa valutare adesso</h4><p>${esc(b.action)}</p>${b.active && !expired ? levels(r,c) : ''}</section>
    ${b.active && !expired ? `<section><h4>Prossimo evento</h4>${events(c,h,r)}</section>` : ''}</div>
    ${b.active ? `<details class="brief-details"><summary>Elementi a favore, contrari e storico</summary>
      ${plus.length ? `<p><strong>A favore.</strong> ${esc(plus.join(' · '))}.</p>` : ''}${minus.length ? `<p><strong>In dubbio.</strong> ${esc(minus.join(' · '))}.</p>` : ''}
      <p>Regime attuale ${esc(r.regime || 'n.d.')}. Score ${number(r.score)}/100 ed edge storico ${number(r.edge,3)} su ${number(r.n)} segnali. ${r.fallback ? 'Il campione riunisce i regimi disponibili per questa strategia sulla coppia.' : 'Il campione riguarda il regime attuale della coppia.'} ${L.model?.grid_costs_estimated ? 'L’edge confronta il segnale, al netto di spread e swap stimati, con la direzione opposta a costi zero.' : 'L’edge confronta le due direzioni prima di spread e swap.'}</p>${b.context.map(p => `<p>${esc(p)}</p>`).join('')}</details>` : ''}
    ${history(b.history)}</article>`;
}
export function pairBriefings(c, L, focusH) {
  if (!c.briefings) return '';
  const horizons = [...L.model.horizons].filter(h => c.briefings[h]);
  if (!horizons.length) return '<p class="brief-empty">Nessun briefing operativo per questa coppia. <a href="#briefing">Consulta le coppie selezionate</a>.</p>';
  horizons.sort((a,b) => Number(String(b) === focusH) - Number(String(a) === focusH) || Number(c.briefings[b].active) - Number(c.briefings[a].active));
  return `<section class="brief-pair"><div class="brief-bar"><h2>Briefing della coppia</h2><a href="#briefing">Tutte le idee</a></div>${horizons.map(h => pairBrief(c,L,h)).join('')}<p class="brief-meta">${clock(L.briefing)}</p></section>`;
}
