import { collectAMT } from './amt.js';
import { enrichWatch } from './watch.js';
import { compareModels } from './bayes.js';
import { snapshot, observe, experimentReport } from './observations.js';
import { rateTimeline } from './rate-calendar.js';
// Percorso completo: import CSV -> download fonti -> archivio -> motore -> backtest -> file della dashboard.
import { estimate, bankAgreement, reerAsOf } from './estimate.js';
import { decideCards } from './decide.js';
import { buildTelegram } from './telegram.js';
import { fetchMacroCb, loadMacroCb } from './macrocb.js';
import { intradayReaction } from './dukascopy.js';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, readJson, writeJson, mergeSeries, mergeRecords, loadSeries, listSeries, loadRecords } from './store.js';
import { fetchAll, http, reserveYields } from './sources.js';
import { fetchBankViews, loadBankViews, loadBankViewsMeta, buildBankLayer, HORIZONS } from './bankviews.js';
import { ingestImports, ingestRbnzFiles } from './imports.js';
import { computeAll, driverTimeline } from './engine.js';
import { runBacktest } from './backtest.js';
import { addDays, signalInstant } from './util.js';
import { makeBriefings, recentJournal, saveEdition } from './briefing.js';
import { updateIdeas, scorecard, ideaText, thesisUpdate } from './ideas.js';
import { loadReports } from './reports.js';
import { ratesPremium, mppNotes } from './mpp.js';
import { priceLevels, eventScenarios, conviction, levelNotes } from './quadro.js';
import { flowsSignal, meanRevSignal, STRATEGY_LABEL } from './uor.js';

const args = new Set(process.argv.slice(2));
const cfg = readJson(path.join(ROOT, 'config', 'model.json'));
const src = readJson(path.join(ROOT, 'config', 'sources.json'));
const OUT = process.env.FXB_SITE_OUT ? path.resolve(process.env.FXB_SITE_OUT) : path.join(ROOT, 'site', 'data');
const now = process.env.FXB_NOW || new Date().toISOString();
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** Finestre intraday Dukascopy attorno ai dati macro già usciti (effettivo noto) negli ultimi giorni, una sola volta per annuncio. */
async function fetchMacroIntraday(cfg, src, { now, log }) {
  const conf = src.dukascopy?.intraday; if (!conf) return { source: 'Dukascopy intraday', status: 'non configurato' };
  const have = new Set(loadRecords('macro_intraday').map(r => `${r.ccy}|${r.time_utc}`)), todo = new Map();
  const nowMs = Date.parse(now), minMs = nowMs - conf.maxDays * 864e5;
  for (const m of loadRecords('macro')) {
    const t = Date.parse(m.time_utc); if (!Number.isFinite(t) || m.actual == null || t < minMs || t + (conf.afterMin + 30) * 60e3 > nowMs) continue;
    const key = `${m.ccy}|${new Date(t).toISOString()}`; if (!have.has(key)) todo.set(key, m);
  }
  if (!todo.size) return { source: 'Dukascopy intraday', status: 'ok', message: 'nessun annuncio nuovo da misurare' };
  const got = [], errors = [];
  for (const m of todo.values()) {
    try { const r = await intradayReaction(m.ccy, m.time_utc, cfg.currencies, conf); if (r.pairs.length) got.push({ ...r, fetched_at: new Date().toISOString() }); else errors.push(`${m.ccy} ${m.time_utc}: nessuna barra`); }
    catch (e) { errors.push(`${m.ccy} ${m.time_utc}: ${String(e.message || e).slice(0, 120)}`); }
  }
  if (got.length) mergeRecords('macro_intraday', got, r => `${r.ccy}|${r.time_utc}`);
  log('Dukascopy intraday', got.length, 'annunci misurati', errors.length ? 'errori ' + errors.length : '');
  return { source: 'Dukascopy intraday', status: errors.length && !got.length ? 'errore' : 'ok', rows: got.length, message: errors.length ? errors.join(' · ').slice(0, 300) : `${got.length} annunci misurati a ${conf.afterMin} minuti` };
}

