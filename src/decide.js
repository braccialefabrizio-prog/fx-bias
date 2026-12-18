// Decisione serale condivisa: dalle card del motore alla strategia scelta e alle stelle.
// La usano sia il giro serale (run.js) sia la ricostruzione storica (history.js), così le due strade non possono divergere.
import { flowsSignal, meanRevSignal, STRATEGY_LABEL } from './uor.js';
import { buildBankLayer } from './bankviews.js';
import { ratesPremium, mppNotes } from './mpp.js';
import { eventScenarios, priceLevels, levelNotes, conviction } from './quadro.js';

/** Score storico del segnale tassi sulla coppia nel regime attuale (griglia), per orizzonte. G: oggetto con get(key). */
export function scoreCards(cards, G, cfg) {
  for (const c of cards) {
    c.score = {};
    for (const h of cfg.horizons) {
      if (!c.method || !c.uor) { c.score[h] = null; continue; }
      const cell = G.get(`${c.method}|${c.pair}|${h}|${c.uor.regime}`), all = G.get(`${c.method}|${c.pair}|${h}|*`);
      const use = cell?.score != null ? cell : all?.score != null ? all : null;
      c.score[h] = use ? { score: use.score, edge: use.edge, netto_avg: use.netto_avg, hit_rate: use.hit_rate, n: use.n, regime: use.regime === '*' ? 'tutti i regimi' : use.regime, fallback: use === all } : null;
    }
  }
}

/** Strategy Grid: per ogni coppia e orizzonte la strategia con più edge storico nel regime attuale, se robusta. */
export function selectStrategies(cards, G, cfg) {
  const minOp = cfg.uor?.minScoreOperativo ?? 26, dOf = st => st === 'rialzista' ? 1 : st === 'ribassista' ? -1 : 0;
  const cellFor = (strat, pair, h, regime) => { const a = G.get(`${strat}|${pair}|${h}|${regime}`), b = G.get(`${strat}|${pair}|${h}|*`); const mn = cfg.uor?.minSignalsOperativo ?? 30; return a?.score != null && a.n >= mn ? a : b?.score != null ? { ...b, fallback: true } : null; };
  for (const c of cards) {
    c.strategy = {};
    const px = c.chart?.price || [], i = px.length - 1;
    for (const h of cfg.horizons) {
      const cands = [];
      if (c.method && dOf(c.horizons[h].status)) cands.push({ strategy: c.method, dir: dOf(c.horizons[h].status) });
      if (cfg.uor && i > 40) { const f = flowsSignal(px, i, cfg), m = meanRevSignal(px, i, h, cfg, cfg.uor.mrShockFilter ? c.chart?.D : null); if (f) cands.push({ strategy: 'flussi', dir: f }); if (m) cands.push({ strategy: 'media', dir: m }); }
      const sg_ = c.uor?.signals; if (sg_) for (const k of ['shock', 'disloc', 'cot']) if (sg_[k]) cands.push({ strategy: k, dir: sg_[k] });
      for (const k of cands) { const g = c.uor ? cellFor(k.strategy, c.pair, h, c.uor.regime) : null; Object.assign(k, { label: STRATEGY_LABEL[k.strategy], score: g?.score ?? null, edge: g?.edge ?? null, n: g?.n ?? null, hit_rate: g?.hit_rate ?? null, regime: g ? (g.regime === '*' ? 'tutti i regimi' : g.regime) : null, fallback: !!g?.fallback }); }
      // robustezza: edge positivo su tutte le coppie nello stesso regime e negli ultimi anni (finestra mobile recentYears), con abbastanza segnali
      for (const k of cands) { const gl = G.get(`${k.strategy}|*|${h}|${c.uor?.regime}`) || G.get(`${k.strategy}|*|${h}|*`), rc = G.get(`${k.strategy}|*|${h}|recenti`); k.global_edge = gl?.edge ?? null; k.recent_edge = rc?.edge ?? null; k.robust = gl?.edge != null && gl.edge > 0 && rc?.edge != null && rc.edge > 0 && (k.n ?? 0) >= (cfg.uor?.minSignalsOperativo ?? 30); }
      const ranked = cands.filter(k => k.score != null && k.robust).sort((a, b) => b.score - a.score);
      const best = ranked[0] || null;
      const ratesReady = !!c.method && c.horizons[h].status !== 'dati_insufficienti';
      const eligible = ratesReady && !!best && best.score >= minOp;
      const contextOnly = !!cfg.contextOnlyHorizons?.includes(h);
      c.strategy[h] = { best, eligible, contextOnly, operativo: eligible && !contextOnly, candidates: cands, regime: c.uor?.regime || null };
    }
  }
}

/**
 * Quali rami avevano dati all'istante del segnale. Un ramo senza dati è "non disponibile", diverso da un ramo neutrale:
 * la ricostruzione storica e il registro lo conservano per non confondere "nessuna view" con "view neutrale".
 */
export function availability(c, S, bankRecords, asOf, now) {
  const day = asOf, recentBank = bankRecords.some(r => r.date <= day && r.date >= `${+day.slice(0, 4) - 1}${day.slice(4)}`);
  const cal = (S.events || []).some(e => Math.abs(Date.parse(e.time_utc) - Date.parse(now)) <= 7 * 864e5);
  return {
    tassi: !!c.method, banche: recentBank && !!c.bank_bias, pricing: !!(c.mpp && (c.mpp.base || c.mpp.quote)),
    cot: !!(c.cot?.[c.base] && c.cot?.[c.quote]), tff: !!(c.cot_tff?.[c.base] && c.cot_tff?.[c.quote]),
    calendario: cal, sorprese: !!(c.surprise && Object.values(c.surprise).some(Boolean)), tono_bc: !!(c.cb_tone && Object.values(c.cb_tone).some(Boolean)),
    retail: !!c.retail, fine_mese: !!c.month_end,
  };
}

/** Completa le card della sera: banche, pricing, score, strategia, scenari, livelli, disponibilità e stelle. */
export function decideCards(R, S, cfg, { now, bankRecords = [], bankMaxAge, mppMaxAge = 35, G }) {
  const cutoff = R.signalInstant && R.signalInstant < now ? R.signalInstant : now;
  const BV = bankRecords.filter(r => r.date <= R.asOf && (!r.retrieved_at || Date.parse(r.retrieved_at) <= Date.parse(cutoff)));
  const BL = buildBankLayer(BV, R.asOf, R.cards, bankMaxAge);
  const MP = ratesPremium(BV, R.asOf, mppMaxAge);
  for (const c of R.cards) mppNotes(c, MP, cfg.horizons);
  if (R.uor) R.uor.mpp = MP;
  scoreCards(R.cards, G, cfg);
  selectStrategies(R.cards, G, cfg);
  for (const c of R.cards) {
    c.bank_bias = BL.pairs[c.pair]?.bias || null;
    c.scenarios = eventScenarios(c, S.events, now);
    c.levels = priceLevels(c);
    c.invalid = [...(c.invalid || []), ...levelNotes(c, c.levels)];
    c.availability = availability(c, S, BV, R.asOf, now);
    c.quality = Object.fromEntries(cfg.horizons.map(h => [h, conviction(c, h, cfg)]));
  }
  return { BL, MP, BV };
}
