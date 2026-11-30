// Feed pubblico delle view bancarie: scelta dell'esportazione più recente, passaggio tra file con ID diversi,
// ripiego sull'ultima copia valida, controllo di riservatezza ed esportazione cumulativa senza doppioni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

process.env.FXB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fxb-feed-'));
const { fetchBankViews, loadBankViews, loadBankViewsMeta, parseFolderListing, privacyCheck, mergeReports, buildPublicExport } = await import('../src/bankviews.js');

const FOLDER = 'FOLDER_pubblico_0000000000';
const ID_A = '1AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAa', ID_B = '1BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBb', ID_C = '1CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCc';
const rep = (bank, date, usd, extra = {}) => ({ bank, series: 'FX Weekly', title: `${bank} ${date}`, date, views: { USD: { tattico: usd, m1_3: null, m6_12: null, motivo_sito: 'motivo per il sito' } }, ideas: [], sintesi_sito: 'sintesi per il sito', ...extra });
const nov = [rep('MUFG', '2026-11-20', 1), rep('ING', '2026-11-23', 0), rep('Danske Bank', '2026-11-26', -1)];
const dec = [...nov, rep('MUFG', '2026-12-04', -1), rep('ING', '2026-12-05', -1)];
const exp = (reports, at) => JSON.stringify(buildPublicExport(reports, at));
// pagina embeddedfolderview di Drive, nella forma reale (voci "flip-entry")
const folderPage = files => `<html><body><div class="flip-entries">${files.map(f => `<div class="flip-entry" id="entry-${f.id}" tabindex="0" role="link"><div class="flip-entry-info"><a href="https://drive.google.com/file/d/${f.id}/view?usp=drive_web" target="_blank"><div class="flip-entry-thumb"></div><div class="flip-entry-title">${f.name}</div></a></div><div class="flip-entry-last-modified"><div>6 dic</div></div></div>`).join('')}</div></body></html>`;
const mockDrive = (files, contents) => async url => {
  if (url.includes('embeddedfolderview')) { if (!files) throw new Error('drive.google.com: HTTP 500'); return folderPage(files); }
  const id = new URL(url).searchParams.get('id'); if (!(id in contents)) throw new Error('drive.google.com: HTTP 404'); return contents[id];
};
const cfg = { folder_id: FOLDER };
const quiet = () => {};

test('Elenco cartella Drive: ID e nomi dalle voci della pagina condivisa', () => {
  const l = parseFolderListing(folderPage([{ id: ID_A, name: 'bank_views_pubblico_20261129-1900.json' }, { id: ID_B, name: 'altro.txt' }]));
  assert.deepEqual(l, [{ id: ID_A, name: 'bank_views_pubblico_20261129-1900.json' }, { id: ID_B, name: 'altro.txt' }]);
});

test('Passaggio fra due file con ID diversi: si usa sempre l\'esportazione valida più recente', async () => {
  // settimana 1: un solo file (ID A)
  let h = await fetchBankViews(cfg, mockDrive([{ id: ID_A, name: 'bank_views_pubblico_20261129-1900.json' }], { [ID_A]: exp(nov, '2026-11-29T19:00:00Z') }), quiet);
  assert.equal(h.status, 'ok'); assert.equal(h.rows, 3); assert.equal(h.file, 'bank_views_pubblico_20261129-1900.json');
  // settimana 2: nuovo file con ID diverso (B) accanto al vecchio; l'ordine nella pagina non conta
  h = await fetchBankViews(cfg, mockDrive([{ id: ID_B, name: 'bank_views_pubblico_20261206-1900.json' }, { id: ID_A, name: 'bank_views_pubblico_20261129-1900.json' }].reverse(),
    { [ID_A]: exp(nov, '2026-11-29T19:00:00Z'), [ID_B]: exp(dec, '2026-12-06T19:00:00Z') }), quiet);
  assert.equal(h.status, 'ok'); assert.equal(h.rows, 5); assert.equal(h.file, 'bank_views_pubblico_20261206-1900.json'); assert.equal(h.last, '2026-12-05');
  assert.equal(loadBankViews().length, 5); assert.equal(loadBankViewsMeta().file, 'bank_views_pubblico_20261206-1900.json');
});

