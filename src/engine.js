// Motore: differenziali di tasso attesi, score di repricing, contesto (COT, retail, macro, regime) e scheda coppia.
// Il segnale di base usa SOLO i tassi. COT, retail e macro spiegano o mettono in dubbio la tesi, senza pesi numerici.
import { rateTimeline } from './rate-calendar.js';
import { cbToneAsOf } from './macrocb.js';
import { signalInstant, std, mean, corr, percentileRank, round, addDays, availableAt } from './util.js';
import { valueAt } from './store.js';
import { reportsForPair, divergences } from './reports.js';
import { priceState, volState, currencyStrength, rangeBreakout, riskRegime, safeHavenTest, driverBreak, cotState, regimeKey, nettoNumber, riskUnit, roney, ratesShock, dislocation, pairDrivers, cotFollowDir } from './uor.js';

export const pairsOf = cfg => { const o = cfg.pairOrder, out = []; for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) out.push([o[i], o[j]]); return out; };
export const LABEL = { rialzista: 'Rialzista', ribassista: 'Ribassista', neutrale: 'Neutrale', dati_insufficienti: 'Dati insufficienti' };

/* ---------- allineamento point-in-time ---------- */
/** Calendario delle sedute: giorni con fixing BCE; in mancanza, giorni feriali coperti dai tassi. */
export function buildCalendar(S, cfg) {
  const fx = S.series['fx.USD']?.obs;
  if (fx?.length > 300) return fx.map(o => o.d);
  const days = new Set(); for (const id in S.series) if (id.startsWith('y2.') || id.startsWith('ois.')) S.series[id].obs.forEach(o => days.add(o.d));
  return [...days].filter(d => { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w > 0 && w < 6; }).sort();
}
/** Valori di una serie noti a ogni istante di segnale (nessun dato non ancora pubblicato; scarto se troppo vecchio). */
export function alignAsOf(series, dates, instants, maxStaleDays) {
  const out = new Array(dates.length).fill(null), meta = new Array(dates.length).fill(null);
  if (!series?.obs?.length) return { v: out, d: meta };
  const obs = series.obs.map(o => ({ o, at: Math.max(Date.parse(o.avail), Date.parse(o.d)) }))
    .filter(row => Number.isFinite(row.at)).sort((a, b) => a.at - b.at || a.o.d.localeCompare(b.o.d));
  let j = -1, best = null;
  for (let i = 0; i < dates.length; i++) {
    const cutoff = Date.parse(instants[i]);
    while (j + 1 < obs.length && obs[j + 1].at <= cutoff) {
      const { o } = obs[++j];
      if (!best || o.d >= best.d) best = o;
    }
    if (best && best.d >= addDays(dates[i], -maxStaleDays) && best.d <= dates[i]) { out[i] = valueAt(best, instants[i]); meta[i] = best.d; }
  }
  return { v: out, d: meta };
}

// Il primo scarico ricostruisce lo storico con i ritardi della fonte. Dai
// successivi usiamo anche il primo avvistamento, già conservato da mergeSeries.
export function driverTimeline(series) {
  const firstFetch = series.obs.reduce((first, o) =>
    o.fetched && (!first || o.fetched < first) ? o.fetched : first, null);
  return series.obs.flatMap(o => {
    let avail = o.avail || o.fetched;
    const manual = series.meta?.imported && ['ctx.COPPER', 'ctx.GOLD'].includes(series.meta.id);
    if (!series.meta?.bcrpHistoryFrom && o.fetched && (manual || o.fetched !== firstFetch) && Date.parse(o.fetched) > Date.parse(avail)) avail = o.fetched;
    return avail && Number.isFinite(o.v) ? [{ ...o, avail }] : [];
  });
}

export function marketDriversAsOf(S, dates, instants, cfg) {
  const feeds = { risk: 'SP500', oil: 'DCOILWTICO', metals: 'COPPER', gold: 'GOLD', vix: 'VIXCLS' };
  return Object.fromEntries(Object.entries(feeds).map(([key, id]) => {
    const series = S.series['ctx.' + id];
    if (!series) return [key, null];
    const obs = driverTimeline(series);
    return [key, alignAsOf({ obs }, dates, instants, cfg.regime.maxDriverAgeDays ?? 7).v];
  }));
}
export function pairPrices(S, dates, b, q) {
  const get = c => { if (c === 'EUR') return null; const m = new Map((S.series['fx.' + c]?.obs || []).map(o => [o.d, o.v])); return m; };
  const mb = get(b), mq = get(q);
  return dates.map(d => { const rb = b === 'EUR' ? 1 : mb?.get(d), rq = q === 'EUR' ? 1 : mq?.get(d); return rb && rq ? rq / rb : null; });
}

/* ---------- motore dei tassi ---------- */
export function rateDifferential(rA, rB) {
  return rA.map((v, i) => v != null && rB[i] != null ? (v - rB[i]) * 100 : null);
}
export function rateSignal(rA, rB, h, cfg) {
  const n = rA.length, D = rateDifferential(rA, rB), dl = new Array(n).fill(null), sd = new Array(n).fill(null), z = new Array(n).fill(null), st = new Array(n).fill('dati_insufficienti');
  for (let i = h; i < n; i++) if (D[i] != null && D[i - h] != null) dl[i] = D[i] - D[i - h];
  for (let i = 0; i < n; i++) {
    if (dl[i] == null) continue;
    const win = []; for (let k = Math.max(0, i - cfg.volWindow); k < i; k++) if (dl[k] != null) win.push(dl[k]);
    if (win.length < cfg.minVolObs) continue;
    const s = std(win); if (!s) continue;
    sd[i] = s; z[i] = dl[i] / s;
    st[i] = z[i] >= cfg.thresholds.bullish ? 'rialzista' : z[i] <= cfg.thresholds.bearish ? 'ribassista' : 'neutrale';
  }
  return { D, dl, sd, z, st };
}
export { monthlyAvail } from './rate-calendar.js';
export function rateArrays(S, cfg, dates, instants) {
  const A = { ois: {}, proxy2y: {} };
  for (const m of Object.keys(A)) for (const c of cfg.currencies) {
    const id = (m === 'ois' ? 'ois.' : 'y2.') + c;
    const obs = rateTimeline(S.series[id], id, cfg);
    A[m][c] = alignAsOf({ obs }, dates, instants, cfg.rateMethods.maxStaleDays);
  }
  return A;
}
export function chooseMethod(A, cfg, b, q, i) {
  if (A.ois[b].v[i] != null && A.ois[q].v[i] != null) return 'ois';
  if (cfg.rateMethods.allowProxy && A.proxy2y[b].v[i] != null && A.proxy2y[q].v[i] != null) return 'proxy2y';
  return null;
}

