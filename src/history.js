// Ricostruzione storica delle idee del generatore, sera per sera, con le sole informazioni disponibili quella sera.
// - L'archivio viene troncato all'istante del segnale (truncateState): serie, COT, calendario, dati macro, view bancarie.
// - La griglia delle strategie usa solo i segnali il cui esito era già chiuso quella sera (GridAt).
// - Card, strategia e stelle si calcolano con le stesse funzioni del giro serale (computeAll + decideCards).
// - Ingresso, stop ai fixing, scadenza, costi e risultato in R li applica updateIdeas, la stessa funzione del registro.
import { computeAll, buildCalendar, pairPrices, pairsOf } from './engine.js';
import { decideCards } from './decide.js';
import { updateIdeas } from './ideas.js';
import { cbKnownAt } from './macrocb.js';
import { signalInstant } from './util.js';

const DAY = 864e5;

/** Copia dell'archivio come era noto all'istante `now`. */
export function truncateState(S, now, cached = false) {
  const t = Date.parse(now), day = now.slice(0, 10), known = iso => iso && Date.parse(iso) <= t;
  const series = {};
  for (const [id, s] of Object.entries(S.series)) {
    if (cached && id !== 'ctx.SP500') continue; // serie già allineate in prepareReplay
    const obs = s.obs.filter(o => (o.avail ? known(o.avail) : o.d < day));
    if (obs.length) series[id] = { ...s, obs };
  }
  // calendario: un evento è noto da quando è stato visto (consensus_seen_at) o, in mancanza, da una settimana prima
  const evKnown = e => e.consensus_seen_at ? known(e.consensus_seen_at) : Date.parse(e.time_utc) - 7 * DAY <= t;
  return {
    ...S, series,
    cot: (S.cot || []).filter(r => known(r.available_at)), cotTff: (S.cotTff || []).filter(r => known(r.available_at)),
    events: (S.events || []).filter(evKnown).map(e => known(e.consensus_seen_at) ? e : { ...e, consensus: null, consensus_seen_at: null }),
    macro: (S.macro || []).filter(m => known(m.time_utc) && (!m.imported_at || known(m.imported_at))), macroIntraday: (S.macroIntraday || []).filter(m => (!m.fetched_at || known(m.fetched_at)) && Date.parse(m.time_utc) + 60 * 60e3 <= t),
    cbTone: (S.cbTone || []).filter(r => known(cbKnownAt(r))), retail: (S.retail || []).filter(r => known(r.time_utc)),
    amt: (S.amt || []).filter(r => known(r.updated_at)), reports: (S.reports || []).filter(r => r.date && r.date <= day && (!r.retrieved_at || known(r.retrieved_at))),
  };
}

/** Istante del segnale di una sera (22:00 di Roma) più un minuto, come il giro serale. */
export const eveningNow = (d, cfg) => new Date(Date.parse(signalInstant(d, cfg)) + 60e3).toISOString();

/** Decisione di una sera: card complete come le produce il giro serale, con l'archivio troncato e la griglia già maturata. */
export function decideEvening(S, cfg, d, G, { bankRecords = [], bankMaxAge, mppMaxAge, replay } = {}) {
  const now = eveningNow(d, cfg), St = truncateState(S, now, !!replay);
  const R = computeAll(St, cfg, { now, prevSignals: null, replay });
  if (R.asOf !== d) return null; // nessun fixing quella sera
  decideCards(R, St, cfg, { now, bankRecords: bankRecords.filter(r => r.date <= d), bankMaxAge, mppMaxAge, G });
  return { R, now };
}

/** Versione compatta della card per il registro e per il confronto (niente grafico). */
export function slimCard(c, cfg) {
  const pick = q => q ? { stars: q.stars ?? 0, level: q.level, dir: q.dir, branches: (q.branches || []).map(b => ({ label: b.label, v: b.v })), factors: q.factors || [], warnings: (q.warnings || []).map(w => ({ k: w.k, t: w.t })) } : null;
  return {
    pair: c.pair, carry: c.carry, base: c.base, quote: c.quote, method: c.method, regime: c.uor?.regime || null,
    strategy: Object.fromEntries(cfg.horizons.map(h => { const s = c.strategy?.[h]; return [h, { operativo: !!s?.operativo, best: s?.best ? { strategy: s.best.strategy, dir: s.best.dir, label: s.best.label, score: s.best.score, edge: s.best.edge, n: s.best.n } : null }]; })),
    quality: Object.fromEntries(cfg.horizons.map(h => [h, pick(c.quality?.[h])])),
    availability: c.availability || null, mpp: c.mpp ? { pair_score: c.mpp.pair_score ?? null, base: c.mpp.base || null, quote: c.mpp.quote || null } : null,
    cot_tff: c.cot_tff || null, surprise: c.surprise || null, cb_tone: c.cb_tone || null,
  };
}

/**
 * Passaggio sequenziale del registro sulle decisioni salvate: per ogni sera, card compatte + grafico dei prezzi fino a quella sera
 * (ultime `win` sedute, sufficienti per il range medio a 252 sedute). Usa updateIdeas, quindi le stesse regole del registro dal vivo.
 */
export function replayLedger(S, cfg, decisions, { win = 300 } = {}) {
  const dates = buildCalendar(S, cfg), pos = new Map(dates.map((d, i) => [d, i]));
  const price = Object.fromEntries(pairsOf(cfg).map(([b, q]) => [b + q, pairPrices(S, dates, b, q)]));
  let ledger = { ideas: [] }; const archive = [];
  for (const ev of decisions) {
    const i = pos.get(ev.day); if (i == null) continue;
    const from = Math.max(0, i - win + 1);
    const cards = ev.cards.map(c => ({ ...c, chart: { dates: dates.slice(from, i + 1), price: price[c.pair].slice(from, i + 1) } }));
    ledger = updateIdeas(ledger, cards, cfg, { day: ev.day, now: ev.now, model: cfg.version });
    // le idee chiuse da più di 40 sedute non servono più al registro (pausa dopo lo stop e doppioni): si archiviano
    const keep = [], cut = dates[Math.max(0, i - 40)];
    for (const x of ledger.ideas) (x.status === 'chiusa' && x.exit_day < cut ? archive : keep).push(x);
    ledger.ideas = keep;
  }
  return [...archive, ...ledger.ideas];
}
