#!/usr/bin/env node
// Ricostruzione storica: decisioni sera per sera con archivio troncato e griglia maturata (fase A, parallelizzabile per intervalli di date),
// poi registro con le regole dal vivo (fase B). Uso:
//   node tools/reconstruct.mjs decide --from 2017-01-02 --to 2021-12-31 --out /tmp/dec_a.jsonl
//   node tools/reconstruct.mjs ledger --in /tmp/dec_a.jsonl,/tmp/dec_b.jsonl --out /tmp/ideas_storiche.json
import fs from 'node:fs';
import { loadState } from '../src/state.js';
import { runBacktest, GridAt } from '../src/backtest.js';
import { buildCalendar, prepareReplay } from '../src/engine.js';
import { decideEvening, slimCard, replayLedger } from '../src/history.js';

const [cmd, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((a, x, i, all) => (x.startsWith('--') ? a.push([x.slice(2), all[i + 1]]) : a, a), []));
const cfg = JSON.parse(fs.readFileSync(new URL('../config/model.json', import.meta.url)));
const src = JSON.parse(fs.readFileSync(new URL('../config/sources.json', import.meta.url)));
const { S, bankRecords } = loadState(src);

if (cmd === 'decide') {
  const BT = runBacktest(S, cfg), G = new GridAt(BT.signals, cfg);
  const replay = prepareReplay(S, cfg);
  const days = buildCalendar(S, cfg).filter(d => d >= args.from && d <= args.to);
  const out = fs.createWriteStream(args.out); let k = 0, t0 = Date.now();
  for (const d of days) {
    G.advance(d);
    const ev = decideEvening(S, cfg, d, G, { replay, bankRecords, bankMaxAge: src.bank_views?.maxAgeDays, mppMaxAge: src.bank_views?.mppMaxAgeDays ?? 35 });
    if (ev) out.write(JSON.stringify({ day: d, now: ev.now, cards: ev.R.cards.map(c => slimCard(c, cfg)) }) + '\n');
    if (++k % 50 === 0) console.error(`${d} ${k}/${days.length} ${((Date.now() - t0) / k / 1000).toFixed(2)} s/sera`);
  }
  out.end();
} else if (cmd === 'ledger') {
  const decisions = args.in.split(',').flatMap(f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))).sort((a, b) => a.day.localeCompare(b.day));
  const ideas = replayLedger(S, cfg, decisions);
  fs.writeFileSync(args.out, JSON.stringify({ generated_at: new Date().toISOString(), model: cfg.version, evenings: decisions.length, first: decisions[0]?.day, last: decisions.at(-1)?.day, ideas }));
  console.error('idee', ideas.length, 'chiuse', ideas.filter(x => x.status === 'chiusa').length);
} else { console.error('comando: decide | ledger'); process.exit(2); }
