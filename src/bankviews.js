// View delle banche: file bank_views.json scritto ogni domenica dall'attività che legge i PDF su Google Drive.
// Qui: download (link di condivisione del solo file JSON), validazione, consenso per valuta e orizzonte,
// bias di coppia, idee aperte, revisioni e confronto con tassi e COT. I PDF non passano mai da qui.
import path from 'node:path';
import { DATA, readJson, writeJson } from './store.js';

export const HORIZONS = ['tattico', 'm1_3', 'm6_12'];
export const H_LABEL = { tattico: 'Tattico (giorni–4 settimane)', m1_3: '1–3 mesi', m6_12: '6–12 mesi' };
const CCY = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const CACHE = () => path.join(DATA(), 'bank_views.json');
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const vOk = v => v == null || [-2, -1, 0, 1, 2].includes(v);
const it = d => String(d || '').split('-').reverse().join('/');

/** Scarica bank_views.json dal link Drive configurato; in caso di errore resta valida l'ultima copia salvata. */
export async function fetchBankViews(cfgBank, http, log = console.log) {
  if (!cfgBank?.url) return { source: 'View banche (Drive)', status: 'non configurato', message: 'manca il link al file bank_views.json in config/sources.json' };
  try {
    const text = await http(cfgBank.url);
    if (/^\s*</.test(text)) throw new Error('Drive ha restituito una pagina HTML: il file non è condiviso con link o il link è errato');
    const j = JSON.parse(text);
    const { records, errors } = validateBankViews(j);
    if (!records.length) throw new Error('nessun record valido nel file');
    writeJson(CACHE(), { fetched_at: new Date().toISOString(), updated_at: j.updated_at || null, reports: records });
    return { source: 'View banche (Drive)', status: 'ok', rows: records.length, last: records.map(r => r.date).sort().at(-1), message: errors.length ? `${errors.length} record scartati` : undefined };
  } catch (e) { log('ERRORE view banche', e.message); return { source: 'View banche (Drive)', status: 'errore', message: e.message, fallback: 'ultima copia salvata' }; }
}
export const loadBankViews = () => readJson(CACHE(), { reports: [] }).reports || [];

/** Tiene solo i record con struttura corretta; normalizza coppie e direzioni. */
export function validateBankViews(j) {
  const records = [], errors = [];
  for (const [i, r] of (Array.isArray(j?.reports) ? j.reports : []).entries()) {
    const e = [];
    if (!r?.bank) e.push('bank mancante');
    if (!isDate(r?.date)) e.push('date non valida');
    const views = {};
    for (const [c, v] of Object.entries(r?.views || {})) {
      if (!CCY.includes(c)) continue;
      const o = {}; for (const h of HORIZONS) { const x = v?.[h] == null ? null : Number(v[h]); if (!vOk(x)) e.push(`view ${c} ${h} fuori scala`); o[h] = x; }
      o.note = String(v?.note || '').slice(0, 200); views[c] = o;
    }
    const ideas = (Array.isArray(r?.ideas) ? r.ideas : []).map(x => ({ ...x, pair: String(x?.pair || '').toUpperCase().replace(/[^A-Z]/g, ''), direction: String(x?.direction || '').toLowerCase() }))
      .filter(x => x.pair.length === 6 && CCY.includes(x.pair.slice(0, 3)) && CCY.includes(x.pair.slice(3)) && ['long', 'short'].includes(x.direction));
    if (e.length) { errors.push({ i, bank: r?.bank, errors: e }); continue; }
    records.push({ bank: String(r.bank), series: r.series || null, title: String(r.title || r.series || ''), date: r.date, retrieved_at: r.retrieved_at || null, views, ideas,
      forecasts: Array.isArray(r.forecasts) ? r.forecasts : [], central_banks: r.central_banks || {}, summary: String(r.summary || '').slice(0, 600) });
  }
  const seen = new Set(); return { records: records.filter(r => { const k = `${r.bank}|${r.title}|${r.date}`; if (seen.has(k)) return false; seen.add(k); return true; }), errors };
}

