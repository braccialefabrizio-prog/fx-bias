import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeAll, macroContext, macroEventReactions, marketDriversAsOf } from '../src/engine.js';
import { runBacktest } from '../src/backtest.js';
import { warnings } from '../src/quadro.js';
import { fetchGold, parseBcrpCsv } from '../src/sources.js';
import { addDays, signalInstant } from '../src/util.js';

const config = JSON.parse(fs.readFileSync(new URL('../config/model.json', import.meta.url)));
const goldConfig = JSON.parse(fs.readFileSync(new URL('../config/sources.json', import.meta.url))).gold;
const ids = ['SP500', 'DCOILWTICO', 'COPPER', 'GOLD', 'VIXCLS'];

test('ogni driver rispetta pubblicazione, prima lettura, revisioni, orario intraday e scadenza', () => {
  const dates = ['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-16'];
  const instants = dates.map(d => signalInstant(d, config));
  const obs = [
    { d: dates[0], v: 10, avail: '2026-12-03T19:00:00.000Z', fetched: '2026-12-03T20:00:00.000Z',
      rev: [{ at: '2026-12-07T18:00:00.000Z', v: 11 }] },
    { d: dates[1], v: 20, avail: '2026-12-04T22:00:00.000Z', fetched: '2026-12-07T22:01:00.000Z' }
  ];
  const series = Object.fromEntries(ids.map(id => ['ctx.' + id, { obs }]));
  for (const values of Object.values(marketDriversAsOf({ series }, dates, instants, config))) {
    assert.deepEqual(values, [10, 10, 11, 20, null]);
  }
  const early = [...instants];
  early[2] = '2026-12-07T15:30:00.000Z';
  for (const values of Object.values(marketDriversAsOf({ series }, dates, early, config))) assert.equal(values[2], 10);
  const manual = { meta: { id: 'ctx.COPPER', imported: true }, obs: [{ ...obs[0], fetched: instants[2] }] };
  assert.deepEqual(marketDriversAsOf({series: {'ctx.COPPER': manual}}, dates, instants, config).metals.slice(0, 3), [null, null, 11]);
});

test('un archivio di driver interamente successivo al segnale lascia identici dislocazione, regime principale e griglia', () => {
  const cfg = { ...config, currencies: ['EUR', 'AUD', 'CAD'], pairOrder: ['EUR', 'AUD', 'CAD'] };
  const S = { series: {}, cot: [], macro: [], events: [], retail: [], amt: [] };
  const dates = [];
  for (let d = '2019-01-02'; dates.length < 310; d = addDays(d, 1)) {
    if (![0, 6].includes(new Date(d).getUTCDay())) dates.push(d);
  }
  const observations = f => dates.map((d, i) => ({ d, v: f(i), avail: d + 'T12:00:00.000Z' }));
  const rate = i => 3 + Math.sin(i / 11) + (i % 7) * 0.1;
  for (const c of cfg.currencies) S.series['y2.' + c] = { obs: observations(c === 'AUD' ? rate : () => 1) };
  S.series['fx.USD'] = { obs: observations(() => 1.1) };
  S.series['fx.AUD'] = { obs: observations(i => Math.exp(-rate(i) * 0.06 + (i % 65 > 56 ? 0.12 : 0))) };
  S.series['fx.CAD'] = { obs: observations(() => 1.25) };
  const future = { ...S, series: { ...S.series } };
  for (const id of ids) future.series['ctx.' + id] = { obs: dates.map((d, i) => ({ d, v: 100 + (i % 21), avail: '2035-01-01T00:00:00.000Z' })) };
  const options = { now: signalInstant(dates.at(-1), cfg) };
  const read = state => computeAll(state, cfg, options).cards.map(c => [c.pair, c.regime?.main, c.uor.signals]);
  assert.deepEqual(read(future), read(S));
  const grid = state => runBacktest(state, cfg).grid.filter(c => c.method === 'disloc');
  const base = grid(S);
  assert.ok(base.some(c => c.n > 0));
  assert.deepEqual(grid(future), base);
});

