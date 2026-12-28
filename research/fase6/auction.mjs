// I dati qui sono sempre ordinati per apertura, in UTC. Un'asta mancante
// resta distinta da una seduta osservata senza ingresso.
import { findBalance, sessionsFromBars, sessionStart, volumeProfile } from '../../src/amt.js';
import { zonedToUtc } from '../../src/util.js';
import { day, step, valid } from './archive.mjs';

export const scenarios=['reversal','failed_auction','continuation'];
export const missing=reason=>({scenario:'unavailable',reason});
const none=reason=>({scenario:'no_trade',reason});
export function windowOf(idea) {
  const published=Date.parse(idea.opened_at);
  const from=Math.max(sessionStart(idea.entry_day)+step,Math.ceil(published/step)*step);
  const until=Date.parse(zonedToUtc(idea.entry_day,'13:00','Europe/Rome'));
  const anchor=sessionStart(idea.signal_day);
  if (!(anchor<=published && published<from && from<until)) throw Error('Orari errati '+idea.id);
  return {anchor,from,until};
}

export function profiles(bars,anchor,cfg) {
  const before=bars.filter(b=>b.t+step<=anchor && b.t>=anchor-28*day && valid(b));
  const history=sessionsFromBars(before,anchor,80);
  const recent=history.filter(s=>s.from>=anchor-16*day);
  const zone=findBalance(recent,cfg.balance);
  if (!zone || anchor-zone.end>5*day) return null;
  const make=(z,days)=>{
    const selected=days.filter(s=>s.from>=z.start && s.to<=z.end);
    const all=selected.flatMap(s=>before.filter(b=>b.t>=s.from && b.t<s.to));
    const profile=volumeProfile(all,null,cfg,{from:z.start,to:z.end});
    if (!profile || !(profile.val<profile.poc && profile.poc<profile.vah)) return null;
    return {...profile,session:z.to,from:z.from,sessions:z.sessions,balance:z.balance};
  };
  const profile=make(zone,recent);
  if (!profile) return null;
  // Solo equilibri senza sedute comuni con il profilo attuale.
  const prior=history.filter(s=>s.to<=zone.start);
  while (prior.length>=2) {
    const z=findBalance(prior,cfg.balance);
    if (z?.balance) {
      const earlier=make(z,prior);
      if (earlier) return {profile,earlier};
    }
    prior.pop();
  }
  return {profile,earlier:null};
}

const median20=history=>{
  const v=history.slice(-20).map(b=>b.volume).sort((a,b)=>a-b);
  return v.length===20 ? (v[9]+v[10])/2 : null;
};
function oriented(b,d) {
  return {...b,open:d*b.open,close:d*b.close,low:d>0 ? b.low : -b.high,high:d>0 ? b.high : -b.low};
}
function atEdge(history,level,band,median) {
  const near=history.slice(-8).filter(b=>Math.abs(b.close-level)<=band);
  return near.length>=4 && near.reduce((s,b)=>s+b.volume,0)>median*near.length;
}
function pattern(b,history) {
  const prev=history.at(-1),first=history.at(-4);
  if (prev?.t===b.t-step && b.close>b.open && prev.open>prev.close &&
      b.open<=prev.close && b.close>=prev.open) return 'engulfing';
  if (first?.t===b.t-4*step && history.slice(-4).every(x=>b.close>x.high)) return 'break4';
  return null;
}

