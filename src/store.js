// Archivio su file JSON nel repository (committato dal job GitHub).
// Ogni serie conserva: fonte, unità, data di osservazione, disponibilità (UTC), ultimo aggiornamento e revisioni.
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const DATA = () => process.env.FXB_DATA ? path.resolve(process.env.FXB_DATA) : path.join(ROOT, 'data');
const SER = () => path.join(DATA(), 'series');
const file = id => path.join(SER(), id.replace(/[^A-Za-z0-9_.-]/g, '_') + '.json');

export function readJson(p, dflt) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return dflt; } }
export function writeJson(p, obj, pretty = false) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(obj, null, pretty ? 2 : 0)); }

export function loadSeries(id) {
  const series = readJson(file(id), null);
  // Il primo run aveva il gilt IUDSNPY a 5 anni e il vecchio cubo SNB.
  // Lo storico Git conserva gli originali. Le due nuove fonti ripartono da serie vuote.
  if (id === 'y2.GBP' && series?.meta.source?.startsWith('BOE – Gilt, par yield (codice da confermare')) return null;
  if (id === 'y2.CHF' && series?.meta.source === 'SNB') return null;
  return series;
}
export function listSeries() { try { return fs.readdirSync(SER()).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)); } catch { return []; } }

/**
 * Unisce osservazioni nuove {d, v, avail} in una serie.
 * Se un valore già noto cambia, l'originale resta e la correzione va in `rev` con il momento in cui è stata vista.
 */
export function mergeSeries(id, meta, obs, fetchedAt = new Date().toISOString()) {
  const cur = loadSeries(id) || { meta: {}, obs: [] };
  // La fonte del primo valore non cambia quando una serie di riserva torna
  // alla pubblicazione giornaliera. Conserva anche le date delle revisioni.
  const rates = /^(y2|ois)\./.test(id);
  const origin = cur.meta.snbCube || (id==='y2.AUD' && cur.meta.source?.startsWith('RBA') ? 'RBA' : null);
  if (rates && origin && ((meta.snbCube && origin !== meta.snbCube) || (meta.source && cur.meta.source !== meta.source))) {
    for (const o of cur.obs) if (!o.x?.feed) o.x = {...o.x,feed:origin};
  }
  const byD = new Map(cur.obs.map(o => [o.d, o]));
  let added = 0, revised = 0;
  for (const o of obs) {
    if (o.v == null || !Number.isFinite(o.v)) continue;
    const ex = byD.get(o.d);
    if (!ex) { byD.set(o.d, { d: o.d, v: o.v, avail: o.avail, fetched: fetchedAt, ...(o.x ? { x: o.x } : {}) }); added++; }
    else {
      const last = ex.rev?.length ? ex.rev[ex.rev.length - 1].v : ex.v;
      if (Math.abs(last - o.v) > 1e-9) { (ex.rev ||= []).push({ v: o.v, at: fetchedAt }); revised++; }
      if (o.x && !rates) ex.x = o.x;
    }
  }
  const out = { meta: { ...cur.meta, ...meta, id, updated: fetchedAt }, obs: [...byD.values()].sort((a, b) => a.d.localeCompare(b.d)) };
  writeJson(file(id), out);
  return { added, revised, last: out.obs.at(-1)?.d || null, count: out.obs.length };
}

/** Valore noto all'istante t (ISO UTC): ultima osservazione disponibile, con la revisione vista entro t. */
export function valueAt(o, t) {
  if (!o.rev?.length) return o.v;
  const cutoff = Date.parse(t);
  let latest = -Infinity, v = o.v;
  for (const r of o.rev) {
    const at = Date.parse(r.at);
    if (at <= cutoff && at >= latest) { latest = at; v = r.v; }
  }
  return v;
}

/** Record generici (COT, eventi, retail, AMT): file unico per tipo, chiave univoca. */
export function mergeRecords(name, recs, key) {
  const p = path.join(DATA(), name + '.json');
  const cur = readJson(p, []);
  const m = new Map(cur.map(r => [key(r), r]));
  for (const r of recs) m.set(key(r), { ...(m.get(key(r)) || {}), ...r });
  const out = [...m.values()];
  writeJson(p, out);
  return out.length;
}
export const loadRecords = name => readJson(path.join(DATA(), name + '.json'), []);
