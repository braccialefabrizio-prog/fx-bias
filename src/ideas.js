// Registro delle idee: ogni coppia che diventa operativa nel Quadro apre un'idea con regole fisse, valutata in automatico.
// Regole (le stesse della simulazione del conto): ingresso al fixing successivo al segnale, stop a `stopRange` range medi
// a h sedute, uscita a h sedute o allo stop (controllato ai fixing), costi di spread e ricarico swap sottratti.
// Il risultato è in R (1R = distanza dello stop). Un'idea ritirata dalla griglia resta aperta fino alle sue regole di uscita:
// così il registro misura l'idea com'era stata formulata, senza scegliere a posteriori quando chiuderla.
import { riskUnit, tradeCostPct } from './uor.js';

const r2 = v => v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;
const pairOf = p => [p.slice(0, 3), p.slice(3)];

/** Testi della scheda idea, costruiti solo da dati già presenti nella card. */
export function ideaCard(c, h, cfg) {
  const st = c.strategy?.[h], k = st?.best, q = c.quality?.[h] || {}, dir = k?.dir;
  const br = c.briefings?.[h]?.record, mp = c.mpp, tb = c.cot_tff?.[c.base], tq = c.cot_tff?.[c.quote];
  const priced = [];
  for (const side of ['base', 'quote']) {
    const p = mp?.[side]; if (!p || p.prob_mercato_prossima == null) continue;
    priced.push(`${p.readings?.[0]?.cb || c[side]}: prossima mossa prezzata al ${p.prob_mercato_prossima}%${p.prob_banche_prossima != null ? `, banche ${p.prob_banche_prossima}%` : ''}`);
  }
  if (mp?.pair_score != null) priced.push(`saldo pricing contro banche ${mp.pair_score > 0 ? 'a favore di ' + c.base : mp.pair_score < 0 ? 'a favore di ' + c.quote : 'neutro'} (${mp.pair_score})`);
  const pos = tb && tq ? `Hedge fund ${c.base} al ${tb.lev_percentile}° percentile (${tb.lev_chg4w > 0 ? '+' : ''}${tb.lev_chg4w ?? '–'} pt in 4 sett.), ${c.quote} al ${tq.lev_percentile}° (${tq.lev_chg4w > 0 ? '+' : ''}${tq.lev_chg4w ?? '–'} pt)` : null;
  return {
    thesis: br?.reason || `${k?.label}: ${dir > 0 ? 'long' : 'short'} ${c.base}/${c.quote} a ${h} sedute.`,
    priced: priced.length ? priced : null,
    catalyst: br?.catalyst || null,
    positioning: pos,
    surprise: c.surprise ? Object.entries(c.surprise).filter(([, x]) => x).map(([k, x]) => `${k} ${x.value > 0 ? '+' : ''}${x.value} (${x.n} dati)`).join(', ') || null : null,
    stars: q.stars ?? 0, level: q.level || null,
    branches: (q.branches || []).map(b => ({ label: b.label, v: b.v })),
    factors: (q.factors || []).map(f => f.t ? { v: f.v, t: f.t } : f),
    warnings: (q.warnings || []).map(w => ({ k: w.k, t: w.t })),
    availability: c.availability || null,
  };
}

/**
 * Aggiorna il registro con le card del giorno. `official` = edizione confermata del fixing (si scrive solo allora).
 * Restituisce il registro aggiornato; non modifica quello in ingresso.
 */
