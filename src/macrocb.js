// Lettura serale: effettivi dei dati macro e tono delle banche centrali.
// I record li prepara un'attività programmata che legge le fonti ufficiali; questo modulo li valida, li unisce
// all'archivio, abbina il consenso salvato PRIMA dell'annuncio (data/events.json, mai quello scritto dall'attività)
// e li esporta in un file pubblico macro_cb_pubblico_AAAAMMGG-HHMM.json che il sito legge dalla cartella Drive pubblica.
import { readJson, writeJson, DATA } from './store.js';
import path from 'node:path';
import { parseFolderListing } from './bankviews.js';

export const PUBLIC_SCHEMA = 'macro_cb_pubblico/1';
export const PUBLIC_NAME = /^macro_cb_pubblico_(\d{8}-\d{4})\.json$/;
const CCY = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
export const CB_CCY = { Fed: 'USD', ECB: 'EUR', BoE: 'GBP', BoJ: 'JPY', SNB: 'CHF', BoC: 'CAD', RBA: 'AUD', RBNZ: 'NZD' };
const DOCS = ['decisione', 'comunicato', 'conferenza', 'verbali', 'discorso', 'rapporto'];
// fonti ufficiali ammesse (istituti di statistica, ministeri, banche centrali, fornitori PMI ufficiali)
export const OFFICIAL = /(^|\.)(bls\.gov|bea\.gov|census\.gov|dol\.gov|federalreserve\.gov|ec\.europa\.eu|ecb\.europa\.eu|destatis\.de|insee\.fr|istat\.it|ons\.gov\.uk|bankofengland\.co\.uk|stat\.go\.jp|e-stat\.go\.jp|boj\.or\.jp|meti\.go\.jp|mof\.go\.jp|cao\.go\.jp|admin\.ch|snb\.ch|seco\.admin\.ch|kof\.ethz\.ch|statcan\.gc\.ca|bankofcanada\.ca|abs\.gov\.au|rba\.gov\.au|stats\.govt\.nz|rbnz\.govt\.nz|ismworld\.org|spglobal\.com|ifo\.de|zew\.de|conference-board\.org|sca\.isr\.umich\.edu|gfk\.com|nim\.org|westpac\.com\.au|anz\.co\.nz)$/i;
const isIso = s => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && /T\d\d:\d\d/.test(s);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const host = u => { try { return new URL(u).hostname; } catch { return ''; } };
const words = s => String(s || '').trim().split(/\s+/).filter(Boolean).length;

/** "92K" → { v: 92, unit: 'K' }; "4.1%" → { v: 4.1, unit: '%' }; "-0.3%" ecc. */
export function parseFF(x) {
  if (x == null || x === '') return null;
  if (typeof x === 'number') return { v: x, unit: '' };
  const m = String(x).trim().replace(',', '.').match(/^([<>]?)(-?\d+(?:\.\d+)?)\s*([KMBT%]?)$/i);
  return m ? { v: +m[2], unit: m[3].toUpperCase() } : null;
}

