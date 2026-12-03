// Market Position Premium sui tassi (The Global Macro Edge, cap. 12 e 18): il segnale non è la view delle banche,
// ma la distanza tra ciò che le banche si aspettano dalle banche centrali e ciò che il mercato ha già prezzato.
// Fonte: i report bancari settimanali. Campo strutturato cb_pricing (dal 12/2026); per i report precedenti
// si legge il testo di central_banks cercando i confronti espliciti con il pricing ("prob. 55% vs 75% di mercato",
// "75bp contro i 110bp prezzati", "OIS sovraprezzato", "farà meno del prezzato").
import { round } from './util.js';

export const CB_CCY = { Fed: 'USD', ECB: 'EUR', BCE: 'EUR', BoE: 'GBP', BoJ: 'JPY', SNB: 'CHF', BoC: 'CAD', RBA: 'AUD', RBNZ: 'NZD' };
const JUDGE = { hawkish_vs_mercato: 1, in_linea: 0, dovish_vs_mercato: -1 };
const num = v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);

/** Pulisce cb_pricing: solo banche centrali note, solo numeri ed etichette ammesse (nessun testo libero). */
export function sanitizeCbPricing(x) {
  const out = {};
  for (const [cb, v] of Object.entries(x || {})) {
    if (!CB_CCY[cb] || !v || typeof v !== 'object') continue;
    const o = { banca_bp_12m: num(v.banca_bp_12m), mercato_bp_12m: num(v.mercato_bp_12m), mossa_prossima_bp: num(v.mossa_prossima_bp),
      prob_banca_prossima: num(v.prob_banca_prossima), prob_mercato_prossima: num(v.prob_mercato_prossima),
      giudizio: Object.hasOwn(JUDGE, v.giudizio) ? v.giudizio : null };
    for (const k of ['prob_banca_prossima', 'prob_mercato_prossima']) if (o[k] != null && (o[k] < 0 || o[k] > 100)) o[k] = null;
    if (Object.values(o).some(z => z != null)) out[cb] = o;
  }
  return out;
}

/** Lettura del testo libero: restituisce null se il testo non confronta esplicitamente banca e mercato. */
export function parseCbText(t) {
  const s = String(t || ''), low = s.toLowerCase();
  const hikes = /rialz/.test(low), cuts = /tagl/.test(low), sign = cuts && !hikes ? -1 : 1;
  const o = { banca_bp_12m: null, mercato_bp_12m: null, mossa_prossima_bp: null, prob_banca_prossima: null, prob_mercato_prossima: null, giudizio: null };
  let m = low.match(/prob\.?\s*(\d{1,3})\s*%\s*(?:vs|contro)\s*~?\s*(\d{1,3})\s*%\s*(?:di\s+)?(?:mercato|prezzat)/);
  if (m) { o.prob_banca_prossima = +m[1]; o.prob_mercato_prossima = +m[2]; }
  else if ((m = low.match(/~?\s*(\d{1,3})\s*%\s*prezzat/))) o.prob_mercato_prossima = +m[1];
  m = low.match(/(\d{2,3})\s*bp[^.;]*?contro\s+i?\s*(\d{2,3})\s*bp\s*prezzat/);
  if (m) { o.banca_bp_12m = sign * +m[1]; o.mercato_bp_12m = sign * +m[2]; }
  const over = /sovraprezz|meno del prezzato|meno di quanto prezzato|delusione dovish/.test(low), under = /sottoprezz|più del prezzato|più di quanto prezzato|sorpresa hawkish/.test(low);
  if (over !== under) o.giudizio = (over ? -1 : 1) * sign > 0 ? 'hawkish_vs_mercato' : 'dovish_vs_mercato';
  if (o.giudizio == null && o.banca_bp_12m != null) o.giudizio = o.banca_bp_12m > o.mercato_bp_12m ? 'hawkish_vs_mercato' : o.banca_bp_12m < o.mercato_bp_12m ? 'dovish_vs_mercato' : 'in_linea';
  if (o.giudizio == null && o.prob_banca_prossima != null) { const d = (o.prob_banca_prossima - o.prob_mercato_prossima) * sign; o.giudizio = d > 10 ? 'hawkish_vs_mercato' : d < -10 ? 'dovish_vs_mercato' : 'in_linea'; }
  return Object.values(o).some(z => z != null) ? o : null;
}