export async function main() {
  const env = process.env;
  const run = env.GITHUB_RUN_ID ? { id: env.GITHUB_RUN_ID, url: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`, event: env.GITHUB_EVENT_NAME, attempt: env.GITHUB_RUN_ATTEMPT } : null;
  const health = { generated_at: now, run, demo: args.has('--demo'), sources: [], imports: [], series: [] };
  health.imports = [...ingestImports({ now, log }), ...await ingestRbnzFiles({ now, log })];

  if (!args.has('--offline')) {
    const lastFx = loadSeries('fx.USD')?.obs.at(-1)?.d;
    const isFirstRun = !lastFx;
    const start = isFirstRun ? src.history_start : addDays(lastFx, -30);
    log('download dal', start, isFirstRun ? '(primo run: storico completo)' : '');
    const yieldStarts = {};
    for (const c of Object.keys(src.yields2y)) {
      const last = loadSeries('y2.' + c)?.obs.at(-1)?.d;
      yieldStarts[c] = last ? addDays(last, -30) : src.history_start;
    }
    for (const c of cfg.currencies) {
      const sr = loadSeries('ois.' + c);
      if (sr && !sr.meta?.imported && !src.front1y?.[c]) { fs.rmSync(path.join(DATA(), 'series', 'ois.' + c + '.json'), { force: true }); log('rimossa serie ois.' + c + ': fonte non più configurata'); }
    }
    const frontStarts = {};
    for (const c of Object.keys(src.front1y || {}).filter(k => !k.startsWith('_'))) {
      const last = loadSeries('ois.' + c)?.obs.at(-1)?.d;
      frontStarts[c] = last ? addDays(last, -30) : src.history_start;
    }
    const gold = loadSeries('ctx.GOLD');
    const goldStart = gold?.meta.bcrpHistoryFrom && gold.obs.length ? addDays(gold.obs.at(-1).d, -30) : null;
    const copper = loadSeries('ctx.COPPER'), copperDuka = copper?.meta?.source?.startsWith('Dukascopy');
    const copperStart = copperDuka && copper.obs.length ? addDays(copper.obs.at(-1).d, -30) : src.history_start;
    const tffLast = loadRecords('cot_tff').map(r => r.report_date).sort().at(-1), tffStart = tffLast ? addDays(tffLast, -35) : src.history_start;
    const got = await fetchAll(cfg, src, { start, yieldStarts, frontStarts, goldStart, copperStart, tffStart, log });
    health.merge = [];
    const received = new Date().toISOString();
    for (const s of got.series) { const r = mergeSeries(s.id, s.meta, s.obs, /^(ctx|y2|ois)\./.test(s.id) ? received : now); health.merge.push({ id: s.id, ...r }); log('serie', s.id, '+' + r.added, r.revised ? `rev ${r.revised}` : '', 'ultima', r.last); }
    if (src.reserve2y?.url) {
      const current = Object.fromEntries(['AUD','NZD','CHF'].map(c=>[c, loadSeries('y2.'+c)]));
      const extra = await reserveYields(src.reserve2y, current, received, http);
      for (const [c,obs] of Object.entries(extra.rows)) {
        const id='y2.'+c, r = mergeSeries(id, {unit:'% annuo',proxy:true,desc:'Rendimento governativo 2 anni '+c}, obs, extra.at);
        health.merge.push({id,...r});
      }
      got.health.push(extra.health);
    }
    if (got.cot.length) mergeRecords('cot', got.cot, r => `${r.ccy}|${r.report_date}`);
    if (got.cotTff?.length) mergeRecords('cot_tff', got.cotTff, r => `${r.ccy}|${r.report_date}`);
    if (got.events.length) {
      // il consenso visto prima dell'evento non viene sovrascritto da letture successive
      const prev = new Map(loadRecords('events').map(e => [e.id, e]));
      mergeRecords('events', got.events.map(e => { const p = prev.get(e.id); return p?.consensus_seen_at ? { ...e, consensus: p.consensus, consensus_seen_at: p.consensus_seen_at } : e; }), e => e.id);
    }
    if (got.retail.length) mergeRecords('retail', got.retail, r => `${r.pair}|${r.time_utc}`);
    health.sources = got.health;
    health.sources.push(await fetchBankViews(src.bank_views, http, log));
    health.sources.push(await fetchMacroCb(src.macro_cb, http, log));
    // effettivi letti la sera: entrano nell'archivio macro con la stessa chiave dell'import CSV
    const MC = loadMacroCb();
    const seenMacro = new Map(loadRecords('macro').map(r=>[[r.ccy,r.indicator,r.period,r.actual,r.previous_revised].join('|'),r.imported_at]));
    if (MC.macro?.length) mergeRecords('macro', MC.macro.map(r => ({ ccy: r.ccy, indicator: r.indicator, period: r.period, time_utc: r.time_utc, consensus: /^Forex Factory, archiviato/.test(r.consensus_source || '') ? r.consensus : null, actual: r.actual, previous: r.previous, previous_revised: r.previous_revised, unit: r.unit, consensus_source: r.consensus_source, source: r.source, imported_at: seenMacro.get([r.ccy,r.indicator,r.period,r.actual,r.previous_revised].join("|")) || now })), r => `${r.ccy}|${r.indicator}|${r.period}`);
    health.sources.push(await fetchMacroIntraday(cfg, src, { now, log }));
  } else health.sources = readJson(path.join(OUT, 'health.json'), {}).sources || [{ source: 'download', status: 'non eseguito', message: 'run offline' }];

  const REP = loadReports();
  const cot = loadRecords('cot').map(record => ({
    ...record, available_at: src.cot.publishOverrides[record.report_date] || record.available_at
  }));
  const cotTff = loadRecords('cot_tff').map(record => ({ ...record, available_at: src.cot.publishOverrides[record.report_date] || record.available_at }));
  const S = { series: {}, cot, cotTff, events: loadRecords('events'), macro: loadRecords('macro'), macroIntraday: loadRecords('macro_intraday'), cbTone: loadMacroCb().cb || [], retail: loadRecords('retail'), amt: loadRecords('amt'), reports: REP.reports };
  health.reports = { count: REP.reports.length, banks: [...new Set(REP.reports.map(r => r.bank))], last: REP.reports.map(r => ({ bank: r.bank, series: r.series, date: r.date, url: r.url, retrieved_at: r.retrieved_at, ideas: (r.ideas || []).length })).slice(-12).reverse(), errors: REP.errors };
  for (const id of listSeries()) {
    const series = loadSeries(id);
    if (series?.obs.length) S.series[id] = series;
  }
  if (!S.series['fx.USD']) log('ATTENZIONE: cambi BCE assenti');

  const sigDir = path.join(DATA(), 'signals'); fs.mkdirSync(sigDir, { recursive: true });
  const prevSignals = lastSignals(sigDir);
  const R = computeAll(S, cfg, { now, prevSignals });
  const sameDay = prevSignals?.[0]?.signal_date === R.asOf && prevSignals?.[0]?.model_version === cfg.version;
  log('segnali', R.signals.length, 'al', R.asOf, sameDay ? '(già registrati per questa seduta)' : '');

  // view delle banche: consenso per valuta e orizzonte, bias di coppia, idee, conferme da tassi e COT
  const t0 = Date.now(); const BT = runBacktest(S, cfg); log('backtest', BT.detail.length, 'righe in', Date.now() - t0, 'ms');
  const G = new Map((BT.grid || []).map(g => [`${g.method}|${g.pair}|${g.h}|${g.regime}`, g]));
  // view delle banche, pricing, score, strategia, scenari e stelle: stessa funzione della ricostruzione storica
  const { BL, BV } = decideCards(R, S, cfg, { now, bankRecords: loadBankViews(), bankMaxAge: src.bank_views?.maxAgeDays, mppMaxAge: src.bank_views?.mppMaxAgeDays ?? 35, G });
  health.bank_views = { count: BV.length, banks: BL.banks, export: loadBankViewsMeta() };
  // contesto (non entra nelle stelle): cambio reale BIS, accordo tra le banche; stima calibrata per le coppie operative
  const calibration = readJson(path.join(ROOT, 'config', 'calibration.json'), null);
  const CAL = !args.has('--demo') && calibration?.model_version === cfg.version && calibration?.trained_through <= R.asOf ? calibration : null;
  const AGR = bankAgreement(BV, R.asOf, src.bank_views?.maxAgeDays);
  for (const c of R.cards) {
    c.reer = { [c.base]: reerAsOf(S.series['reer.' + c.base], R.signalInstant), [c.quote]: reerAsOf(S.series['reer.' + c.quote], R.signalInstant) };
    c.bank_agreement = { [c.base]: AGR[c.base] || null, [c.quote]: AGR[c.quote] || null };
    c.estimate = Object.fromEntries(cfg.horizons.map(h => { const b = c.strategy[h]?.best; return [h, c.strategy[h]?.operativo && b ? estimate({ strategy: b.strategy, h: +h, card: { branches: c.quality[h]?.branches || [], warnings: c.quality[h]?.warnings || [] } }, CAL, now) : null]; }));
  }
  const intraday = !!process.env.FXB_INTRADAY;
  const journalDir = path.join(DATA(), 'briefings');
  const todayRome = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(now));
  const hasFixing = S.series['fx.USD']?.obs.some(o => o.d === R.asOf && o.v > 0 && (!o.avail || o.avail <= now));
  const delay = Date.parse(now)-Date.parse(R.signalInstant);
  const closeWindow = R.asOf===todayRome || (env.GITHUB_EVENT_NAME==='schedule' && delay>=0 && delay<6*3600e3);
  const finalize = hasFixing && !intraday && closeWindow && delay>=0;
  if (finalize && !sameDay && R.signals.some(x => x.method)) fs.appendFileSync(path.join(sigDir, R.asOf.slice(0, 7) + '.jsonl'), R.signals.map(s => JSON.stringify(s)).join('\n') + '\n');
  const cutoff = now < R.signalInstant ? now : R.signalInstant;
  const file = path.join(DATA(), 'amt-auto.json');
  let auctions = readJson(file, {}), charts = null;
  if (cfg.amt.enabled && hasFixing && (closeWindow || (!Object.values(auctions).some(a=>a.day===R.asOf) && delay < 4*864e5)) && !args.has('--offline')) {
    const feed = await collectAMT(R.cards,R.asOf,cutoff,cfg.amt);
    health.sources.push(feed.health);
    charts = Object.fromEntries(Object.entries(feed.results).map(([k, v]) => [k, v.chart]).filter(([, v]) => v));
    auctions = { ...auctions, ...feed.results };
    if (feed.health.rows) writeJson(file,auctions);
  }
  const coverage = enrichWatch(R,S,cfg,BT.signals,auctions,cutoff);
  // grafici dei profili per le coppie qualificate (operative, in osservazione o in dislocazione) a 5 sedute
  if (charts) {
    const sel = R.cards.filter(c => ['active','watch','dislocation'].includes(c.watch?.[5]?.group) && charts[c.pair]);
    writeJson(path.join(OUT,'profiles.json'), { generated_at: now, as_of: R.asOf, pairs: sel.map(c => ({ pair: c.pair, base: c.base, quote: c.quote,
      group: c.watch[5].group, dir: c.watch[5].dir, reason: c.watch[5].reason, method: c.watch[5].method, stars: c.quality?.[5]?.stars ?? null,
      profile: c.auction?.profile || null, read: c.auction?.read || null, chart: charts[c.pair] })) });
  }
  const expPath = path.join(DATA(), 'research-ledger.json');
  let study = readJson(expPath, { trades:[] });
  if (finalize && (!study.through || study.through < R.asOf)) {
    const dir = path.join(DATA(),'observations');
    const daily = path.join(dir,R.asOf+'.json');
    if (!fs.existsSync(daily)) saveEdition(dir,snapshot(R.cards,R.asOf,now,cfg));
    const edition = readJson(daily,null);
    if (!edition || edition.day!==R.asOf || edition.version!==cfg.version) throw new Error('Diario di ricerca incompatibile');
    study = observe(study,edition,R.cards,cfg);
    writeJson(expPath,study);
  }
  const modelTest = compareModels(BT.signals,cfg);
  writeJson(path.join(OUT,'research.json'),{ generated_at:now, as_of:R.asOf, through:study.through||null,
    model:cfg.version, experiments:experimentReport(study,cfg), bayes:modelTest, coverage });
  const options = { day: R.asOf, now, model: cfg.version, horizons: cfg.horizons, finalize, macro: R.macro };
  let briefing = makeBriefings(R.cards, recentJournal(journalDir), options);
  if (briefing.edition && !saveEdition(journalDir, briefing.edition)) briefing = makeBriefings(R.cards, recentJournal(journalDir), options);
  // registro delle idee: si aggiorna solo con il fixing ufficiale della sera (idempotente sullo stesso giorno)
  const ideasPath = path.join(DATA(), 'ideas.json');
  let ledger = readJson(ideasPath, { ideas: [] });
  if (finalize && (!ledger.through || ledger.through < R.asOf)) {
    ledger = updateIdeas(ledger, R.cards, cfg, { day: R.asOf, now, model: cfg.version });
    // la stima si scrive una sola volta, alla nascita dell'idea, prima di conoscerne l'esito (verifica dal vivo)
    for (const x of ledger.ideas) if (!x.estimate && x.signal_day === R.asOf) x.estimate = estimate(x, CAL, now);
    ledger.through = R.asOf;
    writeJson(ideasPath, ledger);
  }
  writeJson(path.join(OUT, 'ideas.json'), { updated_at: ledger.updated_at || null, as_of: R.asOf, official: finalize, rules: ledger.rules || null,
    open: ledger.ideas.filter(x => x.status !== 'chiusa').map(x => { const u = thesisUpdate(x, R.cards.find(c => c.pair === x.pair), cfg, R.signalInstant); const y = { ...x, update: u }; return { ...y, text: ideaText(y) }; }),
    closed: ledger.ideas.filter(x => x.status === 'chiusa').slice(-300).reverse(), scorecard: scorecard(ledger.ideas) });
  // stato delle serie: obsolete, mancanti, proxy
  for (const c of cfg.currencies) for (const id of ['fx.' + c, 'y2.' + c, 'ois.' + c]) {
    if (id === 'fx.EUR') continue;
    const s = S.series[id];
    const last = id.startsWith('fx.') ? s?.obs.at(-1) : rateTimeline(s,id,cfg).filter(o=>o.avail<=cutoff && o.d<=R.asOf).at(-1);
    const lastD = last?.d || null;
    const stale = !lastD || lastD < addDays(R.asOf,-cfg.rateMethods.maxStaleDays);
    const lag = lastD ? busDays(lastD, R.asOf) : null;
    health.series.push({ id, desc: s?.meta.desc || id, source: last?.x?.source || s?.meta.source || null, unit: s?.meta.unit || null, proxy: !!s?.meta.proxy, imported: !!s?.meta.imported, verifica: s?.meta.verifica || null,
      last_obs: lastD, available_at: last?.avail || null, updated: s?.meta.updated || null, count: s?.obs.length || 0, status: !s ? (id.startsWith('ois.') && !src.front1y?.[c] ? 'non usata (2 anni)' : 'mancante') : stale ? 'obsoleto' : 'aggiornato', lag_sessions: lag });
  }
  // RBNZ: il download diretto è bloccato; se le serie importate a mano sono fresche, la fonte non è un errore
  for (const s of health.sources || []) if (/^RBNZ /.test(s.source) && s.status === 'errore') {
    const id = s.source.includes('breve') ? 'ois.NZD' : 'y2.NZD', ser = S.series[id], lag = ser ? busDays(ser.obs.at(-1).d, R.asOf) : null;
    if (ser?.meta?.imported && lag != null && ser.obs.at(-1).d >= addDays(R.asOf,-cfg.rateMethods.maxStaleDays)) Object.assign(s, { status: 'manuale', message: `download automatico bloccato dalla RBNZ; dati dal file caricato a mano, ultimo ${ser.obs.at(-1).d}. Il file va aggiornato prima che superi quattro giorni.` });
    else if (ser?.meta?.imported) Object.assign(s, { message: `download bloccato e file manuale vecchio (ultimo ${ser.obs.at(-1).d}): ricarica hb2-daily-close.xlsx` });
  }
  for (const cc of ['AUD','CHF','NZD']) {
    const item = coverage[cc], download = health.sources.find(x=>x.source.endsWith('2y '+cc));
    if (download && !item.fresh) {
      download.status = 'obsoleto';
      download.message = 'Ultimo dato utilizzabile ' + (item.date || 'assente') + '. ' + (cc==='AUD'?'F2 settimanale, pubblicazione ordinaria il venerdì. ':cc==='CHF'?'Controllare la frequenza della curva SNB. ':'') + (download.message||'');
    }
  }
  const lastCot = Object.values(R.cot).filter(Boolean).map(c => c.report_date).sort().at(-1) || null;
  health.records = { cot_last_report: lastCot, events_next: S.events.filter(e => e.time_utc > now).length, macro_releases: S.macro.length, retail_last: S.retail.map(r => r.time_utc).sort().at(-1) || null, amt_levels: R.cards.filter(c=>c.auction?.profile).length, amt_triggers: R.cards.filter(c=>c.auction?.read?.dir).length };
  const prevH = readJson(path.join(OUT, 'health.json'), {}); health.imports = [...health.imports, ...(prevH.imports || [])].slice(0, 50);

  // integrità: nessuna osservazione, COT o report duplicato
  const dup = arr => arr.length - new Set(arr).size;
  health.integrity = { duplicate_obs: Object.values(S.series).reduce((a, x) => a + dup(x.obs.map(o => o.d)), 0), duplicate_cot: dup(S.cot.map(r => r.ccy + r.report_date)), duplicate_reports: dup(S.reports.map(r => r.id)), duplicate_events: dup(S.events.map(e => e.id)) };
  for (const c of ['SP500', 'VIXCLS', 'DCOILWTICO', 'COPPER', 'GOLD']) {
    const s = S.series['ctx.' + c], last = s && driverTimeline(s).at(-1);
    health.series.push({ id: 'ctx.' + c, desc: s?.meta.desc || c, source: s?.meta.source || null, unit: s?.meta.unit || null, last_obs: last?.d || null, available_at: last?.avail || null, updated: s?.meta.updated || null, count: s?.obs.length || 0, status: !last ? 'mancante' : busDays(last.d, R.asOf) > 3 ? 'obsoleto' : 'aggiornato' });
  }

  fs.mkdirSync(path.join(OUT, 'pairs'), { recursive: true });
  const rows = R.cards.map(c => ({ pair: c.pair, base: c.base, quote: c.quote, method: c.method, method_label: c.method_label, driver: c.driver, updated: c.rates_obs_date, divergent: c.divergent,
    h: Object.fromEntries(cfg.horizons.map(h => [h, { status: c.horizons[h].status, D: c.horizons[h].D, delta: c.horizons[h].delta, z: c.horizons[h].z }])),
    briefings: Object.fromEntries(Object.entries(c.briefings).filter(([, b]) => b.record).map(([h, b]) => [h, {
      active: b.active, state: b.record.state, reason: b.record.reason, action: b.action, due: b.record.window.due, remaining: b.remaining,
      change: b.record.change, opened_at: b.record.opened_at, levels: b.record.levels, fallback: b.record.fallback
    }])),
    watch: c.watch, auction:c.auction, macro_regime:c.macro_regime, matched_rates:c.matched_rates, quality: c.quality, strategy: c.strategy, estimate: c.estimate, reer: c.reer, bank_agreement: c.bank_agreement, levels: c.levels, scenarios: c.scenarios.filter(e => e.top).slice(0, 3),
    score: c.score, mpp: c.mpp?.pair_score ?? null, regime_uor: c.uor?.regime || null, flows: c.uor ? Object.fromEntries(cfg.horizons.map(h => [h, c.uor.flows[h]])) : null, driver_broken: !!c.uor?.driver?.broken,
    next_event: c.events.filter(e => !e.none).sort((a, b) => a.time_utc.localeCompare(b.time_utc))[0] || null,
    banks: (c.banks || []).filter(x => x.idea && x.idea.status !== 'chiusa' && !x.stale).map(x => ({ bank: x.bank, dir: x.idea.pair_dir, status: x.idea.status, date: x.date })),
    bank: Object.fromEntries(HORIZONS.map(h => [h, BL.pairs[c.pair].bias[h]])),
    bank_ideas: BL.pairs[c.pair].ideas.open.map(i => ({ bank: i.bank, dir: i.pair_dir, status: i.status, source: i.source || 'discrezionale', date: i.report_date })) }));
  // cosa è cambiato rispetto all'aggiornamento precedente
  const prevL = readJson(path.join(OUT, 'latest.json'), null);
  if (prevL && !prevL.demo && !args.has('--demo')) {
    const pm = new Map(prevL.rows.map(r => [r.pair, r]));
    const ch = { from: { generated_at: prevL.generated_at, as_of: prevL.as_of, run: prevH.run || null }, to: { generated_at: now, as_of: R.asOf, run: health.run },
      status_changes: [], big_moves: [], new_obs: (health.merge || []).filter(m => m.added || m.revised).map(m => ({ id: m.id, added: m.added, revised: m.revised, last: m.last })),
      cot: { from: prevH.records?.cot_last_report || null, to: health.records.cot_last_report },
      reports_added: health.reports.last.filter(r => !(prevH.reports?.last || []).some(p => p.bank === r.bank && p.date === r.date && p.series === r.series)),
      events_next: { from: prevH.records?.events_next ?? null, to: health.records.events_next }, integrity: health.integrity };
    for (const r of rows) { const p = pm.get(r.pair); if (!p) continue; for (const h of cfg.horizons) { if (p.h[h]?.status !== r.h[h].status) ch.status_changes.push({ pair: r.pair, h, from: p.h[h]?.status, to: r.h[h].status, z_from: p.h[h]?.z, z_to: r.h[h].z }); else if (p.h[h]?.z != null && r.h[h].z != null && Math.abs(r.h[h].z - p.h[h].z) >= 0.25) ch.big_moves.push({ pair: r.pair, h, z_from: p.h[h].z, z_to: r.h[h].z, D_from: p.h[h].D, D_to: r.h[h].D }); } }
    writeJson(path.join(OUT, 'changes.json'), ch);
    const hist = readJson(path.join(OUT, 'changes_history.json'), []); hist.unshift({ at: now, as_of: R.asOf, status_changes: ch.status_changes.length, new_obs: ch.new_obs.reduce((a, x) => a + x.added, 0), reports_added: ch.reports_added.length, run: health.run?.url || null }); writeJson(path.join(OUT, 'changes_history.json'), hist.slice(0, 60));
  }
  const latestOut = { generated_at: now, as_of: R.asOf, month_end: R.month_end || null, surprise: R.surprise || null, terms_of_trade: R.terms_of_trade || null, cb_tone: R.cb_tone || null, signal_instant: R.signalInstant, briefing: briefing.schedule, coverage, model: { version: cfg.version, grid_costs_estimated: !!cfg.costs, horizons: cfg.horizons, volWindow: cfg.volWindow, minVolObs: cfg.minVolObs, thresholds: cfg.thresholds, allowProxy: cfg.rateMethods.allowProxy }, demo: args.has('--demo'), intraday: intraday || delay<0, rows, cot: R.cot, uor: R.uor };
  writeJson(path.join(OUT, 'latest.json'), latestOut);
  for (const c of R.cards) writeJson(path.join(OUT, 'pairs', c.pair + '.json'), { generated_at: now, as_of: R.asOf, model_version: cfg.version, demo: args.has('--demo'), ...c, bank_layer: BL.pairs[c.pair] });
  writeJson(path.join(OUT, 'banks.json'), { generated_at: now, as_of: BL.as_of, count: BL.count, banks: BL.banks, currencies: BL.currencies, horizons: HORIZONS, export: loadBankViewsMeta() });
  try { writeJson(path.join(OUT, 'telegram.json'), buildTelegram(latestOut, S, { now, banks: BL.currencies })); } catch (e) { console.warn('Bozze Telegram non generate:', e.message); }
  if (CAL) writeJson(path.join(OUT, 'calibration.json'), { ...CAL, live: { ...CAL.live, wP: undefined, wR: undefined } });
  else writeJson(path.join(OUT,'calibration.json'), {unavailable:true});
  writeJson(path.join(OUT, 'backtest.json'), { ...BT, signals: undefined, demo: args.has('--demo') });
  writeJson(path.join(OUT, 'health.json'), health);
  log('dashboard aggiornata in', path.relative(ROOT, OUT) || OUT);
  const failed = health.sources.filter(x => x.status === 'errore').length;
  if (failed) log(`ATTENZIONE: ${failed} fonti in errore, dettagli in Fonti e dati`);
  return { R, BT, health };
}
export function lastSignals(dir) {
  const f = fs.readdirSync(dir).filter(x => x.endsWith('.jsonl')).sort().at(-1); if (!f) return null;
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  const last = lines.at(-1);
  return lines.filter(l => l.generated_at === last.generated_at && l.model_version === last.model_version && l.signal_date === last.signal_date);
}
function busDays(a, b) { let n = 0, d = a; while (d < b && n < 60) { d = addDays(d, 1); const w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w > 0 && w < 6) n++; } return n; }

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1); });