/* ---------- COT ---------- */
const COTIDX = new WeakMap();
export function cotIndex(cot) {
  let m = COTIDX.get(cot); if (m) return m; m = {};
  for (const r of cot) (m[r.ccy] ||= []).push(r);
  for (const k in m) m[k].sort((a, b) => a.report_date.localeCompare(b.report_date));
  COTIDX.set(cot, m); return m;
}
/** TFF all'istante del segnale: hedge fund (leveraged) e asset manager in % dell'OI, percentile a 3 anni e variazione a 4 settimane. */
export function tffAsOf(rows, ccy, instant, cfg) {
  const all = (rows || []).filter(r => r.ccy === ccy && r.available_at <= instant).sort((a, b) => a.report_date.localeCompare(b.report_date));
  if (!all.length) return null;
  const W = cfg.cot.percentileWeeks, rs = all.slice(-W), cur = rs.at(-1), ago = rs.at(-5) || null;
  const pct = (k, v) => { const h = rs.map(r => r[k]); return Math.round(h.filter(x => x <= v).length / h.length * 100); };
  return { report_date: cur.report_date, available_at: cur.available_at, weeks: rs.length,
    lev_pct_oi: cur.lev_pct_oi, lev_percentile: pct('lev_pct_oi', cur.lev_pct_oi), lev_chg4w: ago ? round(cur.lev_pct_oi - ago.lev_pct_oi, 2) : null,
    am_pct_oi: cur.am_pct_oi, am_percentile: pct('am_pct_oi', cur.am_pct_oi), am_chg4w: ago ? round(cur.am_pct_oi - ago.am_pct_oi, 2) : null };
}
export function cotAsOf(cot, ccy, instant, cfg) {
  const all = cotIndex(cot)[ccy] || [];
  // ultimo report già pubblicato all'istante del segnale (i report escono in ordine di data)
  let lo = 0, hi = all.length - 1, k = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (all[mid].available_at <= instant) { k = mid; lo = mid + 1; } else hi = mid - 1; }
  if (k < 0) return null;
  const rs = all.slice(Math.max(0, k - cfg.cot.percentileWeeks + 1), k + 1);
  const cur = rs.at(-1), prev = rs.at(-2) || null, hist = rs.slice(-cfg.cot.percentileWeeks).map(r => r.net);
  const dL = cur.d_long ?? (prev ? cur.long - prev.long : null), dS = cur.d_short ?? (prev ? cur.short - prev.short : null);
  const dNet = dL != null && dS != null ? dL - dS : null;
  let why = null;
  if (dNet != null) {
    const up = dNet > 0;
    const parts = [];
    if (dL) parts.push(dL > 0 ? `long +${dL.toLocaleString('it-IT')}` : `long ${dL.toLocaleString('it-IT')}`);
    if (dS) parts.push(dS > 0 ? `short +${dS.toLocaleString('it-IT')}` : `short ${dS.toLocaleString('it-IT')}`);
    const main = Math.abs(dL || 0) >= Math.abs(dS || 0) ? (dL > 0 ? 'aumento dei long' : 'riduzione dei long') : (dS > 0 ? 'aumento degli short' : 'riduzione degli short');
    why = `Netto ${up ? 'migliorato' : 'peggiorato'} soprattutto per ${main} (${parts.join(', ')})`;
  }
  return { ccy, report_date: cur.report_date, available_at: cur.available_at, long: cur.long, short: cur.short, net: cur.net, oi: cur.oi,
    net_pct_oi: cur.oi ? round(cur.net / cur.oi * 100, 1) : null, prev_net_pct_oi: prev?.oi ? round(prev.net / prev.oi * 100, 1) : null,
    d_long: dL, d_short: dS, d_net: dNet, percentile: round(percentileRank(hist, cur.net), 0), hist_weeks: hist.length, why,
    proxy: ccy === 'USD' ? 'contratto ICE Dollar Index: proxy del suo paniere' : null, source: cur.source };
}

/* ---------- retail ---------- */
export function retailAsOf(retail, pair, instant) {
  const rs = retail.filter(r => r.pair === pair && r.time_utc <= instant).sort((a, b) => a.time_utc.localeCompare(b.time_utc));
  return rs.at(-1) || null;
}

/* ---------- macro ---------- */
const POLARITY = s => /disoccup|unemploy|claims|sussidi/i.test(s) ? -1 : 1;
/**
 * σ della sorpresa di un indicatore: finché lo storico è corto si parte da una σ stimata per tipo di dato (config macro.sigmaPriors,
 * nella stessa scala del consenso del calendario: "92K" = 92), e la si mescola con quella misurata man mano che arrivano uscite:
 * peso della misurata = n / fullObs. Da fullObs uscite in poi conta solo la misurata. Senza stima e con meno di 6 uscite: nessuna σ.
 */
export function surpriseSigma(m, hist, cfg) {
  const full = cfg.macro.sigmaFullObs ?? 12, n = hist.length, emp = n >= 2 ? std(hist) : null;
  const pr = (cfg.macro.sigmaPriors || []).find(p => (!p.ccy || p.ccy === m.ccy) && new RegExp(p.match, 'i').test(m.indicator))?.sigma ?? null;
  if (emp && n >= full) return { sd: emp, src: 'misurata' };
  if (pr != null && emp) { const w = n / full; return { sd: w * emp + (1 - w) * pr, src: 'mista' }; }
  if (pr != null) return { sd: pr, src: 'stimata' };
  if (emp && n >= 6) return { sd: emp, src: 'misurata' };
  return { sd: null, src: null };
}
export function macroContext(macro, ccy, fromInstant, instant, cfg) {
  const out = [];
  const cutoff = Date.parse(instant), since = Date.parse(fromInstant);
  const known = m => !m.imported_at || Date.parse(m.imported_at) <= cutoff;
  const rel = macro.filter(m => known(m) && m.ccy === ccy && Date.parse(m.time_utc) <= cutoff && Date.parse(m.time_utc) > since && m.actual != null);
  for (const m of rel) {
    const released = Date.parse(m.time_utc);
    const hist = macro.filter(x => known(x) && x.ccy === ccy && x.indicator === m.indicator && Date.parse(x.time_utc) < released && x.consensus != null && x.actual != null)
      .sort((a, b) => Date.parse(a.time_utc) - Date.parse(b.time_utc)).slice(-cfg.macro.surpriseLookbackObs).map(x => x.actual - x.consensus);
    const surprise = m.consensus != null ? m.actual - m.consensus : null;
    const { sd, src: sigma_source } = surpriseSigma(m, hist, cfg);
    const zs = surprise != null && sd ? surprise / sd : null;
    out.push({ ...m, surprise: round(surprise, 3), surprise_z: round(zs, 2), hist_n: hist.length, sigma: round(sd, 3), sigma_source,
      tone: surprise == null ? null : Math.sign(surprise) * POLARITY(m.indicator) > 0 ? 'hawkish' : Math.sign(surprise) * POLARITY(m.indicator) < 0 ? 'dovish' : 'in linea',
      revision: m.previous != null && m.previous_revised != null && m.previous_revised !== m.previous ? round(m.previous_revised - m.previous, 3) : null });
  }
  return out;
}

