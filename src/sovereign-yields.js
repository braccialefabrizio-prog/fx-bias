import { addDays, toNum } from './util.js';

function excelDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && value > 20000 && value < 100000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 864e5).toISOString().slice(0, 10);
  }
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

export function boeSpot2y(rows) {
  const grid = rows.slice(0, 8).findIndex(row => {
    const tenors = row.slice(1).map(toNum);
    return tenors.includes(2) && tenors.includes(1) && tenors.includes(3) && !excelDate(row[0]);
  });
  if (grid < 0) throw new Error('BoE: scadenza a 2 anni assente dalla curva nominale spot');
  const col = rows[grid].findIndex((value, i) => i > 0 && toNum(value) === 2);
  return rows.slice(grid + 1).map(row => ({ d: excelDate(row[0]), v: toNum(row[col]) }))
    .filter(row => row.d && row.v != null);
}

async function boeArchive(buffer) {
  const XLSX = (await import('xlsx')).default;
  const archive = XLSX.CFB.read(buffer, { type: 'buffer' });
  const books = archive.FileIndex.filter(entry => /glc\s*nominal/i.test(entry.name) && /\.xlsx?$/i.test(entry.name));
  if (!books.length) throw new Error('BoE: file GLC Nominal assente dallo ZIP');
  const observations = [];
  for (const book of books) {
    const names = XLSX.read(book.content, { type: 'buffer', bookSheets: true }).SheetNames;
    const sheet = names.find(name => /\bspot curve\s*$/i.test(name));
    if (!sheet) throw new Error('BoE: foglio della curva spot assente in ' + book.name);
    const wb = XLSX.read(book.content, { type: 'buffer', sheets: sheet, cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: null });
    observations.push(...boeSpot2y(rows));
  }
  return observations;
}

export async function boeYields(http, start, today) {
  const base = 'https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/';
  const recent = await boeArchive(await http(base + 'latest-yield-curve-data.zip', { as: 'buf' }));
  if (!recent.length) throw new Error('BoE: nessun dato recente dalla curva spot');
  const history = start < addDays(today, -45)
    ? await boeArchive(await http(base + 'glcnominalddata.zip', { as: 'buf' })) : [];
  const result = new Map();
  for (const row of [...history, ...recent]) if (row.d >= start) result.set(row.d, row);
  return [...result.values()].sort((a, b) => a.d.localeCompare(b.d));
}

// Identificativo restituito dalla SNB per "CHF Swiss Confederation bond issues / 2 years".
const swiss2yKey = 'EPB@SNB.rendeiduebd{CHF,2J}';

export function swissConfederation2y(cube) {
  const matches = (cube.timeseries || []).filter(series => series.metadata?.key === swiss2yKey);
  if (matches.length !== 1) throw new Error('SNB: serie sovrana a 2 anni ambigua o assente (' + swiss2yKey + ')');
  return matches[0];
}

export async function snbYields(http, cubeId, start) {
  const base = 'https://data.snb.ch/api/cube/' + cubeId + '/data/json/en';
  const query = new URLSearchParams({ fromDate: start, dimSel: 'D0(CHF),D1(2J)' });
  const series = swissConfederation2y(await http(base + '?' + query, { as: 'json' }));
  const rows = series.values.map(row => ({ d: row.date, v: toNum(row.value) }));
  rows.column = { how: series.metadata.key };
  return rows;
}
