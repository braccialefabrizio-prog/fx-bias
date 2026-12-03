// View delle banche. Ogni domenica l'attività che legge i PDF su Google Drive scrive due esportazioni:
//  - interna  (ReportBanche/interno, privata): include note di estrazione e ID dei PDF, non lascia mai Drive;
//  - pubblica (ReportBanche/pubblico, condivisa con link): solo view e motivazioni destinate al sito.
// Qui: scelta dell'esportazione pubblica valida più recente, controllo di riservatezza, validazione,
// consenso per valuta e orizzonte, bias di coppia, idee aperte, revisioni e confronto con tassi e COT.
// Se l'esportazione nuova è difettosa resta in uso l'ultima copia valida. I PDF non passano mai da qui.
import path from 'node:path';
import { DATA, readJson, writeJson } from './store.js';
import { sanitizeCbPricing } from './mpp.js';

export const HORIZONS = ['tattico', 'm1_3', 'm6_12'];
export const H_LABEL = { tattico: 'Tattico (giorni–4 settimane)', m1_3: '1–3 mesi', m6_12: '6–12 mesi' };
const CCY = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const CACHE = () => path.join(DATA(), 'bank_views.json');
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const vOk = v => v == null || [-2, -1, 0, 1, 2].includes(v);
const it = d => String(d || '').split('-').reverse().join('/');

export const PUBLIC_SCHEMA = 'bank_views_pubblico/2';
export const PUBLIC_NAME = /^bank_views_pubblico_(\d{8}-\d{4})\.json$/;
const SRC = 'View banche (Drive)';
const DL = id => `https://drive.google.com/uc?export=download&id=${id}`;
// Campi che possono stare solo nell'esportazione interna.
const INTERNAL_KEYS = ['note_interne', 'notes', 'drive_file_id', 'file_id', 'fileId', 'source_file', 'pdf', 'pdf_name', 'estratto', 'excerpt'];
const IDEA_KEYS = ['pair', 'direction', 'status', 'source', 'model_name', 'instrument', 'entry', 'target', 'stop', 'expiry', 'horizon', 'opened', 'result', 'motivo_sito'];

/** Controllo di riservatezza su un'esportazione pubblica: nessun campo interno, link, nome di PDF o ID di file. */
export function privacyCheck(j) {
  const bad = [];
  const walk = (o, p) => {
    if (Array.isArray(o)) return o.forEach((v, i) => walk(v, `${p}[${i}]`));
    if (o && typeof o === 'object') return Object.entries(o).forEach(([k, v]) => { if (INTERNAL_KEYS.includes(k)) bad.push(`campo interno ${p}.${k}`); walk(v, `${p}.${k}`); });
    if (typeof o !== 'string') return;
    if (/https?:\/\/|drive\.google|docs\.google|www\./i.test(o)) bad.push(`link in ${p}`);
    if (/\.pdf\b/i.test(o)) bad.push(`nome di PDF in ${p}`);
    if (/(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])\b[A-Za-z0-9_-]{25,}\b/.test(o)) bad.push(`possibile ID di file in ${p}`);
  };
  walk(j, '');
  return bad;
}