/**
 * Indice di sorpresa per valuta (stile Citi Economic Surprise): media pesata delle sorprese degli ultimi `windowDays`,
 * con peso che si dimezza ogni `halfLifeDays`. Ogni dato vale la sorpresa in σ (tagliata a ±3) con il segno della sua
 * polarità (disoccupazione più alta = negativo); finché un indicatore ha meno di 6 uscite storiche vale solo il segno (±1).
 * Positivo = dati migliori delle attese. Solo contesto finché il registro non ne misura il valore.
 */
export function surpriseIndex(macro, ccy, instant, cfg) {
  const conf = cfg.surpriseIndex || {}, win = conf.windowDays ?? 90, hl = conf.halfLifeDays ?? 30, t = Date.parse(instant);
  const rel = macroContext(macro, ccy, new Date(t - win * 864e5).toISOString(), instant, cfg).filter(m => m.surprise != null);
  if (!rel.length) return null;
  let num = 0, den = 0, zN = 0, est = 0; const items = [];
  for (const m of rel) {
    const pol = POLARITY(m.indicator), s = m.surprise_z != null ? Math.max(-3, Math.min(3, m.surprise_z)) * pol : Math.sign(m.surprise) * pol;
    const age = (t - Date.parse(m.time_utc)) / 864e5, w = Math.pow(0.5, age / hl);
    num += w * s; den += w; if (m.surprise_z != null) zN++; if (m.sigma_source === 'stimata' || m.sigma_source === 'mista') est++;
    items.push({ indicator: m.indicator, period: m.period, time_utc: m.time_utc, score: round(s, 2) });
  }
  return { value: round(num / den, 2), n: rel.length, n_sigma: zN, n_sigma_estimated: est, items: items.sort((a, b) => b.time_utc.localeCompare(a.time_utc)).slice(0, 6) };
}

const comparableSurprise = (m, cfg) => m.surprise_z == null
  ? (m.hist_n ?? 0) < 6
  : Math.abs(m.surprise_z) >= (cfg.macro.reactionMinZ ?? 1);

/** Movimento del paniere fra i fixing che racchiudono l'annuncio, in unità di range giornaliero. */
export function macroReaction(m, allPrices, dates, last, cfg, asOf = null, intra = null) {
  // con la finestra intraday Dukascopy: prezzo prima dell'annuncio contro 30 minuti dopo, in frazioni del range giornaliero medio
  if (intra?.pairs?.length) {
    const day = m.time_utc.slice(0, 10); let k = last; while (k > 0 && dates[k] >= day) k--;
    const xs = [];
    for (const x of intra.pairs) {
      const p = allPrices.find(a => a.b + a.q === x.pair || a.q + a.b === x.pair); if (!p) continue;
      const ru = riskUnit(p.price, k, 1, cfg.uor?.riskLookback || 252); if (ru) xs.push(x.ret_pct / ru);
    }
    if (xs.length) {
      const r = mean(xs), news = m.tone === 'hawkish' ? 1 : m.tone === 'dovish' ? -1 : 0, big = comparableSurprise(m, cfg);
      const pv = news && big && Math.abs(r) >= (cfg.macro.reactionMinRangeIntraday ?? 0.25) && Math.sign(r) === -news ? (news > 0 ? 'buona_notizia_prezzo_cattivo' : 'cattiva_notizia_prezzo_buono') : null;
      return { reaction_ru: round(r, 2), reaction_window: `${intra.after_min} minuti`, reaction_from: intra.pairs[0].pre_t, reaction_to: intra.pairs[0].post_t, reaction_pairs: xs.length, price_vs_news: pv };
    }
  }
  const fixT = d => availableAt(d, { time: '14:15', tz: 'Europe/Rome', dayOffset: 0 });
  const release = Date.parse(m.time_utc), pending = { reaction_ru: null, price_vs_news: null };
  let k0 = last;
  while (k0 >= 0 && Date.parse(fixT(dates[k0])) > release) k0--;
  if (!Number.isFinite(release) || k0 < 0 || k0 + 1 > last || Date.parse(fixT(dates[k0])) === release) return pending;
  const published = availableAt(dates[k0 + 1], { time: '16:00', tz: 'Europe/Rome', dayOffset: 0 });
  if (asOf && Date.parse(published) > Date.parse(asOf)) return pending;
  const xs = [];
  for (const p of allPrices) {
    const sign = p.b === m.ccy ? 1 : p.q === m.ccy ? -1 : 0; if (!sign) continue;
    const a = p.price[k0], b = p.price[k0 + 1], ru = riskUnit(p.price, k0, 1, cfg.uor?.riskLookback || 252);
    if (a && b && ru) xs.push(Math.log(b / a) * 100 * sign / ru);
  }
  if (!xs.length) return { reaction_ru: null, price_vs_news: null };
  const r = mean(xs), news = m.tone === 'hawkish' ? 1 : m.tone === 'dovish' ? -1 : 0, big = comparableSurprise(m, cfg);
  const pv = news && big && Math.abs(r) >= (cfg.macro.reactionMinRange ?? 0.5) && Math.sign(r) === -news ? (news > 0 ? 'buona_notizia_prezzo_cattivo' : 'cattiva_notizia_prezzo_buono') : null;
  return { reaction_ru: round(r, 2), reaction_window: 'fixing BCE successivo', reaction_from: dates[k0], reaction_to: dates[k0 + 1], reaction_pairs: xs.length, price_vs_news: pv };
}

export function macroEventReactions(releases, allPrices, dates, last, cfg, asOf, intraday = []) {
  const groups = new Map(), alerts = [];
  for (const release of releases) {
    const instant = Date.parse(release.time_utc);
    if (!Number.isFinite(instant)) continue;
    const key = release.ccy + '|' + instant;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(release);
  }
  for (const group of groups.values()) {
    const directional = group.filter(m => m.tone === 'hawkish' || m.tone === 'dovish');
    const tones = new Set(directional.map(m => m.tone));
    const lead = directional.find(m => comparableSurprise(m, cfg));
    const news = tones.size === 1 && lead ? lead : { ...group[0], tone: null };
    const intra = intraday.find(x => (!asOf || !x.fetched_at || Date.parse(x.fetched_at) <= Date.parse(asOf)) && x.ccy === news.ccy && Date.parse(x.time_utc) === Date.parse(news.time_utc));
    const { price_vs_news, ...move } = macroReaction(news, allPrices, dates, last, cfg, asOf, intra);
    for (const m of group) Object.assign(m, move);
    if (!price_vs_news) continue;
    const indicators = group.map(({ indicator, actual, consensus, surprise_z, unit }) => ({ indicator, actual, consensus, surprise_z, unit }));
    alerts.push({ ccy: news.ccy, time_utc: news.time_utc, indicators, price_vs_news, ...move });
  }
  return alerts;
}

