#!/usr/bin/env node
// Prova di coerenza della ricostruzione: per una sera, confronta
//   (1) il giro serale completo eseguito su un archivio TRONCATO a quella sera (backtest e griglia ricalcolati da zero)
//   (2) la sera prodotta dalla ricostruzione (griglia incrementale sui soli esiti maturati, archivio completo troncato al volo).
// Strategia scelta, direzione, operatività, score e stelle devono coincidere per tutte le 28 coppie e per entrambi gli orizzonti.
// Uso: node tools/check-replay.mjs 2024-03-15 2024-03-12 [--decisions /tmp/dec.jsonl]
import fs from 'node:fs';
import { loadState } from '../src/state.js';
import { runBacktest, GridAt } from '../src/backtest.js';
import { computeAll } from '../src/engine.js';
import { decideCards } from '../src/decide.js';
import { truncateState, eveningNow, decideEvening, slimCard } from '../src/history.js';

const argv = process.argv.slice(2), days = argv.filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a)), di = argv.indexOf('--decisions');
const cfg = JSON.parse(fs.readFileSync(new URL('../config/model.json', import.meta.url)));
const src = JSON.parse(fs.readFileSync(new URL('../config/sources.json', import.meta.url)));
const { S, bankRecords } = loadState(src);
const fromFile = di >= 0 ? new Map(fs.readFileSync(argv[di + 1], 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).map(e => [e.day, e])) : null;
const key = c => cfg.horizons.map(h => { const s = c.strategy[h], q = c.quality[h]; return `${h}:${s.operativo ? 'OP' : '--'}:${s.best?.strategy ?? '-'}:${s.best?.dir ?? 0}:${s.best?.score ?? '-'}:${q?.stars ?? '-'}`; }).join(' ');
const BTfull = runBacktest(S, cfg); let ok = true;
for (const d of days.sort()) {
  const now = eveningNow(d, cfg), St = truncateState(S, now);
  // (1) giro completo sull'archivio troncato
  const BTt = runBacktest(St, cfg), Gt = new Map(BTt.grid.map(g => [`${g.method}|${g.pair}|${g.h}|${g.regime}`, g]));
  const R1 = computeAll(St, cfg, { now, prevSignals: null });
  decideCards(R1, St, cfg, { now, bankRecords: bankRecords.filter(r => r.date <= d), bankMaxAge: src.bank_views?.maxAgeDays, mppMaxAge: src.bank_views?.mppMaxAgeDays ?? 35, G: Gt });
  // (2) ricostruzione: griglia incrementale dai segnali dell'archivio completo
  const G = new GridAt(BTfull.signals, cfg).advance(d);
  const ev = decideEvening(S, cfg, d, G, { bankRecords, bankMaxAge: src.bank_views?.maxAgeDays, mppMaxAge: src.bank_views?.mppMaxAgeDays ?? 35 });
  const a = R1.cards.map(c => slimCard(c, cfg)), b = ev.R.cards.map(c => slimCard(c, cfg)), f = fromFile?.get(d)?.cards;
  const diffs = a.map((c, k) => [c.pair, key(c), key(b[k]), f ? key(f[k]) : null]).filter(([, x, y, z]) => x !== y || (z && x !== z));
  const ops = a.flatMap(c => cfg.horizons.filter(h => c.strategy[h].operativo).map(h => `${c.pair} ${h}s ${c.strategy[h].best.label} ${c.strategy[h].best.dir > 0 ? 'long' : 'short'} score ${c.strategy[h].best.score} ${c.quality[h].stars}★`));
  console.log(`\n${d} (archivio troncato al ${now}): ${R1.asOf === d ? '' : 'ATTENZIONE asOf ' + R1.asOf} coppie operative: ${ops.length ? ops.join(' · ') : 'nessuna'}`);
  console.log(`  segnali nel backtest troncato ${BTt.signals.length}, celle griglia ${BTt.grid.length}; confronto 28 coppie × ${cfg.horizons.length} orizzonti${f ? ' (anche con il file della ricostruzione)' : ''}: ${diffs.length ? 'DIFFERENZE' : 'identici'}`);
  for (const x of diffs) console.log('  ', x.join(' | '));
  if (diffs.length) ok = false;
}
process.exit(ok ? 0 : 1);