/** Converte un record interno (o del formato 1) nel record pubblico: solo campi destinati al sito. */
export function toPublicRecord(r) {
  const views = {};
  for (const [c, v] of Object.entries(r.views || {})) {
    if (!CCY.includes(c)) continue;
    views[c] = { tattico: v?.tattico ?? null, m1_3: v?.m1_3 ?? null, m6_12: v?.m6_12 ?? null, motivo_sito: String(v?.motivo_sito ?? v?.note ?? '').slice(0, 200) };
  }
  const ideas = (r.ideas || []).map(x => Object.fromEntries(IDEA_KEYS.filter(k => x?.[k] !== undefined).map(k => [k, x[k]])));
  return { bank: r.bank, series: r.series ?? null, title: r.title ?? '', date: r.date, retrieved_at: r.retrieved_at ?? null, views, ideas,
    forecasts: Array.isArray(r.forecasts) ? r.forecasts : [], central_banks: r.central_banks || {}, cb_pricing: sanitizeCbPricing(r.cb_pricing), sintesi_sito: String(r.sintesi_sito ?? r.summary ?? '').slice(0, 600) };
}
const recKey = r => `${r.bank}|${r.title}|${r.date}`;
/** Unisce l'archivio già acquisito con i report nuovi: chiave ID del PDF se c'è, altrimenti banca|titolo|data; vince la versione più recente. */
export function mergeReports(prev = [], fresh = []) {
  const out = new Map();
  for (const r of [...prev, ...fresh]) {
    const k = r.drive_file_id ? `id:${r.drive_file_id}` : recKey(r);
    const alt = [...out.entries()].find(([, x]) => recKey(x) === recKey(r))?.[0];
    if (alt && alt !== k) out.delete(alt);
    out.set(k, r);
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.bank.localeCompare(b.bank));
}
/** Esportazione pubblica completa; lancia errore se non supera riservatezza e validazione. */
export function buildPublicExport(records, generatedAt = new Date().toISOString()) {
  const reports = records.map(toPublicRecord);
  const j = { schema: PUBLIC_SCHEMA, tipo: 'pubblico', generated_at: generatedAt, report_count: reports.length, reports };
  const priv = privacyCheck(j); if (priv.length) throw new Error('riservatezza: ' + priv.slice(0, 5).join('; '));
  const { records: ok, errors } = validateBankViews(j);
  if (errors.length || ok.length !== reports.length) throw new Error(`validazione: ${errors.length} record non validi, ${reports.length - ok.length} scartati`);
  return j;
}

