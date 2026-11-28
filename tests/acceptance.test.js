// I 5 test di accettazione richiesti, più controlli sul punto-nel-tempo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rateSignal, cotAsOf, computeAll } from '../src/engine.js';
import { availableAt, signalInstant, addDays } from '../src/util.js';

const cfg = JSON.parse(fs.readFileSync(new URL('../config/model.json', import.meta.url)));

// generatore deterministico di serie con rumore (serve storico per la deviazione standard)
function noise(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 0.04; }; }
function days(n, end = '2026-11-27') { const out = []; let d = end; while (out.length < n) { const w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w > 0 && w < 6) out.unshift(d); d = addDays(d, -1); } return out; }
function makeS(dates, rates, { cot = [], retail = [] } = {}) {
  const S = { series: {}, cot, events: [], macro: [], retail, amt: [] };
  const pub = { time: '22:00', tz: 'UTC', dayOffset: -1 }; // disponibile la sera prima del segnale: semplifica i test
  for (const [c, arr] of Object.entries(rates)) S.series['y2.' + c] = { meta: { proxy: true }, obs: dates.map((d, i) => ({ d, v: arr[i], avail: availableAt(d, { time: '20:00', tz: 'Europe/Rome', dayOffset: 0 }) })) };
  for (const c of ['USD', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD']) S.series['fx.' + c] = { obs: dates.map(d => ({ d, v: 1.1, avail: availableAt(d, { time: '16:00', tz: 'Europe/Berlin', dayOffset: 0 }) })) };
  return S;
}
const NOW = '2026-11-28T10:00:00.000Z';

test('1. AUD +15 pb, NZD +5 pb, USD +25 pb a pari scadenza: AUD/NZD +10 pb, AUD/USD −10 pb', () => {
  const n = 300, nA = noise(1), nN = noise(2), nU = noise(3);
  const AUD = [], NZD = [], USD = [];
  for (let i = 0; i < n; i++) { AUD.push(3.5 + nA()); NZD.push(2.5 + nN()); USD.push(3.8 + nU()); }
  const t = n - 1; AUD[t] = AUD[t - 5] + 0.15; NZD[t] = NZD[t - 5] + 0.05; USD[t] = USD[t - 5] + 0.25;
  const an = rateSignal(AUD, NZD, 5, cfg), au = rateSignal(AUD, USD, 5, cfg);
  assert.equal(Math.round(an.dl[t] * 1e6) / 1e6, 10);
  assert.equal(Math.round(au.dl[t] * 1e6) / 1e6, -10);
  assert.ok(an.D[t] != null && an.sd[t] > 0, 'deve mostrare livello e variazione');
});

test('2. COT del martedì pubblicato il venerdì: un bias di giovedì usa il report già disponibile', () => {
  const pub = { time: '15:30', tz: 'America/New_York', dayOffset: 3 };
  const mk = (d, net) => ({ ccy: 'EUR', report_date: d, available_at: availableAt(d, pub), long: 200000 + net, short: 200000, net, oi: 800000, d_long: null, d_short: null });
  const cot = [mk('2026-11-03', 1000), mk('2026-11-10', 2000), mk('2026-11-17', 3000)];
  assert.equal(cot[2].available_at, '2026-11-20T20:30:00.000Z', 'il report del 17/11 esce venerdì 20/11 alle 15:30 New York');
  const thu = signalInstant('2026-11-19', cfg), fri = signalInstant('2026-11-20', cfg);
  assert.equal(cotAsOf(cot, 'EUR', thu, cfg).report_date, '2026-11-10');
  assert.equal(cotAsOf(cot, 'EUR', fri, cfg).report_date, '2026-11-17');
});

test('3. Tasso mancante per una valuta e nessuna proxy coerente: "Dati insufficienti"', () => {
  const d = days(320); const r = c => { const g = noise(c.charCodeAt(0) + 100); return d.map(() => 2 + g()); };
  const rates = Object.fromEntries(['USD', 'EUR', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'].map(c => [c, r(c)])); // GBP assente
  const R = computeAll(makeS(d, rates), cfg, { now: NOW });
  const gbpusd = R.cards.find(c => c.pair === 'GBPUSD');
  for (const h of cfg.horizons) { assert.equal(gbpusd.horizons[h].status, 'dati_insufficienti'); assert.match(gbpusd.horizons[h].reason, /manca il tasso di GBP/); }
  assert.notEqual(R.cards.find(c => c.pair === 'EURUSD').horizons[5].status, 'dati_insufficienti');
  // OIS solo per una valuta e proxy disattivata: nessun metodo misto
  const S = makeS(d, rates); S.series['ois.EUR'] = { obs: S.series['y2.EUR'].obs };
  const R2 = computeAll(S, { ...cfg, rateMethods: { ...cfg.rateMethods, allowProxy: false } }, { now: NOW });
  assert.equal(R2.cards.find(c => c.pair === 'EURUSD').horizons[5].status, 'dati_insufficienti');
  assert.match(R2.cards.find(c => c.pair === 'EURUSD').horizons[5].reason, /proxy disattivata/);
});

test('4. Retail mancante: il bias dei tassi resta e la scheda dice quale contesto manca', () => {
  const d = days(320); const rates = Object.fromEntries(cfg.currencies.map(c => { const g = noise(c.charCodeAt(1) + 200); return [c, d.map(() => 2 + g())]; }));
  const R = computeAll(makeS(d, rates), cfg, { now: NOW });
  const c = R.cards.find(c => c.pair === 'EURUSD');
  assert.notEqual(c.horizons[5].status, 'dati_insufficienti');
  assert.equal(c.retail, null);
  assert.ok(c.missing.includes('sentiment retail'));
});

test('5. 5 sedute rialzista e 20 sedute ribassista: entrambe leggibili con la loro motivazione', () => {
  const d = days(320), n = d.length, nE = noise(11), nU = noise(12);
  const EUR = d.map(() => 2 + nE()), USD = d.map(() => 3.5 + nU());
  // da t-20 a t-5 il differenziale EUR-USD crolla di 60 pb, poi negli ultimi 5 risale di 25 pb
  for (let i = n - 20; i < n; i++) EUR[i] = EUR[n - 21] - 0.6 * Math.min(1, (i - (n - 21)) / 15);
  for (let k = 1; k <= 5; k++) EUR[n - 6 + k] = EUR[n - 6] + 0.05 * k;
  for (let i = n - 21; i < n; i++) USD[i] = USD[n - 22];
  const rates = Object.fromEntries(cfg.currencies.map(c => { const g = noise(c.charCodeAt(2) + 300); return [c, d.map(() => 1 + g())]; })); rates.EUR = EUR; rates.USD = USD;
  const c = computeAll(makeS(d, rates), cfg, { now: NOW }).cards.find(c => c.pair === 'EURUSD');
  assert.equal(c.horizons[5].status, 'rialzista');
  assert.equal(c.horizons[20].status, 'ribassista');
  assert.equal(c.divergent, true);
  assert.ok(c.why.some(w => w.startsWith('5 sedute') && /rialzista/.test(w)));
  assert.ok(c.why.some(w => w.startsWith('20 sedute') && /ribassista/.test(w)));
  assert.equal(c.invalid.length, 2);
});

test('Punto nel tempo: un rendimento pubblicato dopo l’istante del segnale non viene usato', async () => {
  const { alignAsOf } = await import('../src/engine.js');
  const dates = ['2026-11-25', '2026-11-26'], inst = dates.map(x => signalInstant(x, cfg));
  const s = { obs: [{ d: '2026-11-25', v: 1, avail: '2026-11-25T20:00:00.000Z' }, { d: '2026-11-26', v: 2, avail: '2026-11-27T07:00:00.000Z' }] };
  const a = alignAsOf(s, dates, inst, 4);
  assert.deepEqual(a.v, [1, 1]); // il dato del 26 esce il 27 mattina: il segnale del 26 sera usa ancora quello del 25
  assert.deepEqual(a.d, ['2026-11-25', '2026-11-25']);
});

test('Revisioni: il valore rivisto vale solo da quando è stato visto', async () => {
  const { valueAt } = await import('../src/store.js');
  const o = { d: '2026-11-02', v: 3.1, rev: [{ v: 3.2, at: '2026-11-20T00:00:00Z' }] };
  assert.equal(valueAt(o, '2026-11-10T00:00:00Z'), 3.1);
  assert.equal(valueAt(o, '2026-11-21T00:00:00Z'), 3.2);
});