/** Ribilanciamento di fine mese: se l'azionario USA ha corso molto nel mese, i gestori esteri rientrano nel peso neutro vendendo
 *  azioni USA e dollari nelle ultime sedute (e il contrario dopo un mese molto negativo). Si attiva nelle ultime `window` sedute
 *  quando il rendimento del mese dell'S&P 500 (noto all'ora del fixing) supera `minZ` deviazioni standard. Le statistiche storiche
 *  dello stesso segnale (paniere USD dalla seduta dopo il segnale all'ultimo fixing del mese) si ricalcolano a ogni run. */
export function monthEndFlow(spxObs, dates, instants, last, allPrices, cfg) {
  const me = cfg.monthEnd; if (!me || !spxObs?.length) return null;
  const obs = [...spxObs].sort((a, b) => a.d.localeCompare(b.d));
  const weekdaysLeft = d => { const t = new Date(d + 'T12:00:00Z'), m = t.getUTCMonth(); let n = 0; for (t.setUTCDate(t.getUTCDate() + 1); t.getUTCMonth() === m; t.setUTCDate(t.getUTCDate() + 1)) if (t.getUTCDay() % 6) n++; return n; };
  const K = weekdaysLeft(dates[last]);
  const usdP = allPrices.filter(p => p.b === 'USD' || p.q === 'USD').map(p => ({ s: p.b === 'USD' ? 1 : -1, p: p.price }));
  const usdRet = i => mean(usdP.map(x => x.p[i] && x.p[i - 1] ? Math.log(x.p[i] / x.p[i - 1]) * 100 * x.s : 0));
  // rendimento del mese per data di chiusura, usando solo le chiusure già pubblicate all'istante del segnale
  const mtdAt = e => {
    const t = instants[e], m = dates[e].slice(0, 7); let cur = null, base = null;
    for (let j = obs.length - 1; j >= 0; j--) { const o = obs[j]; if (o.d > dates[e] || o.avail > t) continue; if (!cur) cur = o; if (o.d.slice(0, 7) < m) { base = o; break; } }
    if (!cur || !base) return null; return cur.d.slice(0, 7) === m ? Math.log(cur.v / base.v) * 100 : 0;
  };
  // storico: per ogni mese chiuso, segnale alla seduta con lo stesso numero di giorni feriali residui
  const hist = [];
  for (let i = 30; i < last; i++) {
    if (dates[i].slice(0, 7) === dates[i + 1].slice(0, 7)) continue;
    const k = Math.max(1, Math.min(me.window, K || me.window)); let e = i; while (e > 0 && weekdaysLeft(dates[e]) < k) e--;
    const mtd = mtdAt(e); if (mtd == null) continue;
    let r = 0; for (let j = e + 1; j <= i; j++) r += usdRet(j);
    hist.push({ mtd, r });
  }
  if (hist.length < 24) return null;
  const sd = std(hist.map(h => h.mtd)), mtd = mtdAt(last), z = mtd != null && sd ? mtd / sd : null;
  const sel = hist.filter(h => Math.abs(h.mtd) >= me.minZ * sd).map(h => -Math.sign(h.mtd) * h.r);
  const stats = { n: sel.length, hit: sel.length ? Math.round(sel.filter(x => x > 0).length / sel.length * 100) : null, avg_pct: sel.length ? round(mean(sel), 2) : null };
  const active = K >= 1 && K <= me.window && z != null && Math.abs(z) >= me.minZ && stats.n >= 15 && stats.avg_pct > 0;
  return { active, sessions_left: K, spx_mtd: mtd != null ? round(mtd, 2) : null, z: z != null ? round(z, 2) : null, usd_dir: active ? -Math.sign(mtd) : 0, stats };
}

/** Indice delle materie prime per valuta (ragioni di scambio) con i soli prezzi già pubblicati all'ora del segnale.
 *  Solo contesto: nel backtest 2016-2026 né il momentum né il divario materie prime/valuta hanno dato vantaggio su CAD, AUD, NZD. */
export function termsOfTrade(ctx, dates, last, cfg) {
  const conf = cfg.termsOfTrade; if (!conf) return null;
  const L = conf.lookback || 20, out = {};
  for (const [c, W] of Object.entries(conf.weights || {})) {
    const at = i => { let s = 0; for (const [k, w] of Object.entries(W)) { const a = ctx[k]?.[i], b = ctx[k]?.[i - L]; if (!a || !b) return null; s += w * Math.log(a / b) * 100; } return s; };
    const now = at(last); if (now == null) { out[c] = null; continue; }
    const hist = []; for (let i = Math.max(L, last - 756); i < last; i++) { const v = at(i); if (v != null) hist.push(v); }
    const sd = hist.length > 100 ? std(hist) : null;
    out[c] = { chg_pct: round(now, 2), z: sd ? round(now / sd, 2) : null, lookback: L, weights: W };
  }
  return out;
}

/* ---------- regime ---------- */
const lret = a => a.map((v, i) => i && v != null && a[i - 1] != null ? Math.log(v / a[i - 1]) : null);
const diff = a => a.map((v, i) => i && v != null && a[i - 1] != null ? v - a[i - 1] : null);
function pairedCorr(x, y, from, to) { const a = [], b = []; for (let i = from; i < to; i++) if (x[i] != null && y[i] != null) { a.push(x[i]); b.push(y[i]); } return a.length >= 15 ? corr(a, b) : null; }
export function regimeOf(price, D, ctx, i, cfg, b, q) {
  const W = cfg.regime.window, from = Math.max(1, i - W + 1), mid = Math.floor((from + i + 1) / 2);
  const pr = lret(price), drivers = [];
  const add = (key, label, x) => {
    const r = pairedCorr(pr, x, from, i + 1), r1 = pairedCorr(pr, x, from, mid), r2 = pairedCorr(pr, x, mid, i + 1);
    if (r == null) { drivers.push({ key, label, r: null, stable: false, note: 'dati insufficienti' }); return; }
    const stable = r1 != null && r2 != null && Math.sign(r1) === Math.sign(r2) && Math.abs(r1) >= cfg.regime.minAbsCorr && Math.abs(r2) >= cfg.regime.minAbsCorr;
    drivers.push({ key, label, r: round(r, 2), r_first: round(r1, 2), r_second: round(r2, 2), stable });
  };
  add('rates', 'Differenziale tassi', diff(D));
  if (ctx.risk) add('risk', 'Propensione al rischio (S&P 500)', lret(ctx.risk));
  if (ctx.oil && (['CAD', 'NOK'].includes(b) || ['CAD', 'NOK'].includes(q))) add('oil', 'Petrolio WTI', lret(ctx.oil));
  if (ctx.metals && (['AUD', 'NZD', 'CAD'].includes(b) || ['AUD', 'NZD', 'CAD'].includes(q))) add('metals', 'Metalli industriali (rame)', lret(ctx.metals));
  if (ctx.gold && (['AUD', 'CHF'].includes(b) || ['AUD', 'CHF'].includes(q))) add('gold', 'Oro', lret(ctx.gold));
  const stable = drivers.filter(d => d.stable).sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
  return { window: W, drivers, main: stable[0] || null };
}

