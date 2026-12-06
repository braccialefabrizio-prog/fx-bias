// Moduli "Unit-of-Risk" tratti da The Global Macro Edge (J. Netto, 2016), adattati ai fixing BCE (solo chiusure).
// Nessuno di questi moduli cambia il segnale di base sui tassi: misurano flussi, regime, posizionamento e affidabilità del driver,
// e nel backtest trasformano ogni segnale in un Netto Number realizzato per costruire la griglia coppia × regime × orizzonte.
// Senza massimi e minimi intraday, l'ATR del libro è sostituito dalla variazione assoluta media su h sedute (stessa unità del movimento).
import { std, mean, corr, percentileRank, round } from './util.js';

const lr = (a, i, j) => (a[i] != null && a[j] != null && a[i] > 0 && a[j] > 0) ? Math.log(a[i] / a[j]) * 100 : null;

/** Unità di rischio ex-ante: media di |variazione su h sedute| nelle L sedute che precedono i (escluso i). In %. */
export function riskUnit(price, i, h, L) {
  const xs = [];
  for (let k = Math.max(h, i - L); k < i; k++) { const r = lr(price, k, k - h); if (r != null) xs.push(Math.abs(r)); }
  return xs.length >= Math.min(60, L / 2) ? mean(xs) : null;
}

/** Roney Ratio: variazione su h sedute in multipli dell'unità di rischio. */
export function roney(price, i, h, L) {
  const r = lr(price, i, i - h), u = riskUnit(price, i, h, L);
  return r != null && u ? r / u : null;
}

/** Escursioni dal prezzo di partenza s fino a e (incluso), in % log, per una posizione long. */
export function excursions(price, s, e) {
  let mae = 0, mfe = 0;
  for (let k = s + 1; k <= e; k++) { const r = lr(price, k, s); if (r == null) continue; if (-r > mae) mae = -r; if (r > mfe) mfe = r; }
  return { mae, mfe };
}

/** Netto Number = variazione / ((escursione contraria + risk budget) / 2). dir = +1 long, -1 short, 0 = misura del mercato (long se su, short se giù). */
export function nettoNumber(price, s, e, rb, dir = 0, cost = 0) {
  const r = lr(price, e, s); if (r == null || !rb) return null;
  const { mae, mfe } = excursions(price, s, e);
  // dir = 0: misura del mercato con segno (positivo se il cambio sale), escursione contraria rispetto al verso del movimento
  const d = dir || (r >= 0 ? 1 : -1), adverse = d > 0 ? mae : mfe;
  return (dir ? r * dir - cost : r) / ((adverse + rb) / 2);
}

/** Score 1-100 dalla tabella del libro (Regime Profitability Factor): -1..0 → 0-25, 0..0,5 → 26-50, 0,5..1,5 → 51-75, 1,5..5 → 76-100. */
export function scoreFromNetto(nn) {
  if (nn == null || !isFinite(nn)) return null;
  const seg = [[-1, 0, 0, 25], [0, 0.5, 26, 50], [0.5, 1.5, 51, 75], [1.5, 5, 76, 100]];
  const x = Math.max(-1, Math.min(5, nn));
  for (const [a, b, sa, sb] of seg) if (x <= b) return Math.round(sa + (x - a) / (b - a) * (sb - sa));
  return 100;
}

/** Stato del prezzo per coppia: trend, range o misto (cap. 4, 13). */
export function priceState(price, i, cfg) {
  const u = cfg.uor, r5 = roney(price, i, 5, u.riskLookback), r20 = roney(price, i, 20, u.riskLookback);
  if (r5 == null || r20 == null) return { state: null, r5, r20 };
  const state = Math.abs(r20) >= u.trendMin && Math.sign(r5) === Math.sign(r20) ? 'trend' : Math.abs(r20) < u.rangeMax ? 'range' : 'misto';
  return { state, r5: round(r5, 2), r20: round(r20, 2) };
}

