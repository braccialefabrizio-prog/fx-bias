// Moduli Unit-of-Risk: formule verificate sugli esempi numerici del libro (The Global Macro Edge, cap. 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nettoNumber, scoreFromNetto, excursions, cotState, roney } from '../src/uor.js';

// prezzi costruiti in modo che le variazioni log in % coincidano con i "pip" dell'esempio
const path = pts => pts.map(p => Math.exp(p / 100));

test('Netto Number: esempi EUR/USD del libro (budget 80, +60, MAE 0 e 30)', () => {
  assert.ok(Math.abs(nettoNumber(path([0, 20, 60]), 0, 2, 80) - 1.5) < 1e-9);
  assert.ok(Math.abs(nettoNumber(path([0, -30, 60]), 0, 2, 80) - 60 / 55) < 1e-9);
});

test('Netto Number: segno e direzione', () => {
  const p = path([0, 10, -40]);
  assert.ok(nettoNumber(p, 0, 2, 50) < 0, 'misura del mercato negativa se il cambio scende');
  assert.ok(nettoNumber(p, 0, 2, 50, -1) > 0, 'positiva per uno short');
  assert.ok(nettoNumber(p, 0, 2, 50, 1) < 0, 'negativa per un long');
  const e = excursions(p, 0, 2); assert.ok(Math.abs(e.mae - 40) < 1e-9 && Math.abs(e.mfe - 10) < 1e-9);
});

test('Score 1-100: scala del libro', () => {
  assert.equal(scoreFromNetto(-1), 0);
  assert.equal(scoreFromNetto(0), 25);
  assert.equal(scoreFromNetto(0.5), 50);
  assert.equal(scoreFromNetto(1.5), 75);
  assert.equal(scoreFromNetto(5), 100);
  assert.equal(scoreFromNetto(null), null);
});

test('Roney Ratio: variazione in multipli del range medio', () => {
  const p = []; for (let i = 0; i < 300; i++) p.push(Math.exp((i % 2 ? 1 : -1) * 0.005)); // oscilla di ±1% ogni seduta
  p.push(p.at(-1) * Math.exp(0.02)); // +2% nell'ultima seduta
  assert.ok(Math.abs(roney(p, p.length - 1, 1, 252) - 2) < 0.05);
});

test('COT: estremo che gira, estremo che si estende, neutrale che si muove', () => {
  const rows = (vals) => vals.map((v, i) => ({ report_date: `2020-${String(i).padStart(4, '0')}`, available_at: `2020-${String(i).padStart(4, '0')}`, net: v, oi: 100 }));
  const cfg = { cot: { percentileWeeks: 156 }, uor: { cotExtreme: 1.5, cotNeutral: 0.5, cotNewFlow: 5 } };
  const base = Array.from({ length: 100 }, (_, i) => Math.sin(i / 5) * 5);
  assert.equal(cotState(rows([...base, 20, 25, 30]), 'z', cfg).state, 'affollato_che_estende');
  assert.equal(cotState(rows([...base, 30, 25, 20]), 'z', cfg).state, 'affollato_che_gira');
  assert.equal(cotState(rows([...base, -6, -4, -2, 0, 1]), 'z', cfg).state, 'neutrale_che_si_muove');
});

import { parseCbText, sanitizeCbPricing, ratesPremium } from '../src/mpp.js';
test('MPP tassi: lettura dei confronti banca-mercato nel testo', () => {
  const a = parseCbText('Rialzo a dicembre (prob. 55% vs ~75% di mercato), poi nessun altro rialzo');
  assert.equal(a.prob_banca_prossima, 55); assert.equal(a.prob_mercato_prossima, 75); assert.equal(a.giudizio, 'dovish_vs_mercato');
  const b = parseCbText('Al massimo 75bp di rialzi in un anno contro i 110bp prezzati');
  assert.equal(b.banca_bp_12m, 75); assert.equal(b.mercato_bp_12m, 110); assert.equal(b.giudizio, 'dovish_vs_mercato');
  assert.equal(parseCbText('Tagli sovraprezzati dal mercato').giudizio, 'hawkish_vs_mercato');
  assert.equal(parseCbText('Tassi fermi a 0.00%'), null);
});
test('MPP tassi: campo strutturato e premio per valuta', () => {
  assert.deepEqual(Object.keys(sanitizeCbPricing({ Fed: { giudizio: 'xxx', banca_bp_12m: 'a' }, Foo: { banca_bp_12m: 1 } })), []);
  const recs = [{ bank: 'A', date: '2026-11-20', cb_pricing: { BoE: { banca_bp_12m: 25, mercato_bp_12m: 75, prob_mercato_prossima: 85, mossa_prossima_bp: 25 } } },
    { bank: 'B', date: '2026-11-25', central_banks: { BoE: 'BoE farà meno del prezzato, rialzo a febbraio' } }];
  const P = ratesPremium(recs, '2026-12-01');
  assert.equal(P.GBP.n, 2); assert.equal(P.GBP.score, -1.5); assert.equal(P.GBP.asimmetria, 'gia_prezzata');
});

