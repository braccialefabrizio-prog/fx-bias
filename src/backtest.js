// Validazione walk-forward: il segnale di ogni data usa solo dati disponibili a quell'istante (z calcolato sulle 252 sedute precedenti).
// Esito: variazione del cambio dalla prima quotazione dopo il segnale (fixing BCE della seduta successiva) a h sedute dopo.
// Esiti non sovrapposti: si valuta un segnale ogni h sedute. Le soglie sono fisse (nessuna calibrazione sugli stessi esiti).
import { pairsOf, rateSignal, rateArrays, buildCalendar, pairPrices, cotAsOf, retailAsOf, macroContext, cotIndex } from './engine.js';
import { signalInstant, round, mean } from './util.js';
import { nettoNumber, riskUnit, priceState, volState, regimeKey, scoreFromNetto, flowsSignal, meanRevSignal, ratesShock, dislocation, pairDrivers, cotFollowDir, tradeCostPct } from './uor.js';

export function runBacktest(S, cfg) {
  const dates = buildCalendar(S, cfg); const instants = dates.map(d => signalInstant(d, cfg));
  const A = rateArrays(S, cfg, dates, instants);
  const startIdx = Math.max(0, dates.findIndex(d => d >= cfg.backtest.startDate));
  const hasRetail = S.retail.length > 0, hasMacro = S.macro.some(m => m.consensus != null && m.actual != null);
  const res = [], cells = new Map(), push = (k, v) => { let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(v); };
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
            const rb = riskUnit(price, i, h, cfg.uor.riskLookback), cost = tradeCostPct(b, q, price[i + 1], dir, h, rA[i], rB[i], cfg), nn = nettoNumber(price, i + 1, i + 1 + h, rb, dir, cost), opp = nettoNumber(price, i + 1, i + 1 + h, rb, -dir);
            if (nn != null && opp != null) { const rk = regimeKey(priceState(price, i, cfg), volState(price, i, cfg)) || 'n.d.', v = { nn, opp, hit: ret * dir > 0 };
              push(`${method}|${b + q}|${h}|${rk}`, v); push(`${method}|${b + q}|${h}|*`, v); push(`${method}|*|${h}|${rk}`, v); push(`${method}|*|${h}|*`, v);
              if (dates[i] >= cfg.uor.recentFrom) { push(`${method}|${b + q}|${h}|recenti`, v); push(`${method}|*|${h}|recenti`, v); } }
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
    const byDate = id => { const m = new Map((S.series[id]?.obs || []).map(o => [o.d, o.v])); return S.series[id] ? dates.map(d => m.get(d) ?? null) : null; };
    const ctx = { risk: byDate('ctx.SP500'), oil: byDate('ctx.DCOILWTICO') }, CI = cotIndex(S.cot);
    for (const [b, q] of pairsOf(cfg)) {
      const price = pairPrices(S, dates, b, q), regAt = new Map(), rA = A.proxy2y[b].v, rB = A.proxy2y[q].v;
      const D = dates.map((_, k) => rA[k] != null && rB[k] != null ? (rA[k] - rB[k]) * 100 : null), drivers = pairDrivers(b, q, D, ctx);
      const rk = i => { if (!regAt.has(i)) regAt.set(i, regimeKey(priceState(price, i, cfg), volState(price, i, cfg)) || 'n.d.'); return regAt.get(i); };
      const record = (strat, i, h, dir) => {
        const rb = riskUnit(price, i, h, cfg.uor.riskLookback); if (!rb) return false;
        const cost = tradeCostPct(b, q, price[i + 1], dir, h, rA[i], rB[i], cfg);
        const nn = nettoNumber(price, i + 1, i + 1 + h, rb, dir, cost), opp = nettoNumber(price, i + 1, i + 1 + h, rb, -dir); if (nn == null || opp == null) return false;
        const v = { nn, opp, hit: Math.log(price[i + 1 + h] / price[i + 1]) * dir > 0 }, r = rk(i);
        push(`${strat}|${b + q}|${h}|${r}`, v); push(`${strat}|${b + q}|${h}|*`, v); push(`${strat}|*|${h}|${r}`, v); push(`${strat}|*|${h}|*`, v);
        if (dates[i] >= cfg.uor.recentFrom) { push(`${strat}|${b + q}|${h}|recenti`, v); push(`${strat}|*|${h}|recenti`, v); }
        return true;
      };
      for (const h of cfg.horizons) {
        for (let i = startIdx; i + 1 + h < dates.length; i += h) {
          if (!price[i + 1] || !price[i + 1 + h]) continue;
          for (const [strat, dir] of [['flussi', flowsSignal(price, i, cfg)], ['media', meanRevSignal(price, i, h, cfg, D)], ['cot', cotFollowDir(CI[b] || [], CI[q] || [], instants[i], cfg)]]) if (dir) record(strat, i, h, dir);
        }
        for (const strat of ['shock', 'disloc']) {
          for (let i = startIdx; i + 1 + h < dates.length; i++) {
            if (!price[i + 1] || !price[i + 1 + h]) continue;
            const dir = strat === 'shock' ? ratesShock(price, D, i, cfg) : (dislocation(price, drivers, i, cfg)?.dir || 0);
            if (dir && record(strat, i, h, dir)) i += h; // salta fino all'uscita
          }
        }
      }
    }
  }
  // Il Netto Number premia i percorsi senza escursione contraria, quindi anche una direzione casuale ha media positiva.
  // L'edge è la differenza tra il Netto medio del segnale e quello della direzione opposta sugli stessi periodi: zero = nessuna abilità.
  const clip = x => Math.max(-3, Math.min(5, x));
  const grid = [...cells].map(([k, a]) => { const [method, pair, h, regime] = k.split('|'); const nn = mean(a.map(x => clip(x.nn))), op = mean(a.map(x => clip(x.opp))), edge = nn - op;
    return { method, pair, h: +h, regime, n: a.length, netto_avg: round(nn, 3), netto_opposite: round(op, 3), edge: round(edge, 3), hit_rate: round(a.filter(x => x.hit).length / a.length * 100, 1), score: a.length >= (cfg.uor?.gridMinSignals ?? 12) ? scoreFromNetto(edge) : null }; });
  return { generated_at: new Date().toISOString(), model_version: cfg.version, grid, period: { from: dates[startIdx] || null, to: dates.at(-1) || null },
    notes: ['Esiti non sovrapposti: un segnale ogni h sedute per coppia.', 'Entrata al fixing BCE della seduta successiva al segnale; uscita h sedute dopo.', 'Soglie e finestra fisse da config/model.json: nessuna calibrazione sugli esiti valutati.', 'Storico iniziale scaricato oggi: per le serie senza archivio delle revisioni si assume che il valore pubblicato coincida con quello attuale.', cfg.costs ? 'La griglia sottrae al segnale spread e swap stimati, poi lo confronta con la direzione opposta a costi zero. Hit rate e movimento medio misurano il cambio prima dei costi.' : 'Spread e swap esclusi dai calcoli.', 'Griglia Unit-of-Risk: Netto Number realizzato per segnale direzionale = rendimento / ((escursione contraria + range medio su h sedute) / 2), raggruppato per coppia, orizzonte e regime al momento del segnale (trend/range/misto × volatilità). Valori limitati a [-3, 5] nella media. Edge = Netto medio del segnale meno Netto medio della direzione opposta sugli stessi periodi (zero = nessuna abilità). Score 1-100 = scala del libro applicata all’edge (0-25 edge negativo, 26-50 edge fino a 0,5, 51-75 fino a 1,5, oltre 75 sopra 1,5), solo con almeno ' + (cfg.uor?.gridMinSignals ?? 12) + ' segnali.'],
    aggregate: agg, detail: res };
}
function metrics(arr) {
  const n = arr.length, d = arr.filter(x => x.dir);
  const hits = d.filter(x => Math.sign(x.ret) === x.dir).length;
  return { n, n_dir: d.length, hit_rate: d.length ? round(hits / d.length * 100, 1) : null, avg_move_pct: d.length ? round(mean(d.map(x => x.ret * x.dir)), 3) : null, neutral_share: n ? round((n - d.length) / n * 100, 1) : null };
}
