// Quadro di lettura rapida: convinzione del bias per coppia e orizzonte, scenari sugli eventi in arrivo, livelli di prezzo.
// Non cambia il bias sui tassi: riassume in un giudizio leggibile i moduli già calcolati, e ogni punto resta visibile come motivo.
import { round } from './util.js';

const POLARITY = s => /disoccup|unemploy|claims|sussidi|jobless/i.test(s) ? -1 : 1;
const dirOf = st => st === 'rialzista' ? 1 : st === 'ribassista' ? -1 : 0;
const TOP = /rate|interest|cash rate|policy|fomc|monetary|bank rate|nonfarm|non-farm|employment change|unemployment|cpi|inflation|gdp|pmi|retail sales/i;

/** Livelli di prezzo dal fixing più recente: conferma e invalidazione a un range medio a 5 sedute dal prezzo. */
export function priceLevels(card) {
  const last = card.chart?.price?.findLastIndex(v => Number.isFinite(v) && v > 0) ?? -1;
  const p = card.chart?.price?.[last], ru = card.uor?.flows?.[5]?.risk_unit_pct;
  if (!p || !ru) return null;
  const dec = card.quote === 'JPY' ? 3 : 5, f = x => +x.toFixed(dec);
  return { ref: f(p), ref_date: card.chart.dates[last], up: f(p * Math.exp(ru / 100)), down: f(p * Math.exp(-ru / 100)), range_pct: ru };
}

/** Scenari condizionali della griglia, per ciascuna direzione operativa. */
export function eventScenarios(card, events, now, days = 7) {
  const lim = new Date(Date.parse(now) + days * 864e5).toISOString();
  return events.filter(e => (e.ccy === card.base || e.ccy === card.quote) && e.impact === 'high' && e.time_utc > now && e.time_utc <= lim)
    .sort((a, b) => a.time_utc.localeCompare(b.time_utc))
    .map(e => {
      const top = TOP.test(e.title);
      const qualitative = /speech|speaks|statement|minutes|conference|testimony|press|discorso|verbali/i.test(e.title);
      const comparable = !qualitative && (top || /earnings|wages|claims|jobless|payroll/i.test(e.title)) && /[0-9]/.test(String(e.consensus ?? ''));
      const pairSign = (e.ccy === card.base ? 1 : -1) * POLARITY(e.title);
      const by_horizon = {};
      for (const [h, st] of Object.entries(card.strategy || {})) {
        if (!comparable || !st.operativo || !st.best?.dir) continue;
        const supports = pairSign === st.best.dir;
        by_horizon[h] = { above: supports ? 'rafforza' : 'indebolisce', below: supports ? 'indebolisce' : 'rafforza' };
      }
      const first = by_horizon[5] || by_horizon[20];
      return { ccy: e.ccy, title: e.title, time_utc: e.time_utc, consensus: e.consensus ?? null, previous: e.previous ?? null, top, by_horizon,
        above: first?.above ?? null, below: first?.below ?? null };
    });
}

/** Convinzione a stelle (checklist di Donnelly): quattro rami indipendenti, una stella per ramo a favore, un ramo contro ne toglie una.
 *  Massimo 4 stelle: la quinta è del trader (lettura del grafico/AMT). Ogni fattore resta elencato con il suo motivo. */
