import { addDays, round } from './util.js';
import { profileBars } from './dukascopy.js';

const step = 15*60000;
const midnight = day => Date.parse(day + 'T00:00:00Z');
export function priorSession(day) {
  let prev = addDays(day, -1);
  while ([0,6].includes(new Date(midnight(prev)).getUTCDay())) prev = addDays(prev,-1);
  return prev;
}

function cleanBars(raw, from, end) {
  const byTime = new Map();
  for (const b of raw) {
    if (!Number.isFinite(b.t) || b.t < from || b.t % step || b.t + step > end) continue;
    if (![b.open,b.low,b.high,b.close].every(p => Number.isFinite(p) && p > 0) ||
        b.low > Math.min(b.open,b.close) || b.high < Math.max(b.open,b.close)) continue;
    byTime.set(b.t,b);
  }
  return [...byTime.values()].sort((a,b)=>a.t-b.t);
}

/* Sedute FX alla maniera del mercato: dalle 17:00 di New York alle 17:00 del giorno dopo, con l'ora legale americana.
   La seduta prende la data del giorno in cui chiude. */
const nyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const nyParts = t => Object.fromEntries(nyFmt.formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, +x.value]));
const nyOffset = t => { const p = nyParts(t); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 60000) * 60000; };
export const sessionKey = t => { const p = nyParts(t + 7 * 3600e3); return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`; };
/** Istante d'inizio della seduta `day`: le 17:00 di New York del giorno di calendario precedente. */
export function sessionStart(day) {
  const guess = Date.parse(addDays(day, -1) + 'T17:00:00Z');
  return guess - nyOffset(guess - nyOffset(guess));
}

/** Sedute complete (OHLC) costruite dalle barre M15, escluse quelle corte (festivi, domenica sera). */
export function sessionsFromBars(raw, before, minBars = 40) {
  const by = new Map();
  for (const b of cleanBars(raw, 0, before)) { const k = sessionKey(b.t); (by.get(k) || by.set(k, []).get(k)).push(b); }
  return [...by.entries()].filter(([, bs]) => bs.length >= minBars).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([key, bs]) => ({
    key, from: bs[0].t, to: bs.at(-1).t + step, o: bs[0].open, c: bs.at(-1).close, h: Math.max(...bs.map(b => b.high)), l: Math.min(...bs.map(b => b.low)), bars: bs.length }));
}

/**
 * Equilibrio: dall'ultima seduta chiusa si torna indietro finché le sedute ruotano nella stessa zona:
 * - la sovrapposizione tra la seduta e la zona accumulata copre almeno `overlap` del più stretto dei due range;
 * - la seduta non allarga la zona di più di `expand` volte il range mediano delle sedute (in un trend lento le sedute
 *   si sovrappongono, ma ognuna sposta la zona: è questo che distingue un trend da una rotazione).
 * La prima seduta che non rispetta le due condizioni ferma la ricerca; entra nel profilo solo se chiude nel cuore della zona
 * (è il movimento che si è fermato e ha avviato l'equilibrio, come quando si ancora il profilo a mano).
 */
export function findBalance(days, cfg = {}) {
  const overlap = cfg.overlap ?? 0.5, expand = cfg.expand ?? 0.5, max = cfg.maxSessions ?? 10;
  if (!days.length) return null;
  const ranges = days.slice(-Math.max(max, 5)).map(d => d.h - d.l).sort((a, b) => a - b), med = ranges[Math.floor(ranges.length / 2)];
  let k = days.length - 1, lo = days[k].l, hi = days[k].h, origin = false;
  for (let j = k - 1; j >= 0 && days.length - j <= max; j--) {
    const s = days[j], ov = (Math.min(hi, s.h) - Math.max(lo, s.l)) / Math.max(Math.min(s.h - s.l, hi - lo), 1e-12);
    // la zona di confronto è larga almeno quanto una seduta mediana: una sola seduta stretta non fa da metro
    const pad = Math.max(0, med - (hi - lo)) / 2, zl = lo - pad, zh = hi + pad;
    const grow = (Math.max(zh, s.h) - Math.min(zl, s.l)) - (zh - zl);
    if (ov < overlap || grow > expand * med) {
      // la seduta direzionale che chiude dentro la zona è quella che ha avviato l'equilibrio: entra nel profilo, poi ci si ferma
      const q = (hi - lo) / 4;
      if (cfg.origin !== false && s.c > lo + q && s.c < hi - q) { k = j; origin = true; }
      break;
    }
    k = j; lo = Math.min(lo, s.l); hi = Math.max(hi, s.h);
  }
  const n = days.length - k;
  return { from: days[k].key, to: days.at(-1).key, start: days[k].from, end: days.at(-1).to, sessions: n, balance: n >= (cfg.minSessions ?? 2), origin, low: lo, high: hi };
}

// Proxy del profilo: il volume bid di ogni barra viene distribuito
// uniformemente sui prezzi attraversati. Nessun volume inventato.
export function volumeProfile(raw, day, cfg, range = null) {
  const from = range ? range.from : midnight(day), to = range ? range.to : from + 864e5;
  const bars = cleanBars(raw,from,to).filter(b => Number.isFinite(b.volume) && b.volume>0);
  if (bars.length < cfg.minBars) return null;
  const min = Math.min(...bars.map(b=>b.low)), max = Math.max(...bars.map(b=>b.high));
  const size = (max-min)/cfg.bins;
  if (!(size>0)) return null;
  const weights = Array(cfg.bins).fill(0);
  const bin = p => Math.min(cfg.bins-1,Math.max(0,Math.floor((p-min)/size)));
  for (const b of bars) {
    const start = bin(b.low), stop = bin(b.high);
    if (start===stop) weights[start] += b.volume;
    else for (let k=start;k<=stop;k++) {
      const lo = min+k*size, hi = lo+size;
      weights[k] += b.volume*Math.max(0,Math.min(hi,b.high)-Math.max(lo,b.low))/(b.high-b.low);
    }
  }
  const total = weights.reduce((s,x)=>s+x,0);
  if (!(total>0)) return null;
  const peak = weights.indexOf(Math.max(...weights));
  let a=peak, b=peak, volume=weights[peak];
  while (volume<cfg.share*total && (a>0 || b<weights.length-1)) {
    if ((weights[a-1]??-1) >= (weights[b+1]??-1)) volume+=weights[--a];
    else volume+=weights[++b];
  }
  const top = Math.max(...weights);
  const out = { session:day, val:round(min+a*size,7), vah:round(min+(b+1)*size,7),
    poc:round(min+(peak+0.5)*size,7), bars:bars.length, share:round(volume/total,3),
    source:'Dukascopy · volume bid M15 stimato per prezzo' };
  // istogramma per il grafico: fasce dal basso, volume relativo 0-1000 (non enumerabile: non finisce nei JSON del desk)
  return Object.defineProperty(out, 'hist', { value:{ lo:round(min,7), size:round(size,9), w:weights.map(x=>Math.round(x/top*1000)) }, enumerable:false });
}

// Due chiusure dentro il valore dopo il rifiuto di un estremo, con
// engulfing o rottura delle 4 barre precedenti. Si osserva solo l'ultimo
// setup ancora valido. POC raggiunto e rottura opposta lo annullano.
export function readAuction(raw, day, cutoff, profile, after = 0) {
  const end = Date.parse(cutoff);
  const bars = cleanBars(raw,after || midnight(day),end);
  const last = bars.at(-1), missing = { dir:0, state:'Barre recenti insufficienti' };
  if (bars.length < 6 || end-last.t-step > 60*60000) return missing;
  const {val,vah,poc} = profile;
  const inside = p => p>val && p<vah;
  let setup=null, test=null;
  for (let i=0;i<bars.length;i++) {
    const b=bars[i], prev=bars[i-1];
    if (i && b.t-prev.t!==step) { setup=null; test=null; }
    if (setup && (!inside(b.close) || (setup.dir>0 ? b.high>=poc : b.low<=poc))) setup=null;
    if (b.low<=val || b.high>=vah) {
      test=null;
      if (inside(b.close) && (b.low<=val)!==(b.high>=vah)) {
        const d=b.low<=val?1:-1;
        if (d>0 ? b.high<poc : b.low>poc) test={i,d};
      }
    }
    if (!test) continue;
    const d=test.d;
    if (!inside(b.close) || i-test.i>4 || (d>0?b.high>=poc:b.low<=poc)) { test=null; continue; }
    const engulf = !!prev && b.t-prev.t===step && d*(b.close-b.open)>0 && d*(prev.close-prev.open)<0 &&
      d*(b.open-prev.close)<=0 && d*(b.close-prev.open)>=0;
    const prior = bars.slice(Math.max(0,i-4),i);
    const breakout = prior.length===4 && b.t-prior[0].t===4*step && prior.every(x=>d>0?b.close>x.high:b.close<x.low);
    if (engulf || breakout) test.trigger=engulf?'engulfing':'rottura di 4 barre';
    if (i>test.i && test.trigger) {
      setup={dir:d,trigger:test.trigger,at:new Date(b.t+step).toISOString(),
        state:d>0?'Rientro dalla VAL':'Rientro dalla VAH',first:poc,second:d>0?vah:val,invalid:d>0?val:vah};
      test=null;
    }
  }
  // accettazione fuori dal valore: le ultime 4 barre (un'ora) chiudono tutte oltre lo stesso estremo
  const tail = bars.slice(-4), accepted = tail.length === 4 && (tail.every(b => b.close > vah) ? 'Accettazione sopra la VAH' : tail.every(b => b.close < val) ? 'Accettazione sotto la VAL' : null);
  return { price:last.close, bar_end:new Date(last.t+step).toISOString(),
    ...(setup || {dir:0,state:test?'Attesa conferma del rientro':inside(last.close)?'Nel valore, nessun trigger':accepted || (last.close>=vah?'Sopra la VAH':'Sotto la VAL')}) };
}

export async function collectAMT(cards, day, at, cfg, fetcher=profileBars) {
  const session=priorSession(day), todo=cards.slice(), results={}, errors=[], start=sessionStart(day), B=cfg.balance||{};
  let profiles=0, triggers=0;
  async function worker() {
    while (todo.length) {
      const c=todo.shift();
      try {
        const raw=await fetcher(c.pair,start-(B.lookbackDays??16)*864e5,Date.parse(at));
        const manual=c.amt;
        // profilo sull'ultima fase di equilibrio (sedute di New York); senza equilibrio, l'ultima seduta chiusa
        const bal=findBalance(sessionsFromBars(raw,start,B.minSessionBars??40),B);
        const auto=bal && volumeProfile(raw,null,cfg,{from:bal.start,to:start});
        const profile=manual || (auto && {...auto,session:bal.to,from:bal.from,sessions:bal.sessions,balance:bal.balance});
        // dati per il grafico del sito: candele H1 dall'inizio dell'equilibrio (almeno 3 sedute) e istogramma del profilo
        const chartFrom=Math.min(bal?.start ?? start, start-3*864e5), hour=new Map();
        for (const b of cleanBars(raw,chartFrom,Date.parse(at))) { const k=Math.floor(b.t/3600e3)*3600; const x=hour.get(k);
          if (!x) hour.set(k,[k,b.open,b.high,b.low,b.close]); else { x[2]=Math.max(x[2],b.high); x[3]=Math.min(x[3],b.low); x[4]=b.close; } }
        const chart={bars:[...hour.values()].map(x=>x.map((v,i)=>i?round(v,6):v)), balance_start:bal?Math.floor(bal.start/1000):null, session_start:Math.floor(start/1000), hist:manual?null:auto?.hist||null};
        if (!profile || !(profile.val>0 && profile.val<=profile.poc && profile.poc<=profile.vah && profile.vah>profile.val)) throw new Error('Profilo incompleto');
        const read=readAuction(raw,day,at,profile,Math.max(start,manual?Date.parse(manual.updated_at):0));
        results[c.pair]={day,at,profile,read,manual:!!manual};
        Object.defineProperty(results[c.pair],'chart',{value:chart,enumerable:false});
        profiles++;
        if (read.dir) triggers++;
      } catch(e) { errors.push(c.pair + ' ' + String(e.message).slice(0,65)); }
    }
  }
  await Promise.all(Array.from({length:cfg.workers},worker));
  return { results, health:{source:'AMT · Dukascopy M15', status:errors.length?(profiles?'parziale':'errore'):'ok',
    rows:profiles, message:profiles+'/'+cards.length+' profili · '+triggers+' conferme tecniche'+(errors.length?' · '+errors.slice(0,3).join(' · '):'')} };
}
