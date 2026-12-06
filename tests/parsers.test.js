// Parser delle fonti. I campioni "live" sono risposte reali lette il 28/11/2026; gli altri seguono il formato pubblico documentato.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMof, parseBoc, parseCftc, parseForexFactory, parseEcbCsv, parseFredCsv, parseRba, parseSnb, parseBoe, parseMyfxbook } from '../src/sources.js';
import { validate, detectType, templateCsv, SPECS } from '../site/importspec.js';
import { csvObjects } from '../src/util.js';

test('MOF (live): rendimento JGB 2 anni', () => {
  const t = 'Interest Rate (JGB)\nDate,1Y,2Y,3Y,4Y,5Y,6Y,7Y,8Y,9Y,10Y,15Y,20Y,25Y,30Y,40Y\n2026/11/24,1.63,1.783,1.873,2.028,2.141,2.226,2.344,2.493,2.636,2.781,3.352,3.668,3.994,3.99,4.047\n2026/11/26,1.606,1.747,1.826,1.968,2.073,2.159,2.271,2.413,2.561,2.704,3.294,3.615,3.947,3.956,4.049\n';
  assert.deepEqual(parseMof(t), [{ d: '2026-11-24', v: 1.783 }, { d: '2026-11-26', v: 1.747 }]);
});
test('Bank of Canada Valet (live): 2 anni', () => {
  const j = { observations: [{ d: '2026-11-24', 'BD.CDN.2YR.DQ.YLD': { v: '3.24' } }, { d: '2026-11-26', 'BD.CDN.2YR.DQ.YLD': { v: '3.23' } }] };
  assert.deepEqual(parseBoc(j, 'BD.CDN.2YR.DQ.YLD'), [{ d: '2026-11-24', v: 3.24 }, { d: '2026-11-26', v: 3.23 }]);
});
test('CFTC Legacy (live): long, short, netto, OI e disponibilità', () => {
  const rows = [{ report_date_as_yyyy_mm_dd: '2026-11-17T00:00:00.000', cftc_contract_market_code: '099741', market_and_exchange_names: 'EURO FX - CHICAGO MERCANTILE EXCHANGE', noncomm_positions_long_all: '230074', noncomm_positions_short_all: '372784', open_interest_all: '866032', change_in_noncomm_long_all: '2596', change_in_noncomm_short_all: '8910' },
    { report_date_as_yyyy_mm_dd: '2026-11-17T00:00:00.000', cftc_contract_market_code: '999999', market_and_exchange_names: 'EURO FX/JAPANESE YEN XRATE' }];
  const r = parseCftc(rows, { EUR: '099741' }, { time: '15:30', tz: 'America/New_York', dayOffset: 3 });
  assert.equal(r.length, 1);
  assert.equal(r[0].net, -142710); assert.equal(r[0].available_at, '2026-11-20T20:30:00.000Z'); assert.equal(r[0].d_short, 8910);
});
test('Forex Factory (live): consenso tenuto solo se visto prima dell’evento', () => {
  const j = [{ title: 'Core Retail Sales q/q', country: 'NZD', date: '2026-11-22T16:45:00-05:00', impact: 'Low', forecast: '0.8%', previous: '0.7%' }, { title: 'X', country: 'CNY', date: '2026-11-22T16:45:00-05:00' }];
  const before = parseForexFactory(j, '2026-11-20T00:00:00.000Z'), after = parseForexFactory(j, '2026-11-25T00:00:00.000Z');
  assert.equal(before.length, 1); assert.equal(before[0].time_utc, '2026-11-22T21:45:00.000Z');
  assert.equal(before[0].consensus_seen_at, '2026-11-20T00:00:00.000Z'); assert.equal(after[0].consensus_seen_at, null);
});
test('BCE (formato documentato): cambi e curva', () => {
  const t = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-11-26,1.1592,A\nEXR.D.JPY.EUR.SP00.A,D,JPY,EUR,SP00,A,2026-11-26,181.2,A\n';
  assert.deepEqual(parseEcbCsv(t).map(r => [r.cur, r.d, r.v]), [['USD', '2026-11-26', 1.1592], ['JPY', '2026-11-26', 181.2]]);
});
test('FRED (live, entrambe le intestazioni)', () => {
  assert.deepEqual(parseFredCsv('observation_date,DGS2\n2026-11-25,3.49\n2026-11-26,\n', 'DGS2'), [{ d: '2026-11-25', v: 3.49 }, { d: '2026-11-26', v: null }]);
  assert.deepEqual(parseFredCsv('DATE,DGS2\n2026-11-25,.\n', 'DGS2'), [{ d: '2026-11-25', v: null }]);
});
test('RBA, SNB, BoE (formato documentato)', () => {
  assert.deepEqual(parseRba('F2 CAPITAL MARKET YIELDS\nTitle,2 yr,3 yr\nSeries ID,FCMYGBAG2,FCMYGBAG3\n25-Nov-2026,3.61,3.70\n', 'FCMYGBAG2'), [{ d: '2026-11-25', v: 3.61 }]);
  assert.deepEqual(parseSnb('"CubeId";"rendoblid"\n"PublishingDate";"2026-11-27 14:30"\n\n"Date";"D0";"Value"\n"2026-11-26";"2J";"0.08"\n"2026-11-26";"10J";"0.31"\n', '2J'), [{ d: '2026-11-26', v: 0.08 }]);
  assert.deepEqual(parseBoe('DATE,IUDSNPY\n26 Nov 2026,3.84\n', 'IUDSNPY'), [{ d: '2026-11-26', v: 3.84 }]);
});
test('Myfxbook API: orario dichiarato come momento della lettura', () => {
  const r = parseMyfxbook({ symbols: [{ name: 'EURUSD', shortPercentage: 84, longPercentage: 16 }] }, '2026-11-28T15:00:00Z');
  assert.equal(r[0].long_pct, 16); assert.match(r[0].time_note, /momento della lettura/);
});
test('Import CSV: modelli validi e controllo unità', () => {
  for (const k of Object.keys(SPECS)) { const objs = csvObjects(templateCsv(k)); assert.equal(detectType(Object.keys(objs[0])), k); assert.equal(validate(k, objs).errors.length, 0, k); }
  const bad = validate('yields_2y', [{ date: '2026-11-27', currency: 'GBP', yield_pct: '384', source: 'x' }]);
  assert.match(bad.errors[0].errors[0], /fuori scala/);
  assert.equal(validate('retail', [{ time_utc: '2026-11-27T20:00:00Z', pair: 'EURUSD', long_pct: '30', short_pct: '30', source: 'x' }]).errors.length, 1);
  assert.match(validate('amt_levels', [{ pair: 'EURUSD', session: 's', vah: '1.15', val: '1.16', poc: '1.155', source: 'x', updated_at_utc: '2026-11-27T20:00:00Z' }]).errors[0].errors.join(), /vah deve essere maggiore/);
});
test('RBNZ B2: colonna 2 anni trovata per intestazione se il codice non corrisponde', async () => {
  const { rbnzFromRows } = await import('../src/sources.js');
  const rows = [['Wholesale interest rates', null, null, null], [null, 'Secondary market government bond closing yields (%pa)', null, null], [null, '1 year', '2 year', '5 year'], ['Series Id', 'INM.DG101.N', 'INM.DG102.N', 'INM.DG105.N'], [new Date(Date.UTC(2026, 10, 26)), 3.1, 3.42, 3.9], [46353, 3.2, 3.45, 3.95]];
  const a = rbnzFromRows(rows, 'CODICE.SBAGLIATO');
  assert.equal(a.column.id, 'INM.DG102.N'); assert.deepEqual(a.slice(0, 1), [{ d: '2026-11-26', v: 3.42 }]);
  assert.equal(rbnzFromRows(rows, 'INM.DG102.N').column.how, 'codice INM.DG102.N');
});
test('Report: validazione, stato nuova/confermata e divergenze', async () => {
  const fs = await import('node:fs');
  const { validateReport, reportsForPair, divergences } = await import('../src/reports.js');
  const r27 = JSON.parse(fs.readFileSync(new URL('../data/reports/2026-11-27_mufg_fx-weekly.json', import.meta.url))), r20 = JSON.parse(fs.readFileSync(new URL('../data/reports/2026-11-20_mufg_fx-weekly.json', import.meta.url)));
  assert.deepEqual(validateReport(r27), []); assert.deepEqual(validateReport(r20), []);
  assert.ok(validateReport({ ...r27, theses: [{ text: 'x' }] }).some(e => /orizzonte/.test(e)));
  const br = reportsForPair([r20, r27], 'USDCHF', '2026-11-27')[0];
  assert.equal(br.idea.status_text, 'confermata, aperta il 20/11/2026'); assert.equal(br.idea.pair_dir, -1);
  assert.ok(br.theses.every(t => t.horizon));
  const H = { 5: { status: 'rialzista', delta: 8, z: 0.7 }, 20: { status: 'neutrale', delta: 1, z: 0.1 } };
  const d = divergences(br, [5, 20], H, null, null);
  assert.ok(d.out.some(x => /opposti alla lettura ribassista/.test(x)) && d.out.some(x => /neutrali/.test(x)));
  assert.equal(reportsForPair([r20, r27], 'USDCHF', '2026-11-21')[0].idea.status_text, 'nuova nel report del 20/11/2026');
});

