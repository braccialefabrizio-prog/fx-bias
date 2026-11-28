// Dati SINTETICI per test e modalità demo riconoscibile. Non usare per decisioni.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, mergeSeries, mergeRecords } from '../src/store.js';
import { availableAt, addDays } from '../src/util.js';

const dir = DATA(); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const CC = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const end = process.env.FXB_NOW ? process.env.FXB_NOW.slice(0, 10) : new Date().toISOString().slice(0, 10);
const days = []; for (let d = '2016-01-04'; d <= end; d = addDays(d, 1)) { const w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w > 0 && w < 6) days.push(d); }
const y0 = { USD: 3.6, EUR: 2.0, GBP: 3.8, JPY: 0.9, CHF: 0.1, CAD: 2.5, AUD: 3.5, NZD: 2.7 }, fx0 = { USD: 1.16, GBP: 0.87, JPY: 180, CHF: 0.93, CAD: 1.62, AUD: 1.77, NZD: 2.03 };
const y = Object.fromEntries(CC.map(c => [c, []])), fx = Object.fromEntries(CC.filter(c => c !== 'EUR').map(c => [c, []]));
const lvl = { ...y0 }, px = { ...fx0 };
days.forEach((d, i) => {
  for (const c of CC) { lvl[c] = Math.max(-0.8, lvl[c] + gauss() * 0.035 + (y0[c] - lvl[c]) * 0.002); y[c].push({ d, v: +lvl[c].toFixed(3) }); }
  for (const c of Object.keys(fx)) {
    const dy = i ? (y[c][i].v - y[c][i - 1].v) - (y.EUR[i].v - y.EUR[i - 1].v) : 0; // differenziale vs EUR
    px[c] = px[c] * Math.exp(-dy * 0.05 + gauss() * 0.004); fx[c].push({ d, v: +px[c].toPrecision(6) });
  }
});
const pub = { time: '22:00', tz: 'UTC', dayOffset: 0 };
for (const c of CC) mergeSeries('y2.' + c, { source: 'DEMO sintetico', unit: '% annuo', desc: 'DEMO 2y ' + c, proxy: true }, y[c].map(o => ({ ...o, avail: availableAt(o.d, pub) })));
for (const c of Object.keys(fx)) mergeSeries('fx.' + c, { source: 'DEMO sintetico', unit: c + ' per 1 EUR', desc: 'DEMO EUR/' + c }, fx[c].map(o => ({ ...o, avail: availableAt(o.d, { time: '16:00', tz: 'Europe/Berlin', dayOffset: 0 }) })));
mergeSeries('ctx.SP500', { source: 'DEMO sintetico', unit: 'punti', desc: 'DEMO S&P' }, days.map((d, i) => ({ d, v: +(4000 * Math.exp(i * 0.0003 + Math.sin(i / 90) * 0.05)).toFixed(1), avail: availableAt(d, pub) })));
mergeSeries('ctx.DCOILWTICO', { source: 'DEMO sintetico', unit: 'USD/barile', desc: 'DEMO WTI' }, days.map((d, i) => ({ d, v: +(70 + Math.sin(i / 60) * 8).toFixed(2), avail: availableAt(d, pub) })));
// COT settimanale (martedì), pubblicato il venerdì
const cot = []; const net = { EUR: 80000, GBP: -10000, JPY: -40000, CHF: -20000, CAD: -50000, AUD: -30000, NZD: -10000, USD: 5000 };
for (const d of days.filter(d => new Date(d + 'T12:00:00Z').getUTCDay() === 2)) for (const c of CC) {
  const L0 = 150000, prev = cot.filter(r => r.ccy === c).at(-1); net[c] = Math.round(net[c] * 0.97 + gauss() * 9000);
  const long = L0 + Math.max(0, net[c]), short = L0 - Math.min(0, net[c]);
  cot.push({ ccy: c, report_date: d, available_at: availableAt(d, { time: '15:30', tz: 'America/New_York', dayOffset: 3 }), long, short, net: long - short, oi: 600000, d_long: prev ? long - prev.long : null, d_short: prev ? short - prev.short : null, source: 'DEMO sintetico' });
}
mergeRecords('cot', cot, r => r.ccy + '|' + r.report_date);
const nx = addDays(end, 3);
mergeRecords('events', [['USD', 'Non-Farm Employment Change', 'high'], ['EUR', 'CPI Flash Estimate y/y', 'high'], ['AUD', 'Cash Rate', 'high'], ['GBP', 'GDP m/m', 'medium'], ['JPY', 'Tokyo Core CPI y/y', 'medium'], ['CAD', 'Employment Change', 'high']].map(([ccy, title, impact], k) => ({ id: ccy + '|' + title, ccy, title, impact, time_utc: addDays(nx, k % 4) + 'T13:30:00.000Z', consensus: k === 4 ? null : '0.' + (k + 2), previous: '0.' + k, source: 'DEMO sintetico' })), e => e.id);
const mac = []; for (let k = 0; k < 20; k++) mac.push({ ccy: 'USD', indicator: 'CPI core a/a', period: 'm' + k, time_utc: addDays(end, -30 * (20 - k)) + 'T13:30:00Z', consensus: 3.0, actual: +(3.0 + gauss() * 0.1).toFixed(1), previous: 3.0, previous_revised: 3.0, unit: '% a/a', source: 'DEMO sintetico' });
mac.push({ ccy: 'USD', indicator: 'CPI core a/a', period: 'ultimo', time_utc: addDays(end, -2) + 'T13:30:00Z', consensus: 3.0, actual: 3.3, previous: 3.0, previous_revised: 3.1, unit: '% a/a', source: 'DEMO sintetico' });
mergeRecords('macro', mac, r => r.ccy + '|' + r.indicator + '|' + r.period);
mergeRecords('retail', [['EURUSD', 34], ['GBPUSD', 41], ['USDJPY', 72], ['AUDUSD', 66], ['USDCAD', 28]].map(([pair, l]) => ({ pair, long_pct: l, short_pct: 100 - l, time_utc: end + 'T20:00:00Z', source: 'DEMO sintetico' })), r => r.pair + '|' + r.time_utc);
const last = fx.USD.at(-1).v;
mergeRecords('amt', [{ pair: 'EURUSD', session: 'settimanale (DEMO)', vah: +(last * 1.004).toFixed(4), val: +(last * 0.996).toFixed(4), poc: +last.toFixed(4), source: 'DEMO sintetico', updated_at: end + 'T21:00:00Z' }], r => r.pair + '|' + r.session);
console.log('demo:', days.length, 'sedute in', path.relative(process.cwd(), dir));