// ---- Donnelly ----
import { ratesShock, dislocation, cotFollowDir, tradeCostPct } from '../src/uor.js';
import { conviction, warnings } from '../src/quadro.js';
const cfgD = JSON.parse(fs.readFileSync(new URL('../config/model.json', import.meta.url)));

test('shock dei tassi: salto del differenziale e cambio nello stesso verso', () => {
  const n = 400, price = [], D = [];
  for (let i = 0; i < n; i++) { price.push(1 + 0.001 * Math.sin(i)); D.push(100 + Math.sin(i * 0.7)); }
  D[n - 1] = D[n - 2] + 20; price[n - 1] = price[n - 2] * 1.02;
  assert.equal(ratesShock(price, D, n - 1, cfgD), 1);
  price[n - 1] = price[n - 2] * 0.98; assert.equal(ratesShock(price, D, n - 1, cfgD), 0);
});

test('dislocazione: prezzo che si stacca dal driver tassi dà segnale di rientro', () => {
  const n = 300, price = [], D = [];
  for (let i = 0; i < n; i++) { const d = 50 * Math.sin(i / 15) + (i % 7) * 0.3; D.push(d); price.push(Math.exp(d / 1000 + (i % 3) * 0.0002)); }
  for (let i = n - 10; i < n; i++) price[i] *= 1 + 0.008 * (i - n + 11);
  const r = dislocation(price, [{ name: 'tassi', s: D }], n - 1, cfgD);
  assert.ok(r && r.z > 0); assert.equal(r.dir, -1);
});

test('COT da seguire: flusso nuovo su una sola valuta', () => {
  const row = (d, v) => ({ available_at: d, net: v, oi: 100 });
  const b = ['01', '08', '15', '22', '29'].map((d, k) => row(`2026-01-${d}`, k * 2)).concat([row('2026-02-01', 10)]), q = b.map(r => ({ ...r, net: 0 }));
  assert.equal(cotFollowDir(b, q, '2026-02-02T00:00:00Z', cfgD), 1);
});

test('costi: spread + swap, carry a favore li riduce', () => {
  const c0 = tradeCostPct('EUR', 'USD', 1.1, 1, 5, 2, 4, cfgD), c1 = tradeCostPct('EUR', 'USD', 1.1, -1, 5, 2, 4, cfgD);
  assert.ok(c0 > 0 && c1 < c0);
});

test('stelle: massimo 4, avviso compra la voce vendi il fatto', () => {
  const card = { base: 'EUR', quote: 'USD', horizons: { 5: { status: 'rialzista' }, 20: { status: 'rialzista' } },
    strategy: { 5: { operativo: true, best: { strategy: 'proxy2y', dir: 1, score: 60, label: 'Tassi' } } },
    bank_bias: { tattico: { label: 'rialzista' } }, mpp: { pair_score: 1, base: { prob_mercato_prossima: 90, readings: [{ cb: 'ECB' }] } },
    uor: { flows: { 5: { roney: 2, netto: 1 }, 20: { roney: 2 } }, state: { state: 'trend', r20: 1 } },
    cot: { EUR: { percentile: 50, net_pct_oi: 5, prev_net_pct_oi: 1 }, USD: { percentile: 50, net_pct_oi: 0, prev_net_pct_oi: 0 } } };
  const q = conviction(card, 5, cfgD);
  assert.equal(q.stars, 4); assert.equal(q.level, 'alta');
  assert.ok(q.warnings.some(w => w.k === 'voce_fatto'));
});

