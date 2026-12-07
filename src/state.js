// Caricamento dell'archivio locale nello stato S usato dal motore (stesse regole del giro serale).
import { loadSeries, listSeries, loadRecords } from './store.js';
import { loadBankViews } from './bankviews.js';
import { loadMacroCb } from './macrocb.js';
import { loadReports } from './reports.js';

export function loadState(src) {
  const ov = src.cot?.publishOverrides || {};
  const fix = r => ({ ...r, available_at: ov[r.report_date] || r.available_at });
  const S = { series: {}, cot: loadRecords('cot').map(fix), cotTff: loadRecords('cot_tff').map(fix), events: loadRecords('events'), macro: loadRecords('macro'),
    macroIntraday: loadRecords('macro_intraday'), cbTone: loadMacroCb().cb || [], retail: loadRecords('retail'), amt: loadRecords('amt'), reports: loadReports().reports || [] };
  for (const id of listSeries()) { const s = loadSeries(id); if (s?.obs.length) S.series[id] = s; }
  return { S, bankRecords: loadBankViews() };
}
