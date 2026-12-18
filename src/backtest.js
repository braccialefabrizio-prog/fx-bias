// Validazione walk-forward: il segnale di ogni data usa solo dati disponibili a quell'istante (z calcolato sulle 252 sedute precedenti).
// Esito: variazione del cambio dalla prima quotazione dopo il segnale (fixing BCE della seduta successiva) a h sedute dopo.
// Esiti non sovrapposti: si valuta un segnale ogni h sedute. Le soglie sono fisse (nessuna calibrazione sugli stessi esiti).
import { pairsOf, rateSignal, rateArrays, rateDifferential, chooseMethod, marketDriversAsOf, buildCalendar, pairPrices, cotAsOf, retailAsOf, macroContext, cotIndex } from './engine.js';
import { signalInstant, round, mean } from './util.js';
import { nettoNumber, riskUnit, priceState, volState, regimeKey, scoreFromNetto, flowsSignal, meanRevSignal, ratesShock, dislocation, pairDrivers, cotFollowDir, tradeCostPct } from './uor.js';

export function runBacktest(S, cfg) {
  const dates = buildCalendar(S, cfg); const instants = dates.map(d => signalInstant(d, cfg));
  const A = rateArrays(S, cfg, dates, instants);
  const startIdx = Math.max(0, dates.findIndex(d => d >= cfg.backtest.startDate));
  const hasRetail = S.retail.length > 0, hasMacro = S.macro.some(m => m.consensus != null && m.actual != null);
  // ogni segnale valutato si conserva con la data del segnale e la data d'uscita: la griglia si costruisce con i soli esiti già chiusi
  const res = [], signals = [], sig = (method, pair, h, regime, i, v) => signals.push({ method, pair, h, regime, date: dates[i], exit: dates[i + 1 + h], ...v });
  for (const method of ['proxy2y', 'ois']) {
    for (const [b, q] of pairsOf(cfg)) {
      const rA = A[method][b].v, rB = A[method][q].v; if (!rA.some(v => v != null) || !rB.some(v => v != null)) continue;
      const price = pairPrices(S, dates, b, q);
      for (const h of cfg.horizons) {
        const s = rateSignal(rA, rB, h, cfg);
        const acc = { rates: [], cot: [], retail: [], macro: [] };
        for (let i = startIdx; i + 1 + h < dates.length; i += h) {
          const st = s.st[i]; if (st === 'dati_insufficienti') continue;
          const e0 = price[i + 1], e1 = price[i + 1 + h]; if (!e0 || !e1) continue;
          const ret = Math.log(e1 / e0) * 100, dir = st === 'rialzista' ? 1 : st === 'ribassista' ? -1 : 0;
          acc.rates.push({ dir, ret });
          // Netto Number realizzato (Unit-of-Risk): escursione contraria lungo il percorso e risk budget ex-ante = range medio su h sedute
          if (dir && cfg.uor) {
            // costi (spread + swap) solo sul segnale: per avere edge deve battere la direzione opposta anche dopo averli pagati
            const rb = riskUnit(price, i, h, cfg.uor.riskLookback), cost = tradeCostPct(b, q, price[i + 1], dir, h, A.proxy2y[b].v[i], A.proxy2y[q].v[i], cfg), nn = nettoNumber(price, i + 1, i + 1 + h, rb, dir, cost), opp = nettoNumber(price, i + 1, i + 1 + h, rb, -dir);
            if (nn != null && opp != null) { const rk = regimeKey(priceState(price, i, cfg), volState(price, i, cfg)) || 'n.d.'; sig(method, b + q, h, rk, i, { dir, nn, opp, netHit: ret * dir > cost, hit: ret * dir > 0 }); }
          }
          // + COT: si tiene il segnale solo se i flussi della settimana sono coerenti
          const cb = cotAsOf(S.cot, b, instants[i], cfg), cq = cotAsOf(S.cot, q, instants[i], cfg);
          if (cb && cq && cb.prev_net_pct_oi != null && cq.prev_net_pct_oi != null) { const flow = (cb.net_pct_oi - cb.prev_net_pct_oi) - (cq.net_pct_oi - cq.prev_net_pct_oi); acc.cot.push({ dir: dir && Math.sign(flow) === dir ? dir : 0, ret }); }
          // + retail: lettura contrarian, solo dove esiste storico retail
          if (hasRetail) { const r = retailAsOf(S.retail, b + q, instants[i]); if (r && r.time_utc >= dates[Math.max(0, i - 5)]) { const lng = r.long_pct; const opp = dir > 0 ? lng <= 100 - cfg.retail.imbalancePct : dir < 0 ? lng >= cfg.retail.imbalancePct : false; acc.retail.push({ dir: opp ? dir : 0, ret }); } }
          // + macro: si tiene il segnale se l'ultima sorpresa sulle due valute è coerente
          if (hasMacro) { const mb = macroContext(S.macro, b, instants[Math.max(0, i - 5)], instants[i], cfg), mq = macroContext(S.macro, q, instants[Math.max(0, i - 5)], instants[i], cfg); const t = x => x.tone === 'hawkish' ? 1 : x.tone === 'dovish' ? -1 : 0; const sc = mb.reduce((a, x) => a + t(x), 0) - mq.reduce((a, x) => a + t(x), 0); if (mb.length || mq.length) acc.macro.push({ dir: dir && Math.sign(sc) === dir ? dir : 0, ret }); }
        }
        for (const [variant, arr] of Object.entries(acc)) {
          const unavailable = (variant === 'retail' && !hasRetail) ? 'storico retail assente' : (variant === 'macro' && !hasMacro) ? 'storico macro con consenso ed effettivo assente' : null;
          res.push({ method, pair: b + q, h, variant, unavailable, ...metrics(arr) });
        }
      }
    }
  }
  const agg = [];
  for (const method of ['proxy2y', 'ois']) for (const h of cfg.horizons) for (const variant of ['rates', 'cot', 'retail', 'macro']) {
    const rs = res.filter(r => r.method === method && r.h === h && r.variant === variant && r.n);
    if (!rs.length) continue;
    const n = rs.reduce((a, r) => a + r.n, 0), nd = rs.reduce((a, r) => a + r.n_dir, 0), hits = rs.reduce((a, r) => a + (r.hit_rate ?? 0) * r.n_dir / 100, 0), mv = rs.reduce((a, r) => a + (r.avg_move_pct ?? 0) * r.n_dir, 0);
    agg.push({ method, h, variant, pairs: rs.length, n, n_dir: nd, hit_rate: nd ? round(hits / nd * 100, 1) : null, avg_move_pct: nd ? round(mv / nd, 3) : null, neutral_share: n ? round((n - nd) / n * 100, 1) : null });
  }
  // Strategie alternative al motore tassi, stesse regole di entrata, uscita, costi e Netto Number.
  // Flussi, ritorno alla media e COT: un segnale ogni h sedute. Shock dei tassi e dislocazione sono eventi: si valutano ogni seduta
  // e si tiene il primo segnale, poi si salta fino all'uscita (operazioni non sovrapposte).
  if (cfg.uor) {
    const ctx = marketDriversAsOf(S, dates, instants, cfg), CI = cotIndex(S.cot);
    for (const [b, q] of pairsOf(cfg)) {
      const price = pairPrices(S, dates, b, q), regAt = new Map(), rA = A.proxy2y[b].v, rB = A.proxy2y[q].v;
      const methods = dates.map((_, k) => chooseMethod(A, cfg, b, q, k));
      const spreads = { proxy2y: rateDifferential(rA, rB), ois: rateDifferential(A.ois[b].v, A.ois[q].v) };
      const drivers = Object.fromEntries(Object.entries(spreads).map(([method, spread]) => [method, pairDrivers(b, q, spread, ctx, cfg.uor.dislocExtraDrivers)]));
      const rk = i => { if (!regAt.has(i)) regAt.set(i, regimeKey(priceState(price, i, cfg), volState(price, i, cfg)) || 'n.d.'); return regAt.get(i); };
      const record = (strat, i, h, dir) => {
        const rb = riskUnit(price, i, h, cfg.uor.riskLookback); if (!rb) return false;
        const cost = tradeCostPct(b, q, price[i + 1], dir, h, rA[i], rB[i], cfg);
        const nn = nettoNumber(price, i + 1, i + 1 + h, rb, dir, cost), opp = nettoNumber(price, i + 1, i + 1 + h, rb, -dir); if (nn == null || opp == null) return false;
        sig(strat, b + q, h, rk(i), i, { dir, nn, opp, netHit: nn > 0, hit: Math.log(price[i + 1 + h] / price[i + 1]) * dir > 0 });
        return true;
      };
      for (const h of cfg.horizons) {
        for (let i = startIdx; i + 1 + h < dates.length; i += h) {
          if (!price[i + 1] || !price[i + 1 + h]) continue;
          for (const [strat, dir] of [['flussi', flowsSignal(price, i, cfg)], ['media', meanRevSignal(price, i, h, cfg, spreads[methods[i]])], ['cot', cotFollowDir(CI[b] || [], CI[q] || [], instants[i], cfg)]]) if (dir) record(strat, i, h, dir);
        }
        for (const strat of ['shock', 'disloc']) {
          for (let i = startIdx; i + 1 + h < dates.length; i++) {
            if (!price[i + 1] || !price[i + 1 + h]) continue;
            const method = methods[i];
            if (!method) continue;
            const dir = strat === 'shock' ? ratesShock(price, spreads[method], i, cfg) : (dislocation(price, drivers[cfg.uor.dislocMethod || method] || drivers[method], i, cfg)?.dir || 0);
            if (dir && record(strat, i, h, dir)) i += h; // salta fino all'uscita
          }
        }
      }
    }
  }
  // Il Netto Number premia i percorsi senza escursione contraria, quindi anche una direzione casuale ha media positiva.
  // L'edge è la differenza tra il Netto medio del segnale e quello della direzione opposta sugli stessi periodi: zero = nessuna abilità.
  const grid = gridFromSignals(signals, cfg, dates.at(-1));
  return { generated_at: new Date().toISOString(), model_version: cfg.version, grid, period: { from: dates[startIdx] || null, to: dates.at(-1) || null },
    notes: ['RBA F2 dal 29/12/2023 stimata al venerdì su dati fino a mercoledì. Dopo il primo scarico si rispetta anche la prima lettura. Tassi oltre la soglia di età esclusi.', 'Esiti non sovrapposti: un segnale ogni h sedute per coppia.', 'Entrata al fixing BCE della seduta successiva al segnale; uscita h sedute dopo.', 'Soglie e finestra fisse da config/model.json: nessuna calibrazione sugli esiti valutati.', 'I driver usano solo dati e revisioni disponibili entro il segnale. Per lo storico iniziale FRED si usano i ritardi delle serie. Per l’oro BCRP la prima pubblicazione storica è stimata dopo tre giorni feriali. Le osservazioni nuove conservano il primo avvistamento.', 'Per lo storico iniziale senza archivio delle revisioni si assume che il primo valore coincida con la versione scaricata.', cfg.costs ? 'La griglia sottrae al segnale spread e swap stimati, poi lo confronta con la direzione opposta a costi zero. Hit rate e movimento medio misurano il cambio prima dei costi.' : 'Spread e swap esclusi dai calcoli.', 'Griglia Unit-of-Risk: Netto Number realizzato per segnale direzionale = rendimento / ((escursione contraria + range medio su h sedute) / 2), raggruppato per coppia, orizzonte e regime al momento del segnale (trend/range/misto × volatilità). Valori limitati a [-3, 5] nella media. Edge = Netto medio del segnale meno Netto medio della direzione opposta sugli stessi periodi (zero = nessuna abilità). Score 1-100 = scala del libro applicata all’edge (0-25 edge negativo, 26-50 edge fino a 0,5, 51-75 fino a 1,5, oltre 75 sopra 1,5), solo con almeno ' + (cfg.uor?.gridMinSignals ?? 12) + ' segnali.'],
    aggregate: agg, detail: res, signals };
}

