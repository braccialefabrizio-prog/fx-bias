// Stima dal vivo per un'idea o una coppia operativa: probabilità che chiuda con R netto positivo e R netto atteso,
// con le regole del registro. Usa il modello calibrato solo se ha battuto il riferimento fuori campione; altrimenti la
// frequenza storica della stessa strategia e orizzonte. Sotto `minN` idee storiche: "campione insufficiente".
import { features, predictP, predictR } from './calibrate.js';
import { bankConsensus, HORIZONS } from './bankviews.js';

export function estimate(x, calib, at) {
  if (!calib?.live) return { status: 'non calibrato' };
  const L = calib.live, g = L.groups?.[`${x.strategy}|${x.h}`], f = features(x, L.strategies);
  // previsione sperimentale del modello: si registra sempre, per verificarla dal vivo, anche quando non si mostra
  const experimental = { p: Math.round(predictP(L.wP, f) * 1000) / 1000, r: Math.round(predictR(L.wR, f) * 100) / 100 };
  const base = { version: L.version, h: x.h, strategy: x.strategy, at, experimental };
  if (!g || g.n < (L.minN ?? 60)) return { ...base, status: 'campione insufficiente', n: g?.n ?? 0, groups: g?.groups ?? 0 };
  const use = L.use_model?.[x.h] || {};
  return { ...base, status: 'ok', n: g.n, groups: g.groups,
    p: use.p ? experimental.p : Math.round(g.pos / g.n * 1000) / 1000, p_ci: use.p ? null : g.p_ci?.map(v => Math.round(v * 1000) / 1000),
    r: use.r ? experimental.r : Math.round(g.r / g.n * 100) / 100, r_ci: use.r ? null : g.r_ci?.map(v => Math.round(v * 100) / 100),
    source_p: use.p ? 'modello' : 'frequenza storica', source_r: use.r ? 'modello' : 'R medio storico' };
}

/**
 * Accordo tra le banche: per valuta e orizzonte conta l'ultima view di ogni banca (non i report), entro l'età massima,
 * e la confronta con la situazione di una settimana prima. Solo contesto: il peso nel bias si decide dopo averlo misurato.
 */
export function bankAgreement(records, asOf, maxAge) {
  const now = bankConsensus(records, asOf, maxAge), weekAgo = new Date(Date.parse(asOf) - 7 * 864e5).toISOString().slice(0, 10);
  const before = bankConsensus(records.filter(r => r.date <= weekAgo), weekAgo, maxAge), out = {};
  const tally = it => ({ n: it.length, bull: it.filter(x => x.v >= 1).length, bear: it.filter(x => x.v <= -1).length });
  for (const [c, hs] of Object.entries(now)) { out[c] = {}; for (const h of HORIZONS) { const t = tally(hs[h]?.items || []); out[c][h] = t.n ? { ...t, prev: tally(before[c]?.[h]?.items || []) } : null; } }
  return out;
}
export function agreementText(ccy, h, a, hLabel) {
  if (!a?.n) return null;
  const side = a.bull >= a.bear ? ['rialziste', a.bull, a.prev?.bull] : ['ribassiste', a.bear, a.prev?.bear];
  return `${ccy} ${hLabel}: ${side[1]} banche su ${a.n} ${side[0]}${a.prev?.n ? ` (erano ${side[2]} su ${a.prev.n} una settimana fa)` : ''}`;
}

/** Percentile del cambio reale effettivo BIS (REER, paniere ampio) rispetto alla storia della valuta, con l'ultimo mese noto. */
export function reerAsOf(series, instant, { fromYear = 2000 } = {}) {
  const obs = (series?.obs || []).filter(o => (!o.avail || o.avail <= instant) && o.d >= `${fromYear}-01-01` && o.v != null);
  if (obs.length < 60) return null;
  const last = obs.at(-1), pct = Math.round(obs.filter(o => o.v <= last.v).length / obs.length * 100);
  return { month: last.d.slice(0, 7), value: last.v, pct, n: obs.length };
}