const fixings = [];
for (let d = '2026-08-03'; d <= '2026-12-07'; d = addDays(d, 1)) {
  if (![0, 6].includes(new Date(d).getUTCDay())) fixings.push(d);
}
const last = fixings.length - 1;
const releaseTime = '2026-12-04T13:30:00.000Z';
const afterMondayFix = '2026-12-07T15:01:00.000Z';
function basket(move) {
  const price = fixings.map((d, i) => 1 + 0.001 * Math.sin(i));
  price[last] = price[last - 1] * Math.exp(move);
  return ['USD', 'CAD'].map(q => ({ b: 'EUR', q, price }));
}
function decemberReleases() {
  const rows = [
    ['USD', 'Non-Farm Employment Change', -6, 92],
    ['USD', 'Unemployment Rate', 4.0, 4.1],
    ['CAD', 'Employment Change', 23.9, 20.3],
    ['CAD', 'Unemployment Rate', 6.4, 6.7]
  ].map(([ccy, indicator, actual, consensus], i) => ({
    ccy, indicator, actual, consensus, time_utc: i % 2 ? releaseTime.replace('.000Z', 'Z') : releaseTime
  }));
  return ['USD', 'CAD'].flatMap(c => macroContext(rows, c, '2026-12-01T00:00:00Z', afterMondayFix, config));
}
test('4 dicembre: USD misto tace in entrambi i versi, CAD concorde produce al massimo un avviso', () => {
  const releases = decemberReleases();
  for (const move of [-0.015, 0.015]) {
    const alerts = macroEventReactions(releases, basket(move), fixings, last, config, afterMondayFix);
    assert.equal(alerts.filter(a => a.ccy === 'USD').length, 0);
    assert.equal(alerts.length, move > 0 ? 1 : 0);
    if (alerts.length) {
      assert.equal(alerts[0].ccy, 'CAD');
      assert.equal(alerts[0].indicators.length, 2);
      assert.equal(alerts[0].reaction_from, '2026-12-04');
      assert.equal(alerts[0].reaction_to, '2026-12-07');
      const card = { base: 'EUR', quote: 'CAD', macro_react: alerts };
      assert.match(warnings(card, 5, 1, config)[0].t, /a favore della tesi/);
      assert.match(warnings(card, 5, -1, config)[0].t, /contro la tesi/);
    }
  }
  assert.deepEqual(macroEventReactions(releases, basket(0.015), fixings, last, config, '2026-12-07T14:59:00Z'), []);
  assert.deepEqual(macroEventReactions(releases, basket(0.015), fixings, last - 1, config, afterMondayFix), []);
});
test('macro: un tono opposto anche piccolo blocca il gruppo, due orari distinti restano distinti', () => {
  const rows = decemberReleases().filter(r => r.ccy === 'USD');
  rows[0].surprise_z = -0.2;
  rows[1].surprise_z = -2;
  const read = () => macroEventReactions(rows, basket(0.015), fixings, last, config, afterMondayFix);
  assert.deepEqual(read(), []);
  rows[0].time_utc = '2026-12-04T13:31:00Z';
  assert.equal(read().length, 1);
  rows[1].surprise_z = -0.99;
  assert.deepEqual(read(), []);
});
test('BCRP: fallback CSV ufficiale, ritardo dello storico, primo avvistamento e rifiuto del download incompleto', async () => {
  const csv = 'D&iacute;a/Mes/A&ntilde;o,"Oro (Londres, US$ por onzas troy)"<br>"01.Ene.16","n.d."<br>"04.Ene.16","1082.25"<br>"03.Ene.17","1151"';
  const start = { ...goldConfig, history_start: '2016-01-01' };
  const read = async url => url.includes('/csv/') ? csv : '<html>pagina</html>';
  const s = await fetchGold(start, null, '2017-01-18', read);
  assert.equal(s.meta.format, 'CSV BCRP');
  assert.deepEqual(s.obs.map(o => o.d), ['2016-01-04','2017-01-03']);
  assert.equal(s.obs[0].avail, '2016-01-08T04:59:00.000Z');
  const before = new Date().toISOString();
  const update = await fetchGold(start, '2017-01-01', '2017-01-18', read);
  assert.ok(update.obs[0].avail >= before);
  assert.throws(() => parseBcrpCsv('<!DOCTYPE html><html></html>'), /HTML/);
  await assert.rejects(fetchGold(start, null, '2018-01-25', read), /2018/);
});
