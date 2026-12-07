import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { validateMacroCb, attachConsensus, parseFF, cbToneAsOf } from '../src/macrocb.js';

test('lettura serale: validazione, fonti ufficiali, consenso archiviato', () => {
  const v = validateMacroCb({ macro: [
    { ccy: 'USD', indicator: 'Non-Farm Employment Change', time_utc: '2026-12-04T13:30:00Z', actual: -6, previous_revised: 144, source_url: 'https://www.bls.gov/news.release/empsit.nr0.htm' },
    { ccy: 'USD', indicator: 'CPI m/m', time_utc: '2026-12-10T13:30:00Z', actual: 0.3, source_url: 'https://www.investing.com/x' }],
    cb: [{ cb: 'ECB', date: '2026-12-10', doc: 'decisione', tone: 1, sintesi_sito: 'Tassi fermi, ma più attenzione ai rischi di inflazione.', source_url: 'https://www.ecb.europa.eu/press/x.html' },
      { cb: 'ECB', date: '2026-12-10', doc: 'decisione', tone: 3, sintesi_sito: 'x', source_url: 'https://www.ecb.europa.eu/x' }] });
  assert.equal(v.macro.length, 1); assert.equal(v.cb.length, 1); assert.equal(v.errors.length, 2);
  assert.deepEqual(parseFF('92K'), { v: 92, unit: 'K' }); assert.deepEqual(parseFF('4.1%'), { v: 4.1, unit: '%' });
  const ev = [{ ccy: 'USD', title: 'Non-Farm Employment Change', time_utc: '2026-12-04T13:30:00.000Z', consensus: '92K', previous: '165K', consensus_seen_at: '2026-11-29T13:19:36Z' }];
  const m = attachConsensus(v.macro[0], ev);
  assert.equal(m.consensus, 92); assert.equal(m.previous, 165); assert.equal(m.unit, 'K');
  const late = attachConsensus(v.macro[0], [{ ...ev[0], consensus_seen_at: '2026-12-04T14:00:00Z' }]);
  assert.equal(late.consensus, null, 'un consenso visto dopo l’annuncio non vale');
  const orphan = attachConsensus({ ...v.macro[0], consensus: 90, consensus_source: 'scritto a mano' }, []);
  assert.equal(orphan.consensus, null); assert.equal(orphan.consensus_source, 'consenso non verificato');
  const docs = [{ cb: 'Fed', date: '2026-12-10', doc: 'discorso', tone: 1, published_at: '2026-12-10T21:10:00Z', sintesi_sito: 'tardi' }, { cb: 'Fed', date: '2026-12-10', doc: 'comunicato', tone: -1, published_at: '2026-12-10T20:50:00Z', sintesi_sito: 'prima' }];
  assert.equal(cbToneAsOf(docs, '2026-12-10T21:00:00Z', {}).USD.sintesi, 'prima', 'alle 22:00 di Roma vale solo il documento delle 21:50');
  assert.equal(cbToneAsOf(docs, '2026-12-11T21:00:00Z', {}).USD.sintesi, 'tardi');
  const t = cbToneAsOf([{ cb: 'ECB', date: '2026-10-30', doc: 'decisione', tone: 0 }, { cb: 'ECB', date: '2026-12-10', doc: 'decisione', tone: 1, sintesi_sito: 's' }], '2026-12-11T21:00:00Z', {});
  assert.equal(t.EUR.change, 1); assert.equal(t.EUR.recent, true); assert.equal(t.USD, null);
});

