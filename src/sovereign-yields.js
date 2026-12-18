import { addDays, toNum, parseCsv } from './util.js';

function excelDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && value > 20000 && value < 100000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 864e5).toISOString().slice(0, 10);
  }
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

export function boeSpot2y(rows, tenor = 2) {
  const grid = rows.slice(0, 8).findIndex(row => {
    const tenors = row.slice(1).map(toNum);
    return tenors.includes(tenor) && tenors.includes(1) && tenors.includes(3) && !excelDate(row[0]);
  });
  if (grid < 0) throw new Error(`BoE: scadenza a ${tenor} anni assente dalla curva spot`);
  const col = rows[grid].findIndex((value, i) => i > 0 && toNum(value) === tenor);
  return rows.slice(grid + 1).map(row => ({ d: excelDate(row[0]), v: toNum(row[col]) }))
    .filter(row => row.d && row.v != null);
}

async function boeArchive(buffer, curve = 'nominal', tenor = 2) {
  const XLSX = (await import('xlsx')).default;
  const archive = XLSX.CFB.read(buffer, { type: 'buffer' });
  const pick = curve === 'ois' ? /\bois\b/i : /glc\s*nominal/i;
  const books = archive.FileIndex.filter(entry => pick.test(entry.name) && /\.xlsx?$/i.test(entry.name));
  if (!books.length) throw new Error(`BoE: file ${curve === 'ois' ? 'OIS' : 'GLC Nominal'} assente dallo ZIP`);
  const observations = [];
  for (const book of books) {
    const names = XLSX.read(book.content, { type: 'buffer', bookSheets: true }).SheetNames;
    const sheet = names.find(name => /\bspot curve\s*$/i.test(name));
    if (!sheet) throw new Error('BoE: foglio della curva spot assente in ' + book.name);
    const wb = XLSX.read(book.content, { type: 'buffer', sheets: sheet, cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
    observations.push(...boeSpot2y(rows, tenor));
  }
  return observations;
}

export async function boeYields(http, start, today, { curve = 'nominal', tenor = 2 } = {}) {
  const base = 'https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/';
  const recent = await boeArchive(await http(base + 'latest-yield-curve-data.zip', { as: 'buf' }), curve, tenor);
  if (!recent.length) throw new Error('BoE: nessun dato recente dalla curva spot');
  const history = start < addDays(today, -45)
    ? await boeArchive(await http(base + (curve === 'ois' ? 'oisddata.zip' : 'glcnominalddata.zip'), { as: 'buf' }), curve, tenor) : [];
  const result = new Map();
  for (const row of [...history, ...recent]) if (row.d >= start) result.set(row.d, row);
  return [...result.values()].sort((a, b) => a.d.localeCompare(b.d));
}

// Identificativo restituito dalla SNB per "CHF Swiss Confederation bond issues / 2 years".
// rendoblid (panoramica giornaliera) non ha la dimensione valuta; rendeiduebd sì
const swissKey = (tenor = '2J', cubeId = 'rendeiduebd') => cubeId === 'rendoblid' ? `EPB@SNB.rendoblid{${tenor}}` : `EPB@SNB.${cubeId}{CHF,${tenor}}`;

export function swissConfederation2y(cube, tenor = '2J', cubeId = 'rendeiduebd') {
  const key = swissKey(tenor, cubeId), matches = (cube.timeseries || []).filter(series => series.metadata?.key === key);
  if (matches.length !== 1) throw new Error(`SNB: serie sovrana ${tenor} ambigua o assente (${key})`);
  return matches[0];
}

// Anche il CSV ufficiale identifica il titolo dalla colonna D0. Non si
// accettano altre scadenze o indici di emittenti privati.
export function snbDailyCsv(text, tenor) {
  const csv = parseCsv(text, ';'), h = csv.findIndex(r=>r.includes('Date') && r.includes('D0') && r.includes('Value'));
  if (h < 0) throw new Error('CSV SNB senza Date/D0/Value');
  const field = (r,k) => r[csv[h].indexOf(k)]?.trim();
  const out = csv.slice(h+1).filter(r=>field(r,'D0')===tenor)
    .map(r=>({d:field(r,'Date'),v:toNum(field(r,'Value'))}))
    .filter(r=>/^\d{4}-\d\d-\d\d$/.test(r.d) && Number.isFinite(r.v) && r.v>=-5 && r.v<=25)
    .sort((a,b)=>a.d.localeCompare(b.d));
  if (!out.length || new Set(out.map(o=>o.d)).size!==out.length) throw new Error('CSV SNB assente o ambiguo');
  out.column = {how:'SNB rendoblid CSV ' + tenor, cube:'rendoblid'};
  return out;
}

async function snbCube(http, cubeId, start, tenor) {
  const base = 'https://data.snb.ch/api/cube/' + cubeId + '/data/json/en';
  const query = new URLSearchParams({ fromDate: start, dimSel: cubeId === 'rendoblid' ? `D0(${tenor})` : `D0(CHF),D1(${tenor})` });
  const series = swissConfederation2y(await http(base + '?' + query, { as: 'json' }), tenor, cubeId);
  const rows = series.values.map(row => ({ d: row.date, v: toNum(row.value) })).filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.d) && r.v != null);
  rows.column = { how: series.metadata.key, cube: cubeId };
  return rows;
}
/** Prova più cubi SNB (es. la panoramica giornaliera rendoblid e l'archivio rendeiduebd, aggiornato a inizio mese) e tiene il più aggiornato. */
export async function snbYields(http, cubeIds, start, tenor = '2J', today = new Date().toISOString().slice(0, 10)) {
  let best = null; const errs = [];
  for (const id of [].concat(cubeIds)) {
    try { const rows = await snbCube(http, id, start, tenor); if (rows.length && (!best || rows.at(-1).d > best.at(-1).d)) best = rows; }
    catch (e) { errs.push(`${id}: ${e.message}`); }
  }
  if ([].concat(cubeIds).includes('rendoblid') && (!best || best.at(-1).d < addDays(today,-4))) {
    try {
      const query = new URLSearchParams({fromDate:start,dimSel:'D0('+tenor+')'});
      const rows = snbDailyCsv(await http('https://data.snb.ch/api/cube/rendoblid/data/csv/en?'+query),tenor);
      if (rows.at(-1).d <= today && (!best || rows.at(-1).d>best.at(-1).d)) best=rows;
    } catch (e) { errs.push('rendoblid CSV: '+e.message); }
  }
  if (!best) throw new Error('SNB: nessun cubo con dati (' + errs.join(' · ') + ')');
  // giornaliero solo se l'ultimo dato è di questi giorni; altrimenti vale la regola di pubblicazione mensile
  const daily = best.at(-1).d >= addDays(today, -6);
  best.column = { ...best.column, cube: daily ? best.column.cube : best.column.cube + '-mensile', how: `${best.column.how}${daily ? '' : ' (aggiornamento mensile)'}` };
  return best;
}
