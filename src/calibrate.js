// Calibrazione delle idee: probabilità di R netto positivo e R netto atteso, con verifica walk-forward a blocchi annuali.
// Riferimento semplice: frequenza di successo e R medio storici della stessa strategia sullo stesso orizzonte.
// Le idee della stessa sera esposte allo stesso movimento valutario (stessa valuta comprata o venduta) formano un gruppo:
// l'incertezza si stima ricampionando i gruppi, non le singole idee, perché idee correlate valgono meno di idee indipendenti.

const BR = ['Fondamentali', 'Prezzo e cross-asset', 'Posizionamento', 'Edge storico'];
const WARN = ['voce_fatto', 'prezzo_vs_notizia', 'fine_mese', 'cambio_tono_bc', 'sentiment_pos'];

/**
 * Gruppi di esposizione: idee che comprano (o vendono) la stessa valuta nello stesso blocco di tempo lungo quanto l'orizzonte
 * (settimana per 5 sedute, quattro settimane per 20) finiscono nello stesso gruppo, anche se nate in sere diverse: condividono
 * gran parte dello stesso movimento. Il blocco fisso evita che le catene di idee sovrapposte uniscano un anno intero in un gruppo.
 * Gli intervalli ricampionano i gruppi (bootstrap a blocchi), non le singole idee.
 */
export function clusters(ideas) {
  const parent = ideas.map((_, i) => i), find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
  const first = new Map();
  ideas.forEach((x, i) => {
    const [b, q] = [x.pair.slice(0, 3), x.pair.slice(3)], len = (x.h ?? 5) >= 20 ? 28 : 7;
    const block = Math.floor((Date.parse(x.signal_day + 'T12:00:00Z') / 864e5 - 4) / len); // blocchi che iniziano di lunedì
    for (const k of [`${len}|${block}|${b}|${x.dir}`, `${len}|${block}|${q}|${-x.dir}`]) { if (first.has(k)) { const a = find(first.get(k)), c = find(i); if (a !== c) parent[c] = a; } else first.set(k, i); }
  });
  return ideas.map((_, i) => find(i));
}

/** Variabili del modello, tutte note all'apertura dell'idea. */
export function features(x, strategies) {
  const c = x.card || {}, br = Object.fromEntries((c.branches || []).map(b => [b.label, b.v])), w = new Set((c.warnings || []).map(z => z.k));
  return [1, x.h === 20 ? 1 : 0, ...strategies.slice(1).map(s => x.strategy === s ? 1 : 0), ...BR.map(b => br[b] ?? 0), ...WARN.map(k => w.has(k) ? 1 : 0)];
}
export const featureNames = strategies => ['costante', 'orizzonte 20', ...strategies.slice(1).map(s => 'strategia ' + s), ...BR.map(b => 'ramo ' + b), ...WARN.map(k => 'avviso ' + k)];

function solve(A, b) { // eliminazione di Gauss con pivot parziale
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12));
}
/** Regressione logistica con penalità L2 (Newton). La costante non è penalizzata. */
export function fitLogistic(X, y, lambda = 5, iters = 25) {
  const p = X[0].length; let w = Array(p).fill(0);
  for (let it = 0; it < iters; it++) {
    const H = Array.from({ length: p }, () => Array(p).fill(0)), g = Array(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      const z = X[i].reduce((a, v, k) => a + v * w[k], 0), mu = 1 / (1 + Math.exp(-z)), s = mu * (1 - mu);
      for (let a = 0; a < p; a++) { g[a] += (y[i] - mu) * X[i][a]; for (let b = 0; b < p; b++) H[a][b] += s * X[i][a] * X[i][b]; }
    }
    for (let a = 1; a < p; a++) { g[a] -= lambda * w[a]; H[a][a] += lambda; }
    const step = solve(H, g); w = w.map((v, k) => v + step[k]);
    if (Math.max(...step.map(Math.abs)) < 1e-6) break;
  }
  return w;
}
/** Regressione lineare con penalità L2 (ridge). */
export function fitRidge(X, y, lambda = 20) {
  const p = X[0].length, A = Array.from({ length: p }, () => Array(p).fill(0)), b = Array(p).fill(0);
  for (let i = 0; i < X.length; i++) for (let a = 0; a < p; a++) { b[a] += X[i][a] * y[i]; for (let c = 0; c < p; c++) A[a][c] += X[i][a] * X[i][c]; }
  for (let a = 1; a < p; a++) A[a][a] += lambda;
  return solve(A, b);
}
const dot = (w, x) => w.reduce((a, v, k) => a + v * x[k], 0);
export const predictP = (w, x) => 1 / (1 + Math.exp(-dot(w, x)));
export const predictR = (w, x) => dot(w, x);

