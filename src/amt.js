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

// Proxy del profilo: il volume bid di ogni barra viene distribuito
// uniformemente sui prezzi attraversati. Nessun volume inventato.
export function volumeProfile(raw, day, cfg) {
  const from = midnight(day);
  const bars = cleanBars(raw,from,from+864e5).filter(b => Number.isFinite(b.volume) && b.volume>0);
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
  return { session:day, val:round(min+a*size,7), vah:round(min+(b+1)*size,7),
    poc:round(min+(peak+0.5)*size,7), bars:bars.length, share:round(volume/total,3),
    source:'Dukascopy · volume bid M15 stimato per prezzo' };
}

// Due chiusure dentro il valore dopo il rifiuto di un estremo, con
// engulfing o rottura delle 4 barre precedenti. Si osserva solo l'ultimo
// setup ancora valido. POC raggiunto e rottura opposta lo annullano.
export function readAuction(raw, day, cutoff, profile, after = 0) {
  const end = Date.parse(cutoff);
  const bars = cleanBars(raw,Math.max(midnight(day),after),end);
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
  return { price:last.close, bar_end:new Date(last.t+step).toISOString(),
    ...(setup || {dir:0,state:test?'Attesa conferma del rientro':inside(last.close)?'Nel valore, nessun trigger':last.close>=vah?'Sopra la VAH':'Sotto la VAL'}) };
}

export async function collectAMT(cards, day, at, cfg, fetcher=profileBars) {
  const session=priorSession(day), todo=cards.slice(), results={}, errors=[];
  let profiles=0, triggers=0;
  async function worker() {
    while (todo.length) {
      const c=todo.shift();
      try {
        const raw=await fetcher(c.pair,midnight(session),Date.parse(at));
        const manual=c.amt;
        const profile=manual || volumeProfile(raw,session,cfg);
        if (!profile || !(profile.val>0 && profile.val<=profile.poc && profile.poc<=profile.vah && profile.vah>profile.val)) throw new Error('Profilo incompleto');
        const read=readAuction(raw,day,at,profile,manual?Date.parse(manual.updated_at):0);
        results[c.pair]={day,at,profile,read,manual:!!manual};
        profiles++;
        if (read.dir) triggers++;
      } catch(e) { errors.push(c.pair + ' ' + String(e.message).slice(0,65)); }
    }
  }
  await Promise.all(Array.from({length:cfg.workers},worker));
  return { results, health:{source:'AMT · Dukascopy M15', status:errors.length?(profiles?'parziale':'errore'):'ok',
    rows:profiles, message:profiles+'/'+cards.length+' profili · '+triggers+' conferme tecniche'+(errors.length?' · '+errors.slice(0,3).join(' · '):'')} };
}