/** Premio per valuta: per ogni banca l'ultima lettura non più vecchia di maxAgeDays. Punteggio da -2 a +2. */
export function ratesPremium(records, asOf, maxAgeDays = 35) {
  const age = d => (Date.parse(asOf) - Date.parse(d)) / 864e5;
  const latest = new Map();
  for (const r of [...records].sort((a, b) => a.date.localeCompare(b.date))) {
    if (age(r.date) > maxAgeDays || age(r.date) < 0) continue;
    const structured = sanitizeCbPricing(r.cb_pricing);
    for (const [cb, ccy] of Object.entries(CB_CCY)) {
      const v = structured[cb] || parseCbText(r.central_banks?.[cb]); if (!v) continue;
      // la lettura più recente della stessa banca aggiorna solo i campi che contiene
      const k = `${ccy}|${r.bank}`, prev = latest.get(k) || {}, fresh = Object.fromEntries(Object.entries(v).filter(([, z]) => z != null));
      latest.set(k, { ...prev, ...fresh, ccy, cb, bank: r.bank, date: r.date, source: structured[cb] ? 'strutturato' : 'testo' });
    }
  }
  const out = {};
  for (const x of latest.values()) (out[x.ccy] ||= { ccy: x.ccy, readings: [] }).readings.push(x);
  for (const c of Object.values(out)) {
    const pts = c.readings.map(x => {
      if (x.banca_bp_12m != null && x.mercato_bp_12m != null) return Math.max(-2, Math.min(2, (x.banca_bp_12m - x.mercato_bp_12m) / 25));
      return JUDGE[x.giudizio] ?? null;
    }).filter(v => v != null);
    c.score = pts.length ? round(pts.reduce((a, v) => a + v, 0) / pts.length, 2) : null;
    c.n = pts.length;
    const pm = c.readings.map(x => x.prob_mercato_prossima).filter(v => v != null);
    c.prob_mercato_prossima = pm.length ? Math.round(pm.reduce((a, v) => a + v, 0) / pm.length) : null;
    const mv = c.readings.map(x => x.mossa_prossima_bp).filter(v => v != null);
    c.mossa_prossima_bp = mv.length ? mv.sort((a, b) => a - b)[Math.floor(mv.length / 2)] : null;
    c.asimmetria = c.prob_mercato_prossima == null ? null : c.prob_mercato_prossima >= 80 ? 'gia_prezzata' : c.prob_mercato_prossima <= 20 ? 'poco_prezzata' : null;
  }
  return out;
}

const sg = (v, d = 1) => v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(d);
const J_IT = { hawkish_vs_mercato: 'più hawkish del mercato', dovish_vs_mercato: 'più dovish del mercato', in_linea: 'in linea con il mercato' };
/** Conferme e dubbi nella scheda coppia: premio della valuta base meno premio della quotante, confrontato con il bias sui tassi. */
export function mppNotes(card, MP, horizons) {
  const dirOf = st => st === 'rialzista' ? 1 : st === 'ribassista' ? -1 : 0;
  const dir = dirOf(card.horizons?.[horizons[0]]?.status) || dirOf(card.horizons?.[horizons[1]]?.status);
  const pb = MP[card.base], pq = MP[card.quote], out = { base: pb || null, quote: pq || null, pair_score: null };
  if (pb?.score != null || pq?.score != null) out.pair_score = round((pb?.score ?? 0) - (pq?.score ?? 0), 2);
  const describe = p => p ? `${p.ccy}: banche ${p.score > 0.25 ? 'più hawkish' : p.score < -0.25 ? 'più dovish' : 'in linea'} rispetto al pricing (${sg(p.score, 2)} su ${p.n} letture: ${p.readings.map(r => `${r.bank} ${J_IT[r.giudizio] || 'n.d.'}`).join(', ')})` : null;
  const txt = [describe(pb), describe(pq)].filter(Boolean).join('; ');
  if (txt) {
    if (dir && out.pair_score != null && Math.abs(out.pair_score) >= 0.5) (out.pair_score * dir > 0 ? card.supports : card.doubts).push(`Premio di posizionamento sui tassi: ${txt}. ${out.pair_score * dir > 0 ? 'Il mercato non ha ancora prezzato quello che vedono le banche: premio a favore della tesi.' : 'Il mercato prezza già più di quanto vedono le banche: premio contro la tesi.'}`);
    else card.context.push(`Banche contro pricing: ${txt}.`);
  }
  for (const [p, s] of [[pb, 1], [pq, -1]]) {
    if (!p?.asimmetria || !dir) continue;
    const helps = (p.mossa_prossima_bp ?? 0) * s * dir > 0;
    if (p.asimmetria === 'gia_prezzata' && helps) card.doubts.push(`Asimmetria ${p.ccy}: la prossima mossa è prezzata al ${p.prob_mercato_prossima}%. Se arriva paga poco, se manca la valuta delude.`);
    if (p.asimmetria === 'poco_prezzata' && helps) card.supports.push(`Asimmetria ${p.ccy}: la prossima mossa è prezzata solo al ${p.prob_mercato_prossima}%. Se arriva, il repricing è a favore della tesi.`);
  }
  card.mpp = out;
  return out;
}