export function conviction(card, h, cfg) {
  // direzione = strategia con più edge nel regime attuale (Strategy Grid); senza edge positivo la coppia non è operativa
  const st = card.strategy?.[h], best = st?.best;
  if (!st?.operativo) return { level: best ? 'non operativo' : card.horizons?.[h]?.status === 'dati_insufficienti' ? 'n.d.' : 'nessun segnale', points: 0, stars: 0, dir: 0, factors: [], branches: [], warnings: [], strategy: best?.label || null, score: best?.score ?? null };
  const dir = best.dir, cu = cfg.uor || {}, F = [], add = (v, t, br) => F.push({ v, t, br });
  const other = h === cfg.horizons[0] ? cfg.horizons[1] : cfg.horizons[0], mr = best.strategy === 'media' || best.strategy === 'disloc'; // strategie di rientro: vanno per definizione contro flussi e trend recenti
  // 1. fondamentali: tassi, banche, pricing di mercato vs banche
  const rd = dirOf(card.horizons?.[h]?.status); if (rd && best.strategy !== 'proxy2y' && best.strategy !== 'ois') add(rd === dir ? 1 : -1, rd === dir ? 'tassi d\'accordo' : 'tassi contro', 'fond');
  const ro = dirOf(card.horizons?.[other]?.status); if (ro) add(ro === dir ? 1 : -1, ro === dir ? 'tassi concordi sull’altro orizzonte' : 'tassi contrari sull’altro orizzonte', 'fond');
  const bk = card.bank_bias?.[h === cfg.horizons[0] ? 'tattico' : 'm1_3']; if (bk?.label && dirOf(bk.label)) add(dirOf(bk.label) === dir ? 1 : -1, dirOf(bk.label) === dir ? 'banche d\'accordo' : 'banche contro', 'fond');
  if (card.mpp?.pair_score != null && Math.abs(card.mpp.pair_score) >= 0.5) add(Math.sign(card.mpp.pair_score) === dir ? 1 : -1, Math.sign(card.mpp.pair_score) === dir ? 'pricing a favore (non ancora nel prezzo)' : 'pricing contro (già nel prezzo)', 'fond');
  // 2. prezzo e cross-asset: flussi, trend, dislocazione dai driver, legame con i tassi
  const f = card.uor?.flows?.[h];
  if (!mr && f?.roney != null) { if (f.roney * dir >= (cu.flowsSupport ?? 1)) add(1, 'flussi a favore', 'px'); else if (f.netto != null && f.netto * dir <= (cu.flowsContrary ?? -0.5)) add(-1, 'flussi contrari', 'px'); }
  if (!mr && card.uor?.state?.state === 'trend' && Math.sign(card.uor.state.r20) === -dir) add(-1, 'prezzo in trend opposto', 'px');
  const sg = card.uor?.signals; if (sg?.disloc && best.strategy !== 'disloc') add(sg.disloc === dir ? 1 : -1, sg.disloc === dir ? 'prezzo staccato dai driver nel verso giusto' : 'prezzo staccato dai driver nel verso opposto', 'px');
  if (card.uor?.driver?.broken) add(-1, 'driver tassi scollegato', 'px');
  // flussi di fine mese (solo coppie con USD): nel ramo prezzo e flussi
  const me = card.month_end;
  if (me?.active) { const usdSide = card.base === 'USD' ? dir : -dir; add(me.usd_dir === usdSide ? 1 : -1, me.usd_dir === usdSide ? 'ribilanciamento di fine mese a favore' : 'ribilanciamento di fine mese contro', 'px'); }
  // 3. posizionamento (COT): affollato dalla nostra parte = contro; spazio e flusso nuovo nel nostro verso = a favore
  const cb = card.cot?.[card.base], cq = card.cot?.[card.quote], pc = x => x?.percentile ?? null, chg = x => x?.net_pct_oi != null && x?.prev_net_pct_oi != null ? x.net_pct_oi - x.prev_net_pct_oi : null;
  const tb = card.cot_tff?.[card.base], tq = card.cot_tff?.[card.quote];
  if (tb && tq) {
    // TFF: hedge fund (leveraged) = denaro veloce che può affollarsi; asset manager = denaro lento che sostiene i trend
    const crowded = dir > 0 ? tb.lev_percentile >= 90 || tq.lev_percentile <= 10 : tq.lev_percentile >= 90 || tb.lev_percentile <= 10;
    const lev = (tb.lev_chg4w ?? 0) - (tq.lev_chg4w ?? 0), am = (tb.am_chg4w ?? 0) - (tq.am_chg4w ?? 0), th = cu.tffNewFlow ?? 3;
    if (crowded) add(-1, 'hedge fund già affollati nel nostro verso (TFF)', 'pos');
    else if (lev * dir >= th) add(1, 'hedge fund che entrano nel nostro verso (TFF, 4 settimane)', 'pos');
    else if (am * dir >= th) add(1, 'asset manager che comprano nel nostro verso (TFF, 4 settimane)', 'pos');
  } else if (cb || cq) {
    const crowdedWith = (dir > 0 ? pc(cb) >= 90 || (pc(cq) != null && pc(cq) <= 10) : pc(cq) >= 90 || (pc(cb) != null && pc(cb) <= 10));
    const flow = (chg(cb) ?? 0) - (chg(cq) ?? 0);
    if (crowdedWith) add(-1, 'posizionamento già affollato nel nostro verso', 'pos');
    else if (flow * dir >= 2) add(1, 'speculativi che entrano nel nostro verso', 'pos');
  }
  // 4. edge storico della strategia scelta
  if (best.score >= 51) add(1, `edge storico ${best.score}`, 'edge');
  if (h === cfg.horizons[0] && card.scenarios?.some(e => e.top)) add(-1, 'evento chiave nella finestra', 'ev');
  // stelle: un ramo vale +1 se il saldo dei suoi fattori è positivo, -1 se negativo
  const BR = { fond: 'Fondamentali', px: 'Prezzo e cross-asset', pos: 'Posizionamento', edge: 'Edge storico' }, branches = [];
  let stars = 0;
  for (const [k, label] of Object.entries(BR)) { const net = F.filter(x => x.br === k).reduce((a, x) => a + x.v, 0); const v = Math.sign(net); branches.push({ k, label, v }); stars += v; }
  if (F.some(x => x.br === 'ev')) stars -= 1;
  stars = Math.max(0, Math.min(4, stars));
  const pts = F.reduce((a, x) => a + x.v, 0);
  return { level: stars >= 3 ? 'alta' : stars >= 1 ? 'media' : 'bassa', stars, points: stars * 10 + pts, dir, factors: F.map(({ v, t }) => ({ v, t })), branches, warnings: warnings(card, h, dir, cfg), strategy: best.label, score: best.score, regime: st.regime };
}

