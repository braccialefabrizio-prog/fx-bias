// Beta-binomiale gerarchico empirico. Target: rendimento positivo a orizzonte
// fisso al netto dei costi della griglia. Non è la probabilità di un trade AMT.
import { clusters, clusterBoot } from './calibrate.js';
import { round } from './util.js';

export function sampleIndex(signals, cutoff) {
  const idx = new Map();
  for (const x of signals) {
    if (!x.exit || x.exit > cutoff || typeof x.netHit !== 'boolean') continue;
    const k = x.method + ':' + x.h;
    if (!idx.has(k)) idx.set(k, new Map());
    const bucket = idx.get(k), id = x.pair + ':' + x.regime;
    if (!bucket.has(id)) bucket.set(id, { pair: x.pair, regime: x.regime, n: 0, wins: 0 });
    const row = bucket.get(id);
    row.n++;
    row.wins += Number(x.netHit);
  }
  return idx;
}

export function posterior(idx, x, cfg) {
  const rows = idx.get(x.method + ':' + x.h);
  if (!rows) return null;
  const levels = Array.from({length: 5}, () => ({ n: 0, wins: 0 }));
  let n = 0, wins = 0;
  for (const g of rows.values()) {
    // Gruppi disgiunti: ogni esito contribuisce una volta sola. Prima gli
    // altri cross, poi il regime, le valute comuni e infine la coppia.
    const same = g.regime === x.regime;
    const share = x.pair.includes(g.pair.slice(0,3)) || x.pair.includes(g.pair.slice(3));
    const i = g.pair === x.pair ? (same ? 4 : 3) : share ? 2 : same ? 1 : 0;
    levels[i].n += g.n;
    levels[i].wins += g.wins;
    n += g.n;
    wins += g.wins;
  }
  if (n < cfg.research.minTrain) return null;
  let a = 1, b = 1;
  for (const l of levels) {
    if (!l.n) continue;
    const p = a / (a + b), weight = Math.min(cfg.research.priorStrength, a + b);
    a = p * weight + l.wins;
    b = (1-p) * weight + l.n - l.wins;
  }
  const p = a / (a+b);
  return { p, sd: Math.sqrt(p*(1-p)/(a+b+1)), base: wins/n, n, pair_n: levels[3].n + levels[4].n,
    regime_n: levels[4].n, samples: levels.map(l => l.n) };
}

// Congela il training al 31 dicembre precedente. Stesso insieme di casi
// per entrambe le previsioni. Ricampiona gruppi di esposizione correlata.
export function compareModels(signals, cfg) {
  const years = [...new Set(signals.map(s => s.date.slice(0,4)))].sort();
  const byH = Object.fromEntries(cfg.horizons.map(h => [h, []]));
  for (const year of years) {
    const idx = sampleIndex(signals, (+year-1) + '-12-31'), memo = new Map();
    for (const x of signals) {
      if (!x.date.startsWith(year) || typeof x.netHit !== 'boolean') continue;
      const k = [x.method,x.h,x.pair,x.regime].join('|');
      if (!memo.has(k)) memo.set(k, posterior(idx,x,cfg));
      const m = memo.get(k);
      if (!m) continue;
      byH[x.h].push({ year, pair:x.pair, h:x.h, dir:x.dir, signal_day:x.date,
        model: (m.p - Number(x.netHit))**2, base:(m.base - Number(x.netHit))**2 });
    }
  }
  function summary(xs) {
    if (!xs.length) return {n:0};
    const avg = field => xs.reduce((sum, x) => sum + x[field], 0)/xs.length;
    return { n:xs.length, model:round(avg('model'),6), base:round(avg('base'),6) };
  }
  return Object.fromEntries(Object.entries(byH).map(([h,xs]) => {
    const groups = clusters(xs);
    const blocks = new Map();
    xs.forEach((x,i) => {
      const g = groups[i];
      if (!blocks.has(g)) blocks.set(g, {g,n:0,d:0});
      const block = blocks.get(g);
      block.n++;
      block.d += x.model - x.base;
    });
    const ci = clusterBoot([...blocks.values()], s=>s.g, vs=>{
      let n=0, sum=0;
      for (const v of vs) { n += v.n; sum += v.d; }
      return sum/n;
    }, 500);
    return [h,{...summary(xs), groups:blocks.size, diff_ci:ci.map(v=>round(v,6)),
      years:years.map(year=>({year,...summary(xs.filter(x=>x.year===year))})).filter(y=>y.n)}];
  }));
}
