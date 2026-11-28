// Report istituzionali: file JSON in data/reports/ (uno per report), scritti dall'attività di lettura automatica.
// Contengono solo sintesi riformulate e fatti (coppia, direzione, stato), sempre con fonte, data, link e orizzonte.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store.js';

const CCY = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function validateReport(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['non è un oggetto JSON'];
  for (const k of ['bank', 'title', 'date', 'url', 'retrieved_at']) if (!r[k]) e.push(`campo ${k} mancante`);
  if (r.date && !isDate(r.date)) e.push('date deve essere AAAA-MM-GG');
  if (r.url && !/^https:\/\//.test(r.url)) e.push('url deve essere https');
  for (const i of r.ideas || []) {
    if (!/^[A-Z]{6}$/.test(i.pair || '') || !CCY.includes(i.pair.slice(0, 3)) || !CCY.includes(i.pair.slice(3))) e.push('idea con coppia non G10: ' + i.pair);
    if (!['long', 'short'].includes(i.direction)) e.push('idea ' + i.pair + ': direction long|short');
    if (!['nuova', 'confermata', 'chiusa'].includes(i.status_declared)) e.push('idea ' + i.pair + ': status_declared nuova|confermata|chiusa');
  }
  for (const [c, v] of Object.entries(r.views || {})) { if (!CCY.includes(c)) e.push('view su valuta non G10: ' + c); if (v.bias != null && ![-2, -1, 0, 1, 2].includes(v.bias)) e.push('view ' + c + ': bias da -2 a 2'); }
  for (const t of r.theses || []) { if (!t.text) e.push('tesi senza testo'); if (!t.horizon) e.push('tesi senza orizzonte: usare "non dichiarato" se il report non lo indica'); }
  return e;
}

/** Legge tutti i report validi, un solo record per id (banca|tipo|data). */
export function loadReports() {
  const dir = path.join(DATA(), 'reports'); const out = new Map(), errors = [];
  let files = []; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return { reports: [], errors }; }
  for (const f of files) {
    let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (x) { errors.push({ file: f, errors: ['JSON non valido'] }); continue; }
    const e = validateReport(r); if (e.length) { errors.push({ file: f, errors: e }); continue; }
    const id = `${r.bank}|${r.series || r.title}|${r.date}`;
    out.set(id, { ...r, id, file: f });
  }
  return { reports: [...out.values()].sort((a, b) => a.date.localeCompare(b.date)), errors };
}

const dirOfIdea = (i, pair) => i.pair === pair ? (i.direction === 'long' ? 1 : -1) : i.pair === pair.slice(3) + pair.slice(0, 3) ? (i.direction === 'long' ? -1 : 1) : 0;

