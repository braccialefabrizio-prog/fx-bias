// Quadro di lettura rapida: convinzione del bias per coppia e orizzonte, scenari sugli eventi in arrivo, livelli di prezzo.
// Non cambia il bias sui tassi: riassume in un giudizio leggibile i moduli già calcolati, e ogni punto resta visibile come motivo.
import { round } from './util.js';

const POLARITY = s => /disoccup|unemploy|claims|sussidi|jobless/i.test(s) ? -1 : 1;
const dirOf = st => st === 'rialzista' ? 1 : st === 'ribassista' ? -1 : 0;
const TOP = /rate|interest|cash rate|policy|fomc|monetary|bank rate|nonfarm|non-farm|employment change|unemployment|cpi|inflation|gdp|pmi|retail sales/i;

/** Livelli di prezzo dal fixing più recente: conferma e invalidazione a un range medio a 5 sedute dal prezzo. */
export function priceLevels(card) {
  const p = card.chart?.price?.filter(v => v != null).at(-1), ru = card.uor?.flows?.[5]?.risk_unit_pct;
  if (!p || !ru) return null;
  const dec = card.quote === 'JPY' ? 3 : 5, f = x => +x.toFixed(dec);
  return { ref: f(p), ref_date: card.chart.dates.at(-1), up: f(p * Math.exp(ru / 100)), down: f(p * Math.exp(-ru / 100)), range_pct: ru };
}

/** Scenari sugli eventi ad alto impatto delle due valute nei prossimi `days` giorni. */
export function eventScenarios(card, events, now, days = 7) {
  const sd = h => card.strategy?.[h]?.operativo ? card.strategy[h].best.dir : 0;
  const lim = new Date(Date.parse(now) + days * 864e5).toISOString(), dir = sd(5) || sd(20);
  return events.filter(e => (e.ccy === card.base || e.ccy === card.quote) && e.impact === 'high' && e.time_utc > now && e.time_utc <= lim)
    .sort((a, b) => a.time_utc.localeCompare(b.time_utc))
    .map(e => {
      const pairSign = (e.ccy === card.base ? 1 : -1) * POLARITY(e.title); // effetto sulla coppia di un dato sopra il consenso
      const above = dir ? (pairSign === dir ? 'rafforza' : 'indebolisce') : (pairSign > 0 ? 'spinge la coppia su' : 'spinge la coppia giù');
      const below = dir ? (pairSign === dir ? 'indebolisce' : 'rafforza') : (pairSign > 0 ? 'spinge la coppia giù' : 'spinge la coppia su');
      return { ccy: e.ccy, title: e.title, time_utc: e.time_utc, consensus: e.consensus ?? null, previous: e.previous ?? null, top: TOP.test(e.title), above, below };
    });
}

/** Convinzione del bias su un orizzonte: somma di fattori a favore (+1) e contro (-1), ciascuno con il suo motivo. */
export function conviction(card, h, cfg) {
  // direzione = strategia con più edge nel regime attuale (Strategy Grid); senza edge positivo la coppia non è operativa
  const st = card.strategy?.[h], best = st?.best;
  if (!st?.operativo) return { level: best ? 'non operativo' : card.horizons?.[h]?.status === 'dati_insufficienti' ? 'n.d.' : 'nessun segnale', points: 0, dir: 0, factors: [], strategy: best?.label || null, score: best?.score ?? null };
  const dir = best.dir;
  const F = [], add = (v, t) => F.push({ v, t });
  if (best.strategy !== 'proxy2y' && best.strategy !== 'ois') { const rd = dirOf(card.horizons?.[h]?.status); if (rd) add(rd === dir ? 1 : -1, rd === dir ? 'tassi d\'accordo' : 'tassi contro'); }
  const f = card.uor?.flows?.[h], cu = cfg.uor || {};
  const mr = best.strategy === 'media'; // il ritorno alla media va per definizione contro i flussi recenti: flussi e trend non contano
  if (!mr && f?.roney != null) { if (f.roney * dir >= (cu.flowsSupport ?? 1)) add(1, 'flussi a favore'); else if (f.netto != null && f.netto * dir <= (cu.flowsContrary ?? -0.5)) add(-1, 'flussi contrari'); }
  const s = best.score; if (s >= 51) add(1, `edge storico ${s}`);
  const other = card.horizons?.[h === cfg.horizons[0] ? cfg.horizons[1] : cfg.horizons[0]]?.status; if (dirOf(other) === -dir) add(-1, 'orizzonti opposti'); else if (dirOf(other) === dir) add(1, 'orizzonti allineati');
  const bk = card.bank_bias?.[h === cfg.horizons[0] ? 'tattico' : 'm1_3']; if (bk?.label && dirOf(bk.label)) add(dirOf(bk.label) === dir ? 1 : -1, dirOf(bk.label) === dir ? 'banche d\'accordo' : 'banche contro');
  if (card.mpp?.pair_score != null && Math.abs(card.mpp.pair_score) >= 0.5) add(Math.sign(card.mpp.pair_score) === dir ? 1 : -1, Math.sign(card.mpp.pair_score) === dir ? 'pricing a favore' : 'pricing contro');
  if (card.uor?.driver?.broken) add(-1, 'driver tassi scollegato');
  if (!mr && card.uor?.state?.state === 'trend' && Math.sign(card.uor.state.r20) === -dir) add(-1, 'prezzo in trend opposto');
  if (h === cfg.horizons[0] && card.scenarios?.some(e => e.top)) add(-1, 'evento chiave nella finestra');
  const pts = F.reduce((a, x) => a + x.v, 0);
  return { level: pts >= 2 ? 'alta' : pts >= 0 ? 'media' : 'bassa', points: pts, dir, factors: F, strategy: best.label, score: best.score, regime: st.regime };
}

/** Testo invalidazione/conferma in prezzo per la scheda e per l'indicatore. */
export function levelNotes(card, lv) {
  if (!lv) return [];
  const sd = h => card.strategy?.[h]?.operativo ? card.strategy[h].best.dir : 0;
  const dir = sd(5) || sd(20); if (!dir) return [];
  const [ok, ko] = dir > 0 ? [lv.up, lv.down] : [lv.down, lv.up];
  return [`Conferma in prezzo: ${dir > 0 ? 'sopra' : 'sotto'} ${ok}; tesi in discussione ${dir > 0 ? 'sotto' : 'sopra'} ${ko} (un range medio a 5 sedute, ${round(lv.range_pct, 2)}%, dal fixing del ${lv.ref_date} a ${lv.ref}).`];
}