/** Avvisi (Donnelly): "compra la voce, vendi il fatto" e sentiment retail contro posizionamento degli speculativi. */
export function warnings(card, h, dir, cfg) {
  const W = [], f20 = card.uor?.flows?.[cfg.horizons[1]]?.roney;
  for (const [ccy, side] of [[card.base, dir], [card.quote, -dir]]) {
    const p = card.mpp?.[ccy === card.base ? 'base' : 'quote'];
    if (p?.prob_mercato_prossima != null && p.prob_mercato_prossima >= 80 && side > 0 && f20 != null && f20 * dir >= 1)
      W.push({ k: 'voce_fatto', t: `Compra la voce, vendi il fatto: la prossima mossa ${p.readings?.[0]?.cb || ccy} è prezzata al ${p.prob_mercato_prossima}% e il cambio ha già fatto ${Math.abs(f20).toFixed(1)} range in 20 sedute nel nostro verso. Se la mossa arriva come atteso, la valuta può scendere.` });
  }
  for (const m of card.macro_react || []) {
    const side = m.ccy === card.base ? dir : -dir, withUs = Math.sign(m.reaction_ru) === side;
    const what = m.price_vs_news === 'cattiva_notizia_prezzo_buono' ? 'cattiva notizia, prezzo buono' : 'buona notizia, prezzo cattivo';
    const details = m.indicators.map(x => `${x.indicator} ${x.actual} contro ${x.consensus ?? 'n.d.'}${x.unit ? ' ' + x.unit : ''}${x.surprise_z != null ? ' (' + x.surprise_z + 'σ)' : ''}`).join(', ');
    W.push({ k: 'prezzo_vs_notizia', t: `${m.ccy} · ${what}. ${details}. ${m.reaction_window?.includes('minuti') ? `Nei ${m.reaction_window} dopo l’annuncio il paniere di ${m.reaction_pairs} coppie si è mosso di ${m.reaction_ru > 0 ? '+' : ''}${m.reaction_ru} range giornalieri (Dukascopy)` : `Tra i fixing del ${m.reaction_from} e del ${m.reaction_to} il paniere di ${m.reaction_pairs} coppie si è mosso di ${m.reaction_ru > 0 ? '+' : ''}${m.reaction_ru} range`}, ${withUs ? 'a favore della tesi' : 'contro la tesi'}.` });
  }
  for (const [ccy, t] of Object.entries(card.cb_tone || {})) {
    if (!t?.recent || !t.change) continue;
    const side = ccy === card.base ? dir : -dir, withUs = Math.sign(t.change) === side;
    W.push({ k: 'cambio_tono_bc', t: `${t.cb} più ${t.change > 0 ? 'falco' : 'colomba'} (${t.change > 0 ? '+' : ''}${t.change}, ${t.doc} del ${t.date}): ${t.sintesi} Il cambio di tono conta più del livello: ${withUs ? 'va nel nostro verso.' : 'va contro la tesi.'}` });
  }
  const me = card.month_end;
  if (me?.active) {
    const usdSide = card.base === 'USD' ? dir : -dir;
    W.push({ k: 'fine_mese', t: `Fine mese: l’S&P 500 ha fatto ${me.spx_mtd > 0 ? '+' : ''}${me.spx_mtd}% nel mese (${me.z > 0 ? '+' : ''}${me.z}σ). Nelle ultime ${me.sessions_left} sedute il ribilanciamento dei gestori tende a ${me.usd_dir > 0 ? 'comprare' : 'vendere'} dollari: in passato ${me.stats.hit}% dei casi, ${me.stats.avg_pct}% medio sul paniere USD (${me.stats.n} mesi). ${me.usd_dir === usdSide ? 'Va nel nostro verso.' : 'Va contro la tesi: valuta di aspettare l’inizio del mese.'}` });
  }
  const rt = card.retail, cb = card.cot?.[card.base], cq = card.cot?.[card.quote];
  if (rt?.long_pct != null && (cb || cq)) {
    const retailDir = rt.long_pct >= (cfg.retail?.imbalancePct ?? 65) ? 1 : 100 - rt.long_pct >= (cfg.retail?.imbalancePct ?? 65) ? -1 : 0;
    const specDir = Math.sign((cb?.net_pct_oi ?? 0) - (cq?.net_pct_oi ?? 0));
    if (retailDir && specDir && retailDir === -specDir) W.push({ k: 'sentiment_pos', t: `Sentiment e posizionamento divergono: retail ${retailDir > 0 ? 'long' : 'short'} (${rt.long_pct}% long), speculativi COT dal lato opposto. Il sentiment non è posizionamento: di solito il prezzo va con gli speculativi${specDir === dir ? ', cioè con noi' : ', cioè contro di noi'}.` });
  }
  return W;
}

/** Testo invalidazione/conferma in prezzo per la scheda e per l'indicatore. */
export function levelNotes(card, lv) {
  if (!lv) return [];
  return Object.entries(card.strategy || {}).filter(([, st]) => st.operativo).map(([h, st]) => {
    const up = st.best.dir > 0;
    return `Riferimenti ricalcolati sul fixing del ${lv.ref_date} per il segnale a ${h} sedute. Conferma ${up ? 'sopra' : 'sotto'} ${up ? lv.up : lv.down}, tesi in dubbio ${up ? 'sotto' : 'sopra'} ${up ? lv.down : lv.up} (range medio a 5 sedute ${round(lv.range_pct, 2)}%). Il briefing conserva i livelli iniziali dell’idea.`;
  });
}
