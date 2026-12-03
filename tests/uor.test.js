// Moduli Unit-of-Risk: formule verificate sugli esempi numerici del libro (The Global Macro Edge, cap. 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