// ---- oro BCRP e reazione ai dati ----
import { parseBcrp } from '../src/sources.js';
import { macroReaction } from '../src/engine.js';
test('BCRP: mesi spagnoli, n.d. scartati, corpo testuale', () => {
  const body = JSON.stringify({ config: {}, periods: [{ name: '01.Dic.26', values: ['3650.1'] }, { name: '02.Dic.26', values: ['3658.29'] }, { name: '03.Dic.26', values: ['n.d.'] }, { name: '15.Ago.16', values: ['1340.5'] }] });
  assert.deepEqual(parseBcrp(body), [{ d: '2026-12-01', v: 3650.1 }, { d: '2026-12-02', v: 3658.29 }, { d: '2016-08-15', v: 1340.5 }]);
});
test('reazione al dato: buona notizia, prezzo cattivo', () => {
  const dates = [], p = [];
  for (let i = 0; i < 300; i++) { const d = new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10); dates.push(d); p.push(1 + 0.002 * Math.sin(i)); }
  p[299] = p[298] * 0.99; // USD (quote) sale ⇒ EUR scende; il dato è EUR
  const m = { ccy: 'EUR', tone: 'hawkish', surprise_z: 1.5, time_utc: dates[298] + 'T15:00:00Z' };
  const r = macroReaction(m, [{ b: 'EUR', q: 'USD', price: p }], dates, 299, cfgD);
  assert.ok(r.reaction_ru < -0.5); assert.equal(r.price_vs_news, 'buona_notizia_prezzo_cattivo');
});

test('dislocazione: di default solo il differenziale tassi', async () => {
  const { pairDrivers } = await import('../src/uor.js');
  const ctx = { oil: [1], risk: [1], gold: [1] };
  assert.deepEqual(pairDrivers('AUD', 'CAD', [1], ctx).map(d => d.name), ['tassi']);
  assert.deepEqual(pairDrivers('AUD', 'CAD', [1], ctx, true).map(d => d.name), ['tassi', 'petrolio', 'S&P 500', 'oro']);
});

// ---- Dukascopy ----
import { prePost, intradayReaction, dailyCloses } from '../src/dukascopy.js';
test('Dukascopy: prezzo prima e 30 minuti dopo l’annuncio', () => {
  const t = Date.parse('2026-12-04T13:30:00Z'), bs = [];
  for (let k = -6; k < 12; k++) bs.push({ t: t + k * 300e3, close: 1 + k * 0.001 });
  const pp = prePost(bs, t, 30);
  assert.equal(pp.pre, 1 - 0.001); assert.equal(pp.post, 1 + 0.005); assert.equal(pp.post_t, '2026-12-04T14:00:00.000Z');
  assert.equal(prePost(bs.slice(0, 7), t, 30), null);
});
test('Dukascopy: reazione con segno per la valuta, coppie invertite', async () => {
  const t = Date.parse('2026-12-04T13:30:00Z');
  const fetcher = async ({ instrument, from }) => Array.from({ length: 18 }, (_, k) => ({ timestamp: from + k * 300e3, close: from + k * 300e3 < t ? 1 : 1.01 }));
  const r = await intradayReaction('USD', '2026-12-04T13:30:00Z', ['USD', 'EUR', 'JPY'], { fetcher });
  const eur = r.pairs.find(p => p.pair === 'EURUSD'), jpy = r.pairs.find(p => p.pair === 'USDJPY');
  assert.ok(eur.ret_pct < 0, 'EURUSD sale = USD si indebolisce'); assert.ok(jpy.ret_pct > 0);
  const d = await dailyCloses('coppercmdusd', '2026-01-01', '2026-01-03', async () => [{ timestamp: Date.parse('2026-01-02T00:00:00Z'), close: 5.1 }]);
  assert.deepEqual(d, [{ d: '2026-01-02', v: 5.1 }]);
});
test('reazione intraday: cattiva notizia, prezzo buono a 30 minuti', () => {
  const dates = Array.from({ length: 300 }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10));
  const price = dates.map((_, i) => 1 + 0.003 * Math.sin(i));
  const m = { ccy: 'USD', tone: 'dovish', surprise_z: -2, time_utc: dates[299] + 'T13:30:00.000Z' };
  const intra = { ccy: 'USD', after_min: 30, pairs: [{ pair: 'EURUSD', ret_pct: 0.15, pre_t: 'a', post_t: 'b' }] };
  const r = macroReaction(m, [{ b: 'EUR', q: 'USD', price }], dates, 299, cfgD, null, { ...intra, pairs: [{ ...intra.pairs[0], ret_pct: 0.3 }] });
  assert.equal(r.reaction_window, '30 minuti'); assert.ok(r.reaction_ru > 0.25); assert.equal(r.price_vs_news, 'cattiva_notizia_prezzo_buono');
});

