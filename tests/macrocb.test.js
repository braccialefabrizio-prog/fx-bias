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