/** Valida e normalizza. Restituisce { macro, cb, errors } con soli record corretti. */
export function validateMacroCb(j) {
  const macro = [], cb = [], errors = [];
  for (const [i, r] of (j?.macro || []).entries()) {
    const e = [];
    if (!CCY.includes(r?.ccy)) e.push('valuta');
    if (!r?.indicator) e.push('indicatore');
    if (!isIso(r?.time_utc)) e.push('orario');
    if (!Number.isFinite(+r?.actual) || r?.actual === null || r?.actual === '') e.push('effettivo');
    if (!OFFICIAL.test(host(r?.source_url))) e.push('fonte non ufficiale');
    if (e.length) { errors.push(`macro ${i}: ${e.join(', ')}`); continue; }
    macro.push({ ccy: r.ccy, indicator: String(r.indicator).trim(), period: r.period || r.time_utc.slice(0, 7), time_utc: new Date(r.time_utc).toISOString(),
      actual: +r.actual, previous_revised: Number.isFinite(+r.previous_revised) && r.previous_revised !== null && r.previous_revised !== '' ? +r.previous_revised : null,
      consensus: Number.isFinite(+r.consensus) && r.consensus !== null && r.consensus !== '' ? +r.consensus : null, previous: Number.isFinite(+r.previous) && r.previous !== null && r.previous !== '' ? +r.previous : null,
      unit: r.unit || '', consensus_source: r.consensus_source || null, source: r.source_url, read_at: r.read_at || null });
  }
  for (const [i, r] of (j?.cb || []).entries()) {
    const e = [];
    if (!CB_CCY[r?.cb]) e.push('banca centrale');
    if (!isDate(r?.date)) e.push('data');
    if (!DOCS.includes(r?.doc)) e.push('tipo documento');
    if (![-2, -1, 0, 1, 2].includes(r?.tone)) e.push('tono −2..+2');
    if (r?.tone_prev != null && ![-2, -1, 0, 1, 2].includes(r.tone_prev)) e.push('tono precedente');
    if (r?.published_at != null && !isIso(r.published_at)) e.push('published_at (ISO con orario)');
    if (!r?.sintesi_sito || words(r.sintesi_sito) > 45) e.push('sintesi_sito (max 45 parole)');
    if (r?.evidenza_sito && words(r.evidenza_sito) > 30) e.push('evidenza_sito (max 30 parole)');
    if (!OFFICIAL.test(host(r?.source_url))) e.push('fonte non ufficiale');
    if (/https?:\/\/(?!\S*(federalreserve|ecb|bankofengland|boj|snb|bankofcanada|rba|rbnz))/i.test(`${r?.sintesi_sito} ${r?.evidenza_sito}`)) e.push('link nel testo');
    if (e.length) { errors.push(`cb ${i}: ${e.join(', ')}`); continue; }
    cb.push({ cb: r.cb, ccy: CB_CCY[r.cb], date: r.date, doc: r.doc, published_at: r.published_at ? new Date(r.published_at).toISOString() : null, decision_bp: Number.isFinite(+r.decision_bp) && r.decision_bp !== null ? +r.decision_bp : null,
      tone: r.tone, tone_prev: r.tone_prev ?? null, sintesi_sito: String(r.sintesi_sito).trim(), evidenza_sito: r.evidenza_sito ? String(r.evidenza_sito).trim() : null, source: r.source_url, read_at: r.read_at || null });
  }
  return { macro, cb, errors };
}

/** Consenso e precedente dal calendario archiviato prima dell'annuncio (stesso giorno e valuta, titolo uguale o contenuto). */
export function attachConsensus(m, events) {
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const t = Date.parse(m.time_utc);
  const cand = (events || []).filter(e => e.ccy === m.ccy && Math.abs(Date.parse(e.time_utc) - t) <= 90 * 60e3 && (norm(e.title) === norm(m.indicator) || norm(e.title).includes(norm(m.indicator)) || norm(m.indicator).includes(norm(e.title))));
  const ev = cand.find(e => norm(e.title) === norm(m.indicator)) || cand[0];
  // senza evento archiviato nel calendario il consenso non è verificabile: il dato si tiene, la sorpresa no
  if (!ev) return { ...m, consensus: null, consensus_source: 'consenso non verificato' };
  const c = parseFF(ev.consensus), p = parseFF(ev.previous), seenOk = ev.consensus_seen_at && Date.parse(ev.consensus_seen_at) < t;
  return { ...m, indicator: ev.title, consensus: c && seenOk ? c.v : null, previous: m.previous ?? p?.v ?? null, unit: m.unit || c?.unit || p?.unit || '',
    consensus_source: c && seenOk ? `Forex Factory, archiviato il ${ev.consensus_seen_at}` : 'consenso non archiviato prima dell’annuncio' };
}