test('File nuovo difettoso: scartato, resta in uso l\'ultima esportazione valida', async () => {
  const files = [{ id: ID_A, name: 'bank_views_pubblico_20261129-1900.json' }, { id: ID_B, name: 'bank_views_pubblico_20261206-1900.json' }, { id: ID_C, name: 'bank_views_pubblico_20261213-1900.json' }];
  const base = { [ID_A]: exp(nov, '2026-11-29T19:00:00Z'), [ID_B]: exp(dec, '2026-12-06T19:00:00Z') };
  const broken = {
    'JSON rotto': '{"schema":"bank_views_pubblico/2", "reports": [',
    'pagina HTML': '<!DOCTYPE html><html>Accesso negato</html>',
    'note interne': JSON.stringify({ ...JSON.parse(exp(dec, '2026-12-13T19:00:00Z')), reports: dec.map(r => ({ ...r, note_interne: 'dedotta dal PDF' })) }),
    'archivio ridotto': exp(dec.slice(0, 2), '2026-12-13T19:00:00Z'),
    'view fuori scala': JSON.stringify({ ...JSON.parse(exp(dec, '2026-12-13T19:00:00Z')), reports: [...JSON.parse(exp(dec, 'x')).reports, { ...rep('SEB', '2026-12-12', 1), views: { USD: { tattico: 7 } } }] }),
  };
  for (const [why, body] of Object.entries(broken)) {
    const h = await fetchBankViews(cfg, mockDrive(files, { ...base, [ID_C]: body }), quiet);
    assert.equal(h.status, 'ok', why); assert.equal(h.file, 'bank_views_pubblico_20261206-1900.json', why);
    assert.match(h.message, /bank_views_pubblico_20261213-1900\.json/, why); assert.equal(loadBankViews().length, 5, why);
  }
});

test('Cartella non raggiungibile o senza file validi: si conserva la copia salvata', async () => {
  let h = await fetchBankViews(cfg, mockDrive(null, {}), quiet);
  assert.equal(h.status, 'errore'); assert.match(h.fallback, /ultima copia valida/); assert.equal(loadBankViews().length, 5);
  h = await fetchBankViews(cfg, mockDrive([{ id: ID_A, name: 'bank_views_pubblico_20261129-1900.json' }], { [ID_A]: '<html></html>' }), quiet);
  assert.equal(h.status, 'errore'); assert.equal(loadBankViews().length, 5);
  // file con nome fuori formato ignorato (es. l'esportazione interna finita per errore nella cartella pubblica)
  h = await fetchBankViews(cfg, mockDrive([{ id: ID_C, name: 'bank_views_interno_20261213-1900.json' }], { [ID_C]: exp(dec, 'x') }), quiet);
  assert.equal(h.status, 'errore'); assert.equal(loadBankViewsMeta().file, 'bank_views_pubblico_20261206-1900.json');
  // il vecchio link singolo (formato 1, dati di novembre) non sostituisce mai una copia più recente presa dalla cartella
  const old = JSON.stringify({ updated_at: '2026-11-29', reports: nov.map(r => ({ ...r, summary: r.sintesi_sito })) });
  h = await fetchBankViews({ ...cfg, url: 'https://drive.google.com/uc?export=download&id=OLD' }, async u => { if (u.includes('embeddedfolderview')) throw new Error('HTTP 500'); return old; }, quiet);
  assert.equal(h.status, 'errore'); assert.equal(loadBankViews().length, 5);
});

test('Transizione: senza esportazioni nella cartella si usa ancora il link singolo del formato 1', async () => {
  process.env.FXB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fxb-feed2-'));
  const old = JSON.stringify({ updated_at: '2026-11-29', reports: nov.map(r => ({ ...r, summary: r.sintesi_sito })) });
  let h = await fetchBankViews({ ...cfg, url: 'https://drive.google.com/uc?export=download&id=OLD' }, async u => u.includes('embeddedfolderview') ? folderPage([]) : old, quiet);
  assert.equal(h.status, 'ok'); assert.equal(h.rows, 3); assert.equal(loadBankViews()[0].summary, 'sintesi per il sito');
  // appena compare la prima esportazione nella cartella, passa a quella
  h = await fetchBankViews({ ...cfg, url: 'x' }, mockDrive([{ id: ID_B, name: 'bank_views_pubblico_20261206-1900.json' }], { [ID_B]: exp(dec, 'x') }), quiet);
  assert.equal(h.file, 'bank_views_pubblico_20261206-1900.json'); assert.equal(h.rows, 5);
});

