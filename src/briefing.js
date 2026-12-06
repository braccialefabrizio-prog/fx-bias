import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { addDays, zonedToUtc } from './util.js';

const romeDay = at => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(at));
const number = (v, digits = 2) => new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(v);
const side = dir => dir > 0 ? 'long' : 'short';
const finished = state => state === 'Finestra conclusa' || state === 'Ritirata';
const easterByYear = new Map();

// Calendario in euro di T2: https://www.ecb.europa.eu/paym/target/t2/html/index.it.html
function easterSunday(y) {
  if (!easterByYear.has(y)) {
    // Computo gregoriano di Meeus/Jones/Butcher.
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
    const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
    easterByYear.set(y, new Date(Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1)).toISOString().slice(0, 10));
  }
  return easterByYear.get(y);
}
function isFixingDay(day) {
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  if (!weekday || weekday === 6 || ['01-01', '05-01', '12-25', '12-26'].includes(day.slice(5))) return false;
  const easter = easterSunday(+day.slice(0, 4));
  return day !== addDays(easter, -2) && day !== addDays(easter, 1);
}
function afterFixings(day, count) {
  while (count > 0) { day = addDays(day, 1); if (isFixingDay(day)) count--; }
  return day;
}
export function reviewWindow(signalDay, seenAt, h) {
  const today = romeDay(seenAt);
  let first = afterFixings(signalDay, 1);
  if (first < today || (first === today && seenAt >= zonedToUtc(today, '16:00', 'Europe/Rome'))) {
    first = isFixingDay(today) && seenAt < zonedToUtc(today, '16:00', 'Europe/Rome') ? today : afterFixings(today, 1);
  }
  return { first, due: afterFixings(first, h) };
}
function sessionsLeft(window, day, h) {
  if (day <= window.first) return h;
  let left = 0;
  for (let d = day; d < window.due;) { d = addDays(d, 1); if (isFixingDay(d)) left++; }
  return left;
}
export function nextReview(at) {
  const today = romeDay(at);
  for (const day of [today, addDays(today, 1)]) {
    const dow = new Date(day + 'T12:00:00Z').getUTCDay();
    const times = dow > 0 && dow < 6 ? ['16:30', '22:45'] : ['22:45'];
    for (const time of times) {
      const stamp = zonedToUtc(day, time, 'Europe/Rome');
      if (stamp > at) return { at: stamp, intraday: time === '16:30' };
    }
  }
}

