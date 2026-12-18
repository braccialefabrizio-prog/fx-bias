// Utilità comuni: tempo (UTC dentro, Europe/Rome fuori), CSV, statistica.

/** Offset in ms di un fuso orario in un dato istante UTC. */
const zoneFormats = new Map();
export function tzOffsetMs(utcMs, tz) {
  const f = zoneFormats.get(tz) || new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  zoneFormats.set(tz, f);
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Ora locale (data ISO + "HH:MM" in un fuso) -> ISO UTC. */
export function zonedToUtc(dateIso, hhmm, tz) {
  const [y, m, d] = dateIso.split('-').map(Number);
  const [hh, mm] = (hhmm || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffsetMs(guess, tz);
  t = guess - tzOffsetMs(t, tz); // seconda passata per i cambi d'ora
  return new Date(t).toISOString();
}

export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Momento in cui un'osservazione del giorno `obsDate` diventa disponibile. */
export function availableAt(obsDate, publish) {
  if (!publish) return zonedToUtc(obsDate, '23:59', 'UTC');
  let day = addDays(obsDate, publish.dayOffset || 0);
  for (let remaining = publish.weekdayOffset || 0; remaining > 0;) {
    day = addDays(day, 1);
    if (![0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay())) remaining--;
  }
  return zonedToUtc(day, publish.time, publish.tz);
}

/** Istante del segnale per una data di seduta (ora fissa Europe/Rome). */
export function signalInstant(dateIso, cfg) {
  const h = String(cfg.signalTime.hour).padStart(2, '0'), m = String(cfg.signalTime.minute).padStart(2, '0');
  return zonedToUtc(dateIso, `${h}:${m}`, 'Europe/Rome');
}

export const fmtRome = iso => iso ? new Date(iso).toLocaleString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';

/** Parser CSV minimale con virgolette; separatore auto (, ; tab). */
export function parseCsv(text, sep) {
  text = text.replace(/^﻿/, '');
  if (!sep) { const l = text.split(/\r?\n/).find(x => x.trim()) || ''; sep = [',', ';', '\t'].sort((a, b) => l.split(b).length - l.split(a).length)[0]; }
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
export function csvObjects(text, sep) {
  const [h, ...rows] = parseCsv(text, sep);
  const head = h.map(x => x.trim());
  return rows.map(r => Object.fromEntries(head.map((k, i) => [k, (r[i] ?? '').trim()])));
}
export const toNum = v => { if (v == null) return null; const s = String(v).trim(); if (s === '' || s === '.' || /^n\/?a$/i.test(s)) return null; const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : null; };

export const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
export function std(a) { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); }
export function corr(a, b) {
  const n = Math.min(a.length, b.length); if (n < 3) return null;
  const ma = mean(a.slice(0, n)), mb = mean(b.slice(0, n)); let sab = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; sa += x * x; sb += y * y; }
  return sa && sb ? sab / Math.sqrt(sa * sb) : null;
}
export function percentileRank(arr, v) { if (!arr.length) return null; let below = 0, eq = 0; for (const x of arr) { if (x < v) below++; else if (x === v) eq++; } return (below + eq / 2) / arr.length * 100; }
export const round = (v, d = 2) => v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d;