// Gli stessi confronti valgono per entrambi i versi dopo il cambio di segno.
// Le ultime 20 barre storiche servono solo per il riferimento di volume/prezzo.
export function scan(raw,levels,dir,from,until) {
  if (dir!==1 && dir!==-1) throw Error('Verso assente');
  if (!levels?.profile) return missing('profile');
  const {val,vah,poc}=levels.profile;
  const lower=dir===1 ? val : -vah,upper=dir===1 ? vah : -val,center=dir*poc,band=.10*(upper-lower);
  if (!(lower<center && center<upper) || !(until>from) || from%step || until%step) return missing('window');
  const history=raw.filter(b=>b.t+step<=from && valid(b)).slice(-20).map(b=>oriented(b,dir));
  if (history.length<20) return missing('reference_volume');
  const slots=new Map(raw.filter(b=>b.t>=from && b.t<until).map(b=>[b.t,b]));
  let rejection=null,acceptance=null,run=[],pending=null,blocked=false;
  for (let t=from;t<until;t+=step) {
    const bar=slots.get(t);
    if (!bar || !Number.isFinite(bar.open) || bar.open<=0) return missing('gap');
    // La sola apertura è osservabile al momento dell'ordine. Nessun uso del
    // massimo, del minimo, del volume o della chiusura della barra di ingresso.
    if (pending) {
      const price=dir*bar.open,trend=pending.scenario==='continuation';
      if (trend ? price>upper : price>lower && price<center) {
        const old=levels.earlier?.poc;
        const target=trend ? (dir*old>price ? old : null) : poc;
        return {...pending,dir,entry:bar.open,entryAt:t,target,
          invalidation:dir*(trend?upper:lower),opposite:trend?null:dir*upper};
      }
      pending=null;
    }
    if (!valid(bar)) return missing('invalid_bar');
    const b=oriented(bar,dir),med=median20(history),relative=b.volume/med;
    const inside=b.close>lower && b.close<upper;
    // Un test esterno genera solo una falsa rottura a basso volume.
    // Una violazione ad alto volume richiede un ritorno lontano dal bordo
    // prima di poter iniziare un nuovo rifiuto interno.
    if (b.low<lower) {
      if (!blocked && !rejection?.breached && relative<1) {
        rejection={scenario:'failed_auction',breached:true,first:t,relative,
          accumulation:atEdge(history,lower,band,med)};
      } else if (rejection?.breached && t-rejection.first<=3*step && !rejection.back) {
        // Mantieni l'ora e il volume della prima violazione.
      } else {rejection=null;blocked=true;}
    } else if (!blocked && !rejection && b.low<=lower+band && inside) {
      rejection={scenario:'reversal',first:t,relative,accumulation:atEdge(history,lower,band,med)};
    }
    if (rejection) {
      const r=rejection;
      if (b.high>=center || (r.back!=null && !inside) ||
          (r.back==null && t-r.first>3*step) || (r.back!=null && t-r.back>4*step)) {
        rejection=null;blocked=true;
      } else if (inside) {
        r.back??=t;
        r.trigger??=pattern(b,history);
        if (t>r.back && r.trigger) {
          pending={...r,confirmedAt:t+step};
          rejection=null;blocked=true;
        }
      }
    }
    if (!rejection && b.close>lower+band) blocked=false;

    // Una rottura accettata richiede il retest da una barra successiva.
    if (b.close<=upper) {run=[];acceptance=null;}
    else if (acceptance) {
      const a=acceptance;
      if (t-a.accepted>8*step) {acceptance=null;run=null;}
      else if (Math.abs(b.low-upper)<=band && b.close>b.open) {
        pending={...a,scenario:'continuation',trigger:'retest',confirmedAt:t+step};
        acceptance=null;run=null;
      }
    } else if (run) {
      run.push({t,relative,accumulation:atEdge(history,upper,band,med)});
      if (run.length>4) run.shift();
      if (run.length===4 && run.some(r=>r.relative>=1.5)) {
        acceptance={first:run[0].t,accepted:t,relative:Math.max(...run.map(r=>r.relative)),
          accumulation:run[0].accumulation};
      }
    }
    history.push(b);
    history.shift();
  }
  return none(pending?'too_late':'no_confirmation');
}

export function detect(idea,bars,cfg) {
  const {anchor,from,until}=windowOf(idea);
  const levels=profiles(bars,anchor,cfg);
  const signal=scan(bars,levels,idea.dir,from,until);
  return {...signal,anchor,from,until,profile:levels?.profile||null,earlier:levels?.earlier||null};
}
