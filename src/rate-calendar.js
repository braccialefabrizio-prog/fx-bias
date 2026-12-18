// Per le serie ricostruite stimiamo la prima pubblicazione. Dopo il primo
// scarico vale anche l'istante in cui il processo ha ottenuto il dato.
import { valueAt } from './store.js';
import { addDays, availableAt, zonedToUtc } from './util.js';

export function f2Release(day) {
  // RBA, cambio della tabella F2 del 29/12/2023. Data ordinaria, senza
  // anticipi per festività. Il primo scarico effettivo protegge la parte live.
  let fri = addDays(day, 2);
  while (new Date(fri + 'T12:00Z').getUTCDay() !== 5) fri = addDays(fri, 1);
  return zonedToUtc(fri, '14:00', 'Australia/Sydney');
}

export function monthlyAvail(d, mo) {
  const [y, m] = d.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return availableAt(next, { time: mo.time || '12:00', tz: mo.tz || 'UTC', dayOffset: mo.dayOffset ?? 1 });
}

export function rateTimeline(series, id, cfg) {
  if (!series?.obs?.length) return [];
  const ccy = id.split('.')[1], mo = cfg.rateMethods.monthly?.[ccy];
  const first = series.obs.reduce((a, o) => o.fetched && (!a || o.fetched < a) ? o.fetched : a, null);
  const start = first && addDays(first.slice(0,10), -8);
  return series.obs.flatMap(o => {
    const feed = o.x?.feed || (series.meta?.source?.startsWith('RBA') ? 'RBA' : null);
    const manual = feed === 'csv';
    const daily = o.x?.feed ? o.x.feed === 'rendoblid' : series.meta?.snbCube === 'rendoblid';
    let time = Date.parse(o.avail);
    if (!Number.isFinite(time) || !Number.isFinite(o.v)) return [];
    if (id === 'y2.AUD' && feed === 'RBA' && o.d >= '2023-12-29') time = Math.max(time, Date.parse(f2Release(o.d)));
    if (mo && !daily && !manual) time = Math.max(time, Date.parse(monthlyAvail(o.d, mo)));
    if (o.fetched && (manual || (o.fetched !== first && o.d >= start))) time = Math.max(time, Date.parse(o.fetched));
    return Number.isFinite(time) ? [{ ...o, avail: new Date(time).toISOString() }] : [];
  });
}

// Quando il dato è datato, confronto informativo a parità di data fra i
// rendimenti a due anni. Resta separato dai segnali delle serie giornaliere.
export function coverageTable(S, cfg, day, at) {
  const cutoff = Date.parse(at), map = {}, rows = {};
  for (const ccy of cfg.currencies) {
    const id = 'y2.' + ccy, s = S.series[id];
    const avail = rateTimeline(s, id, cfg).filter(o => o.d <= day && Date.parse(o.avail) <= cutoff);
    map[ccy] = new Map(avail.map(o => [o.d, o]));
    const last = avail.at(-1), age = last ? Math.round((Date.parse(day) - Date.parse(last.d)) / 864e5) : null;
    rows[ccy] = { date: last?.d ?? null, available_at: last?.avail ?? null, age,
      source: last?.x?.source || last?.x?.feed || s?.meta?.source || null,
      fresh: age != null && age <= cfg.rateMethods.maxStaleDays };
  }
  return { rows, map };
}

// Se una delle due gambe è in ritardo, mostra lo spread simultaneo all'ultima
// data comune. Si trattano esplicitamente le revisioni arrivate dopo la data.
export function lastCommon(map, base, quote, at) {
  const a = map[base], b = map[quote];
  const dates = [...a.keys()].filter(d => b.has(d)).sort().slice(-6);
  if (!dates.length) return null;
  const spread = d => (valueAt(a.get(d),at)-valueAt(b.get(d),at))*100;
  const d = dates.at(-1), delta = dates.length === 6 ? spread(d)-spread(dates[0]) : null;
  return { date:d, bp:+spread(d).toFixed(1), from:delta==null?null:dates[0], delta_bp:delta==null?null:+delta.toFixed(1) };
}