function rationale(c, h, k) {
  const favored = k.dir > 0 ? c.base : c.quote;
  const other = k.dir > 0 ? c.quote : c.base;
  if (k.strategy === 'disloc') {
    const gap = c.uor?.signals?.disloc_detail;
    const drivers = gap?.drivers?.join(', ');
    const period = Number.isInteger(gap?.lookback) ? `In ${gap.lookback} sedute il cambio` : 'Il cambio';
    const movement = Number.isFinite(gap?.actual_pct) && Number.isFinite(gap?.implied_pct)
      ? ` ${period} ha segnato ${number(gap.actual_pct)}%, contro ${number(gap.implied_pct)}% implicito nei driver (${drivers || 'modello della coppia'}).`
      : '';
    const distance = Number.isFinite(gap?.z) ? ` Lo scarto vale ${number(Math.abs(gap.z))} volte la variazione assoluta media del cambio.` : '';
    return `Il cambio è ${k.dir > 0 ? 'sotto' : 'sopra'} il valore indicato dai driver.${movement}${distance} La tesi è un rientro dello scarto a favore di ${favored} rispetto a ${other}.`;
  }
  if (k.strategy === 'shock') {
    return `In una seduta il differenziale ${c.base} meno ${c.quote} ha registrato un forte ${k.dir > 0 ? 'aumento' : 'calo'}. Il cambio si è mosso nella stessa direzione. La strategia segue la reazione a favore di ${favored} rispetto a ${other}.`;
  }
  if (k.strategy === 'cot') {
    return `La variazione a quattro settimane del posizionamento netto degli speculatori, in percentuale dell’open interest, favorisce ${favored} rispetto a ${other} nei dati COT disponibili. La strategia segue questo spostamento.`;
  }
  if (k.strategy === 'media') {
    const move = c.uor?.flows?.[5]?.roney;
    const extent = Number.isFinite(move) ? ` di ${number(Math.abs(move))} volte la variazione assoluta media a 5 sedute` : '';
    return `Il cambio è in range. Nelle ultime 5 sedute è ${k.dir > 0 ? 'sceso' : 'salito'}${extent}. La tesi è un ${k.dir > 0 ? 'recupero' : 'rientro verso il basso'} all’interno del range.`;
  }
  if (k.strategy === 'flussi') {
    const move = c.uor?.flows?.[20]?.roney;
    const extent = Number.isFinite(move) ? `, pari a ${number(Math.abs(move))} volte la variazione assoluta media a 20 sedute` : '';
    return `La strategia segue il ${k.dir > 0 ? 'rialzo' : 'ribasso'} del cambio negli ultimi 20 fixing${extent}. La tesi è che ${k.dir > 0 ? c.base : c.quote} continui a prevalere su ${k.dir > 0 ? c.quote : c.base}.`;
  }
  if (k.strategy !== 'proxy2y' && k.strategy !== 'ois') return `La griglia seleziona ${k.label} a favore di ${favored} rispetto a ${other}.`;
  const d = c.horizons[h].delta, change = Number.isFinite(d) ? ` di ${number(Math.abs(d), 1)} punti base` : '';
  const instrument = k.strategy === 'ois' ? 'tassi a breve a 1 anno (OIS dove disponibile)' : 'rendimenti governativi a 2 anni usati come proxy';
  return `Il differenziale ${c.base} meno ${c.quote} si è ${k.dir > 0 ? 'alzato' : 'ridotto'}${change} in ${h} sedute (${instrument}). Questo movimento sostiene ${k.dir > 0 ? c.base : c.quote} nella lettura del modello.`;
}
function marketContext(c, h, macro) {
  const parts = [];
  const horizon = +h === 5 ? 'tattico' : 'm1_3', bank = c.bank_bias?.[horizon];
  if (bank?.n > 0 && bank.basis && bank.label !== 'dati_insufficienti') parts.push(`Il consenso ${horizon === 'tattico' ? 'tattico' : 'a 1–3 mesi'} delle banche sulla coppia è ${bank.label} (${bank.basis}).`);
  const a = c.cot?.[c.base], b = c.cot?.[c.quote];
  if (a?.report_date && a.report_date === b?.report_date && [a,b].every(v => Number.isFinite(v.net_pct_oi) && Number.isFinite(v.prev_net_pct_oi))) {
    const change = v => new Intl.NumberFormat('it-IT', { signDisplay: 'exceptZero', maximumFractionDigits: 1 }).format(v.net_pct_oi - v.prev_net_pct_oi);
    const date = a.report_date.split('-').reverse().join('/');
    parts.push(`Nel COT del ${date} la posizione netta degli speculatori è variata di ${change(a)} punti di open interest per ${c.base} e di ${change(b)} per ${c.quote}.${a.proxy || b.proxy ? ' Almeno una valuta usa una proxy COT.' : ''}`);
  }
  const releases = [...(macro?.[c.base] || []), ...(macro?.[c.quote] || [])]
    .filter(v => Number.isFinite(v.actual) && Number.isFinite(v.consensus))
    .sort((a,b) => Date.parse(b.time_utc) - Date.parse(a.time_utc));
  if (releases.length) {
    const latest = releases[0], at = Date.parse(latest.time_utc);
    const simultaneous = releases.filter(r => Date.parse(r.time_utc) === at);
    for (const ccy of [c.base, c.quote]) {
      const local = simultaneous.filter(r => r.ccy === ccy);
      if (!local.length) continue;
      const details = local.map(r => `${r.indicator} ${number(r.actual)} contro ${number(r.consensus)} atteso${r.unit ? ' (' + r.unit + ')' : ''}`);
      const mixed = local.some(r => r.tone === 'hawkish') && local.some(r => r.tone === 'dovish');
      parts.push(`Dati ${ccy} del ${latest.time_utc.slice(0, 10).split('-').reverse().join('/')}. ${details.join(', ')}.${mixed ? ' Le sorprese hanno segno opposto.' : ''}`);
    }
  }
  return parts;
}