/** Unisce archivio e nuovi: macro per valuta+indicatore+orario, banche centrali per banca+data+tipo; il nuovo sostituisce il vecchio. */
export function mergeMacroCb(prev = { macro: [], cb: [] }, fresh = { macro: [], cb: [] }) {
  const km = r => `${r.ccy}|${r.indicator}|${r.time_utc}`, kc = r => `${r.cb}|${r.date}|${r.doc}`;
  const macro = new Map((prev.macro || []).map(r => [km(r), r])); for (const r of fresh.macro || []) macro.set(km(r), r);
  const cb = new Map((prev.cb || []).map(r => [kc(r), r])); for (const r of fresh.cb || []) cb.set(kc(r), r);
  return { macro: [...macro.values()].sort((a, b) => a.time_utc.localeCompare(b.time_utc)), cb: [...cb.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}
export const buildPublicExport = (all, generatedAt = new Date().toISOString()) => ({ schema: PUBLIC_SCHEMA, generated_at: generatedAt, macro: all.macro, cb: all.cb });

/* ---------- lato sito ---------- */
const CACHE = () => path.join(DATA(), 'macro_cb.json');
export const loadMacroCb = () => readJson(CACHE(), { macro: [], cb: [] });

export async function fetchMacroCb(conf, http, log = console.log) {
  const SRC = 'Lettura serale (macro e banche centrali)';
  if (!conf?.folder_id) return { source: SRC, status: 'non configurato' };
  const cache = readJson(CACHE(), null), skipped = [];
  try {
    const html = await http(`https://drive.google.com/embeddedfolderview?id=${conf.folder_id}`);
    const cands = parseFolderListing(html).filter(f => PUBLIC_NAME.test(f.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 4);
    if (!cands.length) return { source: SRC, status: cache ? 'ok' : 'in attesa', message: cache ? `nessun file nuovo, in uso ${cache.file}` : 'nessuna esportazione macro_cb_pubblico ancora nella cartella' };
    for (const f of cands) {
      try {
        const j = await http(`https://drive.google.com/uc?export=download&id=${f.id}`, { as: 'json' });
        if (j?.schema !== PUBLIC_SCHEMA) throw new Error('schema diverso da ' + PUBLIC_SCHEMA);
        const v = validateMacroCb({ macro: (j.macro || []).map(r => ({ ...r, source_url: r.source })), cb: (j.cb || []).map(r => ({ ...r, source_url: r.source })) });
        if (cache && v.macro.length + v.cb.length < (cache.macro?.length || 0) + (cache.cb?.length || 0)) throw new Error('meno record della copia salvata');
        writeJson(CACHE(), { fetched_at: new Date().toISOString(), file: f.name, macro: v.macro, cb: v.cb });
        return { source: SRC, status: 'ok', rows: v.macro.length + v.cb.length, last: [...v.macro.map(r => r.time_utc.slice(0, 10)), ...v.cb.map(r => r.date)].sort().at(-1), message: `${f.name}: ${v.macro.length} dati, ${v.cb.length} documenti BC${v.errors.length ? ` · scartati ${v.errors.length}` : ''}` };
      } catch (e) { skipped.push(`${f.name}: ${e.message}`); log('Lettura serale: scarto', f.name, e.message); }
    }
  } catch (e) { skipped.push(`cartella non leggibile: ${e.message}`); }
  return { source: SRC, status: 'errore', message: skipped.join(' · '), fallback: cache ? `in uso ${cache.file}` : 'nessuna copia' };
}

/** Orario in cui il documento era pubblico: ora ufficiale di pubblicazione, altrimenti ora della prima lettura, altrimenti fine giornata. */
export const cbKnownAt = r => r.published_at || r.read_at || `${r.date}T23:59:59.000Z`;
/** Tono più recente di ogni banca centrale all'istante del segnale, con il cambio rispetto al documento precedente.
 *  Un documento entra solo se era pubblico prima del segnale: un discorso delle 22:10 passa al briefing successivo. */
export function cbToneAsOf(cbRecords, instant, cfg) {
  const day = instant.slice(0, 10), out = {}, recentDays = cfg.cbTone?.recentDays ?? 7, t = Date.parse(instant);
  for (const [cb, ccy] of Object.entries(CB_CCY)) {
    const rs = (cbRecords || []).filter(r => r.cb === cb && Date.parse(cbKnownAt(r)) <= t).sort((a, b) => cbKnownAt(a).localeCompare(cbKnownAt(b)));
    if (!rs.length) { out[ccy] = null; continue; }
    const cur = rs.at(-1), prev = rs.length > 1 ? rs.at(-2) : null, before = cur.tone_prev ?? prev?.tone ?? null;
    const age = (Date.parse(day) - Date.parse(cur.date)) / 864e5;
    out[ccy] = { cb, date: cur.date, doc: cur.doc, tone: cur.tone, change: before != null ? cur.tone - before : null, recent: age <= recentDays, sintesi: cur.sintesi_sito, evidenza: cur.evidenza_sito, source: cur.source, decision_bp: cur.decision_bp };
  }
  return out;
}
