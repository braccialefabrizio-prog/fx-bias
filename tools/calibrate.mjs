#!/usr/bin/env node
// Report della ricostruzione e calibrazione walk-forward.
//   node tools/calibrate.mjs counts --ideas /tmp/ideas_storiche.json            → numerosità, date, esempio di idea
//   node tools/calibrate.mjs fit --ideas /tmp/ideas_storiche.json --out calib.json → verifica fuori campione e modello per il vivo
import fs from 'node:fs';
import { walkForward, clusters, wilson, clusterBoot, features, featureNames, fitLogistic, fitRidge, baseline } from '../src/calibrate.js';

const [cmd, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((a, x, i, all) => (x.startsWith('--') ? a.push([x.slice(2), all[i + 1]]) : a, a), []));
const J = JSON.parse(fs.readFileSync(args.ideas, 'utf8')), all = J.ideas;
const closed = all.filter(x => x.status === 'chiusa' && x.r != null);
const f2 = v => v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(2), pc = v => v == null ? '–' : (v * 100).toFixed(1) + '%';
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;

if (cmd === 'counts') {
  const g = clusters(closed); closed.forEach((x, i) => { x._g = `g${g[i]}`; });
  const by = new Map(); for (const x of closed) { const k = `${x.label}|${x.h}`; (by.get(k) || by.set(k, []).get(k)).push(x); }
  console.log(`Sere ricostruite: ${J.evenings} (${J.first} → ${J.last}) · idee ${all.length}, chiuse ${closed.length}, gruppi di esposizione ${new Set(closed.map(x => x._g)).size}\n`);
  console.log('Strategia | Orizzonte | Idee | Gruppi | Prima idea | Positive | R medio netto | Stop');
  for (const [k, xs] of [...by].sort((a, b) => b[1].length - a[1].length)) {
    const [lab, h] = k.split('|'), pos = xs.filter(x => x.r > 0).length;
    console.log(`${lab} | ${h} | ${xs.length} | ${new Set(xs.map(x => x._g)).size} | ${xs.map(x => x.signal_day).sort()[0]} | ${pc(pos / xs.length)} | ${f2(mean(xs.map(x => x.r)))} | ${xs.filter(x => x.exit_why === 'stop').length}`);
  }
  const years = [...new Set(closed.map(x => x.signal_day.slice(0, 4)))].sort();
  console.log('\nIdee chiuse prima di ogni anno (addestramento disponibile): ' + years.map(y => `${y}: ${closed.filter(x => x.exit_day < y + '-01-01').length}`).join(' · '));
  const av = {}; for (const x of closed) for (const [k, v] of Object.entries(x.card?.availability || {})) { av[k] ||= [0, 0]; av[k][v ? 0 : 1]++; }
  console.log('Rami con dati all’apertura (sì / non disponibile): ' + Object.entries(av).map(([k, [y, n]]) => `${k} ${y}/${n}`).join(' · '));
  const ex = closed.find(x => x.signal_day >= '2024-01-01' && x.card?.stars >= 1) || closed.at(-1);
  console.log('\nEsempio di idea ricostruita:\n' + JSON.stringify(ex, null, 1));
} else if (cmd === 'fit') {
  const MIN_SHOW = 60;
  const { preds, blocks, strategies } = walkForward(all);
  const ev = preds.filter(p => p.bp != null), grp = p => p.x._g;
  const hitOf = p => p.x.r > 0 ? 1 : 0, brier = (ps, k) => mean(ps.map(p => (p[k] - hitOf(p)) ** 2)), mse = (ps, k) => mean(ps.map(p => (p[k] - p.x.r) ** 2));
  const ngr = s => new Set(s.map(grp)).size;
  const rank = a => { const o = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length); o.forEach(([, i], k) => { r[i] = k; }); return r; };
  const spearman = s => { if (s.length < 10) return null; const a = rank(s.map(p => p.r)), b = rank(s.map(p => p.x.r)), ma = mean(a), mb = mean(b); let c = 0, va = 0, vb = 0; for (let i = 0; i < a.length; i++) { c += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; } return c / Math.sqrt(va * vb); };
  const H = [...new Set(ev.map(p => p.x.h))].sort((a, b) => a - b), res = { generated_at: new Date().toISOString(), model_version: J.model, trained_through: J.last, period_note: 'dal ' + J.first + ' al ' + J.last, blocks, horizons: {} };
  for (const h of H) {
    const E = ev.filter(p => p.x.h === h), R = { n: E.length, groups: ngr(E) };
    R.summary = { hit:mean(E.map(hitOf)), r:mean(E.map(p=>p.x.r)), r_ci:clusterBoot(E,grp,z=>mean(z.map(p=>p.x.r))) };
    // 1. anno per anno
    R.by_year = [...new Set(E.map(p => p.year))].sort().map(y => { const s = E.filter(p => p.year === y), k = s.filter(p => p.x.r > 0).length;
      return { year: y, n: s.length, groups: ngr(s), p_model: mean(s.map(p => p.p)), p_base: mean(s.map(p => p.bp)), hit: k / s.length, hit_ci: clusterBoot(s, grp, z => mean(z.map(hitOf))),
        r_model: mean(s.map(p => p.r)), r_base: mean(s.map(p => p.br)), r_real: mean(s.map(p => p.x.r)), r_ci: clusterBoot(s, grp, z => mean(z.map(p => p.x.r))), brier_model: brier(s, 'p'), brier_base: brier(s, 'bp'), mse_model: mse(s, 'r'), mse_base: mse(s, 'br') }; });
    R.brier = { model: brier(E, 'p'), base: brier(E, 'bp'), diff_ci: clusterBoot(E, grp, z => brier(z, 'p') - brier(z, 'bp')) };
    R.mse = { model: mse(E, 'r'), base: mse(E, 'br'), diff_ci: clusterBoot(E, grp, z => mse(z, 'r') - mse(z, 'br')) };
    // calibrazione delle probabilità per fasce
    R.calib_p = [[0, 0.45], [0.45, 0.5], [0.5, 0.55], [0.55, 1]].map(([a, b]) => { const s = E.filter(p => p.p >= a && p.p < b), k = s.filter(p => p.x.r > 0).length; return { band: `${(a * 100).toFixed(0)}-${(b * 100).toFixed(0)}%`, n: s.length, groups: ngr(s), pred: mean(s.map(p => p.p)), real: s.length ? k / s.length : null, ci: clusterBoot(s, grp, z => mean(z.map(hitOf))) }; });
    // 2. il ranking serve? terzili di R atteso del modello e scelta della migliore idea nella stessa sera
    const q = [...E].sort((a, b) => a.r - b.r), T = 3;
    R.terciles = Array.from({ length: T }, (_, k) => { const s = q.slice(Math.floor(k * q.length / T), Math.floor((k + 1) * q.length / T)); return { tercile: ['basso', 'medio', 'alto'][k], n: s.length, groups: ngr(s), pred: mean(s.map(p => p.r)), real: mean(s.map(p => p.x.r)), ci: clusterBoot(s, grp, z => mean(z.map(p => p.x.r))), hit: mean(s.map(hitOf)) }; });
    const top = q.slice(Math.floor(2 * q.length / 3)), bot = q.slice(0, Math.floor(q.length / 3));
    R.top_minus_bottom = { diff: mean(top.map(p => p.x.r)) - mean(bot.map(p => p.x.r)), ci: clusterBoot([...top.map(p => ({ ...p, _t: 1 })), ...bot.map(p => ({ ...p, _t: 0 }))], grp, z => mean(z.filter(p => p._t).map(p => p.x.r)) - mean(z.filter(p => !p._t).map(p => p.x.r))) };
    R.spearman = { rho: spearman(E), ci: clusterBoot(E, grp, spearman, 500) };
    const byEve = new Map(); for (const p of E) (byEve.get(p.x.signal_day) || byEve.set(p.x.signal_day, []).get(p.x.signal_day)).push(p);
    const picks = [...byEve.values()].filter(s => s.length >= 2).map(s => { const best = s.reduce((a, b) => b.r > a.r ? b : a); return { _g: s[0].x.signal_day, d: best.x.r - mean(s.filter(p => p !== best).map(p => p.x.r)) }; });
    R.same_evening = { evenings: picks.length, diff: mean(picks.map(p => p.d)), ci: clusterBoot(picks, p => p._g, z => mean(z.map(p => p.d))) };
    // stelle come riferimento del ranking attuale
    R.by_stars = [0, 1, 2].map(st => { const s = E.filter(p => Math.min(2, p.x.card?.stars ?? 0) === st), k = s.filter(p => p.x.r > 0).length; return { stars: st === 2 ? '2+' : String(st), n: s.length, groups: ngr(s), hit: s.length ? k / s.length : null, r: mean(s.map(p => p.x.r)), ci: clusterBoot(s, grp, z => mean(z.map(p => p.x.r))) }; });
    // 3. per strategia, con soglia di numerosità
    R.by_strategy = [...new Set(E.map(p => p.x.label))].map(lab => { const s = E.filter(p => p.x.label === lab), k = s.filter(p => p.x.r > 0).length, ok = s.length >= MIN_SHOW;
      return { strategy: lab, n: s.length, groups: ngr(s), insufficient: !ok, hit: ok ? k / s.length : null, hit_ci: ok ? clusterBoot(s, grp, z => mean(z.map(hitOf))) : null, r: ok ? mean(s.map(p => p.x.r)) : null, r_ci: ok ? clusterBoot(s, grp, z => mean(z.map(p => p.x.r))) : null }; }).sort((a, b) => b.n - a.n);
    res.horizons[h] = R;
  }
  // 4. modello dal vivo: addestrato su tutte le idee chiuse; si mostra solo dove ha battuto il riferimento fuori campione
  const X = closed.map(x => features(x, strategies)), wP = fitLogistic(X, closed.map(x => x.r > 0 ? 1 : 0)), wR = fitRidge(X, closed.map(x => x.r));
  const allG = clusters(closed); closed.forEach((x, i) => { x._g = `g${allG[i]}`; });
  const groups = {};
  for (const k of [...new Set(closed.map(x => `${x.strategy}|${x.h}`))]) {
    const s = closed.filter(x => `${x.strategy}|${x.h}` === k), pos = s.filter(x => x.r > 0).length;
    groups[k] = { n: s.length, groups: new Set(s.map(x => x._g)).size, pos, r: s.reduce((a, x) => a + x.r, 0), p_ci: clusterBoot(s, x => x._g, z => mean(z.map(x => x.r > 0 ? 1 : 0))), r_ci: clusterBoot(s, x => x._g, z => mean(z.map(x => x.r))) };
  }
  const beats = h => ({ p: (res.horizons[h]?.brier.diff_ci?.[1] ?? 1) < 0, r: (res.horizons[h]?.mse.diff_ci?.[1] ?? 1) < 0 });
  res.live = { version: `${J.model}-calib-${new Date().toISOString().slice(0, 10)}`, trained_on: closed.length, period: [closed[0]?.signal_day, closed.at(-1)?.signal_day], strategies, features: featureNames(strategies), wP, wR,
    use_model: Object.fromEntries(H.map(h => [h, beats(h)])), minN: MIN_SHOW, groups };
  fs.writeFileSync(args.out, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ ...res, live: { ...res.live, wP: undefined, wR: undefined } }, null, 1));
} else { console.error('comando: counts | fit'); process.exit(2); }