test('BoE: seleziona la colonna spot 2 anni anche se l’ordine cambia', async () => {
  const { boeSpot2y } = await import('../src/sovereign-yields.js');
  const date = new Date('2026-11-25T00:00:00Z');
  assert.deepEqual(boeSpot2y([['Years', 1, 3, 5, '2.0'], [date, 1.5, 3.5, 5.5, 2.5]]), [{ d: '2026-11-25', v: 2.5 }]);
  assert.throws(() => boeSpot2y([['Years', 1, 3, 5], [date, 1.5, 3.5, 5.5]]), /2 anni/);
});

test('SNB: seleziona solo il debitore sovrano svizzero e la durata 2 anni', async () => {
  const { swissConfederation2y } = await import('../src/sovereign-yields.js');
  const series = (currency, tenor) => ({ metadata: { key: 'EPB@SNB.rendeiduebd{' + currency + ',' + tenor + '}' } });
  const selected = series('CHF', '2J');
  assert.equal(swissConfederation2y({ timeseries: [series('EUR', '2J'), selected, series('CHF', '12J')] }), selected);
  assert.throws(() => swissConfederation2y({ timeseries: [selected, selected] }), /ambigua/);
});

test('COT: il report del Thanksgiving rimane indisponibile fino alla pubblicazione del lunedì', async () => {
  const { readFileSync } = await import('node:fs');
  const config = JSON.parse(readFileSync(new URL('../config/sources.json', import.meta.url)));
  const [report] = parseCftc([{ cftc_contract_market_code: '099741', report_date_as_yyyy_mm_dd: '2026-11-24' }], config.cot.contracts, config.cot.publish, config.cot.publishOverrides);
  assert.equal(report.available_at, '2026-11-30T20:30:00.000Z');
});