test('Riservatezza: campi interni, link, PDF e ID di file bloccano l\'esportazione pubblica', () => {
  assert.equal(privacyCheck(JSON.parse(exp(dec, 'x'))).length, 0);
  assert.ok(privacyCheck({ reports: [{ drive_file_id: 'x' }] }).length);
  assert.ok(privacyCheck({ reports: [{ sintesi_sito: 'vedi https://drive.google.com/file/d/abc' }] }).length);
  assert.ok(privacyCheck({ reports: [{ sintesi_sito: 'dal file MUFG_weekly.pdf' }] }).length);
  assert.ok(privacyCheck({ reports: [{ sintesi_sito: 'altro report 1gJRL3JfFNgEXP2mGH0hU3YqDFok5VyHj' }] }).length);
  assert.equal(privacyCheck({ reports: [{ sintesi_sito: 'precipitevolissimevolmente EURUSD 1.1010/30' }] }).length, 0);
  assert.throws(() => buildPublicExport([{ ...rep('ING', '2026-12-05', 1), views: { USD: { tattico: 1, motivo_sito: 'link www.ing.com' } } }]), /riservatezza/);
});

test('Esportazione settimanale: cumulativa, senza doppioni, note interne solo nel file interno', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxb-exp-'));
  const prevInt = path.join(dir, 'prec.json'), fresh = path.join(dir, 'nuovi.json');
  // archivio precedente nel formato 1 (summary/notes/note), come il primo bank_views.json
  fs.writeFileSync(prevInt, JSON.stringify({ reports: nov.map((r, i) => ({ ...r, drive_file_id: `pdf${i}`, notes: 'nota di estrazione', summary: r.sintesi_sito, sintesi_sito: undefined,
    views: { USD: { tattico: r.views.USD.tattico, note: 'motivo v1' } } })) }));
  // nuovi: un report già acquisito (stesso PDF, rielaborato), due nuovi, uno malformato
  fs.writeFileSync(fresh, JSON.stringify({ reports: [{ ...nov[0], drive_file_id: 'pdf0', note_interne: 'riletto' }, { ...dec[3], drive_file_id: 'pdf9', note_interne: 'n' }, { ...dec[4], drive_file_id: 'pdf8' }, { bank: 'X', date: 'ieri' }] }));
  const out = JSON.parse(execFileSync(process.execPath, ['tools/bank-views-export.mjs', '--interno-prec', prevInt, '--nuovi', fresh, '--out', dir, '--stamp', '20261206-1900']).toString());
  assert.equal(out.totale, 5); assert.equal(out.nuovi_scartati.length, 1);
  const pub = JSON.parse(fs.readFileSync(path.join(dir, 'bank_views_pubblico_20261206-1900.json')));
  const int = JSON.parse(fs.readFileSync(path.join(dir, 'bank_views_interno_20261206-1900.json')));
  assert.equal(pub.schema, 'bank_views_pubblico/2'); assert.equal(pub.report_count, 5); assert.equal(privacyCheck(pub).length, 0);
  assert.ok(pub.reports.every(r => typeof r.sintesi_sito === 'string' && !('note_interne' in r)));
  assert.equal(pub.reports.find(r => r.bank === 'ING' && r.date === '2026-11-23').views.USD.motivo_sito, 'motivo v1');
  assert.equal(int.reports.find(r => r.drive_file_id === 'pdf0').note_interne, 'riletto');
  assert.equal(int.reports.find(r => r.drive_file_id === 'pdf1').note_interne, 'nota di estrazione');
  assert.equal(mergeReports(int.reports, int.reports).length, 5);
});