/** Inizio della finestra "recenti" per una sera: gli ultimi `recentYears` anni (mobile, uguale dal vivo e nella ricostruzione). */
export const recentStart = (day, cfg) => `${+day.slice(0, 4) - (cfg.uor?.recentYears ?? 5)}${day.slice(4)}`;
const clip = x => Math.max(-3, Math.min(5, x));
const cellKeys = (s, recent) => { const k = [`${s.method}|${s.pair}|${s.h}|${s.regime}`, `${s.method}|${s.pair}|${s.h}|*`, `${s.method}|*|${s.h}|${s.regime}`, `${s.method}|*|${s.h}|*`]; if (recent) k.push(`${s.method}|${s.pair}|${s.h}|recenti`, `${s.method}|*|${s.h}|recenti`); return k; };
export function cellRow(key, a, cfg) {
  const [method, pair, h, regime] = key.split('|'), edge = a.nn / a.n - a.op / a.n;
  return { method, pair, h: +h, regime, n: a.n, netto_avg: round(a.nn / a.n, 3), netto_opposite: round(a.op / a.n, 3), edge: round(edge, 3), hit_rate: round(a.hit / a.n * 100, 1), score: a.n >= (cfg.uor?.gridMinSignals ?? 12) ? scoreFromNetto(edge) : null };
}
/** Griglia della sera `day`: solo segnali con uscita entro quel giorno; "recenti" = segnali degli ultimi recentYears anni. */
export function gridFromSignals(signals, cfg, day) {
  const rs = recentStart(day, cfg), acc = new Map();
  for (const s of signals) {
    if (s.exit > day) continue;
    for (const k of cellKeys(s, s.date >= rs)) { let a = acc.get(k); if (!a) acc.set(k, a = { n: 0, nn: 0, op: 0, hit: 0 }); a.n++; a.nn += clip(s.nn); a.op += clip(s.opp); a.hit += s.hit ? 1 : 0; }
  }
  return [...acc].map(([k, a]) => cellRow(k, a, cfg));
}
/**
 * Griglia incrementale per la ricostruzione sera per sera: aggiunge i segnali man mano che maturano e toglie dalla finestra
 * "recenti" quelli più vecchi di recentYears. advance(day) porta la griglia alla sera indicata (giorni crescenti).
 */