/** Consenso per valuta e orizzonte: per ogni banca l'ultima view non scaduta su quell'orizzonte. */
export function bankConsensus(records, asOf, maxAge = { tattico: 10, m1_3: 35, m6_12: 70 }) {
  const age = d => (Date.parse(asOf) - Date.parse(d)) / 864e5;
  const banks = [...new Set(records.map(r => r.bank))];
  const cur = {};
  for (const c of CCY) { cur[c] = {}; for (const h of HORIZONS) {
    const items = [];
    for (const b of banks) {
      const rs = records.filter(r => r.bank === b && r.date <= asOf && r.views?.[c]?.[h] != null).sort((x, y) => x.date.localeCompare(y.date));
      const last = rs.at(-1); if (!last || age(last.date) > maxAge[h]) continue;
      const prev = rs.at(-2);
      items.push({ bank: b, v: last.views[c][h], date: last.date, note: last.views[c].note, prev: prev ? prev.views[c][h] : null, prev_date: prev?.date || null });
    }
    cur[c][h] = { n: items.length, mean: items.length ? Math.round(items.reduce((a, x) => a + x.v, 0) / items.length * 100) / 100 : null, items };
  } }
  return cur;
}
export const labelOf = s => s == null ? 'dati_insufficienti' : s >= 0.75 ? 'rialzista' : s <= -0.75 ? 'ribassista' : 'neutrale';

/** Bias di coppia = consenso BASE − consenso QUOTATA. Con una sola valuta coperta usa quella (segno corretto) e lo dichiara. */
export function pairBankBias(cons, b, q) {
  const out = {};
  for (const h of HORIZONS) {
    const A = cons[b]?.[h], B = cons[q]?.[h];
    let score = null, basis = null;
    if (A?.n && B?.n) { score = A.mean - B.mean; basis = `${b} ${sg(A.mean)} (${nbk(A.n)}) − ${q} ${sg(B.mean)} (${nbk(B.n)})`; }
    else if (A?.n) { score = A.mean; basis = `solo view su ${b} (${nbk(A.n)})`; }
    else if (B?.n) { score = -B.mean; basis = `solo view su ${q} (${nbk(B.n)})`; }
    const nb = (A?.n || 0) + (B?.n || 0);
    out[h] = { score: score == null ? null : Math.round(score * 100) / 100, label: nb >= 2 ? labelOf(score) : 'dati_insufficienti', basis, n: nb };
  }
  return out;
}
const sg = v => v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(2);
const nbk = n => `${n} ${n === 1 ? "banca" : "banche"}`;

/** Idee aperte sulla coppia (diretta o inversa), una per banca: dall'ultimo report di ciascuna banca. */
export function pairIdeas(records, pair, asOf, maxAgeDays = 35) {
  const inv = pair.slice(3) + pair.slice(0, 3), out = [], closed = [];
  for (const b of [...new Set(records.map(r => r.bank))]) {
    const rs = records.filter(r => r.bank === b && r.date <= asOf).sort((x, y) => x.date.localeCompare(y.date));
    for (const r of rs) for (const i of r.ideas || []) if ((i.pair === pair || i.pair === inv) && i.status === 'chiusa') closed.push({ bank: b, date: r.date, ...i, pair_dir: dirFor(i, pair) });
    const last = rs.at(-1); if (!last || (Date.parse(asOf) - Date.parse(last.date)) / 864e5 > maxAgeDays) continue;
    for (const i of last.ideas || []) {
      if (i.pair !== pair && i.pair !== inv) continue; if (i.status === 'chiusa') continue;
      let opened = i.opened || (i.status === 'nuova' ? last.date : null);
      if (!opened) for (let k = rs.length - 2; k >= 0; k--) { const p = (rs[k].ideas || []).find(x => x.pair === i.pair && x.direction === i.direction && x.status !== 'chiusa'); if (!p) break; opened = p.opened || rs[k].date; if (p.status === 'nuova') break; }
      out.push({ bank: b, report_date: last.date, report: last.title, ...i, pair_dir: dirFor(i, pair), opened, status_text: i.status === 'nuova' ? `nuova il ${it(last.date)}` : opened ? `confermata, aperta il ${it(opened)}` : 'confermata (apertura non in archivio)' });
    }
  }
  return { open: out.sort((x, y) => (x.source === 'modello') - (y.source === 'modello')), closed: closed.slice(-10) };
}
const dirFor = (i, pair) => (i.pair === pair ? 1 : -1) * (i.direction === 'long' ? 1 : -1);

