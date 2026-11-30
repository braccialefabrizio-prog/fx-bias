#!/usr/bin/env node
// Esportazione settimanale delle view bancarie (usata dall'attività della domenica, non dal sito).
// Unisce l'archivio interno precedente con i report nuovi, senza doppioni, e scrive due file:
//   bank_views_interno_AAAAMMGG-HHMM.json  -> cartella ReportBanche/interno  (privata: note di estrazione, ID dei PDF)
//   bank_views_pubblico_AAAAMMGG-HHMM.json -> cartella ReportBanche/pubblico (condivisa: solo view e motivazioni per il sito)
// Il file pubblico viene scritto solo se supera controllo di riservatezza e validazione; altrimenti esce con codice 1.
//
// Uso: node tools/bank-views-export.mjs --nuovi nuovi.json [--interno-prec interno_prec.json] [--out DIR] [--stamp AAAAMMGG-HHMM]
//
// Formato di un record (interno):
//   bank, series, title, date (AAAA-MM-GG), retrieved_at,
//   views: { USD: { tattico, m1_3, m6_12 (−2..+2 o null), motivo_sito } },   <- motivo_sito: frase per il sito
//   ideas: [ { pair, direction, status, source, model_name, instrument, entry, target, stop, expiry, horizon, opened, result, motivo_sito } ],
//   forecasts, central_banks, sintesi_sito,                                   <- sintesi_sito: sintesi per il sito
//   drive_file_id, note_interne                                               <- solo interni, mai pubblicati
// Accetta anche il formato 1 (summary, notes, views.*.note) e lo converte.
import fs from 'node:fs';
import path from 'node:path';
import { mergeReports, buildPublicExport, validateBankViews, privacyCheck } from '../src/bankviews.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? a.push([x.slice(2), all[i + 1]]) : a, a), []));
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const list = j => Array.isArray(j) ? j : Array.isArray(j?.reports) ? j.reports : [];
const toInternal = r => {
  const views = Object.fromEntries(Object.entries(r.views || {}).map(([c, v]) => {
    const { note, ...rest } = v || {}; return [c, { ...rest, motivo_sito: v?.motivo_sito ?? note ?? '' }];
  }));
  const { summary, notes, ...rest } = r;
  return { ...rest, views, sintesi_sito: r.sintesi_sito ?? summary ?? '', note_interne: r.note_interne ?? notes ?? '' };
};
const stampNow = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);

const prev = args['interno-prec'] ? list(read(args['interno-prec'])).map(toInternal) : [];
const freshAll = args.nuovi ? list(read(args.nuovi)).map(toInternal) : [];
const { errors } = validateBankViews({ reports: freshAll });
const badIdx = new Set(errors.map(e => e.i));
const fresh = freshAll.filter((_, i) => !badIdx.has(i));
const merged = mergeReports(prev, fresh);
const stamp = args.stamp || stampNow();
if (!/^\d{8}-\d{4}$/.test(stamp)) { console.error('stamp non valido, atteso AAAAMMGG-HHMM'); process.exit(2); }
const generatedAt = new Date().toISOString();

let pub;
try { pub = buildPublicExport(merged, generatedAt); }
catch (e) { console.error('ESPORTAZIONE PUBBLICA BLOCCATA:', e.message); process.exit(1); }
const leak = privacyCheck(pub); if (leak.length) { console.error('ESPORTAZIONE PUBBLICA BLOCCATA:', leak.join('; ')); process.exit(1); }

const out = args.out || '.'; fs.mkdirSync(out, { recursive: true });
const fInt = path.join(out, `bank_views_interno_${stamp}.json`);
const fPub = path.join(out, `bank_views_pubblico_${stamp}.json`);
fs.writeFileSync(fInt, JSON.stringify({ schema: 'bank_views_interno/2', tipo: 'interno', generated_at: generatedAt, report_count: merged.length, reports: merged }, null, 1));
fs.writeFileSync(fPub, JSON.stringify(pub, null, 1));
console.log(JSON.stringify({ ok: true, interno: fInt, pubblico: fPub, precedenti: prev.length, nuovi_validi: fresh.length, nuovi_scartati: errors, totale: merged.length, aggiunti: merged.length - prev.length }, null, 1));