/** Elenco dei file di una cartella Drive condivisa con link (pagina embeddedfolderview, senza chiavi API). */
export function parseFolderListing(html) {
  const files = new Map();
  for (const m of String(html).matchAll(/id="entry-([A-Za-z0-9_-]{20,})"[\s\S]*?class="flip-entry-title">([^<]+)</g)) files.set(m[1], m[2].trim());
  for (const m of String(html).matchAll(/\/file\/d\/([A-Za-z0-9_-]{20,})\/[^"]*"[^>]*>[\s\S]{0,600}?flip-entry-title">([^<]+)</g)) if (!files.has(m[1])) files.set(m[1], m[2].trim());
  return [...files].map(([id, name]) => ({ id, name: name.replace(/&amp;/g, '&') }));
}

/** Scarica e verifica una singola esportazione; restituisce i record o lancia l'errore che la rende inutilizzabile. */
async function tryExport(http, url, minCount, requireSchema = false) {
  const text = await http(url);
  if (/^\s*</.test(text)) throw new Error('Drive ha restituito una pagina HTML (file non condiviso o link errato)');
  let j; try { j = JSON.parse(text); } catch { throw new Error('JSON non leggibile'); }
  if (requireSchema && !j.schema) throw new Error('manca lo schema dell\'esportazione pubblica');
  if (j.schema && j.schema !== PUBLIC_SCHEMA) throw new Error(`schema sconosciuto ${j.schema}`);
  if (j.schema) {
    if (j.tipo !== 'pubblico') throw new Error('non è un\'esportazione pubblica');
    const priv = privacyCheck(j); if (priv.length) throw new Error('contiene dati interni: ' + priv.slice(0, 3).join('; '));
  }
  const { records, errors } = validateBankViews(j);
  if (!records.length) throw new Error('nessun record valido');
  if (j.schema && errors.length) throw new Error(`${errors.length} record non validi`);
  if (minCount && records.length < Math.floor(minCount * 0.8)) throw new Error(`archivio ridotto (${records.length} report contro ${minCount} dell'ultima copia valida): esportazione non cumulativa`);
  return { j, records, errors };
}

/**
 * Sceglie l'esportazione pubblica valida più recente nella cartella condivisa; se le più recenti sono difettose
 * scende a quelle precedenti; se nulla è utilizzabile resta l'ultima copia valida salvata. Il link al singolo
 * file (url) resta come ripiego per la transizione dal formato 1.
 */
export async function fetchBankViews(cfgBank, http, log = console.log) {
  if (!cfgBank?.folder_id && !cfgBank?.url) return { source: SRC, status: 'non configurato', message: 'manca la cartella pubblica (folder_id) o il link al file in config/sources.json' };
  const cache = readJson(CACHE(), null);
  const minCount = cache?.reports?.length || 0;
  const skipped = [];
  const save = (records, j, from) => {
    writeJson(CACHE(), { fetched_at: new Date().toISOString(), updated_at: j.generated_at || j.updated_at || null, source: from, reports: records });
    return { source: SRC, status: 'ok', rows: records.length, last: records.map(r => r.date).sort().at(-1), file: from.name || 'link singolo',
      message: [skipped.length && `scartati: ${skipped.join(' · ')}`].filter(Boolean).join(' ') || undefined };
  };
  if (cfgBank.folder_id) {
    try {
      const html = await http(`https://drive.google.com/embeddedfolderview?id=${cfgBank.folder_id}`);
      const cands = parseFolderListing(html).filter(f => PUBLIC_NAME.test(f.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 6);
      if (!cands.length) skipped.push('cartella senza esportazioni bank_views_pubblico_AAAAMMGG-HHMM.json');
      for (const f of cands) {
        try { const { records, j } = await tryExport(http, DL(f.id), minCount, true); return save(records, j, { id: f.id, name: f.name }); }
        catch (e) { skipped.push(`${f.name}: ${e.message}`); log('View banche: scarto', f.name, e.message); }
      }
    } catch (e) { skipped.push(`cartella non leggibile: ${e.message}`); log('View banche: cartella non leggibile', e.message); }
  }
  // il link singolo serve solo finché la cartella non ha mai fornito un'esportazione: dopo non deve sostituire una copia più recente
  if (cfgBank.url && !cache?.source?.id) {
    try { const { records, j } = await tryExport(http, cfgBank.url, minCount); return save(records, j, { id: null, name: 'link singolo (formato 1)' }); }
    catch (e) { skipped.push(`link singolo: ${e.message}`); }
  }
  const msg = skipped.join(' · ');
  log('ERRORE view banche', msg);
  return { source: SRC, status: 'errore', message: msg, fallback: cache ? `in uso l'ultima copia valida (${cache.source?.name || 'link singolo'}, ${cache.reports.length} report)` : 'nessuna copia valida disponibile' };
}
export const loadBankViews = () => readJson(CACHE(), { reports: [] }).reports || [];
export const loadBankViewsMeta = () => { const c = readJson(CACHE(), null); return c ? { file: c.source?.name || null, fetched_at: c.fetched_at, updated_at: c.updated_at } : null; };

/** Tiene solo i record con struttura corretta; accetta il formato pubblico 2 (motivo_sito, sintesi_sito) e il formato 1. */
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
      o.note = String(v?.motivo_sito ?? v?.note ?? '').slice(0, 200); views[c] = o;
    }
    const ideas = (Array.isArray(r?.ideas) ? r.ideas : []).map(x => ({ ...x, pair: String(x?.pair || '').toUpperCase().replace(/[^A-Z]/g, ''), direction: String(x?.direction || '').toLowerCase() }))
      .filter(x => x.pair.length === 6 && CCY.includes(x.pair.slice(0, 3)) && CCY.includes(x.pair.slice(3)) && ['long', 'short'].includes(x.direction));
    if (e.length) { errors.push({ i, bank: r?.bank, errors: e }); continue; }
    records.push({ bank: String(r.bank), series: r.series || null, title: String(r.title || r.series || ''), date: r.date, retrieved_at: r.retrieved_at || null, views, ideas,
      forecasts: Array.isArray(r.forecasts) ? r.forecasts : [], central_banks: r.central_banks || {}, cb_pricing: sanitizeCbPricing(r.cb_pricing), summary: String(r.sintesi_sito ?? r.summary ?? '').slice(0, 600) });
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
