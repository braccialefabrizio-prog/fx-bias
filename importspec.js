// Specifiche degli import CSV: usate dal job (Node) e dalla pagina Import della dashboard (browser).
export const CCY = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isUtc = s => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z$/.test(s);
const n = v => { if (v == null) return null; const s = String(v).trim().replace('%', ''); if (s === '') return null; const x = Number(s.replace(',', '.')); return Number.isFinite(x) ? x : NaN; };
const pairOk = p => /^[A-Z]{6}$/.test(p) && CCY.includes(p.slice(0, 3)) && CCY.includes(p.slice(3)) && p.slice(0, 3) !== p.slice(3);

export const SPECS = {
  yields_2y: {
    title: 'Rendimenti governativi 2 anni (proxy)', unit: '% annuo, es. 4.12',
    cols: ['date', 'currency', 'yield_pct', 'source'],
    example: [['2026-11-27', 'GBP', '3.84', 'Bank of England']],
    check(r) { const e = []; if (!isDate(r.date)) e.push('date deve essere AAAA-MM-GG'); if (!CCY.includes(r.currency)) e.push('currency non G10'); const y = n(r.yield_pct); if (y == null || Number.isNaN(y)) e.push('yield_pct mancante'); else if (y < -2 || y > 25) e.push('yield_pct fuori scala: va in %, non in bp né in decimali'); if (!r.source) e.push('source obbligatoria'); return e; }
  },
  ois: {
    title: 'Curve OIS / futures sui tassi', unit: '% annuo',
    cols: ['date', 'currency', 'ois_fwd6m_pct', 'policy_rate_pct', 'ois_avg6m_pct', 'source', 'available_at_utc'],
    example: [['2026-11-27', 'USD', '3.42', '3.875', '3.61', 'export Bloomberg OIS', '2026-11-27T21:00:00Z']],
    check(r) { const e = []; if (!isDate(r.date)) e.push('date deve essere AAAA-MM-GG'); if (!CCY.includes(r.currency)) e.push('currency non G10'); for (const k of ['ois_fwd6m_pct', 'policy_rate_pct', 'ois_avg6m_pct']) { const v = n(r[k]); if (Number.isNaN(v)) e.push(k + ' non numerico'); else if (v != null && (v < -2 || v > 25)) e.push(k + ' fuori scala: va in %'); } if (n(r.ois_fwd6m_pct) == null) e.push('ois_fwd6m_pct obbligatorio (tasso overnight atteso a 3 mesi, inizio fra 6 mesi)'); if (!r.source) e.push('source obbligatoria'); if (r.available_at_utc && !isUtc(r.available_at_utc)) e.push('available_at_utc in formato ISO UTC, es. 2026-11-27T21:00:00Z'); return e; }
  },
  macro_releases: {
    title: 'Dati macro: consenso, prima lettura, revisione', unit: 'nell’unità della serie (es. % a/a)',
    cols: ['currency', 'indicator', 'period', 'release_time_utc', 'consensus', 'actual', 'previous', 'previous_revised', 'unit', 'consensus_source', 'source'],
    example: [['USD', 'CPI core a/a', '2026-10', '2026-11-13T13:30:00Z', '3.0', '3.2', '3.1', '3.1', '% a/a', 'Forex Factory', 'BLS']],
    indicators: ['CPI', 'CPI core', 'occupazione', 'disoccupazione', 'salari', 'PMI', 'vendite al dettaglio', 'decisione banca centrale'],
    check(r) { const e = []; if (!CCY.includes(r.currency)) e.push('currency non G10'); if (!r.indicator) e.push('indicator obbligatorio'); if (!isUtc(r.release_time_utc)) e.push('release_time_utc in ISO UTC'); for (const k of ['consensus', 'actual', 'previous', 'previous_revised']) if (Number.isNaN(n(r[k]))) e.push(k + ' non numerico'); if (n(r.actual) == null) e.push('actual mancante'); if (!r.unit) e.push('unit obbligatoria'); return e; }
  },
  retail: {
    title: 'Sentiment retail per coppia', unit: '% delle posizioni del campione del provider',
    cols: ['time_utc', 'pair', 'long_pct', 'short_pct', 'source'],
    example: [['2026-11-27T20:00:00Z', 'EURUSD', '38', '62', 'Myfxbook']],
    check(r) { const e = []; if (!isUtc(r.time_utc)) e.push('time_utc in ISO UTC'); if (!pairOk(r.pair)) e.push('pair non valida (es. EURUSD)'); const l = n(r.long_pct), s = n(r.short_pct); if (l == null || s == null || Number.isNaN(l) || Number.isNaN(s)) e.push('long_pct e short_pct obbligatori'); else if (Math.abs(l + s - 100) > 2) e.push('long_pct + short_pct deve fare 100'); if (!r.source) e.push('source obbligatoria'); return e; }
  },
  amt_levels: {
    title: 'Livelli AMT (VAH, VAL, POC)', unit: 'prezzo della coppia',
    cols: ['pair', 'session', 'vah', 'val', 'poc', 'source', 'updated_at_utc'],
    example: [['EURUSD', 'settimanale 23-27/11', '1.1620', '1.1540', '1.1585', 'MT5 volume profile', '2026-11-27T22:00:00Z']],
    check(r) { const e = []; if (!pairOk(r.pair)) e.push('pair non valida'); const a = n(r.vah), b = n(r.val), p = n(r.poc); if ([a, b, p].some(x => x == null || Number.isNaN(x))) e.push('vah, val e poc numerici obbligatori'); else { if (a <= b) e.push('vah deve essere maggiore di val'); if (p < b || p > a) e.push('poc deve stare tra val e vah'); } if (!r.session) e.push('session obbligatoria'); if (!r.source) e.push('source obbligatoria'); if (!isUtc(r.updated_at_utc)) e.push('updated_at_utc in ISO UTC'); return e; }
  },
  commodities: {
    title: 'Materie prime per il regime (es. rame)', unit: 'nell’unità dichiarata',
    cols: ['date', 'series', 'value', 'unit', 'source'],
    example: [['2026-11-27', 'COPPER', '10850', 'USD/t', 'LME']],
    check(r) { const e = []; if (!isDate(r.date)) e.push('date deve essere AAAA-MM-GG'); if (!/^[A-Z0-9_]+$/.test(r.series || '')) e.push('series in maiuscolo, es. COPPER'); const v = n(r.value); if (v == null || Number.isNaN(v)) e.push('value numerico obbligatorio'); if (!r.unit) e.push('unit obbligatoria'); if (!r.source) e.push('source obbligatoria'); return e; }
  }
};

export function detectType(header) { const h = header.map(x => x.trim()); return Object.keys(SPECS).find(k => SPECS[k].cols.every(c => h.includes(c))) || null; }
export function templateCsv(type) { const s = SPECS[type]; return [s.cols.join(','), ...s.example.map(r => r.join(','))].join('\n') + '\n'; }

/** Valida righe già lette come oggetti; restituisce righe valide normalizzate ed errori con numero di riga. */
export function validate(type, objs) {
  const s = SPECS[type], ok = [], errors = [];
  objs.forEach((r, i) => {
    const row = Object.fromEntries(s.cols.map(c => [c, (r[c] ?? '').toString().trim()]));
    if (row.currency) row.currency = row.currency.toUpperCase();
    if (row.pair) row.pair = row.pair.toUpperCase().replace(/[^A-Z]/g, '');
    const e = s.check(row); if (e.length) errors.push({ line: i + 2, errors: e }); else ok.push(row);
  });
  return { ok, errors };
}