/** Regime di volatilità per coppia: percentile della vol realizzata a 20 sedute sulle ultime volPctWindow. */
export function volState(price, i, cfg) {
  const u = cfg.uor, rv = k => { const xs = []; for (let j = k - 19; j <= k; j++) { const r = lr(price, j, j - 1); if (r != null) xs.push(r); } return xs.length >= 15 ? std(xs) : null; };
  const cur = rv(i); if (cur == null) return { vol: null, pct: null, state: null };
  const hist = []; for (let k = Math.max(21, i - u.volPctWindow); k <= i; k += 5) { const v = rv(k); if (v != null) hist.push(v); }
  if (hist.length < 50) return { vol: round(cur, 3), pct: null, state: null };
  const pct = percentileRank(hist, cur);
  return { vol: round(cur * Math.sqrt(252), 1), pct: round(pct, 0), state: pct <= u.volLow ? 'bassa' : pct >= u.volHigh ? 'alta' : 'normale' };
}

/** Etichetta di regime usata dalla griglia del backtest. */
export const regimeKey = (ps, vs) => ps?.state && vs?.state ? `${ps.state}/${vs.state}` : null;

/** Forza per valuta: media del Roney delle 7 coppie in cui compare (segno girato se è la quotante). */
export function currencyStrength(prices, i, h, cfg) {
  const acc = Object.fromEntries(cfg.currencies.map(c => [c, []]));
  for (const { b, q, price } of prices) { const r = roney(price, i, h, cfg.uor.riskLookback); if (r == null) continue; acc[b].push(r); acc[q].push(-r); }
  return cfg.currencies.map(c => ({ ccy: c, roney: acc[c].length ? round(mean(acc[c]), 2) : null, n: acc[c].length }))
    .sort((x, y) => (y.roney ?? -99) - (x.roney ?? -99));
}

/** Breakout di range: |variazione 1 seduta| ≥ 1 range medio dopo sedute compresse (cap. 4). */
export function rangeBreakout(price, i, cfg) {
  const u = cfg.uor, r1 = roney(price, i, 1, u.riskLookback); if (r1 == null) return null;
  const r20 = roney(price, i - 1, 20, u.riskLookback);
  return Math.abs(r1) >= 1 && r20 != null && Math.abs(r20) < u.rangeMax ? { dir: Math.sign(r1), r1: round(r1, 2) } : null;
}

/** Regime globale di rischio (cap. 7): VIX, S&P 500 e correlazione AUDJPY–S&P. ctx: array allineati alle date. */
export function riskRegime(ctx, audjpy, i, cfg) {
  const u = cfg.uor, vix = ctx.vix, spx = ctx.risk;
  // Gli array contengono già l'ultimo valore disponibile entro il limite di età.
  if (!vix || !spx || vix[i] == null || spx[i] == null) return { state: null, note: 'VIX o S&P 500 non disponibili' };
  const vh = []; for (let k = Math.max(0, i - u.volPctWindow); k <= i; k++) if (vix[k] != null) vh.push(vix[k]);
  const vixPct = percentileRank(vh, vix[i]);
  let k20 = i - 20; while (k20 > 0 && vix[k20] == null) k20--;
  const vixChg = vix[k20] ? (vix[i] / vix[k20] - 1) * 100 : null;
  const spx20 = lr(spx, i, i - 20);
  const a = [], b = []; for (let k = i - 19; audjpy && k <= i; k++) { const x = lr(audjpy, k, k - 1), y = lr(spx, k, k - 1); if (x != null && y != null) { a.push(x); b.push(y); } }
  const c = a.length >= 12 ? corr(a, b) : null;
  let state = 'neutrale';
  if (vixPct >= u.riskOffVixPct || (vixChg != null && vixChg >= u.riskOffVixJump && spx20 != null && spx20 < 0)) state = 'risk-off';
  else if (vixPct <= u.riskOnVixPct && spx20 != null && spx20 > 0) state = 'risk-on';
  return { state, vix: vix[i], vix_pct: round(vixPct, 0), vix_chg20: round(vixChg, 1), spx20: round(spx20, 2), corr_audjpy_spx20: round(c, 2) };
}