// Cache delle sole serie causali per la ricostruzione. Ogni colonna usa il
// cutoff della sua seduta. La griglia matura separatamente alla data di uscita.
export function prepareReplay(S, cfg) {
  const dates = buildCalendar(S, cfg), instants = dates.map(d => signalInstant(d, cfg));
  const A = rateArrays(S, cfg, dates, instants), ctx = marketDriversAsOf(S, dates, instants, cfg);
  const prices = pairsOf(cfg).map(([b,q]) => ({ b, q, price: pairPrices(S, dates, b, q) }));
  const rates = new Map();
  for (const { b,q } of prices) for (const m of Object.keys(A)) for (const h of cfg.horizons) {
    rates.set([b,q,m,h].join('|'), rateSignal(A[m][b].v, A[m][q].v, h, cfg));
  }
  return { dates, instants, A, ctx, prices, rates };
}

/* ---------- calcolo completo ---------- */
export function computeAll(S, cfg, { now = new Date().toISOString(), prevSignals = null, replay = null } = {}) {
  const nowDay = now.slice(0, 10);
  const dates = replay ? replay.dates.slice(0, replay.dates.indexOf(nowDay) + 1) : buildCalendar(S, cfg);
  if (!dates.length) dates.push(nowDay); // nessun dato: tutte le coppie risultano "Dati insufficienti"
  let last = dates.length - 1;
  while (last > 0 && dates[last] > nowDay) last--;
  const instants = replay ? replay.instants.slice(0, last + 1) : dates.map(d => signalInstant(d, cfg));
  if (replay && (!replay.dates.includes(nowDay) || now < instants[last])) throw new Error("Seduta non disponibile per la ricostruzione");
  const T = instants[last] < now ? instants[last] : now;
  const cutoffs = instants.map(t => t < T ? t : T);
  const A = replay?.A || rateArrays(S, cfg, dates, cutoffs);
  const ctx = marketDriversAsOf(S, dates, cutoffs, cfg);
  const allPrices = replay ? replay.prices.map(p => ({ ...p, price: p.price.slice(0, last + 1) })) : pairsOf(cfg).map(([b, q]) => ({ b, q, price: pairPrices(S, dates, b, q) }));
  const cotNow = Object.fromEntries(cfg.currencies.map(c => [c, cotAsOf(S.cot, c, T, cfg)]));
  const tffNow = Object.fromEntries(cfg.currencies.map(c => [c, tffAsOf(S.cotTff, c, T, cfg)]));
  const fromMacro = instants[Math.max(0, last - cfg.macro.recentSessions)];
  const macroNow = Object.fromEntries(cfg.currencies.map(c => [c, macroContext(S.macro, c, fromMacro, T, cfg)]));
  const macroAlerts = Object.fromEntries(cfg.currencies.map(c => [c,
    macroEventReactions(macroNow[c], allPrices, dates, last, cfg, T, S.macroIntraday || [])]));
  const U = cfg.uor ? globalUor(S, cfg, ctx, allPrices, last, T, replay ? null : dates) : null;
  const TOT = termsOfTrade(ctx, dates, last, cfg);
  const CBT = cbToneAsOf(S.cbTone || [], T, cfg);
  const SURP = Object.fromEntries(cfg.currencies.map(c => [c, surpriseIndex(S.macro || [], c, T, cfg)]));
  const ME = monthEndFlow(S.series['ctx.SP500'] ? driverTimeline(S.series['ctx.SP500']) : null, dates, cutoffs, last, allPrices, cfg);
  const cards = [], signals = [];
  for (const [b, q] of pairsOf(cfg)) {
    const pair = b + q, method = chooseMethod(A, cfg, b, q, last);
    const price = allPrices.find(p => p.b === b && p.q === q).price;
    const rA = method ? A[method][b].v : [], rB = method ? A[method][q].v : [];
    const H = {};
    for (const h of cfg.horizons) {
      if (!method) { H[h] = { status: 'dati_insufficienti', reason: missingReason(A, cfg, b, q, last) }; continue; }
      const s = replay?.rates.get([b,q,method,h].join('|')) || rateSignal(rA, rB, h, cfg);
      const i = last;
      H[h] = { status: s.st[i], D: round(s.D[i], 1), D_prev: round(s.D[i - h], 1), delta: round(s.dl[i], 1), sd: round(s.sd[i], 2), z: round(s.z[i], 2),
        dA: rA[i] != null && rA[i - h] != null ? round((rA[i] - rA[i - h]) * 100, 1) : null, dB: rB[i] != null && rB[i - h] != null ? round((rB[i] - rB[i - h]) * 100, 1) : null,
        fx_move_pct: price[i] != null && price[i - h] != null ? round((price[i] / price[i - h] - 1) * 100, 2) : null,
        reason: s.st[i] === 'dati_insufficienti' ? (s.D[i] == null ? missingReason(A, cfg, b, q, last) : 'storico insufficiente per la volatilità (servono ' + cfg.minVolObs + ' variazioni)') : null };
      if (h === cfg.horizons[0]) H._series = s;
    }
    const Dser = H._series?.D.slice(0,last + 1) || []; delete H._series;
    const reg = regimeOf(price, Dser, ctx, last, cfg, b, q);
    // la dislocazione usa sempre il metodo indicato in config (2 anni: nel backtest rende molto più del tasso a 1 anno)
    const dm = cfg.uor?.dislocMethod;
    const Ddis = dm && A[dm]?.[b] && A[dm]?.[q] ? (replay?.rates.get([b,q,dm,cfg.horizons[0]].join('|'))?.D.slice(0,last + 1) || rateDifferential(A[dm][b].v, A[dm][q].v)) : null;
    const uor = U ? pairUor(cfg, price, method ? Dser : null, last, { b, q, ctx, cot: S.cot, instant: T, Ddis }) : null;
    const card = buildCard({ cfg, pair, b, q, method, H, A, last, dates, instants, price, Dser, cot: cotNow, tff: tffNow, monthEnd: ME, tot: TOT, surp: SURP, cbt: CBT, macro: macroNow, macroAlerts, retail: retailAsOf(S.retail, pair, T), amt: latestAmt(S.amt, pair, T, cfg), events: S.events, reg, now, prevSignals, uor, U });
    card.carry = { base: A.proxy2y[b].v[last], quote: A.proxy2y[q].v[last] };
    card.banks = reportsForPair(S.reports || [], pair, dates[last]).map(br => { const d = divergences(br, cfg.horizons, H, cotNow[b], cotNow[q]); return { ...br, diverge: d.out, agree: d.agree }; });
    cards.push(card);
    for (const h of cfg.horizons) signals.push({ generated_at: now, model_version: cfg.version, signal_date: dates[last], method, pair, h, ...H[h],
      inputs: method ? { [b]: { v: A[method][b].v[last], obs: A[method][b].d[last], series: (method === 'ois' ? 'ois.' : 'y2.') + b }, [q]: { v: A[method][q].v[last], obs: A[method][q].d[last], series: (method === 'ois' ? 'ois.' : 'y2.') + q } } : null });
  }
  return { asOf: dates[last], signalInstant: instants[last], cards, signals, cot: cotNow, cot_tff: tffNow, month_end: ME, terms_of_trade: TOT, surprise: SURP, cb_tone: CBT, macro: macroNow, dates, A, last, uor: U };
}
/* ---------- moduli Unit-of-Risk (The Global Macro Edge) ---------- */
export function cotRows(cot, ccy) { return cotIndex(cot)[ccy] || []; }
/** Percorso della forza delle valute nelle ultime `n` sedute: forza a h sedute giorno per giorno (Roney medio delle 7 coppie)
 *  e percorso cumulato (somma dei movimenti giornalieri del paniere in range medi), per il grafico a linee del sito. */
