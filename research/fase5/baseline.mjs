// Ricostruzione offline, senza usare i file di output del sito.
import fs from 'node:fs';
import { loadState } from '../../src/state.js';
import { runBacktest, GridAt } from '../../src/backtest.js';
import { prepareReplay } from '../../src/engine.js';
import { decideEvening } from '../../src/history.js';

export function loadInputs() {
  const read = name => JSON.parse(fs.readFileSync(new URL('../../config/'+name+'.json',import.meta.url)));
  const cfg = read('model'), sources = read('sources');
  const { S, bankRecords } = loadState(sources);
  if (!cfg.horizons.includes(5) || cfg.contextOnlyHorizons?.includes(5)) throw Error('Orizzonte di 5 sedute non attivo');
  const replay = prepareReplay(S, cfg);
  // pairPrices usa la prima versione dei fixing. Interrompi il test se una data
  // manca o se il relativo cambio non è ancora pubblicato al taglio serale.
  for (const c of cfg.currencies.filter(c => c !== 'EUR')) {
    const obs = S.series['fx.'+c]?.obs;
    if (obs?.length !== replay.dates.length || obs.some((o,i) =>
      o.d !== replay.dates[i] || !(o.v > 0) || !(Date.parse(o.avail) <= Date.parse(replay.instants[i])))) {
      throw Error('Controllare date e disponibilità del fixing '+c);
    }
  }
  return { cfg, S, replay, bankRecords, bankMaxAge:sources.bank_views?.maxAgeDays,
    mppMaxAge:sources.bank_views?.mppMaxAgeDays ?? 35 };
}

export function reconstruct(inputs, progress = ()=>{}) {
  const { S, cfg, replay } = inputs;
  const grid = new GridAt(runBacktest(S,cfg).signals.filter(s => s.h === 5),cfg);
  const out = [];
  for (let i=0; i<replay.dates.length; i++) {
    const day = replay.dates[i];
    if (day < cfg.backtest.startDate) continue;
    // Le chiavi della griglia sono separate per orizzonte. Qui si simula solo il registro a 5.
    grid.advance(day);
    const ev = decideEvening(S,cfg,day,grid,inputs);
    if (!ev || ev.R.cards.length !== replay.prices.length) throw Error('Seduta incompleta '+day);
    const cards = ev.R.cards.map(c => {
      const s = c.strategy[5];
      return { pair:c.pair, base:c.base, quote:c.quote, carry:c.carry,
        rate:c.horizons[5].status, z:c.horizons[5].z ?? null, method:c.method,
        best:s.operativo ? {strategy:s.best.strategy,dir:s.best.dir,score:s.best.score,label:s.best.label} : null,
        votes:Object.fromEntries(s.candidates.filter(k=>k.robust && k.score>=cfg.uor.minScoreOperativo)
          .map(k=>[k.strategy,k.dir])) };
    });
    out.push({day,now:ev.now,i,cards});
    if (out.length % 200 === 0) progress(out.length,day);
  }
  return out;
}
