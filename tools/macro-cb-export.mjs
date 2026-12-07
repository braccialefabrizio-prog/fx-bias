#!/usr/bin/env node
// Esportazione della lettura serale (usata dall'attività programmata, non dal sito).
// Unisce l'esportazione pubblica precedente con i record nuovi, abbina a ogni dato il consenso archiviato PRIMA
// dell'annuncio (data/events.json del repo) e scrive macro_cb_pubblico_AAAAMMGG-HHMM.json.
// Esce con codice 1, senza scrivere nulla, se un record nuovo non passa la validazione.
//
// Uso: node tools/macro-cb-export.mjs --nuovi nuovi.json [--prec macro_cb_pubblico_prec.json] [--events data/events.json] [--out DIR] [--stamp AAAAMMGG-HHMM]
//
// nuovi.json = {
//   "macro": [{ "ccy", "indicator" (titolo come nel calendario), "period" (AAAA-MM o AAAA-Qn), "time_utc" (ISO), "actual" (stessa scala del consenso: 92K → 92),
//               "previous_revised" (o null), "source_url" (comunicato ufficiale), "read_at" }],
//   "cb":    [{ "cb" (Fed, ECB, BoE, BoJ, SNB, BoC, RBA, RBNZ), "date", "doc" (decisione|comunicato|conferenza|verbali|discorso|rapporto),
//               "decision_bp" (o null), "tone" (−2..+2: −2 molto colomba, +2 molto falco), "tone_prev" (o null),
//               "sintesi_sito" (max 45 parole, parole proprie), "evidenza_sito" (max 30 parole: cosa nel testo giustifica il tono), "source_url", "read_at" }]
// }
import fs from 'node:fs';
import path from 'node:path';
import { validateMacroCb, attachConsensus, mergeMacroCb, buildPublicExport } from '../src/macrocb.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? a.push([x.slice(2), all[i + 1]]) : a, a), []));
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
if (!args.nuovi) { console.error('manca --nuovi'); process.exit(2); }
const stamp = args.stamp || new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
const fresh = validateMacroCb(read(args.nuovi));
if (fresh.errors.length) { console.error(JSON.stringify({ ok: false, errori: fresh.errors }, null, 1)); process.exit(1); }
const events = args.events && fs.existsSync(args.events) ? read(args.events) : [];
fresh.macro = fresh.macro.map(m => attachConsensus(m, Array.isArray(events) ? events : events.events || []));
const prevJ = args.prec && fs.existsSync(args.prec) ? read(args.prec) : { macro: [], cb: [] };
const prev = validateMacroCb({ macro: (prevJ.macro || []).map(r => ({ ...r, source_url: r.source })), cb: (prevJ.cb || []).map(r => ({ ...r, source_url: r.source })) });
// tono precedente: se l'attività non lo indica, è quello dell'ultimo documento della stessa banca
for (const r of fresh.cb) if (r.tone_prev == null) r.tone_prev = prev.cb.filter(x => x.cb === r.cb && x.date < r.date).sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.tone ?? null;
const all = mergeMacroCb(prev, fresh);
const text = JSON.stringify(buildPublicExport(all));
if (/drive\.google|\.pdf\b|note_interne/i.test(text)) { console.error(JSON.stringify({ ok: false, errori: ['dati interni o link Drive/PDF nel file pubblico'] })); process.exit(1); }
const out = args.out || '.'; fs.mkdirSync(out, { recursive: true });
const file = path.join(out, `macro_cb_pubblico_${stamp}.json`);
fs.writeFileSync(file, text);
console.log(JSON.stringify({ ok: true, file, nuovi: { macro: fresh.macro.length, cb: fresh.cb.length }, totale: { macro: all.macro.length, cb: all.cb.length },
  senza_consenso: fresh.macro.filter(m => m.consensus == null).map(m => `${m.ccy} ${m.indicator}`) }, null, 1));