export function updateIdeas(ledger, cards, cfg, { day, now, model }) {
  const conf = cfg.ideas || {}, stopRange = conf.stopRange ?? 1.5;
  const ideas = (ledger?.ideas || []).map(x => ({ ...x }));
  const byPair = new Map(cards.map(c => [c.pair, c]));
  const open = x => x.status === 'in attesa' || x.status === 'aperta';

  // 1. nuove idee e inversioni
  for (const c of cards) for (const h of cfg.horizons) {
    const st = c.strategy?.[h], k = st?.operativo ? st.best : null; if (!k) continue;
    const cur = ideas.find(x => x.pair === c.pair && x.h === h && open(x) && !x.reversed_day);
    if (cur && cur.dir === k.dir) { if (cur.withdrawn_day) delete cur.withdrawn_day; continue; }
    if (cur) cur.reversed_day = day; // l'inversione chiude la vecchia idea al prossimo controllo dei prezzi
    if (ideas.some(x => x.id === `${day}-${c.pair}-${h}`)) continue;
    // dopo uno stop, niente nuova idea nello stesso verso per h sedute: evita di rientrare a ripetizione contro un movimento che continua
    const ch = c.chart?.dates || [], since = d => ch.filter(x => x > d && x <= day).length;
    if ((conf.cooldownAfterStop ?? true) && ideas.some(x => x.pair === c.pair && x.h === h && x.dir === k.dir && x.exit_why === 'stop' && since(x.exit_day) < h)) continue;
    ideas.push({ id: `${day}-${c.pair}-${h}`, pair: c.pair, h, dir: k.dir, strategy: k.strategy, label: k.label, score: k.score, model, carry: c.carry || null,
      signal_day: day, opened_at: now, status: 'in attesa', card: ideaCard(c, h, cfg) });
  }
  // 2. ritiri (solo annotati: l'idea segue le sue regole di uscita)
  for (const x of ideas) if (open(x) && !x.withdrawn_day && !byPair.get(x.pair)?.strategy?.[x.h]?.operativo) x.withdrawn_day = day;

  // 3. prezzi: ingresso, stop, uscita
  for (const x of ideas) {
    if (!open(x)) continue;
    const c = byPair.get(x.pair), ch = c?.chart; if (!ch?.dates?.length) continue;
    const [b, q] = pairOf(x.pair);
    if (x.status === 'in attesa') {
      const i = ch.dates.findIndex(d => d > x.signal_day && d <= day); if (i < 0) continue;
      const ru = riskUnit(ch.price, i - 1, x.h, cfg.uor?.riskLookback ?? 252); if (!ru || !ch.price[i]) continue;
      const entry = ch.price[i], stopPct = stopRange * ru, cost = tradeCostPct(b, q, entry, x.dir, x.h, x.carry?.base, x.carry?.quote, cfg);
      Object.assign(x, { status: 'aperta', entry_day: ch.dates[i], entry, stop_pct: +stopPct.toFixed(7), cost_r: r2(cost / stopPct),
        stop: +(entry * Math.exp(-x.dir * stopPct / 100)).toPrecision(6), target_2r: +(entry * Math.exp(x.dir * 2 * stopPct / 100)).toPrecision(6) });
    }
    if (x.status !== 'aperta') continue;
    const i0 = ch.dates.indexOf(x.entry_day); if (i0 < 0) continue;
    let mae = 0, mfe = 0, n = 0, exit = null;
    for (let i = i0 + 1; i < ch.dates.length && ch.dates[i] <= day; i++) {
      const p = ch.price[i]; if (!p) continue; n++;
      const R = Math.log(p / x.entry) * 100 * x.dir / x.stop_pct; mae = Math.min(mae, R); mfe = Math.max(mfe, R);
      if (R <= -1) { exit = { i, why: 'stop' }; break; }
      if (x.reversed_day && ch.dates[i] > x.reversed_day) { exit = { i, why: 'invertita' }; break; }
      if (n >= x.h) { exit = { i, why: 'scadenza' }; break; }
    }
    Object.assign(x, { sessions: n, mae_r: r2(mae), mfe_r: r2(mfe) });
    const last = ch.dates.findLastIndex(d => d <= day);
    x.last_day = ch.dates[last]; x.last_r = ch.price[last] ? r2(Math.log(ch.price[last] / x.entry) * 100 * x.dir / x.stop_pct) : null;
    if (exit) {
      const actualCost = tradeCostPct(b, q, x.entry, x.dir, n, x.carry?.base, x.carry?.quote, cfg) / x.stop_pct;
      x.cost_r = r2(actualCost);
      const gross = Math.log(ch.price[exit.i] / x.entry) * 100 * x.dir / x.stop_pct;
      Object.assign(x, { status: 'chiusa', exit_day: ch.dates[exit.i], exit: ch.price[exit.i], exit_why: exit.why, r: r2(gross - actualCost), closed_at: now });
    }
  }
  return { updated_at: now, rules: { stopRange, entry: 'fixing successivo al segnale', exit: 'h sedute o stop ai fixing', costs: 'spread, ricarico e carry 2 anni se disponibile, su sedute effettive' }, ideas };
}

/**
 * Aggiornamento della tesi di un'idea aperta: cosa è successo dopo il segnale (dati macro sulle due valute, cambi di tono
 * delle banche centrali, stelle, prezzo), prossima verifica in calendario e sedute rimaste. Solo dati noti all'istante del segnale.
 */