test('esportazione: file pubblico con consenso del calendario, errore se un record non è valido', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcb-'));
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify([{ ccy: 'CAD', title: 'Employment Change', time_utc: '2026-12-04T13:30:00.000Z', consensus: '20.3K', previous: '-4.7K', consensus_seen_at: '2026-11-29T13:19:36Z' }]));
  fs.writeFileSync(path.join(dir, 'nuovi.json'), JSON.stringify({ macro: [{ ccy: 'CAD', indicator: 'Employment Change', time_utc: '2026-12-04T13:30:00Z', actual: 23.9, source_url: 'https://www150.statcan.gc.ca/n1/daily-quotidien/261204/dq261204a-eng.htm' }], cb: [] }));
  const out = execFileSync('node', ['tools/macro-cb-export.mjs', '--nuovi', path.join(dir, 'nuovi.json'), '--events', path.join(dir, 'events.json'), '--out', dir, '--stamp', '20261204-2200']).toString();
  assert.match(out, /"ok": true/);
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'macro_cb_pubblico_20261204-2200.json'), 'utf8'));
  assert.equal(j.macro[0].consensus, 20.3); assert.equal(j.schema, 'macro_cb_pubblico/1');
  fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify({ macro: [{ ccy: 'CAD', indicator: 'x', time_utc: 'ieri', actual: 'n.d.', source_url: 'https://example.com' }] }));
  assert.throws(() => execFileSync('node', ['tools/macro-cb-export.mjs', '--nuovi', path.join(dir, 'bad.json'), '--out', dir], { stdio: 'pipe' }));
});

test('σ della sorpresa: stimata, mista, misurata', async () => {
  const { surpriseSigma } = await import('../src/engine.js');
  const cfg = JSON.parse(fs.readFileSync(new URL('../config/model.json', import.meta.url)));
  const nfp = { ccy: 'USD', indicator: 'Non-Farm Employment Change' };
  assert.deepEqual(surpriseSigma(nfp, [], cfg), { sd: 75, src: 'stimata' });
  const six = [50, -50, 50, -50, 50, -50];
  const m6 = surpriseSigma(nfp, six, cfg); assert.equal(m6.src, 'mista'); assert.ok(m6.sd > 54 && m6.sd < 75);
  assert.equal(surpriseSigma(nfp, [...six, ...six], cfg).src, 'misurata');
  assert.equal(surpriseSigma({ ccy: 'USD', indicator: 'Unemployment Rate' }, [], cfg).sd, 0.1);
  assert.equal(surpriseSigma({ ccy: 'NZD', indicator: 'Visitor Arrivals m/m' }, [], cfg).sd, null);
});

test('griglia incrementale uguale alla griglia ricalcolata con i soli esiti chiusi', async () => {
  const { GridAt, gridFromSignals } = await import('../src/backtest.js');
  const cfg = { uor: { recentYears: 5, gridMinSignals: 2 } }, sig = [];
  for (let k = 0; k < 400; k++) { const d = new Date(Date.UTC(2015, 0, 1) + k * 9 * 864e5).toISOString().slice(0, 10), e = new Date(Date.parse(d) + (k % 3 + 1) * 7 * 864e5).toISOString().slice(0, 10);
    sig.push({ method: k % 2 ? 'disloc' : 'media', pair: k % 4 ? 'EURUSD' : 'USDJPY', h: k % 5 ? 5 : 20, regime: k % 3 ? 'range/bassa' : 'trend/alta', date: d, exit: e, nn: Math.sin(k), opp: Math.cos(k), hit: k % 3 === 0 }); }
  const G = new GridAt(sig, cfg);
  for (const day of ['2017-06-30', '2020-02-14', '2023-11-01', '2024-12-31']) {
    G.advance(day);
    for (const row of gridFromSignals(sig, cfg, day)) {
      const g = G.get(`${row.method}|${row.pair}|${row.h}|${row.regime}`);
      assert.ok(g, `cella ${row.method}|${row.pair}|${row.h}|${row.regime} il ${day}`); assert.equal(g.n, row.n); assert.equal(g.edge, row.edge); assert.equal(g.score, row.score);
    }
  }
});