function lastFixing(c, day) {
  const chart = c.chart;
  for (let i = (chart?.dates.length || 0) - 1; i >= 0; i--) {
    if (chart.dates[i] <= day && Number.isFinite(chart.price[i]) && chart.price[i] > 0) return { day: chart.dates[i], price: chart.price[i] };
  }
  return null;
}
function priceState(dir, levels, fix) {
  if (!levels || !fix) return 'In osservazione';
  if (dir > 0 ? fix.price >= levels.up : fix.price <= levels.down) return 'Confermata dal fixing';
  if (dir > 0 ? fix.price <= levels.down : fix.price >= levels.up) return 'In dubbio';
  return 'In osservazione';
}
function instructions(record) {
  switch (record.state) {
    case 'Finestra conclusa': return 'Riesamina l’idea a fine finestra. Per prolungarla serve una nuova selezione della griglia.';
    case 'Ritirata': return 'La griglia ha ritirato la selezione. Rivaluta l’eventuale esposizione e attendi una nuova idea operativa.';
    case 'Dati da aggiornare': return 'Attendi il fixing o gli input mancanti prima di rivalutare la tesi.';
    case 'In dubbio': return 'Il fixing ha oltrepassato il livello contrario. Riesamina la tesi e la reazione del prezzo prima di cercare un nuovo ingresso.';
    case 'Confermata dal fixing': return 'Il fixing ha confermato la direzione. Al prossimo controllo verifica la tenuta del livello e della strategia selezionata.';
    default:
      if (record.strategy === 'disloc') return 'Al prossimo fixing confronta il movimento del cambio con quello implicito nei driver. Verifica se lo scarto si sta chiudendo e se i driver restano concordi.';
      if (record.strategy === 'shock') return 'Al prossimo fixing verifica se il cambio mantiene il movimento successivo allo shock. Nel riesame serale controlla se il differenziale ha riassorbito il salto.';
      if (record.strategy === 'cot') return 'Segui il cambio ai fixing intermedi. Alla pubblicazione del prossimo COT verifica se il flusso a quattro settimane si è mantenuto o invertito.';
      if (record.strategy === 'media') return 'Sul grafico AMT cerca il rientro e l’accettazione nel valore. Se il cambio esce dal range, riesamina l’ipotesi di rientro.';
      if (record.strategy === 'flussi') return 'Controlla se il prossimo fixing mantiene la direzione del movimento a 20 sedute e se i flussi superano ancora la soglia.';
      if (record.strategy === 'proxy2y' || record.strategy === 'ois') return 'Al prossimo fixing confronta il prezzo con i livelli iniziali. Nel giro serale verifica se il differenziale continua a sostenere la tesi.';
      return 'Al prossimo fixing confronta il prezzo con i livelli iniziali e controlla se la griglia seleziona ancora la strategia.';
  }
}
function describeChange(current, prior, reopening) {
  if (reopening) {
    if (!prior || finished(prior.state)) return 'Prima osservazione di questa idea.';
    if (prior.model !== current.model) return 'Nuova valutazione dopo il cambio di versione del modello.';
    return `La griglia sostituisce la precedente idea ${side(prior.dir)} basata su ${prior.label.toLowerCase()}.`;
  }
  const changes = [];
  if (current.state !== prior.state) changes.push(`Stato passato da «${prior.state}» a «${current.state}».`);
  if (current.conviction !== prior.conviction) changes.push(`Convinzione da ${prior.conviction} a ${current.conviction}.`);
  if (prior.catalyst && prior.catalyst.time_utc <= current.observed_at && prior.catalyst.time_utc > prior.observed_at) changes.push(`È passato l’orario di ${prior.catalyst.ccy} ${prior.catalyst.title}. Controlla l’effettivo e la reazione del cambio.`);
  if (current.score !== prior.score) changes.push(`Score da ${prior.score} a ${current.score}.`);
  if (current.regime !== prior.regime && current.regime) changes.push(`Regime attuale ${current.regime}.`);
  return changes.join(' ') || 'Direzione, convinzione e livelli di riferimento invariati.';
}
function observe(c, h, prior, sameDay, ctx) {
  const { day, now, model } = ctx, st = c.strategy?.[h], k = st?.operativo ? st.best : null;
  const fix = lastFixing(c, day), fresh = fix?.day === day;
  if (!k) {
    if (!prior || finished(prior.state)) return sameDay && prior ? prior : null;
    const needsRates = ['proxy2y','ois'].includes(prior.strategy) && c.horizons?.[h]?.status === 'dati_insufficienti';
    const missing = !fresh || needsRates;
    const state = day >= prior.window.due ? 'Finestra conclusa' : missing ? 'Dati da aggiornare' : 'Ritirata';
    const change = state === 'Ritirata' ? 'La strategia non supera più i criteri di selezione.' : state === 'Finestra conclusa' ? 'Raggiunta la data di riesame della tesi iniziale.' : 'La tesi precedente attende dati sufficienti per il riesame.';
    return { ...prior, observed_at: now, state, fix, change };
  }
  const same = prior && prior.strategy === k.strategy && prior.dir === k.dir && prior.model === model;
  const continuing = same && (!finished(prior.state) || (sameDay && prior.state === 'Finestra conclusa'));
  const origin = continuing ? prior : { opened_at: now, window: reviewWindow(day, now, h), levels: fresh && c.levels?.ref_date === day ? c.levels : null };
  const state = day >= origin.window.due ? 'Finestra conclusa' : !fresh ? 'Dati da aggiornare' : priceState(k.dir, origin.levels, fix);
  const catalyst = c.scenarios?.find(e => e.time_utc > now && e.time_utc.slice(0,10) <= origin.window.due);
  const rec = { observed_at: now, catalyst: catalyst ? { ccy: catalyst.ccy, title: catalyst.title, time_utc: catalyst.time_utc } : null, opened_at: origin.opened_at, window: origin.window, levels: origin.levels || (fresh && c.levels?.ref_date === day ? c.levels : null), model, strategy: k.strategy, label: k.label, dir: k.dir,
    conviction: c.quality[h].level, score: k.score, edge: k.edge, n: k.n, fallback: k.fallback, regime: st.regime, state, fix, reason: rationale(c, h, k) };
  rec.change = describeChange(rec, prior, !continuing);
  // Un retry conserva l'annotazione originale se non porta novità.
  if (sameDay && continuing && rec.catalyst?.time_utc === prior.catalyst?.time_utc &&
      ['state','conviction','score','regime'].every(key => rec[key] === prior[key])) rec.change = prior.change;
  return rec;
}