/** Test di non-reazione dei rifugi (cap. 8, 16): nei giorni di forte calo dell'S&P, JPY e CHF si apprezzano? */
export function safeHavenTest(ctx, prices, i, cfg) {
  const spx = ctx.risk; if (!spx) return null;
  const rets = []; for (let k = Math.max(1, i - 252); k < i; k++) { const r = lr(spx, k, k - 1); if (r != null) rets.push(r); }
  if (rets.length < 120) return null;
  const sd = std(rets), out = {};
  for (const hv of ['JPY', 'CHF']) {
    const legs = prices.filter(p => p.b === hv || p.q === hv);
    let days = 0, up = 0;
    for (let k = Math.max(1, i - cfg.uor.havenLookback + 1); k <= i; k++) {
      const s = lr(spx, k, k - 1); if (s == null || s > -cfg.uor.havenSigma * sd) continue;
      const m = legs.map(p => { const r = lr(p.price, k, k - 1); return r == null ? null : p.b === hv ? r : -r; }).filter(x => x != null);
      if (!m.length) continue; days++; if (mean(m) > 0) up++;
    }
    out[hv] = { days, up, share: days ? round(up / days * 100, 0) : null, broken: days >= 3 && up / days < 0.5 };
  }
  return out;
}

/** Rottura del driver tassi (cap. 13, 16, 17): correlazione breve vs lunga tra rendimenti del cambio e variazioni del differenziale. */
export function driverBreak(price, D, i, cfg) {
  const u = cfg.uor, c = n => { const a = [], b = []; for (let k = i - n + 1; k <= i; k++) { const x = lr(price, k, k - 1); const y = D[k] != null && D[k - 1] != null ? D[k] - D[k - 1] : null; if (x != null && y != null) { a.push(x); b.push(y); } } return a.length >= n * 0.6 ? corr(a, b) : null; };
  const short = c(u.corrShort), long = c(u.corrLong);
  if (short == null || long == null) return null;
  const broken = Math.abs(long) >= u.corrLongMin && (Math.sign(short) !== Math.sign(long) || Math.abs(short) < u.corrShortMin);
  return { short: round(short, 2), long: round(long, 2), broken };
}

/** COT per estremi e inversioni (cap. 17): z del netto/OI su 3 anni e variazione a 4 settimane. rows ordinati per report_date. */
export function cotState(rows, instant, cfg) {
  const u = cfg.uor, av = rows.filter(r => r.available_at <= instant && r.oi);
  if (av.length < 60) return null;
  const hist = av.slice(-cfg.cot.percentileWeeks).map(r => r.net / r.oi * 100);
  const cur = hist.at(-1), m = mean(hist), s = std(hist); if (!s) return null;
  const z = (cur - m) / s, chg4 = hist.length > 4 ? cur - hist.at(-5) : null;
  const chg2 = hist.length > 2 ? [cur - hist.at(-2), hist.at(-2) - hist.at(-3)] : null;
  let state = 'normale';
  if (Math.abs(z) >= u.cotExtreme) {
    const reversing = chg2 && chg2.every(x => Math.sign(x) === -Math.sign(z) && x !== 0);
    state = reversing ? 'affollato_che_gira' : chg4 != null && Math.sign(chg4) === Math.sign(z) ? 'affollato_che_estende' : 'affollato';
  } else if (Math.abs(z) < u.cotNeutral && chg4 != null && Math.abs(chg4) >= u.cotNewFlow) state = 'neutrale_che_si_muove';
  return { z: round(z, 2), net_pct_oi: round(cur, 1), chg4_pt: round(chg4, 1), state, report_date: av.at(-1).report_date };
}

/* ---------- strategie alternative al motore tassi (Strategy Grid, cap. 5 e 8) ---------- */
/** Flussi: segue la direzione del Roney a 20 sedute quando supera trendMin (il denaro va dove sta già andando). */
export function flowsSignal(price, i, cfg) {
  const r20 = roney(price, i, 20, cfg.uor.riskLookback);
  return r20 != null && Math.abs(r20) >= cfg.uor.trendMin ? Math.sign(r20) : 0;
}
/** Ritorno alla media: solo orizzonte breve e solo in regime di range; contro il movimento a 5 sedute oltre 1 range medio. */
export function meanRevSignal(price, i, h, cfg, D = null) {
  if (h !== cfg.horizons[0]) return 0;
  if (D && cfg.uor.mrShockFilter && recentShock(price, D, i, cfg, cfg.uor.mrShockDays)) return 0; // regola 9: mai contro una sorpresa dei tassi
  const ps = priceState(price, i, cfg); if (ps.state !== 'range') return 0;
  const r5 = roney(price, i, 5, cfg.uor.riskLookback);
  return r5 != null && Math.abs(r5) >= cfg.uor.mrMin ? -Math.sign(r5) : 0;
}
export const STRATEGY_LABEL = { proxy2y: 'Tassi (proxy 2y)', ois: 'Tassi a breve (1 anno)', flussi: 'Flussi', media: 'Ritorno alla media', shock: 'Shock dei tassi', disloc: 'Dislocazione dai driver', cot: 'COT da seguire' };