export function strengthPath(allPrices, dates, i, cfg, n = 60) {
  const from = Math.max(cfg.uor.riskLookback + 25, i - n + 1), idx = []; for (let k = from; k <= i; k++) idx.push(k);
  const roll = Object.fromEntries(cfg.horizons.map(h => [h, Object.fromEntries(cfg.currencies.map(c => [c, []]))]));
  const cum = Object.fromEntries(cfg.currencies.map(c => [c, []])), run = Object.fromEntries(cfg.currencies.map(c => [c, 0]));
  for (const k of idx) {
    for (const h of cfg.horizons) for (const x of currencyStrength(allPrices, k, h, cfg)) roll[h][x.ccy].push(x.roney);
    const day = currencyStrength(allPrices, k, 1, cfg);
    for (const x of day) { if (k > from && x.roney != null) run[x.ccy] += x.roney; cum[x.ccy].push(round(run[x.ccy], 2)); }
  }
  return { dates: idx.map(k => dates[k]), roll, cum };
}
function globalUor(S, cfg, ctx, allPrices, i, T, dates = null) {
  const audjpy = allPrices.find(p => p.b === 'AUD' && p.q === 'JPY')?.price;
  return { risk: riskRegime(ctx, audjpy, i, cfg), havens: safeHavenTest(ctx, allPrices, i, cfg),
    strength: Object.fromEntries(cfg.horizons.map(h => [h, currencyStrength(allPrices, i, h, cfg)])),
    strength_path: dates ? strengthPath(allPrices, dates, i, cfg, cfg.uor.strengthPathSessions ?? 60) : null,
    cot: Object.fromEntries(cfg.currencies.map(c => [c, cotState(cotRows(S.cot, c), T, cfg)])) };
}
export function pairUor(cfg, price, Draw, i, x = null) {
  const ps = priceState(price, i, cfg), vs = volState(price, i, cfg), L = cfg.uor.riskLookback;
  const flows = Object.fromEntries(cfg.horizons.map(h => { const rb = riskUnit(price, i, h, L); return [h, { roney: round(roney(price, i, h, L), 2), netto: round(nettoNumber(price, i - h, i, rb), 2), risk_unit_pct: round(rb, 2) }]; }));
  // segnali delle strategie di Donnelly, calcolati sulle serie complete (la scelta della strategia avviene in run.js con la griglia del backtest)
  let signals = null;
  if (x) {
    const D = Draw ? Draw.map(v => v == null ? null : v) : null, DD = x.Ddis || D, disl = DD ? dislocation(price, pairDrivers(x.b, x.q, DD, x.ctx, cfg.uor.dislocExtraDrivers), i, cfg) : null;
    signals = { shock: D ? ratesShock(price, D, i, cfg) : 0, disloc: disl?.dir || 0, disloc_detail: disl, cot: cotFollowDir(cotRows(x.cot, x.b), cotRows(x.cot, x.q), x.instant, cfg) };
  }
  return { state: ps, vol: vs, regime: regimeKey(ps, vs), flows, breakout: rangeBreakout(price, i, cfg), driver: Draw ? driverBreak(price, Draw, i, cfg) : null, signals };
}
const CYCLICAL = ['AUD', 'NZD', 'CAD', 'NOK', 'SEK'];
function uorNotes(o, dir, supports, doubts, context) {
  const { cfg, b, q } = o, cu = cfg.uor, u = o.uor, U = o.U;
  if (u) {
    for (const h of cfg.horizons) { const f = u.flows[h]; if (!dir || f?.netto == null || f.roney == null) continue;
      if (f.netto * dir <= cu.flowsContrary) doubts.push(`Flussi: a ${h} sedute il cambio va contro la tesi (${sg(f.roney, 2)} multipli di rischio, Netto Number ${sg(f.netto, 2)}). Una tesi che i flussi contraddicono va ridotta, non difesa.`);
      else if (f.roney * dir >= cu.flowsSupport) supports.push(`Flussi: a ${h} sedute il cambio conferma la tesi (${sg(f.roney, 2)} multipli di rischio, Netto Number ${sg(f.netto, 2)}).`); }
    if (u.state?.state) context.push(`Regime del prezzo: ${u.state.state} (Roney ${sg(u.state.r5, 2)} a 5 sedute, ${sg(u.state.r20, 2)} a 20); volatilità ${u.vol?.state ?? 'n.d.'}${u.vol?.pct != null ? ` (${u.vol.pct}° percentile su 3 anni)` : ''}.`);
    if (dir && u.state?.state === 'trend' && Math.sign(u.state.r20) === -dir) doubts.push(`Regime: il cambio è in trend nella direzione opposta alla tesi (Roney 20 sedute ${sg(u.state.r20, 2)}).`);
    if (u.breakout) context.push(`Breakout di range: l'ultima seduta vale ${sg(u.breakout.r1, 2)} range medi dopo una fase compressa, ${u.breakout.dir > 0 ? 'al rialzo' : 'al ribasso'}. Flusso nuovo da confermare.`);
    if (u.driver?.broken) doubts.push(`Driver tassi scollegato: correlazione cambio-differenziale ${sg(u.driver.short, 2)} a ${cu.corrShort} sedute contro ${sg(u.driver.long, 2)} a ${cu.corrLong}. Il motore tassi pesa meno finché la relazione non rientra.`);
  }
  if (U) {
    const r = U.risk;
    if (r?.state) context.push(`Rischio globale: ${r.state} (VIX ${r.vix}, ${r.vix_pct}° percentile su 3 anni; S&P 500 ${sg(r.spx20, 1, '%')} in 20 sedute; correlazione AUDJPY–S&P ${r.corr_audjpy_spx20 ?? '–'}).`);
    if (dir && r?.state === 'risk-off') { const longCyc = dir > 0 ? CYCLICAL.includes(b) : CYCLICAL.includes(q); if (longCyc) doubts.push('Rischio globale risk-off: la tesi chiede di comprare una valuta ciclica mentre i flussi vanno verso i rifugi.'); }
    for (const hv of ['JPY', 'CHF']) { const t = U.havens?.[hv]; if (t?.broken && (b === hv || q === hv)) context.push(`${hv} non fa da rifugio: si è apprezzato solo in ${t.up} dei ${t.days} giorni di forte calo dell'S&P 500 recenti. Possibile cambio di ruolo.`); }
    for (const [c, s] of [[b, 1], [q, -1]]) { const cs = U.cot?.[c]; if (!cs || cs.state === 'normale') continue;
      const dc = dir * s, zs = Math.sign(cs.z), tag = `COT ${c}: netto ${cs.net_pct_oi}% dell'OI, z ${sg(cs.z, 2)} su 3 anni, ${sg(cs.chg4_pt, 1, ' pt')} in 4 settimane`;
      if (cs.state === 'affollato_che_gira') (dc && zs === dc ? doubts : dc ? supports : context).push(`${tag}: posizionamento estremo che inizia a girare (${zs > 0 ? 'long' : 'short'} in uscita).`);
      else if (cs.state === 'affollato_che_estende') (dc && zs !== dc ? doubts : context).push(`${tag}: posizionamento estremo che si estende ancora. Trend con benzina, ma premio sempre più sottile.`);
      else if (cs.state === 'neutrale_che_si_muove') (dc && Math.sign(cs.chg4_pt) === dc ? supports : dc ? doubts : context).push(`${tag}: da neutrale si muove con decisione. Allarme precoce di un trend nuovo.`);
      else if (cs.state === 'affollato') context.push(`${tag}: posizionamento estremo.`); }
  }
}
function missingReason(A, cfg, b, q, i) {
  const miss = [b, q].filter(c => A.ois[c].v[i] == null && A.proxy2y[c].v[i] == null);
  if (miss.length) return 'manca il tasso di ' + miss.join(' e ');
  const mixed = [b, q].filter(c => A.ois[c].v[i] == null);
  if (!cfg.rateMethods.allowProxy) return 'OIS mancante per ' + mixed.join(' e ') + ' e proxy disattivata';
  return 'metodo non coerente tra le due valute';
}
const latestAmt = (amt, pair, at, cfg) => amt.filter(a => a.pair === pair && Date.parse(a.updated_at) <= Date.parse(at) && Date.parse(a.updated_at) >= Date.parse(at) - (cfg.amt?.maxAgeDays ?? 5) * 864e5 && a.val > 0 && a.val <= a.poc && a.poc <= a.vah && a.val < a.vah).sort((x, y) => String(x.updated_at).localeCompare(String(y.updated_at))).at(-1) || null;