/** Revisioni di view (ultimo report vs precedente della stessa banca) che toccano le due valute. */
export function revisions(cons, ccys) {
  const out = [];
  for (const c of ccys) for (const h of HORIZONS) for (const x of cons[c]?.[h]?.items || []) if (x.prev != null && x.prev !== x.v) out.push({ bank: x.bank, ccy: c, h, from: x.prev, to: x.v, date: x.date, text: `${x.bank}: ${c} ${H_LABEL[h].toLowerCase()} da ${sg(x.prev).replace('.00', '')} a ${sg(x.v).replace('.00', '')} (${it(x.date)})` });
  return out;
}

/** Dove tassi a breve e COT confermano o contraddicono il bias delle banche. Tattico ↔ tassi 5 sedute, 1–3 mesi ↔ tassi 20 sedute. */
export function confirmations(bias, card) {
  const conf = [], contra = [];
  const map = { tattico: 5, m1_3: 20 };
  for (const [h, rh] of Object.entries(map)) {
    const bl = bias[h]?.label; if (!['rialzista', 'ribassista'].includes(bl)) continue;
    const st = card.horizons?.[rh]?.status; if (!st || st === 'dati_insufficienti') { contra.push(`Tassi a ${rh} sedute non disponibili per verificare la lettura ${H_LABEL[h].toLowerCase()} delle banche.`); continue; }
    if (st === bl) conf.push(`Banche ${H_LABEL[h].toLowerCase()} ${bl}, tassi a ${rh} sedute ${st}.`);
    else contra.push(`Banche ${H_LABEL[h].toLowerCase()} ${bl}, tassi a ${rh} sedute ${st}${card.horizons[rh].z != null ? ` (z ${card.horizons[rh].z})` : ''}.`);
  }
  const ref = ['tattico', 'm1_3'].map(h => bias[h]?.label).find(l => l === 'rialzista' || l === 'ribassista');
  const cb = card.cot?.[card.base], cq = card.cot?.[card.quote];
  if (ref && cb && cq && cb.prev_net_pct_oi != null && cq.prev_net_pct_oi != null) {
    const d = ref === 'rialzista' ? 1 : -1, flow = (cb.net_pct_oi - cb.prev_net_pct_oi) - (cq.net_pct_oi - cq.prev_net_pct_oi);
    const t = `COT al ${it(cb.report_date)}: flussi speculativi verso ${flow > 0 ? card.base : card.quote} (${flow > 0 ? '+' : ''}${flow.toFixed(1)} pt di OI netto)`;
    (Math.sign(flow) === d ? conf : contra).push(t + (Math.sign(flow) === d ? ', coerenti con le banche.' : ', contrari alle banche.'));
    const fav = d > 0 ? cb : cq; if (fav.percentile >= 90) contra.push(`COT: long su ${fav.ccy} già al ${fav.percentile}° percentile, posizionamento affollato.`);
  }
  return { conf, contra };
}

/** Pacchetto completo per la dashboard. */
export function buildBankLayer(records, asOf, cards, maxAge) {
  const cons = bankConsensus(records, asOf, maxAge);
  const byPair = {};
  for (const c of cards) {
    const bias = pairBankBias(cons, c.base, c.quote);
    const ideas = pairIdeas(records, c.pair, asOf);
    byPair[c.pair] = { bias, ideas, revisions: revisions(cons, [c.base, c.quote]), ...confirmations(bias, c) };
  }
  const banks = [...new Set(records.map(r => r.bank))].map(b => { const r = records.filter(x => x.bank === b).sort((x, y) => x.date.localeCompare(y.date)).at(-1); return { bank: b, last_date: r.date, title: r.title, summary: r.summary, reports: records.filter(x => x.bank === b).length }; });
  return { as_of: asOf, currencies: cons, pairs: byPair, banks, count: records.length };
}
