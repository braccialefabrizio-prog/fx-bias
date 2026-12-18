// Acquisizione dei CSV caricati in data/imports/: validazione, scrittura nelle serie, archiviazione del file.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, mergeSeries, mergeRecords, readJson, writeJson } from './store.js';
import { createHash } from 'node:crypto';
import { parseCsv, availableAt } from './util.js';
import { SPECS, detectType, validate } from '../site/importspec.js';

export function ingestImports({ now = new Date().toISOString(), log = console.log } = {}) {
  const dir = path.join(DATA(), 'imports'); const done = path.join(dir, 'processed');
  const report = [];
  let files = []; try { files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.csv')); } catch { return report; }
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const [h, ...rows] = parseCsv(text);
    const type = h ? detectType(h) : null;
    if (!type) { report.push({ file: f, status: 'errore', message: 'intestazioni non riconosciute: usa un modello da templates/' }); continue; }
    const head = h.map(x => x.trim());
    const { ok, errors } = validate(type, rows.map(r => Object.fromEntries(head.map((k, i) => [k, r[i] ?? '']))));
    const res = apply(type, ok, now);
    report.push({ file: f, type, title: SPECS[type].title, rows_ok: ok.length, rows_error: errors.length, errors: errors.slice(0, 20), ...res, at: now, status: errors.length ? 'parziale' : 'ok' });
    fs.mkdirSync(done, { recursive: true });
    fs.renameSync(path.join(dir, f), path.join(done, now.slice(0, 10) + '_' + f));
    log('import', f, type, ok.length, 'righe valide', errors.length, 'scartate');
  }
  return report;
}

function apply(type, rows, now) {
  const by = (k) => rows.reduce((m, r) => ((m[r[k]] ||= []).push(r), m), {});
  const end = d => availableAt(d, { time: '23:00', tz: 'Europe/Rome', dayOffset: 0 });
  if (type === 'yields_2y') {
    for (const [c, rs] of Object.entries(by('currency'))) mergeSeries(`y2.${c}`, { source: 'import CSV: ' + rs.at(-1).source, unit: '% annuo', desc: `Rendimento governativo 2 anni ${c}`, proxy: true, imported: true }, rs.map(r => ({ d: r.date, v: +r.yield_pct, avail: now, x: { feed: "csv" } })), now);
  } else if (type === 'ois') {
    for (const [c, rs] of Object.entries(by('currency'))) {
      const av = r => r.available_at_utc || end(r.date);
      mergeSeries(`ois.${c}`, { source: 'import CSV: ' + rs.at(-1).source, unit: '% annuo', desc: `Tasso overnight atteso 3m con inizio fra 6m, ${c}`, imported: true }, rs.map(r => ({ d: r.date, v: +r.ois_fwd6m_pct, avail: av(r), x: {feed:"csv"} })), now);
      mergeSeries(`policy.${c}`, { source: 'import CSV: ' + rs.at(-1).source, unit: '% annuo', desc: `Tasso ufficiale ${c}` }, rs.filter(r => r.policy_rate_pct !== '').map(r => ({ d: r.date, v: +r.policy_rate_pct, avail: av(r) })), now);
      mergeSeries(`oisavg.${c}`, { source: 'import CSV: ' + rs.at(-1).source, unit: '% annuo', desc: `Tasso medio atteso prossimi 6 mesi ${c}` }, rs.filter(r => r.ois_avg6m_pct !== '').map(r => ({ d: r.date, v: +r.ois_avg6m_pct, avail: av(r) })), now);
    }
  } else if (type === 'commodities') {
    for (const [s, rs] of Object.entries(by('series'))) mergeSeries(`ctx.${s}`, { source: 'import CSV: ' + rs.at(-1).source, unit: rs.at(-1).unit, desc: s, imported: true }, rs.map(r => ({ d: r.date, v: +r.value, avail: now })), now);
  } else if (type === 'macro_releases') {
    mergeRecords('macro', rows.map(r => ({ ccy: r.currency, indicator: r.indicator, period: r.period, time_utc: r.release_time_utc, consensus: r.consensus === '' ? null : +r.consensus, actual: +r.actual, previous: r.previous === '' ? null : +r.previous, previous_revised: r.previous_revised === '' ? null : +r.previous_revised, unit: r.unit, consensus_source: r.consensus_source || null, source: r.source || 'import CSV', imported_at: now })), r => `${r.ccy}|${r.indicator}|${r.period}`);
  } else if (type === 'retail') {
    mergeRecords('retail', rows.map(r => ({ pair: r.pair, time_utc: r.time_utc, long_pct: +r.long_pct, short_pct: +r.short_pct, source: r.source })), r => `${r.pair}|${r.time_utc}`);
  } else if (type === 'amt_levels') {
    mergeRecords('amt', rows.map(r => ({ pair: r.pair, session: r.session, vah: +r.vah, val: +r.val, poc: +r.poc, source: r.source, updated_at: Date.parse(r.updated_at_utc) > Date.parse(now) ? r.updated_at_utc : now })), r => `${r.pair}|${r.session}`);
  }
  return {};
}