export function thesisUpdate(x, c, cfg, instant) {
  if (!c) return null;
  const P = x.pair.slice(0, 3) + '/' + x.pair.slice(3), from = x.opened_at || `${x.signal_day}T21:00:00.000Z`, t = Date.parse(instant);
  const side = ccy => ccy === c.base ? x.dir : -x.dir, notes = []; let score = 0;
  for (const [ccy, s] of Object.entries(c.surprise || {})) for (const it of s?.items || []) {
    const ts = Date.parse(it.time_utc); if (ts <= Date.parse(from) || ts > t || !it.score) continue;
    const v = Math.sign(it.score) * side(ccy); score += v;
    notes.push(`${ccy} ${it.indicator} ${it.score > 0 ? 'sopra' : 'sotto'} attese (${v > 0 ? 'a favore' : 'contro'})`);
  }
  for (const [ccy, tn] of Object.entries(c.cb_tone || {})) {
    if (!tn?.change) continue;
    const ts = Date.parse(tn.date); if (ts < Date.parse(from.slice(0, 10))) continue;
    const v = Math.sign(tn.change) * side(ccy); score += v;
    notes.push(`${tn.cb} più ${tn.change > 0 ? 'falco' : 'colomba'} (${v > 0 ? 'a favore' : 'contro'})`);
  }
  const s0 = x.card?.stars ?? 0, s1 = c.quality?.[x.h]?.stars;
  if (s1 != null && s1 !== s0) { score += Math.sign(s1 - s0); notes.push(`stelle ${s0} → ${s1}`); }
  const nearStop = x.last_r != null && x.last_r <= -(cfg.ideas?.warnR ?? 0.6);
  const verdict = nearStop ? 'indebolita' : score > 0 ? 'rafforzata' : score < 0 ? 'indebolita' : 'invariata';
  const next = [...(c.scenarios || []), ...(c.events || [])].filter(e => e?.time_utc && Date.parse(e.time_utc) > t && (e.top || /high/i.test(e.impact || '')))
    .sort((a, b) => a.time_utc.localeCompare(b.time_utc))[0];
  const left = x.status === 'aperta' ? Math.max(0, x.h - (x.sessions || 0)) : x.h;
  const nextTxt = next ? `prossima verifica: ${next.ccy} ${next.title} (${next.time_utc.slice(0, 10)})` : 'nessun evento chiave in calendario';
  const text = [`${P} · tesi ${verdict}`, notes.length ? notes.join('; ') : 'nessuna nuova uscita rilevante dopo il segnale',
    nearStop ? `prezzo vicino all'invalidazione (${x.last_r}R)` : null, nextTxt,
    x.status === 'aperta' ? `restano ${left} delle ${x.h} sedute` : 'ingresso al prossimo fixing'].filter(Boolean).join(' · ');
  return { verdict, score, notes, next: next ? { ccy: next.ccy, title: next.title, time_utc: next.time_utc } : null, sessions_left: left, text };
}

/** Pagella delle idee chiuse: complessiva e per strategia, stelle, orizzonte, ramo e avviso. */
export function scorecard(ideas) {
  const closed = ideas.filter(x => x.status === 'chiusa' && x.r != null);
  const agg = xs => xs.length ? { n: xs.length, hit: Math.round(xs.filter(x => x.r > 0).length / xs.length * 100), avg_r: r2(xs.reduce((a, x) => a + x.r, 0) / xs.length), total_r: r2(xs.reduce((a, x) => a + x.r, 0)), stops: xs.filter(x => x.exit_why === 'stop').length } : null;
  const group = (key) => { const m = new Map(); for (const x of closed) for (const k of [].concat(key(x)).filter(v => v != null)) (m.get(k) || m.set(k, []).get(k)).push(x); return [...m].map(([k, xs]) => ({ k, ...agg(xs) })).sort((a, b) => b.n - a.n); };
  const starsK = s => s >= 3 ? '3-4 stelle' : s >= 1 ? '1-2 stelle' : '0 stelle';
  return {
    all: agg(closed),
    by_strategy: group(x => x.label),
    by_stars: group(x => starsK(x.card?.stars ?? 0)),
    by_h: group(x => `${x.h} sedute`),
    by_branch: group(x => (x.card?.branches || []).filter(b => b.v).map(b => `${b.label}: ${b.v > 0 ? 'a favore' : 'contro'}`)),
    by_warning: group(x => (x.card?.warnings || []).map(w => w.k)),
  };
}

/** Testo pronto da incollare (Telegram), una idea. */
export function ideaText(x) {
  const c = x.card || {}, side = x.dir > 0 ? 'LONG' : 'SHORT', pair = x.pair.slice(0, 3) + '/' + x.pair.slice(3);
  const lines = [`${side} ${pair} · ${x.h} sedute · ${'★'.repeat(c.stars || 0)}${'☆'.repeat(4 - (c.stars || 0))}`, `Tesi: ${c.thesis}`];
  if (x.update?.text) lines.push(`Aggiornamento: ${x.update.text}`);
  if (c.priced?.length) lines.push(`Prezzato: ${c.priced.join('; ')}`);
  if (c.catalyst) lines.push(`Catalizzatore: ${c.catalyst.ccy} ${c.catalyst.title} (${c.catalyst.time_utc.slice(0, 10)})`);
  if (c.positioning) lines.push(`Posizionamento: ${c.positioning}`);
  if (c.surprise) lines.push(`Sorprese macro: ${c.surprise}`);
  if (x.entry) lines.push(`Ingresso ${x.entry} (${x.entry_day}) · invalidazione ${x.stop} · riferimento 2R ${x.target_2r}`);
  for (const w of c.warnings || []) lines.push(`Rischio: ${w.t}`);
  return lines.join('\n');
}