/* ---------- strategie da The Art of Currency Trading (B. Donnelly) ---------- */
/** Shock dei tassi (regola 9: le sorprese delle banche centrali si seguono): variazione del differenziale in un giorno oltre shockZ
 *  deviazioni standard (252 sedute precedenti) e cambio mosso nello stesso verso per almeno shockMinRange range medi. Ritorna +1/-1/0. */
export function ratesShock(price, D, i, cfg) {
  const u = cfg.uor; if (D[i] == null || D[i - 1] == null) return 0;
  const xs = []; for (let k = Math.max(1, i - 252); k < i; k++) if (D[k] != null && D[k - 1] != null) xs.push(D[k] - D[k - 1]);
  if (xs.length < 120) return 0;
  const sd = std(xs); if (!sd) return 0;
  const z = (D[i] - D[i - 1]) / sd, r1 = roney(price, i, 1, u.riskLookback);
  return Math.abs(z) >= u.shockZ && r1 != null && Math.sign(r1) === Math.sign(z) && Math.abs(r1) >= u.shockMinRange ? Math.sign(z) : 0;
}
/** Shock dei tassi nelle ultime n sedute (incluso i): direzione dell'ultimo, o 0. */
export function recentShock(price, D, i, cfg, n = 5) {
  if (!D) return 0;
  for (let k = i; k > i - n && k > 1; k--) { const s = ratesShock(price, D, k, cfg); if (s) return s; }
  return 0;
}

/** Minimi quadrati con intercetta: y ~ X (colonne). Ritorna { beta, r2 } o null. */
function ols(y, X) {
  const n = y.length, p = X.length + 1; if (n < p + 10) return null;
  const row = t => [1, ...X.map(c => c[t])];
  const XtX = Array.from({ length: p }, () => Array(p).fill(0)), Xty = Array(p).fill(0);
  for (let t = 0; t < n; t++) { const r = row(t); for (let a = 0; a < p; a++) { Xty[a] += r[a] * y[t]; for (let b = 0; b < p; b++) XtX[a][b] += r[a] * r[b]; } }
  // eliminazione di Gauss
  const M = XtX.map((r, a) => [...r, Xty[a]]);
  for (let c = 0; c < p; c++) {
    let piv = c; for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < p; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= p; k++) M[r][k] -= f * M[c][k]; }
  }
  const beta = M.map((r, a) => r[p] / r[a]);
  const ym = mean(y); let ss = 0, sr = 0;
  for (let t = 0; t < n; t++) { const f = row(t).reduce((s, v, a) => s + v * beta[a], 0); ss += (y[t] - ym) ** 2; sr += (y[t] - f) ** 2; }
  return { beta, r2: ss ? 1 - sr / ss : 0 };
}

/** Driver della coppia (Fig. 8.9 di Donnelly, con i dati disponibili): differenziale tassi sempre; petrolio se c'è il CAD;
 *  S&P 500 se c'è JPY, AUD o NZD. Ritorna [{ name, s }] dove s è la serie allineata alle date. */
export function pairDrivers(b, q, D, ctx, extra = false) {
  const out = [{ name: 'tassi', s: D }];
  // S&P, petrolio e oro presi solo quando già pubblicati arrivano in ritardo rispetto al fixing: nel backtest peggiorano il segnale
  if (!extra) return out;
  if ((b === 'CAD' || q === 'CAD') && ctx.oil) out.push({ name: 'petrolio', s: ctx.oil, log: true });
  if (['JPY', 'AUD', 'NZD'].some(c => c === b || c === q) && ctx.risk) out.push({ name: 'S&P 500', s: ctx.risk, log: true });
  if ((b === 'AUD' || q === 'AUD') && ctx.gold) out.push({ name: 'oro', s: ctx.gold, log: true });
  return out;
}