/** Riferimento: frequenza di successo e R medio della stessa strategia e orizzonte nelle idee di addestramento. */
export function baseline(train, x, minN = 20) {
  let g = train.filter(t => t.strategy === x.strategy && t.h === x.h);
  if (g.length < minN) g = train.filter(t => t.h === x.h);
  if (!g.length) return null;
  return { p: g.filter(t => t.r > 0).length / g.length, r: g.reduce((a, t) => a + t.r, 0) / g.length, n: g.length };
}

/** Wilson per una proporzione. */
export function wilson(k, n, z = 1.96) {
  if (!n) return [null, null];
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - m) / d, (c + m) / d];
}
/** Intervallo al 95% ricampionando i gruppi (bootstrap a grappolo) per una statistica sulle idee. */
export function clusterBoot(items, groupOf, stat, reps = 1000, seed = 7) {
  const groups = new Map(); items.forEach(x => { const g = groupOf(x); (groups.get(g) || groups.set(g, []).get(g)).push(x); });
  const G = [...groups.values()]; if (G.length < 5) return [null, null];
  let s = seed; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const out = [];
  for (let r = 0; r < reps; r++) { const sample = []; for (let k = 0; k < G.length; k++) sample.push(...G[Math.floor(rnd() * G.length)]); const v = stat(sample); if (Number.isFinite(v)) out.push(v); }
  out.sort((a, b) => a - b);
  return [out[Math.floor(out.length * 0.025)], out[Math.floor(out.length * 0.975)]];
}

/**
 * Walk-forward a blocchi annuali: per ogni anno si addestra sulle idee CHIUSE prima del 1° gennaio e si prevedono le idee
 * aperte nell'anno. Restituisce le previsioni fuori campione di modello e riferimento per ogni idea valutabile.
 */
export function walkForward(ideas, { minTrain = 150, lambdaP = 5, lambdaR = 20 } = {}) {
  const closed = ideas.filter(x => x.status === 'chiusa' && x.r != null).sort((a, b) => a.signal_day.localeCompare(b.signal_day));
  const strategies = [...new Set(closed.map(x => x.strategy))].sort();
  const grp = clusters(closed); closed.forEach((x, i) => { x._g = `g${grp[i]}`; });
  const years = [...new Set(closed.map(x => x.signal_day.slice(0, 4)))].sort(), preds = [], blocks = [];
  for (const y of years) {
    const start = `${y}-01-01`, train = closed.filter(x => x.exit_day < start), test = closed.filter(x => x.signal_day.slice(0, 4) === y);
    if (train.length < minTrain || !test.length) { blocks.push({ year: y, train: train.length, test: test.length, used: false }); continue; }
    const X = train.map(x => features(x, strategies)), wP = fitLogistic(X, train.map(x => x.r > 0 ? 1 : 0), lambdaP), wR = fitRidge(X, train.map(x => x.r), lambdaR);
    for (const x of test) { const f = features(x, strategies), b = baseline(train, x); preds.push({ x, year: y, p: predictP(wP, f), r: predictR(wR, f), bp: b?.p ?? null, br: b?.r ?? null, bn: b?.n ?? 0 }); }
    blocks.push({ year: y, train: train.length, test: test.length, used: true });
  }
  return { preds, blocks, strategies };
}