/* ---------- scheda coppia ---------- */
const sg = (v, d = 1, u = '') => v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(d) + u;
function nextEvent(events, ccy, now) {
  const e = events.filter(x => x.ccy === ccy && x.time_utc > now && ['high', 'medium', 'alta', 'media'].includes(x.impact)).sort((a, b) => a.time_utc.localeCompare(b.time_utc));
  return e[0] || null;
}
export function buildCard(o) {
  const { cfg, pair, b, q, method, H, now } = o, h1 = cfg.horizons[0], h2 = cfg.horizons[1];
  const main = H[h1], long = H[h2];
  const dirOf = st => st === 'rialzista' ? 1 : st === 'ribassista' ? -1 : 0;
  const d1 = dirOf(main.status), d2 = dirOf(long.status);
  const supports = [], doubts = [], missing = [], context = [];
  const why = [], changed = [];

  if (method) {
    const D = main.D;
    why.push(D >= 0 ? `${b} conserva un vantaggio di tasso atteso di ${Math.abs(D).toFixed(0)} bp su ${q}.` : `${b} ha tassi attesi più bassi di ${q} di ${Math.abs(D).toFixed(0)} bp.`);
    for (const h of cfg.horizons) {
      const x = H[h]; if (x.delta == null) continue;
      const trend = (x.D >= 0) === (x.delta >= 0) ? (x.D >= 0 ? `vantaggio di ${b} in allargamento` : `svantaggio di ${b} in allargamento`) : (x.D >= 0 ? `vantaggio di ${b} in restringimento` : `svantaggio di ${b} in restringimento`);
      why.push(`${h} sedute: differenziale ${sg(x.delta)} bp (${trend}); ${b} ${sg(x.dA)} bp, ${q} ${sg(x.dB)} bp; z ${sg(x.z, 2)} → ${LABEL[x.status].toLowerCase()}.`);
      if (x.fx_move_pct != null && x.delta != null && Math.abs(x.z ?? 0) >= cfg.thresholds.bullish) {
        const follow = Math.sign(x.fx_move_pct) === Math.sign(x.delta);
        changed.push(`${h} sedute: il cambio ha fatto ${sg(x.fx_move_pct, 2, '%')}, ${follow ? 'nella direzione del repricing (parte del movimento è già avvenuta)' : 'in direzione opposta al repricing'}.`);
      }
    }
  }
  const prev = o.prevSignals?.filter(s => s.pair === pair) || [];
  for (const h of cfg.horizons) { const p = prev.find(s => s.h === h); if (p && p.status !== H[h].status) changed.unshift(`${h} sedute: bias passato da ${LABEL[p.status] || p.status} a ${LABEL[H[h].status]} rispetto al report del ${p.signal_date}.`); else if (p) changed.push(`${h} sedute: bias invariato (${LABEL[H[h].status].toLowerCase()}) rispetto al ${p.signal_date}.`); }

  // COT
  const cb = o.cot[b], cq = o.cot[q];
  if (!cb || !cq) missing.push('COT ' + [!cb && b, !cq && q].filter(Boolean).join(' e '));
  for (const c of [cb, cq]) if (c?.proxy) context.push(`COT ${c.ccy}: ${c.proxy}.`);
  for (const c of [cb, cq]) if (c?.why) context.push(`COT ${c.ccy} (report ${c.report_date}): ${c.why}; netto ${c.net_pct_oi}% dell'open interest, ${c.percentile}° percentile.`);
  const dir = d1 || d2;
  if (dir && cb && cq) {
    const flow = (cb.net_pct_oi - (cb.prev_net_pct_oi ?? cb.net_pct_oi)) - (cq.net_pct_oi - (cq.prev_net_pct_oi ?? cq.net_pct_oi));
    if (flow * dir > 0) supports.push(`COT: flussi speculativi della settimana coerenti con la tesi (${b} ${sg(cb.net_pct_oi - (cb.prev_net_pct_oi ?? cb.net_pct_oi), 1, ' pt')} di OI, ${q} ${sg(cq.net_pct_oi - (cq.prev_net_pct_oi ?? cq.net_pct_oi), 1, ' pt')}).`);
    else if (flow * dir < 0) doubts.push(`COT: flussi speculativi della settimana contrari alla tesi.`);
    const fav = dir > 0 ? cb : cq, unf = dir > 0 ? cq : cb;
    if (fav.percentile >= cfg.cot.crowdedHigh) doubts.push(`COT: posizionamento long su ${fav.ccy} già al ${fav.percentile}° percentile (${fav.hist_weeks} settimane): spazio ridotto.`);
    if (unf.percentile <= cfg.cot.crowdedLow) doubts.push(`COT: short su ${unf.ccy} al ${unf.percentile}° percentile: rischio di ricopertura.`);
  }
  // Retail
  const rt = o.retail;
  if (!rt) missing.push('sentiment retail');
  else if (dir) {
    const lng = rt.long_pct, sameSide = dir > 0 ? lng >= cfg.retail.imbalancePct : (100 - lng) >= cfg.retail.imbalancePct, other = dir > 0 ? (100 - lng) >= cfg.retail.imbalancePct : lng >= cfg.retail.imbalancePct;
    const tag = `campione ${rt.source}, ${lng}% long, letto ${new Date(rt.time_utc).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}`;
    if (sameSide) doubts.push(`Retail dalla stessa parte della tesi (${tag}). Lettura contrarian non ancora validata.`);
    else if (other) supports.push(`Retail dalla parte opposta (${tag}). Lettura contrarian non ancora validata.`);
  }
  // Macro
  for (const [c, sign] of [[b, 1], [q, -1]]) for (const m of o.macro[c] || []) {
    if (!m.tone || m.tone === 'in linea') continue;
    const good = (m.tone === 'hawkish' ? 1 : -1) * sign * (dir || 1) > 0;
    const rateDir = H[h1].dA != null ? (c === b ? H[h1].dA : H[h1].dB) : null;
    const same = rateDir != null && Math.sign(rateDir) === (m.tone === 'hawkish' ? 1 : -1);
    const txt = `${c} ${m.indicator} ${m.period}: ${m.actual} contro consenso ${m.consensus ?? 'n.d.'}${m.surprise_z != null ? ` (sorpresa ${sg(m.surprise_z, 1)} dev. std. storiche)` : m.hist_n < 6 ? ' (storico errori insufficiente)' : ''}${same ? `; seguita da tassi attesi ${c} ${sg(rateDir)} bp: impulso unico, già nel differenziale e non contato due volte` : ''}.`;
    (dir ? (good ? supports : doubts) : context).push('Macro: ' + txt);
  }
  if (!(o.macro[b]?.length || o.macro[q]?.length)) missing.push('dati macro recenti con effettivo (import macro_releases)');
  // Regime
  if (o.reg) {
    const rr = o.reg.drivers.find(d => d.key === 'rates');
    if (rr && rr.stable && rr.r > 0) supports.push(`Regime: il cambio segue il differenziale (ρ ${rr.r} su ${o.reg.window} sedute, stabile nelle due metà).`);
    else if (rr && rr.r != null && !rr.stable) doubts.push(`Regime: legame cambio-differenziale non stabile (ρ ${rr.r_first ?? '–'} → ${rr.r_second ?? '–'}): il driver tassi pesa meno del solito.`);
    if (o.reg.main && o.reg.main.key !== 'rates') doubts.push(`Regime: il driver più stabile ora è ${o.reg.main.label.toLowerCase()} (ρ ${o.reg.main.r}).`);
    if (main.fx_move_pct != null && main.delta != null && Math.abs(main.z ?? 0) >= cfg.thresholds.bullish && Math.sign(main.fx_move_pct) !== Math.sign(main.delta)) doubts.push(`Il cambio si muove in direzione opposta al driver principale (${sg(main.fx_move_pct, 2, '%')} con differenziale ${sg(main.delta)} bp).`);
  }
  uorNotes(o, dir, supports, doubts, context);
  // Catalizzatori
  const evs = [b, q].map(c => { const e = nextEvent(o.events, c, now); if (!e) return { ccy: c, none: true };
    const isBase = c === b, bull = (dir || 1) > 0;
    const strengthen = (isBase === bull) ? `${c} ${e.title} sopra il consenso (lettura hawkish per ${c})` : `${c} ${e.title} sotto il consenso (lettura dovish per ${c})`;
    return { ccy: c, title: e.title, time_utc: e.time_utc, impact: e.impact, consensus: e.consensus, previous: e.previous, consensus_note: e.consensus ? null : 'consenso non disponibile', strengthen }; });
  const weaken = method && dir ? `un repricing che riporti il differenziale sotto ${dir > 0 ? '' : 'sopra '}${H[d1 ? h1 : h2].D_prev} bp (es. tassi attesi ${dir > 0 ? q : b} in salita o ${dir > 0 ? b : q} in calo)` : null;
  // Invalidazione
  const invalid = cfg.horizons.filter(h => dirOf(H[h].status)).map(h => `${h} sedute: driver invalidato se il differenziale torna a ${H[h].D_prev} bp (livello pre-repricing; oggi ${H[h].D} bp).`);
  // AMT
  const a = o.amt;
  // Driver principale e aggiornamento
  const driver = !method ? 'Dati insufficienti' : o.reg?.main ? `${o.reg.main.label} (ρ ${o.reg.main.r})` : `Tassi: ${main.delta != null ? sg(main.delta) + ' bp in ' + h1 + ' sedute' : 'differenziale ' + main.D + ' bp'}`;
  const upd = method ? [o.A[method][b].d[o.last], o.A[method][q].d[o.last]].filter(Boolean).sort()[0] : null;
  const chartStart = Math.max(0, o.last - Math.max(299, cfg.uor?.riskLookback + 2 * h2 || 0)), chartEnd = o.last + 1;
  const chart = { dates: o.dates.slice(chartStart, chartEnd), price: o.price.slice(chartStart, chartEnd), D: o.Dser.slice(chartStart, chartEnd).map(v => v == null ? null : round(v, 1)) };
  return { pair, base: b, quote: q, method, method_label: method === 'ois' ? 'Tassi a breve (1 anno)' : method === 'proxy2y' ? 'Proxy rendimenti governativi a 2 anni' : null,
    horizons: H, divergent: !!(d1 && d2 && d1 !== d2), why, changed, supports, doubts, context, missing, events: evs, weaken, invalid, amt: a,
    driver, rates_obs_date: upd, regime: o.reg, uor: o.uor, cot: { [b]: cb, [q]: cq }, cot_tff: o.tff ? { [b]: o.tff[b], [q]: o.tff[q] } : null, month_end: o.monthEnd && (b === 'USD' || q === 'USD') ? o.monthEnd : null, tot: o.tot ? { [b]: o.tot[b] ?? null, [q]: o.tot[q] ?? null } : null, surprise: o.surp ? { [b]: o.surp[b], [q]: o.surp[q] } : null, cb_tone: o.cbt ? { [b]: o.cbt[b] ?? null, [q]: o.cbt[q] ?? null } : null, retail: rt, chart,
    macro_react: [...(o.macroAlerts?.[b] || []), ...(o.macroAlerts?.[q] || [])] };
}
