// Connettori alle fonti. Ogni parser è separato dal download per poterlo testare con dati reali salvati.
import { f2Release } from './rate-calendar.js';
import { dailyCloses } from './dukascopy.js';
import { boeYields, snbYields } from './sovereign-yields.js';
import { availableAt, parseCsv, csvObjects, toNum, addDays } from './util.js';

const UA = { 'User-Agent': 'fx-bias/1.0 (+github actions; uso personale di ricerca)', Accept: '*/*' };
export async function http(url, { as = 'text', headers = {}, tries = 2, timeoutMs = 60000 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return as === 'json' ? await r.json() : as === 'buf' ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) { err = e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
  }
  throw new Error(`${new URL(url).host}: ${err.message}`);
}
const MON = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const isoFromDMonY = s => { const m = String(s).trim().match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})$/); return m ? `${m[3]}-${String(MON[m[2][0].toUpperCase() + m[2].slice(1, 3).toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; };
const isoFromSlash = s => { const m = String(s).trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null; };
const withAvail = (rows, publish) => rows.filter(r => r.d && r.v != null).map(r => ({ ...r, avail: availableAt(r.d, publish) }));

/* ---------- parser ---------- */
export function parseEcbCsv(text) {
  return csvObjects(text).map(r => ({ key: r.KEY, cur: r.CURRENCY, d: r.TIME_PERIOD, v: toNum(r.OBS_VALUE) })).filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.d));
}
export function parseFredCsv(text, id) {
  const rows = csvObjects(text); const dk = rows.length && ('observation_date' in rows[0] ? 'observation_date' : 'DATE');
  return rows.map(r => ({ d: r[dk], v: toNum(r[id]) }));
}
/** BCRP: { periods: [{ name: '02.Dic.26', values: ['3658.29'] }] }. Valori 'n.d.' = mancanti. Il server può dichiarare HTML anche per un JSON valido. */
const MES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
export function parseBcrp(body) {
  const j = typeof body === 'string' ? JSON.parse(body.replace(/^\uFEFF/, '').trim()) : body;
  if (!Array.isArray(j?.periods)) throw new Error('BCRP: risposta priva di periodi');
  return j.periods.map(p => {
    const m = String(p.name).trim().match(/^(\d{1,2})\.([A-Za-z]{3})\.(\d{2,4})$/), mo = m && MES[m[2].toLowerCase()];
    if (!mo) return null;
    const yy = Number(m[3]), y = m[3].length === 2 ? yy + (yy >= 97 ? 1900 : 2000) : yy;
    const v = toNum(p.values?.[0]);
    return { d: `${y}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}`, v: v > 0 ? v : null };
  }).filter(r => r && r.v != null);
}
export function parseBcrpCsv(body) {
  const text = body.replace(/^\uFEFF/, '').replace(/<br\s*\/?>/gi, '\n');
  if (/<[!a-z]/i.test(text)) throw new Error('BCRP: pagina HTML al posto del CSV');
  const [header, ...data] = parseCsv(text, ',');
  if (!/oro.*londres/i.test(header?.[1] || '')) throw new Error('BCRP: intestazione oro assente');
  return parseBcrp({ periods: data.map(([name, value]) => ({ name, values: [value] })) });
}
export async function fetchGold(g, from, today, read = http) {
  const rows = new Map(), bootstrap = !from, first = from || g.history_start, ranges = [];
  for (let start = first; start <= today;) {
    const yearEnd = start.slice(0, 4) + '-12-31', end = yearEnd < today ? yearEnd : today;
    ranges.push([start, end]);
    start = addDays(end, 1);
  }
  const url = (start, end, format) => g.url.replace('/json/', '/' + format + '/').replace('{series}', g.series).replace('{from}', start).replace('{to}', end);
  const collect = (data, start, end) => {
    const chunk = data.filter(r => r.d >= start && r.d <= end);
    if (!chunk.length && end >= addDays(start, 14)) throw new Error('BCRP senza quotazioni dal ' + start + ' al ' + end);
    for (const r of chunk) rows.set(r.d, r);
  };
  let format = 'JSON';
  try {
    for (const [start, end] of ranges) collect(parseBcrp(await read(url(start, end, 'json'), { timeoutMs: 20000 })), start, end);
  } catch {
    // Il CSV ufficiale BCRP può coprire lo storico anche quando una risposta JSON manca.
    const data = parseBcrpCsv(await read(url(first, today, 'csv'), { timeoutMs: 20000 }));
    for (const [start, end] of ranges) collect(data, start, end);
    format = 'CSV BCRP';
  }
  if (!rows.size) throw new Error('BCRP: nessuna quotazione numerica');
  const seen = new Date().toISOString();
  const obs = [...rows.values()].sort((a, b) => a.d.localeCompare(b.d)).map(r => {
    const estimate = bootstrap ? availableAt(r.d, g.publish) : seen;
    return { ...r, avail: estimate < seen ? estimate : seen };
  });
  return { id: 'ctx.GOLD', meta: { source: `${g.provider} – ${g.label}`, unit: 'USD/oncia', desc: 'Oro (Londra, USD)', attribution: g.attribution, bcrpHistoryFrom: g.history_start, format }, obs };
}
export function parseFredApi(json) { return (json.observations || []).map(o => ({ d: o.date, v: toNum(o.value) })); }
export function parseBoc(json, id) { return (json.observations || []).map(o => ({ d: o.d, v: toNum(o[id]?.v) })); }
export function parseMof(text, column = '2Y') {
  const rows = parseCsv(text, ','); const hi = rows.findIndex(r => /^date$/i.test(r[0]?.trim()));
  if (hi < 0) throw new Error('MOF: intestazione non trovata');
  const c2 = rows[hi].findIndex(x => x.trim() === column); if (c2 < 0) throw new Error('MOF: colonna ' + column + ' assente');
  return rows.slice(hi + 1).map(r => ({ d: isoFromSlash(r[0]), v: toNum(r[c2]) }));
}
export function parseRba(text, id) {
  const rows = parseCsv(text, ','); const si = rows.findIndex(r => /^series id$/i.test(r[0]?.trim()));
  if (si < 0) throw new Error('RBA: riga Series ID non trovata');
  const c = rows[si].findIndex(x => x.trim() === id); if (c < 0) throw new Error('RBA: serie ' + id + ' assente');
  return rows.slice(si + 1).map(r => ({ d: isoFromDMonY(r[0]), v: toNum(r[c]) }));
}
/**
 * RBA F1 (mercato monetario, giornaliera): sceglie la prima colonna, in ordine di preferenza, il cui titolo contiene tutte le parole
 * indicate e che ha un valore negli ultimi 30 giorni. Così un cambio di codice o una serie sospesa non rompono il download.
 */
/** BIS SDMX CSV: colonne TIME_PERIOD (AAAA-MM) e OBS_VALUE. Ogni mese diventa noto `lagDays` dopo la sua fine. */
export function parseBisCsv(text, lagDays = 20) {
  const rows = parseCsv(text, ','), h = rows[0]?.map(x => String(x).trim().toUpperCase()) || [];
  const ti = h.indexOf('TIME_PERIOD'), vi = h.indexOf('OBS_VALUE');
  if (ti < 0 || vi < 0) throw new Error('BIS: colonne TIME_PERIOD/OBS_VALUE assenti');
  return rows.slice(1).map(r => {
    const m = String(r[ti] || '').match(/^(\d{4})-(\d{2})$/), v = toNum(r[vi]); if (!m || v == null) return null;
    const end = new Date(Date.UTC(+m[1], +m[2], 0)), d = end.toISOString().slice(0, 10);
    return { d, v, avail: new Date(end.getTime() + lagDays * 864e5).toISOString() };
  }).filter(Boolean);
}
export function parseRbaF1(text, prefs) {
  const match = (title, words) => words.every(w => new RegExp(w, 'i').test(title));
  const rows = parseCsv(text, ','), ti = rows.findIndex(r => /^title$/i.test(r[0]?.trim())), si = rows.findIndex(r => /^series id$/i.test(r[0]?.trim()));
  if (ti < 0 || si < 0) throw new Error('RBA F1: righe Title/Series ID non trovate');
  const data = rows.slice(si + 1).map(r => ({ d: isoFromDMonY(r[0]), r })).filter(x => x.d);
  const lastDay = data.map(x => x.d).sort().at(-1), recentFrom = lastDay ? addDays(lastDay, -30) : '';
  for (const words of prefs) {
    for (let c = 1; c < rows[ti].length; c++) {
      const title = rows[ti][c] || '';
      if (!match(title, words)) continue;
      const out = data.map(x => ({ d: x.d, v: toNum(x.r[c]) })).filter(x => x.v != null);
      if (!out.some(x => x.d >= recentFrom)) continue;
      out.column = { how: `${title.trim()} (${rows[si][c]?.trim()})` };
      return out;
    }
  }
  const seen = rows[ti].slice(1).filter(t => /swap|bill|note|ois/i.test(t || '')).map(t => t.trim());
  throw new Error('RBA F1: nessuna colonna attiva. Titoli disponibili: ' + (seen.join(' · ') || 'nessuno con swap/bill/note'));
}
export function parseSnb(text, dim) {
  const rows = parseCsv(text, ';'); const hi = rows.findIndex(r => /^date$/i.test(r[0]?.trim()));
  if (hi < 0) throw new Error('SNB: intestazione non trovata');
  return rows.slice(hi + 1).filter(r => r[1]?.trim() === dim).map(r => ({ d: r[0].trim().length === 7 ? null : r[0].trim(), v: toNum(r[2]) }));
}
export function parseBoe(text, code) {
  const rows = csvObjects(text, ',');
  return rows.map(r => ({ d: isoFromDMonY(r.DATE), v: toNum(r[code]) }));
}
export async function parseRbnz(buf, id, years = 2) {
  const XLSX = (await import('xlsx')).default;
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
  const ws = wb.Sheets.Data || wb.Sheets[wb.SheetNames[0]];
  return rbnzFromRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }), id, years);
}
/** Tabella B2: cerca la colonna per codice serie; se manca, per intestazione "2 year" sotto i titoli di Stato. */
export function rbnzFromRows(rows, id, years = 2) {
  const si = rows.findIndex(r => /series id/i.test(String(r?.[0] ?? '')));
  if (si < 0) throw new Error('RBNZ: riga Series Id non trovata');
  let c = id ? rows[si].findIndex(x => String(x ?? '').trim() === id) : -1, how = 'codice ' + id;
  const head = rows.slice(0, si).map(r => { const out = []; let last = ''; for (let k = 0; k < (r?.length || 0); k++) { const v = String(r[k] ?? '').trim(); if (v) last = v; out.push(k ? last : v); } return out; });
  if (c < 0) {
    const width = rows[si].length;
    for (let k = 1; k < width; k++) {
      const txt = head.map(r => r[k] || '').join(' | ');
      if (/government bond/i.test(txt) && new RegExp(`(^|\\|)\\s*${years}\\s*-?\\s*y(ea)?rs?\\b`, 'i').test(txt)) { c = k; how = `intestazione "${txt}" (codice ${rows[si][k]})`; break; }
    }
  }
  if (c < 0) { const cand = rows[si].map((x, k) => k && /2/.test(head.map(r => r[k] || '').join(' ')) ? `${x}: ${head.map(r => r[k] || '').filter(Boolean).join(' / ')}` : null).filter(Boolean).slice(0, 12); throw new Error('RBNZ: colonna 2 anni non trovata. Candidati: ' + cand.join(' ; ')); }
  const toIso = v => v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'number' ? new Date(Date.UTC(1899, 11, 30) + v * 864e5).toISOString().slice(0, 10) : null;
  const out = rows.slice(si + 1).map(r => ({ d: toIso(r?.[0]), v: toNum(r?.[c]) })).filter(r => r.d);
  out.column = { index: c, id: rows[si][c], how };
  return out;
}
export function parseCftc(json, contracts, publish, overrides = {}) {
  const byCode = Object.fromEntries(Object.entries(contracts).map(([c, k]) => [k, c]));
  return json.map(r => {
    const ccy = byCode[r.cftc_contract_market_code]; if (!ccy) return null;
    const d = String(r.report_date_as_yyyy_mm_dd).slice(0, 10);
    const L = toNum(r.noncomm_positions_long_all), S = toNum(r.noncomm_positions_short_all), OI = toNum(r.open_interest_all);
    return { ccy, report_date: d, available_at: overrides[d] || availableAt(d, publish), long: L, short: S, net: L - S, oi: OI,
      d_long: toNum(r.change_in_noncomm_long_all), d_short: toNum(r.change_in_noncomm_short_all), market: r.market_and_exchange_names, source: 'CFTC Legacy Futures Only' };
  }).filter(Boolean);
}
/** CFTC TFF: leveraged funds (hedge fund/CTA) e asset manager, netti e in % dell'open interest. */
export function parseTff(json, contracts, publish, overrides = {}) {
  const byCode = Object.fromEntries(Object.entries(contracts).map(([c, k]) => [k, c]));
  return (json || []).map(r => {
    const ccy = byCode[r.cftc_contract_market_code]; if (!ccy) return null;
    const d = String(r.report_date_as_yyyy_mm_dd).slice(0, 10), n = k => toNum(r[k]);
    const oi = n('open_interest_all'), lev = n('lev_money_positions_long') - n('lev_money_positions_short'), am = n('asset_mgr_positions_long') - n('asset_mgr_positions_short');
    if (!Number.isFinite(oi) || !oi || !Number.isFinite(lev) || !Number.isFinite(am)) return null;
    return { ccy, report_date: d, available_at: overrides[d] || availableAt(d, publish), oi, lev_net: lev, am_net: am, lev_pct_oi: Math.round(lev / oi * 1e4) / 100, am_pct_oi: Math.round(am / oi * 1e4) / 100, source: 'CFTC TFF Futures Only' };
  }).filter(Boolean);
}
export function parseForexFactory(json, fetchedAt) {
  const CC = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
  return (json || []).filter(e => CC.includes(e.country)).map(e => {
    const t = new Date(e.date).toISOString();
    return { id: `${e.country}|${e.title}|${t}`, ccy: e.country, title: e.title, time_utc: t, impact: String(e.impact || '').toLowerCase(),
      consensus: e.forecast || null, previous: e.previous || null,
      // il consenso conta solo se visto prima dell'uscita del dato
      consensus_seen_at: e.forecast && fetchedAt < t ? fetchedAt : null, source: 'Forex Factory' };
  });
}
export function parseMyfxbook(json, fetchedAt) {
  return (json.symbols || []).map(s => ({ pair: String(s.name).toUpperCase(), long_pct: toNum(s.longPercentage), short_pct: toNum(s.shortPercentage), time_utc: fetchedAt, source: 'Myfxbook community outlook (API)', time_note: 'orario = momento della lettura: il provider non pubblica l’orario del dato' }));
}

/* ---------- download ---------- */
export async function fetchAll(cfg, src, { start, yieldStarts = {}, frontStarts = {}, goldStart = null, copperStart = null, tffStart = null, dukaFetcher = null, env = process.env, log = console.log }) {
  const out = { series: [], cot: [], cotTff: [], events: [], retail: [], health: [] };
  const ok = (name, info) => out.health.push({ source: name, status: 'ok', ...info });
  const ko = (name, e, extra = {}) => { out.health.push({ source: name, status: 'errore', message: String(e.message || e).slice(0, 300), ...extra }); log('ERRORE', name, e.message); };
  const fetchedAt = new Date().toISOString();

  // Cambi BCE (riferimento delle 16:00 CET), tutte le valute contro EUR
  try {
    const rows = parseEcbCsv(await http(src.fx.url.replace('{start}', start)));
    for (const c of cfg.currencies.filter(c => c !== 'EUR')) {
      const obs = withAvail(rows.filter(r => r.cur === c), src.fx.publish);
      out.series.push({ id: `fx.${c}`, meta: { source: 'BCE, tassi di riferimento', unit: `${c} per 1 EUR`, desc: `EUR/${c} fixing BCE`, verifica: src.fx.verifica }, obs });
    }
    ok('BCE cambi', { rows: rows.length, last: rows.at(-1)?.d });
  } catch (e) { ko('BCE cambi', e); }

  // Rendimenti a 2 anni (proxy2y) e tassi a breve a circa 1 anno (metodo "ois": OIS dove la banca centrale lo pubblica,
  // altrimenti titoli di Stato o bill a 1 anno). Stessi fornitori, scadenza diversa.
  // Un unico B2 per entrambi i tenori. Usa il link dell'indice pubblico
  // della banca e conserva il file già importato se il download fallisce.
  const downloads = new Map();
  const book = url => {
    if (!downloads.has(url)) downloads.set(url, http(url, {as:'buf',tries:1,timeoutMs:20000}));
    return downloads.get(url);
  };
  const blocks = [{ key: 'yields2y', prefix: 'y2.', tag: '2y', starts: yieldStarts, fallback: 'import CSV yields_2y', desc: c => `Rendimento governativo 2 anni ${c}`, proxy: true },
    { key: 'front1y', prefix: 'ois.', tag: 'breve', starts: frontStarts, fallback: 'import CSV ois', desc: c => `Tasso a breve (circa 1 anno) ${c}`, proxy: false }];
  for (const B of blocks) for (const [c, s] of Object.entries(src[B.key] || {}).filter(([k]) => !k.startsWith('_'))) {
    const name = `${s.provider} ${B.tag} ${c}`;
    try {
      const from = B.starts[c] || start;
      const today = fetchedAt.slice(0, 10);
      let rows;
      if (s.provider === 'FRED') rows = await fred(s.series, from, env);
      else if (s.provider === 'ECB_YC') rows = parseEcbCsv(await http(`https://data-api.ecb.europa.eu/service/data/${s.series}?format=csvdata&startPeriod=${from}`));
      else if (s.provider === 'BOC') rows = parseBoc(await http(`https://www.bankofcanada.ca/valet/observations/${s.series}/json?start_date=${from}`, { as: 'json' }), s.series);
      else if (s.provider === 'MOF') {
        const base = 'https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/';
        const history = from < addDays(today, -45) ? parseMof(await http(base + 'historical/jgbcme_all.csv'), s.column || '2Y') : [];
        const recent = parseMof(await http(base + 'jgbcme.csv'), s.column || '2Y');
        rows = [...new Map([...history, ...recent].filter(r => r.d && r.v != null).map(r => [r.d, r])).values()];
      }
      else if (s.provider === 'RBA') rows = parseRba(await http('https://www.rba.gov.au/statistics/tables/csv/f2-data.csv'), s.series);
      else if (s.provider === 'RBA_F1') rows = parseRbaF1(await http('https://www.rba.gov.au/statistics/tables/csv/f1-data.csv'), s.prefer);
      else if (s.provider === 'SNB') rows = await snbYields(http, s.cube, from, s.tenor || '2J', today);
      else if (s.provider === 'BOE') rows = await boeYields(http, from, today, { curve: s.curve || 'nominal', tenor: s.tenor || 2 });
      else if (s.provider === 'RBNZ') {
        try { rows = await parseRbnz(await book(s.url), s.series, s.years || 2); }
        catch (e) {
          if (!s.url.startsWith('https://rbnz.govt.nz/')) throw e;
          rows = await parseRbnz(await book(s.url.replace('https://rbnz.govt.nz/', 'https://www.rbnz.govt.nz/')), s.series, s.years || 2);
        }
        if (from < '2018-01-01') {
          try {
            const history = await parseRbnz(await http(s.archive, { as: 'buf' }), s.series, s.years || 2);
            rows.unshift(...history.filter(r => r.d < '2018-01-01'));
          } catch (e) { log('RBNZ archivio 1985–2017', e.message); }
        }
      }
      const col = rows.column; rows = rows.filter(r => r.d && r.d >= from && r.v != null).sort((a, b) => a.d.localeCompare(b.d)); rows.column = col;
      if (!rows.some(r => r.v != null)) throw new Error('nessun valore numerico');
      out.series.push({ id: B.prefix + c, meta: { source: s.label ? `${s.provider} – ${s.label}` : s.provider, unit: '% annuo', desc: B.desc(c), proxy: B.proxy, verifica: s.verifica, ...(rows.column?.cube ? { snbCube: rows.column.cube } : {}) }, obs: withAvail(rows, s.publish).map(o => ({
          ...o, x: {feed: rows.column?.cube || s.provider},
          ...(s.provider === 'RBA' && o.d >= '2023-12-29' ? {avail:f2Release(o.d)} : {})
        })) });
      ok(name, { rows: rows.length, last: rows.at(-1)?.d, ...(rows.column ? { message: 'colonna usata: ' + rows.column.how } : {}) });
    } catch (e) { ko(name, e, { fallback: s.provider === 'RBNZ' ? 'scarica hb2-daily-close.xlsx dal sito RBNZ e caricalo in data/imports' : B.fallback }); }
  }

  // Contesto: azionario, volatilità, petrolio (FRED)
  for (const id of Object.keys(src.fred_context)) {
    try { const rows = (await fred(id, start, env)).filter(r => r.d >= start); out.series.push({ id: `ctx.${id}`, meta: { source: 'FRED', unit: src.fred_context[id].unit, desc: id }, obs: withAvail(rows, { time: '09:00', tz: 'America/New_York', dayOffset: 1 }) }); ok('FRED ' + id, { rows: rows.length, last: rows.at(-1)?.d }); }
    catch (e) { ko('FRED ' + id, e); }
  }

  // Oro (BCRP), a blocchi annuali: una richiesta unica sull'intero storico non restituisce JSON utilizzabile
  if (src.gold) {
    try {
      const gold = await fetchGold(src.gold, goldStart, fetchedAt.slice(0, 10));
      out.series.push(gold);
      ok('BCRP oro', { rows: gold.obs.length, last: gold.obs.at(-1).d, message: gold.meta.format + '. ' + src.gold.nota });
    } catch (e) { ko('BCRP oro', e, { fallback: 'import CSV commodities (GOLD)' }); }
  }

  // Rame giornaliero da Dukascopy (sostituisce l'import CSV quando funziona)
  if (src.dukascopy?.copper) {
    const c = src.dukascopy.copper;
    try {
      const rows = await dailyCloses(c.instrument, copperStart || start, fetchedAt.slice(0, 10), dukaFetcher);
      if (!rows.length) throw new Error('nessuna barra giornaliera');
      out.series.push({ id: c.id, meta: { source: `${src.dukascopy.provider} – ${c.label}`, unit: 'USD/libbra', desc: 'Rame (Dukascopy)' }, obs: withAvail(rows, c.publish) });
      ok('Dukascopy rame', { rows: rows.length, last: rows.at(-1)?.d, message: 'ultima chiusura ' + rows.at(-1)?.d });
    } catch (e) { ko('Dukascopy rame', e, { fallback: 'import CSV commodities (COPPER)' }); }
  }

  // Cambio reale effettivo BIS (mensile, solo contesto)
  if (src.bis_reer) {
    let n = 0; const errs = [];
    for (const [c, cc] of Object.entries(src.bis_reer.codes)) {
      try { const rows = parseBisCsv(await http(src.bis_reer.url.replace('{cc}', cc)), src.bis_reer.lagDays); if (!rows.length) throw new Error('vuoto'); out.series.push({ id: 'reer.' + c, meta: { source: 'BIS – cambio reale effettivo, paniere ampio', unit: 'indice 2020=100', desc: 'REER ' + c }, obs: rows }); n++; }
      catch (e) { errs.push(`${c}: ${e.message}`); }
    }
    if (n) ok('BIS cambio reale', { rows: n, message: errs.length ? 'mancano ' + errs.join(' · ') : `${n} valute` }); else ko('BIS cambio reale', new Error(errs.join(' · ')), { fallback: 'contesto non disponibile' });
  }

  // COT CFTC Legacy Futures Only, non-commercial
  try {
    const codes = Object.values(src.cot.contracts).map(c => `'${c}'`).join(',');
    const sel = 'report_date_as_yyyy_mm_dd,cftc_contract_market_code,market_and_exchange_names,noncomm_positions_long_all,noncomm_positions_short_all,open_interest_all,change_in_noncomm_long_all,change_in_noncomm_short_all';
    const url = `https://publicreporting.cftc.gov/resource/${src.cot.dataset}.json?$select=${sel}&$where=${encodeURIComponent(`cftc_contract_market_code in(${codes}) AND report_date_as_yyyy_mm_dd >= '${start}'`)}&$order=report_date_as_yyyy_mm_dd&$limit=50000`;
    out.cot = parseCftc(await http(url, { as: 'json' }), src.cot.contracts, src.cot.publish, src.cot.publishOverrides);
    ok('CFTC COT', { rows: out.cot.length, last: out.cot.at(-1)?.report_date });
  } catch (e) { ko('CFTC COT', e); }

  // COT TFF: hedge fund (leveraged funds) e asset manager separati
  if (src.cot.tff) try {
    const codes = Object.values(src.cot.contracts).map(c => `'${c}'`).join(',');
    const sel = 'report_date_as_yyyy_mm_dd,cftc_contract_market_code,open_interest_all,lev_money_positions_long,lev_money_positions_short,asset_mgr_positions_long,asset_mgr_positions_short';
    const url = `https://publicreporting.cftc.gov/resource/${src.cot.tff.dataset}.json?$select=${sel}&$where=${encodeURIComponent(`cftc_contract_market_code in(${codes}) AND report_date_as_yyyy_mm_dd >= '${tffStart || start}'`)}&$order=report_date_as_yyyy_mm_dd&$limit=50000`;
    out.cotTff = parseTff(await http(url, { as: 'json' }), src.cot.contracts, src.cot.publish, src.cot.publishOverrides);
    ok('CFTC COT TFF', { rows: out.cotTff.length, last: out.cotTff.at(-1)?.report_date });
  } catch (e) { ko('CFTC COT TFF', e, { fallback: 'COT Legacy' }); }

  // Calendario (consenso e precedente)
  for (const u of src.calendar.urls) {
    try { const ev = parseForexFactory(await http(u, { as: 'json' }), fetchedAt); out.events.push(...ev); ok('Forex Factory', { rows: ev.length }); }
    catch (e) { ko('Forex Factory', e, { fallback: 'import CSV macro_releases' }); }
  }

  // Retail (solo con credenziali)
  if (env.MYFXBOOK_EMAIL && env.MYFXBOOK_PASSWORD) {
    try {
      const login = await http(`https://www.myfxbook.com/api/login.json?email=${encodeURIComponent(env.MYFXBOOK_EMAIL)}&password=${encodeURIComponent(env.MYFXBOOK_PASSWORD)}`, { as: 'json' });
      if (login.error) throw new Error('login rifiutato');
      const j = await http(`https://www.myfxbook.com/api/get-community-outlook.json?session=${encodeURIComponent(login.session)}`, { as: 'json' });
      out.retail = parseMyfxbook(j, fetchedAt);
      http(`https://www.myfxbook.com/api/logout.json?session=${encodeURIComponent(login.session)}`).catch(() => {});
      ok('Myfxbook retail', { rows: out.retail.length });
    } catch (e) { ko('Myfxbook retail', e, { fallback: 'import CSV retail' }); }
  } else out.health.push({ source: 'Myfxbook retail', status: 'credenziali mancanti', message: 'aggiungi i secret MYFXBOOK_EMAIL e MYFXBOOK_PASSWORD oppure importa il CSV retail' });

  return out;
}
async function fred(id, start, env) {
  if (env.FRED_API_KEY) return parseFredApi(await http(`https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${env.FRED_API_KEY}&file_type=json&observation_start=${start}`, { as: 'json' }));
  return parseFredCsv(await http(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`), id);
}
export { addDays };

// Feed facoltativo di rendimenti governativi. Nessuna sovrascrittura di
// osservazioni ufficiali o retrodatazione al giorno della quotazione.
export async function reserveYields(config, series, now, fetcher = http) {
  const source = 'Biennali di riserva', rows = {}, seen = new Set();
  try {
    const url = new URL(config.url);
    if (url.protocol!=='https:' || url.username || url.password || !Array.isArray(config.sources) || !config.sources.length)
      throw new Error('Configurare URL HTTPS pubblico e nomi dei fornitori');
    const csv = await fetcher(url.href,{tries:1,timeoutMs:15000});
    const at = new Date(Math.max(Date.parse(now),Date.now())).toISOString();
    if (typeof csv!=='string' || csv.length>250000) throw new Error('Risposta non valida');
    const [header,...data] = parseCsv(csv);
    if (header?.join()!=='date,currency,yield_pct,source' || !data.length) throw new Error('CSV privo di intestazione o vuoto');
    const today = now.slice(0,10);
    for (const row of data) {
      const [d,c,value,name] = row.map(v=>v.trim());
      if (!['AUD','CHF','NZD'].includes(c)) continue;
      if (row.length!==4 || !config.sources.includes(name) || !/^\d{4}-\d\d-\d\d$/.test(d) ||
          !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0,10)!==d || d>today ||
          !/^-?\d+(\.\d+)?$/.test(value) || +value < -2 || +value > 25 || seen.has(c+d))
        throw new Error('Fonte, data o rendimento non valido, oppure riga duplicata');
      seen.add(c+d);
      if (d<addDays(today,-4) || [0,6].includes(new Date(d).getUTCDay()) || series[c]?.obs.some(x=>x.d===d)) continue;
      (rows[c] ||= []).push({d,v:+value,avail:at,x:{feed:'csv',source:name}});
    }
    return {rows,at,health:{source,status:'ok',rows:Object.values(rows).flat().length}};
  } catch(e) { return {rows:{},health:{source,status:'errore',message:e.message.slice(0,100)}}; }
}