/**
 * File B2 della RBNZ caricato a mano (data/imports/hb2-daily*.xlsx): la RBNZ rifiuta i download automatici dai server,
 * quindi per NZD il file si scarica dal browser e si carica nel repo. Ne ricava il titolo di Stato a 2 anni (y2.NZD)
 * e a 1 anno (ois.NZD, tasso a breve), poi archivia il file in processed/.
 */
export async function ingestRbnzFiles({ now = new Date().toISOString(), log = console.log } = {}) {
  const dir = path.join(DATA(), 'imports'), done = path.join(dir, 'processed'), report = [];
  // accetta il file sia in data/imports (viene archiviato) sia nella radice del repo (resta lì: si salta se già letto, per impronta)
  const list = (d, root) => { try { return fs.readdirSync(d).filter(f => /hb2.*\.xlsx$/i.test(f)).map(f => ({ f, p: path.join(d, f), root })); } catch { return []; } };
  const seenPath = path.join(dir, 'rbnz-seen.json'), seen = readJson(seenPath, {});
  const files = [...list(dir, false), ...(process.env.FXB_DATA ? [] : list(ROOT, true))];
  if (!files.length) return report;
  const { parseRbnz } = await import('./sources.js');
  const avail = d => availableAt(d, { time: '15:00', tz: 'Pacific/Auckland', dayOffset: 1 });
  for (const { f, p, root } of files) {
    const buf = fs.readFileSync(p), hash = createHash('sha256').update(buf).digest('hex').slice(0, 16);
    if (root && seen[f] === hash) continue;
    const out = { file: f, type: 'rbnz_b2', title: 'RBNZ B2 (titoli di Stato NZD)', at: now };
    try {
      for (const [years, id, desc] of [[2, 'y2.NZD', 'Rendimento governativo 2 anni NZD'], [1, 'ois.NZD', 'Tasso a breve (circa 1 anno) NZD']]) {
        const rows = (await parseRbnz(buf, null, years)).filter(r => r.v != null);
        if (!rows.length) throw new Error(`nessun valore a ${years} anni`);
        mergeSeries(id, { source: `import RBNZ B2 (titolo di Stato a ${years === 1 ? '1 anno' : years + ' anni'})`, unit: '% annuo', desc, proxy: years === 2, imported: true }, rows.map(r => ({ d: r.d, v: r.v, avail: avail(r.d) })), now);
        out[`rows_${years}y`] = rows.length; out[`last_${years}y`] = rows.at(-1).d;
      }
      out.status = 'ok';
    } catch (e) { out.status = 'errore'; out.message = String(e.message || e).slice(0, 300); }
    report.push(out);
    if (root) { if (out.status === 'ok') { seen[f] = hash; fs.mkdirSync(dir, { recursive: true }); writeJson(seenPath, seen); } }
    else { fs.mkdirSync(done, { recursive: true }); fs.renameSync(p, path.join(done, now.slice(0, 10) + '_' + f)); }
    log('import RBNZ', f, out.status, out.message || '');
  }
  return report;
}