test('calibrazione: gruppi per movimento valutario, Wilson, logistica', async () => {
  const { clusters, wilson, fitLogistic, predictP } = await import('../src/calibrate.js');
  const I = (pair, dir, s, h = 5) => ({ pair, dir, signal_day: s, h });
  const ideas = [I('EURUSD', -1, '2024-01-08'), I('GBPUSD', -1, '2024-01-10'), I('USDJPY', -1, '2024-01-08'), I('AUDNZD', 1, '2024-01-08'), I('USDCAD', 1, '2024-01-11'), I('EURUSD', -1, '2024-01-16')];
  const g = clusters(ideas);
  assert.equal(g[0], g[1], 'EUR/USD e GBP/USD short nella stessa settimana: stesso acquisto di dollari'); assert.notEqual(g[0], g[2], 'USD/JPY short vende dollari'); assert.notEqual(g[0], g[3]);
  assert.equal(g[0], g[4], 'USD/CAD long giovedì condivide il movimento del dollaro'); assert.notEqual(g[0], g[5], 'la settimana dopo è un altro blocco');
  const [lo, hi] = wilson(55, 100); assert.ok(lo > 0.44 && lo < 0.46 && hi > 0.64 && hi < 0.65);
  const X = [], y = []; for (let i = 0; i < 400; i++) { const f = i % 2; X.push([1, f]); y.push(f ? (i % 10 < 7 ? 1 : 0) : (i % 10 < 4 ? 1 : 0)); }
  const w = fitLogistic(X, y, 0.01); assert.ok(Math.abs(predictP(w, [1, 1]) - 0.6) < 0.02 && Math.abs(predictP(w, [1, 0]) - 0.4) < 0.02);
});

test('stima dal vivo, accordo tra banche, BIS', async () => {
  const { estimate, bankAgreement, reerAsOf } = await import('../src/estimate.js');
  const { parseBisCsv } = await import('../src/sources.js');
  const calib = { live: { version: 'calib-x', minN: 60, strategies: ['disloc', 'media'], wP: Array(12).fill(0), wR: Array(12).fill(0), use_model: { 5: { p: false, r: false } }, groups: { 'disloc|5': { n: 100, groups: 70, pos: 55, r: 8, p_ci: [0.45, 0.64], r_ci: [-0.05, 0.2] }, 'media|5': { n: 10, groups: 9, pos: 4, r: -1 } } } };
  const e = estimate({ strategy: 'disloc', h: 5, card: {} }, calib, 't');
  assert.equal(e.status, 'ok'); assert.equal(e.p, 0.55); assert.deepEqual(e.p_ci, [0.45, 0.64]); assert.equal(e.r, 0.08); assert.equal(e.source_p, 'frequenza storica');
  assert.deepEqual(e.experimental, { p: 0.5, r: 0 }, 'la previsione sperimentale si registra comunque');
  assert.equal(estimate({ strategy: 'media', h: 5, card: {} }, calib, 't').status, 'campione insufficiente');
  assert.equal(estimate({ strategy: 'media', h: 5 }, null).status, 'non calibrato');
  const rec = (bank, date, v) => ({ bank, date, views: { EUR: { tattico: null, m1_3: v, m6_12: null } } });
  const a = bankAgreement([rec('A', '2026-11-20', 1), rec('B', '2026-11-20', -1), rec('A', '2026-12-03', 1), rec('B', '2026-12-03', 1), rec('C', '2026-12-03', 2)], '2026-12-04', { tattico: 10, m1_3: 35, m6_12: 70 });
  assert.deepEqual(a.EUR.m1_3, { n: 3, bull: 3, bear: 0, prev: { n: 2, bull: 1, bear: 1 } }, 'una view per banca, non per report');
  const bis = parseBisCsv('FREQ,TIME_PERIOD,OBS_VALUE\nM,2026-09,101.5\nM,2026-10,102.25\n');
  assert.equal(bis[1].d, '2026-10-31'); assert.equal(bis[1].avail.slice(0, 10), '2026-11-20');
  const ser = { obs: Array.from({ length: 100 }, (_, i) => ({ d: `20${10 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-28`, v: i, avail: '2000-01-01' })) };
  assert.equal(reerAsOf(ser, '2030-01-01T00:00:00Z').pct, 100);
});
