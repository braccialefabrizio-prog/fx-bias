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

export function swissConfederation2y(cube) {
  const twoYear = (cube.timeseries || []).filter(series =>
    (series.header || []).some(item => /\b2[\s-]*(?:years?|yrs?)\b/i.test(item.dimItem) || /^2J$/i.test(item.dimItem)));
  const candidates = twoYear.filter(series => (series.header || []).some(item => {
    const leaf = String(item.dimItem).split(/\s+[-–—]\s+/).at(-1).trim();
    return /^(?:Swiss )?Confederation(?: (?:government )?bond(?:s| issues)?)?$/i.test(leaf);
  }) && series.values?.some(row => toNum(row.value) != null));
  if (candidates.length !== 1) {
    const details = (candidates.length ? candidates : twoYear).map(s => s.metadata?.key + ' ' + s.header.map(h => h.dimItem).join(' / '));
    throw new Error('SNB: serie sovrana a 2 anni ambigua o assente. ' + details.join(' | '));
  }
  return candidates[0];
}

export async function snbYields(http, cubeId, start, today) {
  const base = 'https://data.snb.ch/api/cube/' + cubeId + '/data/json/en';
  const sample = await http(base + '?fromDate=' + addDays(today, -10), { as: 'json' });
  const target = swissConfederation2y(sample);
  const ids = target.metadata?.key?.match(/\{([A-Za-z0-9_,.-]+)\}$/)?.[1]?.split(',');
  if (!ids?.length) throw new Error('SNB: identificativo della serie a 2 anni assente');
  const query = new URLSearchParams({ fromDate: start, dimSel: ids.map((id, k) => 'D' + k + '(' + id + ')').join(',') });
  const series = swissConfederation2y(await http(base + '?' + query, { as: 'json' }));
  if (series.metadata.key !== target.metadata.key) throw new Error('SNB: identificativi delle serie incoerenti');
  const rows = series.values.map(row => ({ d: row.date, v: toNum(row.value) }));
  rows.column = { how: series.metadata.key };
  return rows;
}