test('tassi a breve: RBA F1 sceglie la prima colonna attiva, MOF 1Y, BoE 1 anno', async () => {
  const { parseRbaF1, parseMof } = await import('../src/sources.js');
  const csv = ['F1 INTEREST RATES', 'Title,Cash Rate Target,Australian Dollar Overnight Indexed Swap Rate 6 months,Bank Accepted Bills 180 days',
    'Series ID,FIRMMCRT,FIRMMOIS6,FIRMMBAB180', '01-Dec-2026,3.60,,3.80', '02-Dec-2026,3.60,,3.81'].join('\n');
  const r = parseRbaF1(csv, [['overnight indexed swap', '6 month'], ['bank accepted bills', '180']]);
  assert.deepEqual(r.map(x => x.v), [3.8, 3.81]); assert.match(r.column.how, /Bank Accepted Bills/);
  assert.throws(() => parseRbaF1(csv, [['treasury notes']]), /Titoli disponibili: .*Bank Accepted Bills/);
  assert.equal(parseRbaF1(csv.replace('180 days', '-6 months'), [['bank accepted bills', '\\b6\\s*-?\\s*months?']]).length, 2);
  const mof = 'Interest Rate\nDate,1Y,2Y\n2026/11/24,0.9,1.783\n';
  assert.deepEqual(parseMof(mof, '1Y'), [{ d: '2026-11-24', v: 0.9 }]);
  const { boeSpot2y } = await import('../src/sovereign-yields.js');
  assert.deepEqual(boeSpot2y([['Years', 0.5, 1, 2, 3], ['2026-11-25', 3.9, 3.8, 3.7, 3.6]], 1), [{ d: '2026-11-25', v: 3.8 }]);
});

test('import manuale del file RBNZ B2: 2 anni e 1 anno', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os');
  const XLSX = (await import('xlsx')).default;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxb-')); process.env.FXB_DATA = dir;
  fs.mkdirSync(path.join(dir, 'imports'), { recursive: true });
  const ws = XLSX.utils.aoa_to_sheet([['', 'Government bonds', 'Government bonds'], ['', '1 year', '2 year'], ['Series Id', 'A1', 'A2'], [46000, 3.1, 3.4], [46001, 3.2, 3.5]]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Data');
  XLSX.writeFile(wb, path.join(dir, 'imports', 'hb2-daily-close.xlsx'));
  const { ingestRbnzFiles } = await import('../src/imports.js?t=' + Date.now());
  const rep = await ingestRbnzFiles({ now: '2026-12-06T10:00:00Z', log: () => {} });
  assert.equal(rep[0].status, 'ok', rep[0].message); assert.equal(rep[0].rows_1y, 2); assert.equal(rep[0].rows_2y, 2);
  const s1 = JSON.parse(fs.readFileSync(path.join(dir, 'series', 'ois.NZD.json'), 'utf8'));
  assert.equal(s1.obs.at(-1).v, 3.2); assert.ok(fs.existsSync(path.join(dir, 'imports', 'processed')));
  delete process.env.FXB_DATA;
});