/** Dislocazione valuta-driver (cap. 8): la coppia si è allontanata dal valore implicato dai suoi driver nelle ultime dislocDays sedute?
 *  Stima su dislocFit sedute precedenti; residuo cumulato in range medi. Segnale verso il valore dei driver, solo se il modello spiega
 *  abbastanza (R² ≥ dislocMinR2) e i driver non tirano in versi opposti (niente venti contrari). */
export function dislocation(price, drivers, i, cfg) {
  const u = cfg.uor, n = u.dislocDays, fitEnd = i - n, fitStart = fitEnd - u.dislocFit; if (fitStart < 2 || !drivers?.length || !drivers[0].s) return null;
  const hasEndpoints = d => d.s[fitEnd] != null && d.s[i] != null && (!d.log || (d.s[fitEnd] > 0 && d.s[i] > 0));
  if (!hasEndpoints(drivers[0])) return null;
  drivers = drivers.filter(hasEndpoints);
  const chg = (d, k) => { const a = d.s[k], b = d.s[k - 1]; if (a == null || b == null) return null; return d.log ? (a > 0 && b > 0 ? Math.log(a / b) * 100 : null) : a - b; };
  const y = [], X = drivers.map(() => []);
  for (let k = fitStart + 1; k <= fitEnd; k++) {
    const r = lr(price, k, k - 1), xs = drivers.map(d => chg(d, k)); if (r == null || xs.some(v => v == null)) continue;
    y.push(r); xs.forEach((v, j) => X[j].push(v));
  }
  const m = ols(y, X); if (!m || m.r2 < u.dislocMinR2) return null;
  const actual = lr(price, i, fitEnd); if (actual == null) return null;
  const contrib = drivers.map((d, j) => m.beta[j + 1] * (d.log ? lr(d.s, i, fitEnd) : d.s[i] - d.s[fitEnd]));
  const implied = contrib.reduce((a, v) => a + v, 0), ru = riskUnit(price, i, n, u.riskLookback); if (!ru) return null;
  const z = (actual - implied) / ru;
  const big = contrib.filter(v => Math.abs(v) >= 0.25 * ru), conflict = big.some(v => Math.sign(v) !== Math.sign(big[0]));
  return { lookback: n, z: round(z, 2), r2: round(m.r2, 2), implied_pct: round(implied, 2), actual_pct: round(actual, 2), conflict, drivers: drivers.map(d => d.name),
    dir: !conflict && Math.abs(z) >= u.dislocZ ? -Math.sign(z) : 0 };
}

/** COT da seguire (cap. 9): direzione della variazione a 4 settimane del netto/OI di ciascuna valuta, oltre cotNewFlow punti. */
export function cotFollowDir(rowsB, rowsQ, instant, cfg) {
  const s = rows => { const av = rows.filter(r => r.available_at <= instant && r.oi); if (av.length < 6) return null;
    const cur = av.at(-1), prev = av.at(-5); const ch = cur.net / cur.oi * 100 - prev.net / prev.oi * 100;
    return Math.abs(ch) >= cfg.uor.cotNewFlow ? Math.sign(ch) : 0; };
  const a = s(rowsB), b = s(rowsQ); if (a == null && b == null) return 0;
  return Math.sign((a ?? 0) - (b ?? 0));
}

/** Costo di un'operazione in % del prezzo: spread andata e ritorno + swap (carry) per h sedute, dalla parte di chi la tiene. */
export function tradeCostPct(b, q, price, dir, h, rb_, rq_, cfg) {
  const c = cfg.costs; if (!c || !price) return 0;
  const pair = b + q, major = c.majors.includes(pair), cross = !major && (['EUR', 'GBP', 'JPY'].includes(b) || ['EUR', 'GBP', 'JPY'].includes(q)) && c.crossesEurGbpJpy;
  const pips = major ? c.spreadPips.major : cross ? c.spreadPips.cross : c.spreadPips.other;
  const pip = q === 'JPY' ? 0.01 : 0.0001, spread = pips * pip / price * 100;
  const carry = rb_ != null && rq_ != null ? dir * (rb_ - rq_) * h / 252 : 0; // % guadagnata (o pagata) tenendo la posizione
  const markup = c.swapMarkupPctYear * h / 252;
  return spread - carry + markup;
}