// Un file immutabile per fixing ufficiale. Il link esclusivo rende innocui retry e scritture simultanee.
export function recentJournal(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(-28).map(n => JSON.parse(fs.readFileSync(path.join(dir,n), 'utf8')));
}
export function saveEdition(dir, edition) {
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, '.' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, JSON.stringify(edition));
    try { fs.linkSync(temp, path.join(dir, edition.day + '.json')); }
    catch (e) { if (e.code !== 'EEXIST') throw e; return false; }
    return true;
  } finally { fs.rmSync(temp, { force: true }); }
}
export function makeBriefings(cards, journal, { day, now, model, horizons, finalize, macro }) {
  const last = journal.filter(e => e.day <= day).at(-1), sameDay = last?.day === day;
  const archive = finalize && !sameDay && !(journal.at(-1)?.day > day);
  const edition = { day, at: now, model, entries: {} };
  const mode = !finalize ? 'Anteprima' : sameDay ? 'Riesame dello stesso fixing' : archive ? 'Edizione confermata' : 'Dati arretrati';
  const schedule = { mode, next: nextReview(now), last_official: archive ? now : last?.at || null };
  for (const c of cards) {
    c.briefings = {};
    for (const h of horizons) {
      const key = `${c.pair}/${h}`, prior = last?.entries[key];
      const rec = observe(c, h, prior, sameDay, { day, now, model });
      const timeline = journal.filter(e => e.day <= day && e.entries[key]).slice(-5).map(e => {
        const v = e.entries[key]; return { day: e.day, at: e.at, state: v.state, dir: v.dir, strategy: v.label, conviction: v.conviction, score: v.score, change: v.change };
      });
      if (!rec && !timeline.length) continue;
      if (rec) edition.entries[key] = rec;
      if (rec && archive) timeline.push({ day, at: now, state: rec.state, dir: rec.dir, strategy: rec.label, conviction: rec.conviction, score: rec.score, change: rec.change });
      const active = !!c.strategy?.[h]?.operativo && rec && !finished(rec.state) && rec.state !== 'Dati da aggiornare';
      c.briefings[h] = { active, record: rec, history: timeline.slice(-5), action: rec ? instructions(rec) : null,
        remaining: rec ? sessionsLeft(rec.window, day, h) : null, context: active ? marketContext(c, h, macro) : [] };
    }
  }
  return { schedule, edition: archive ? edition : null };
}
