// View delle banche: validazione, consenso per orizzonte, bias di coppia, idee e conferme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateBankViews, bankConsensus, pairBankBias, pairIdeas, revisions, confirmations } from '../src/bankviews.js';

const sample = JSON.parse(fs.readFileSync(new URL('./fixtures/bank_views_sample.json', import.meta.url)));
const { records, errors } = validateBankViews(sample);
const AS_OF = '2026-11-27';

test('Validazione: record malformati scartati, nessun doppione', () => {
  assert.equal(records.length, 6); assert.equal(errors.length, 1);
  assert.equal(validateBankViews({ reports: [...sample.reports, sample.reports[0]] }).records.length, 6);
  assert.equal(validateBankViews({ reports: [{ bank: 'X', date: '2026-11-20', views: { USD: { tattico: 5 } } }] }).records.length, 0);
});
test('Consenso: ultima view per banca, scadenza per orizzonte', () => {
  const c = bankConsensus(records, AS_OF);
  assert.equal(c.USD.tattico.n, 5); // MUFG 20/11, CA, Danske, ING, Spectra (entro 10 giorni)
  assert.equal(c.USD.tattico.mean, 0.4);
  assert.equal(c.USD.m6_12.n, 2); assert.equal(c.USD.m6_12.mean, 0.5);
  assert.equal(bankConsensus(records, '2026-12-20').USD.tattico.n, 0); // tutte scadute dopo 10 giorni
});
test('Bias di coppia: differenza tra le valute, una sola valuta coperta usa il segno corretto', () => {
  const c = bankConsensus(records, AS_OF);
  const uc = pairBankBias(c, 'USD', 'CHF');
  assert.equal(uc.tattico.score, -0.6); // USD +0,4 − CHF +1
  assert.equal(uc.tattico.label, 'neutrale');
  const au = pairBankBias(c, 'AUD', 'USD');
  assert.equal(au.tattico.label, 'ribassista'); // AUD −1 − USD +0,4
  assert.equal(pairBankBias(c, 'NZD', 'CAD').tattico.label, 'dati_insufficienti');
});
test('Idee: nuova/confermata, coppia inversa, modelli separati dai discrezionali', () => {
  const i = pairIdeas(records, 'USDCHF', AS_OF);
  assert.equal(i.open.length, 2);
  assert.equal(i.open[0].source, 'discrezionale'); assert.equal(i.open[0].pair_dir, -1);
  assert.equal(i.open[1].source, 'modello'); assert.equal(i.open[1].pair_dir, 1);
  assert.equal(pairIdeas(records, 'NZDAUD', AS_OF).open[0].pair_dir, 1); // short AUD/NZD = long NZD/AUD
  assert.equal(pairIdeas(records, 'AUDJPY', AS_OF).closed[0].result, 'profitto');
});
test('Revisioni e conferme da tassi e COT', () => {
  const c = bankConsensus(records, AS_OF);
  assert.ok(revisions(c, ['USD']).some(r => r.bank === 'MUFG' && r.h === 'm1_3') === false); // nessuna view m1_3 precedente
  const bias = pairBankBias(c, 'AUD', 'USD');
  const card = { base: 'AUD', quote: 'USD', horizons: { 5: { status: 'ribassista', z: -0.8 }, 20: { status: 'rialzista', z: 0.7 } }, cot: { AUD: { ccy: 'AUD', report_date: '2026-11-17', net_pct_oi: -48.6, prev_net_pct_oi: -43, percentile: 0 }, USD: { ccy: 'USD', report_date: '2026-11-17', net_pct_oi: 23.9, prev_net_pct_oi: 26.9, percentile: 77 } } };
  const r = confirmations(bias, card);
  assert.ok(r.conf.some(x => /tassi a 5 sedute ribassista/.test(x)));
  assert.ok(r.conf.some(x => /COT/.test(x)));
});