export class GridAt {
  constructor(signals, cfg) {
    this.cfg = cfg; this.byExit = [...signals].sort((a, b) => a.exit.localeCompare(b.exit)); this.p = 0; this.acc = new Map(); this.rec = []; this.day = null;
  }
  _add(k, s, sign) { let a = this.acc.get(k); if (!a) this.acc.set(k, a = { n: 0, nn: 0, op: 0, hit: 0 }); a.n += sign; a.nn += sign * clip(s.nn); a.op += sign * clip(s.opp); a.hit += sign * (s.hit ? 1 : 0); if (!a.n) this.acc.delete(k); }
  advance(day) {
    const rs = recentStart(day, this.cfg);
    while (this.p < this.byExit.length && this.byExit[this.p].exit <= day) {
      const s = this.byExit[this.p++]; for (const k of cellKeys(s, false)) this._add(k, s, 1);
      if (s.date >= rs) { this.rec.push(s); for (const k of cellKeys(s, true).slice(4)) this._add(k, s, 1); }
    }
    this.rec = this.rec.filter(s => { if (s.date >= rs) return true; for (const k of cellKeys(s, true).slice(4)) this._add(k, s, -1); return false; });
    this.day = day; return this;
  }
  get(key) { const a = this.acc.get(key); return a && a.n > 0 ? cellRow(key, a, this.cfg) : undefined; }
}
function metrics(arr) {
  const n = arr.length, d = arr.filter(x => x.dir);
  const hits = d.filter(x => Math.sign(x.ret) === x.dir).length;
  return { n, n_dir: d.length, hit_rate: d.length ? round(hits / d.length * 100, 1) : null, avg_move_pct: d.length ? round(mean(d.map(x => x.ret * x.dir)), 3) : null, neutral_share: n ? round((n - d.length) / n * 100, 1) : null };
}