/** Lettura dei report per una coppia: idee dirette, view sulle due valute, stato nuova/confermata, tesi con fonte. */
export function reportsForPair(reports, pair, asOf, maxAgeDays = 21) {
  const b = pair.slice(0, 3), q = pair.slice(3);
  const banks = [...new Set(reports.map(r => r.bank))];
  const out = [];
  for (const bank of banks) {
    const rs = reports.filter(r => r.bank === bank && r.date <= asOf).sort((x, y) => x.date.localeCompare(y.date));
    const last = rs.at(-1); if (!last) continue;
    const age = Math.round((Date.parse(asOf) - Date.parse(last.date)) / 864e5);
    const idea = (last.ideas || []).find(i => dirOfIdea(i, pair));
    let ideaOut = null;
    if (idea) {
      const d = dirOfIdea(idea, pair);
      // data di apertura: risale i report precedenti finché la stessa idea compare come nuova o confermata
      let opened = idea.status_declared === 'nuova' ? last.date : null;
      if (idea.status_declared === 'confermata') {
        for (let k = rs.length - 2; k >= 0; k--) { const p = (rs[k].ideas || []).find(i => i.pair === idea.pair && i.direction === idea.direction && i.status_declared !== 'chiusa'); if (!p) break; opened = rs[k].date; if (p.status_declared === 'nuova') break; }
      }
      ideaOut = { pair: idea.pair, direction: idea.direction, pair_dir: d, status: idea.status_declared, opened, entry: idea.entry ?? null, target: idea.target ?? null, stop: idea.stop ?? null, horizon: idea.horizon || 'non dichiarato',
        status_text: idea.status_declared === 'nuova' ? `nuova nel report del ${it(last.date)}` : idea.status_declared === 'chiusa' ? `chiusa nel report del ${it(last.date)}` : opened && opened !== last.date ? `confermata, aperta il ${it(opened)}` : 'confermata (apertura non in archivio)' };
    }
    const vb = last.views?.[b]?.bias, vq = last.views?.[q]?.bias;
    const implied = vb != null && vq != null ? Math.sign(vb - vq) : vb != null ? Math.sign(vb) : vq != null ? -Math.sign(vq) : 0;
    const theses = (last.theses || []).filter(t => !t.scope?.length || t.scope.some(s => s === b || s === q || s === pair));
    if (!ideaOut && !theses.length && vb == null && vq == null) continue;
    out.push({ bank, series: last.series || last.title, date: last.date, url: last.url, retrieved_at: last.retrieved_at, age_days: age, stale: age > maxAgeDays,
      idea: ideaOut, views: { [b]: last.views?.[b] || null, [q]: last.views?.[q] || null }, implied_dir: ideaOut ? ideaOut.pair_dir : implied, theses });
  }
  return out;
}
const it = d => d.split('-').reverse().join('/');

/** Dove la lettura della banca diverge da tassi e COT. */
export function divergences(bankRead, horizons, H, cotB, cotQ) {
  const out = [], agree = [];
  const bd = bankRead.idea && bankRead.idea.status !== 'chiusa' ? bankRead.idea.pair_dir : bankRead.implied_dir;
  if (!bd) return { out, agree };
  const lab = bd > 0 ? 'rialzista' : 'ribassista';
  for (const h of horizons) {
    const st = H[h]?.status; if (!st || st === 'dati_insufficienti') continue;
    const rd = st === 'rialzista' ? 1 : st === 'ribassista' ? -1 : 0;
    if (rd === bd) agree.push(`Tassi a ${h} sedute ${st}, come la banca.`);
    else if (rd === 0) out.push(`Tassi a ${h} sedute neutrali (z ${H[h].z ?? '–'}): il repricing non conferma ancora la lettura ${lab} della banca.`);
    else out.push(`Tassi a ${h} sedute ${st} (differenziale ${H[h].delta > 0 ? '+' : ''}${H[h].delta} bp, z ${H[h].z}): opposti alla lettura ${lab} della banca.`);
  }
  if (cotB && cotQ && cotB.prev_net_pct_oi != null && cotQ.prev_net_pct_oi != null) {
    const flow = (cotB.net_pct_oi - cotB.prev_net_pct_oi) - (cotQ.net_pct_oi - cotQ.prev_net_pct_oi);
    const txt = `flussi COT della settimana al ${it(cotB.report_date)} ${flow > 0 ? 'a favore di ' + cotB.ccy : 'a favore di ' + cotQ.ccy} (${flow > 0 ? '+' : ''}${flow.toFixed(1)} pt di OI netto)`;
    if (Math.sign(flow) === bd) agree.push('COT: ' + txt + ', coerenti con la banca.'); else if (flow) out.push('COT: ' + txt + ', contrari alla lettura della banca.');
    const fav = bd > 0 ? cotB : cotQ, unf = bd > 0 ? cotQ : cotB;
    if (fav.percentile >= 90) out.push(`COT: posizionamento long su ${fav.ccy} già al ${fav.percentile}° percentile: spazio ridotto per la tesi.`);
    if (unf.percentile <= 10) out.push(`COT: short su ${unf.ccy} al ${unf.percentile}° percentile: tesi affollata.`);
  }
  return { out, agree };
}