// ---- registro idee ----
import { updateIdeas, scorecard, ideaText } from '../src/ideas.js';
test('registro idee: ingresso al fixing successivo, stop, scadenza, pausa dopo lo stop', () => {
  const dates = Array.from({ length: 300 }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10));
  const price = dates.map((_, i) => 1 + 0.002 * Math.sin(i * 1.7));
  const op = { 5: { operativo: true, best: { strategy: 'disloc', dir: 1, label: 'Dislocazione', score: 45 } }, 20: { operativo: false } };
  const card = (n, p) => ({ pair: 'EURUSD', base: 'EUR', quote: 'USD', strategy: op, quality: { 5: { stars: 2, branches: [{ label: 'Edge storico', v: 1 }], warnings: [] } }, chart: { dates: dates.slice(0, n), price: p.slice(0, n) } });
  let L = updateIdeas({ ideas: [] }, [card(250, price)], cfgD, { day: dates[249], now: 'n0', model: 'm' });
  assert.equal(L.ideas.length, 1); assert.equal(L.ideas[0].status, 'in attesa');
  L = updateIdeas(L, [card(251, price)], cfgD, { day: dates[250], now: 'n1', model: 'm' });
  assert.equal(L.ideas[0].status, 'aperta'); assert.equal(L.ideas[0].entry, price[250]);
  const crash = price.map((v, i) => i >= 252 ? v * 0.97 : v);
  L = updateIdeas(L, [card(253, crash)], cfgD, { day: dates[252], now: 'n2', model: 'm' });
  const x = L.ideas.find(i => i.status === 'chiusa'); assert.equal(x.exit_why, 'stop'); assert.ok(x.r < -1);
  assert.equal(L.ideas.filter(i => i.status !== 'chiusa').length, 0, 'nessuna nuova idea subito dopo lo stop');
  const S = scorecard(L.ideas); assert.equal(S.all.n, 1); assert.equal(S.all.stops, 1);
  assert.match(ideaText(x), /LONG EUR\/USD/);
});
test('aggiornamento della tesi: invariata, dati contro, sedute rimaste', async () => {
  const { thesisUpdate } = await import('../src/ideas.js');
  const x = { pair: 'AUDCAD', h: 5, dir: 1, status: 'aperta', sessions: 2, last_r: 0.1, opened_at: '2026-12-04T21:45:00Z', signal_day: '2026-12-04', card: { stars: 2 } };
  const c = { base: 'AUD', quote: 'CAD', quality: { 5: { stars: 2 } }, scenarios: [{ ccy: 'AUD', title: 'Cash Rate', time_utc: '2026-12-08T03:30:00Z', top: true }], surprise: { AUD: null, CAD: { items: [] } } };
  let u = thesisUpdate(x, c, cfgD, '2026-12-07T21:00:00Z');
  assert.equal(u.verdict, 'invariata'); assert.match(u.text, /nessuna nuova uscita.*Cash Rate.*restano 3 delle 5 sedute/);
  c.surprise.CAD.items = [{ indicator: 'Employment Change', time_utc: '2026-12-05T13:30:00Z', score: 1.5 }];
  u = thesisUpdate(x, c, cfgD, '2026-12-07T21:00:00Z');
  assert.equal(u.verdict, 'indebolita'); assert.match(u.text, /CAD Employment Change sopra attese \(contro\)/);
});
