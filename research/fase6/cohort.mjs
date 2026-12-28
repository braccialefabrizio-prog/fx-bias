import { loadInputs, reconstruct } from '../fase5/baseline.mjs';
import { replayLedger } from '../../src/history.js';
import { complete } from '../fase5/evaluate.mjs';
import { tradeCostPct } from '../../src/uor.js';
import { sha } from './archive.mjs';

export const roundR=x=>Math.round(x*100)/100;
export const totalR=list=>list.reduce((s,x)=>s+Math.round(x.r*100),0)/100;
export const countFrom='2024-01-01',countUntil='2026-12-16';
const expected={n:474,total:11.76};

export function net(t,entry,quote,elapsed,cfg) {
  const b=t.pair.slice(0,3),q=t.pair.slice(3);
  const gross=100*t.dir*Math.log(quote/entry)/t.stop_pct;
  const cost=tradeCostPct(b,q,entry,t.dir,elapsed,t.carry?.base,t.carry?.quote,cfg)/t.stop_pct;
  return {gross,cost,r:gross-cost};
}

// Contratto comune. Il prezzo può cambiare senza ereditare l'esito dello
// stop del registro. La griglia futura interviene solo per chiudere.
export function settle(t,entry,cfg,early=false) {
  const marks=[];
  if (!(entry>0 && t.stop_pct>0 && t.fixings.length===6)) throw Error('Ingresso o rischio non valido');
  for (let k=0;k<=5;k++) {
    const {day,price,opposite}=t.fixings[k];
    if (!(price>0)) throw Error('Fixing mancante '+day);
    const {gross,cost,r}=net(t,entry,price,k,cfg);
    const why=(!k && !early) ? null : gross<=-1 ? 'stop' :
      t.fixings[k-1]?.opposite ? 'invertita' : k===5 ? 'scadenza' : null;
    marks.push({day,r:why ? roundR(r) : r});
    if (why) return {entry,exit:price,exitDay:day,sessions:k,why,r:roundR(r),costR:cost,marks};
  }
  throw Error('Uscita non determinata');
}

export function cohort(input,days) {
  const {S,cfg,replay}=input;
  const {dates,prices}=replay;
  const nights=days.map(({day,now,cards})=>({day,now,cards:cards.map(c=>({
    pair:c.pair,base:c.base,quote:c.quote,carry:c.carry,
    strategy:{5:{operativo:!!c.best,best:c.best}}
  }))}));
  const ideas=complete(replayLedger(S,{...cfg,horizons:[5]},nights),dates)
    .filter(t=>t.signal_day>=countFrom && t.signal_day<=countUntil);
  if (ideas.length!==expected.n || totalR(ideas)!==expected.total)
    throw Error('Il campione è cambiato. Ripartire dai dati del ramo di ricerca indicato nel protocollo.');
  const pos=new Map(dates.map((d,i)=>[d,i]));
  const quotes=Object.fromEntries(prices.map(p=>[p.b+p.q,p.price]));
  const nightsByDay=new Map(nights.map(n=>[n.day,new Map(n.cards.map(c=>[c.pair,c.strategy[5].best?.dir]))]));
  const rows=ideas.map(t=>{
    const i=pos.get(t.signal_day);
    const fixings=dates.slice(i+1,i+7).map((day,k)=>({day,price:quotes[t.pair][i+1+k],
      opposite:nightsByDay.get(day)?.get(t.pair)===-t.dir}));
    const {id,pair,signal_day,opened_at,entry_day,dir,stop_pct,carry,strategy}=t;
    const row={id,pair,signal_day,opened_at,entry_day,dir,stop_pct,carry,strategy,fixings};
    const sim=settle(row,fixings[0].price,cfg);
    if (sim.entry!==t.entry || sim.exitDay!==t.exit_day || sim.why!==t.exit_why || sim.r!==t.r) {
      throw Error('Differenza dal registro ufficiale '+id);
    }
    return row;
  }).sort((a,b)=>a.id.localeCompare(b.id));
  const signals=dates.filter(d=>d>=countFrom && d<=countUntil);
  return {rows,dates,signals,fingerprint:sha(JSON.stringify(rows))};
}

export function rebuild(progress) {
  const input=loadInputs();
  return {book:cohort(input,reconstruct(input,progress)),cfg:input.cfg};
}
