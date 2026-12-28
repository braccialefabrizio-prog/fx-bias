import { replayLedger } from '../../src/history.js';
import { tradeCostPct, volState } from '../../src/uor.js';
import { styles, legs } from './factors.mjs';
import { alpha, paired, verdict } from './stats.mjs';

export const variants=['current','combined','equal','unique','rates',...styles];
const primary=['current','combined'];
const mapKeys=(keys,f)=>Object.fromEntries(keys.map(k=>[k,f(k)]));
const cents=r=>Math.round(r*100);
const total=trades=>trades.reduce((s,t)=>s+cents(t.r),0)/100;

export function scenario(timeline,key) {
  // Conservare anche le carte inattive per valutare stop, scadenze e inversioni.
  return timeline.map(({day,now,cards})=>({day,now,cards:cards.map(c=>{
    const dir=c.directions[key];
    if (![0,1,-1].includes(dir) || (dir && !c.best)) throw Error('Scenario non valido '+key);
    const best=dir ? (key==='current' ? c.best : {strategy:key,dir,label:key,score:c.best.score}) : null;
    return {pair:c.pair,base:c.base,quote:c.quote,carry:c.carry,strategy:{5:{operativo:!!dir,best}}};
  })}));
}

export function complete(ideas,dates) {
  const pos=new Map(dates.map((d,i)=>[d,i]));
  const mature=ideas.filter(t=>t.signal_day<=dates.at(-7));
  for (const t of mature) {
    const i=pos.get(t.signal_day), start=pos.get(t.entry_day), end=pos.get(t.exit_day);
    if (t.status!=='chiusa' || !Number.isFinite(t.r) || start!==i+1 ||
        !(end>start && end<=i+6) || t.sessions!==end-start) throw Error('Cronologia idea da verificare '+t.id);
  }
  return mature;
}

export function stress(cfg) {
  const c=cfg.costs;
  return {...cfg,costs:{...c,spreadPips:mapKeys(Object.keys(c.spreadPips),k=>2*c.spreadPips[k]),
    swapMarkupPctYear:2*c.swapMarkupPctYear}};
}

export function summary(trades) {
  const n=trades.length, totalR=total(trades);
  return {n,totalR,meanR:n ? totalR/n : null,winPct:n ? 100*trades.filter(x=>x.r>0).length/n : null};
}

function mark(t,k,price,cfg) {
  const base=t.pair.slice(0,3), quote=t.pair.slice(3);
  const gross=100*t.dir*Math.log(price/t.entry)/t.stop_pct;
  return gross-tradeCostPct(base,quote,t.entry,t.dir,k,t.carry?.base,t.carry?.quote,cfg)/t.stop_pct;
}

export function metrics(trades,days,prices,cfg) {
  const positions=new Map(days.map((d,i)=>[d,i])), pnl=days.map(()=>0);
  const exposure=days.map(()=>({count:0,legs:{}})), higher=stress(cfg);
  let costStress=0;
  for (const t of trades) {
    const entry=positions.get(t.entry_day), end=positions.get(t.exit_day);
    const [buy,sell]=legs(t.pair,t.dir);
    const series=prices[t.pair];
    if (series[entry]!==t.entry || series[end]!==t.exit) throw Error('Fixing disallineato '+t.id);
    let last=0;
    for (let k=entry;k<end;k++) {
      const row=exposure[k];
      row.count++;
      for (const id of ['+'+buy,'-'+sell]) row.legs[id]=(row.legs[id]||0)+1;
      const elapsed=k+1-entry;
      const mtm=mark(t,elapsed,series[k+1],cfg);
      if (k+1===end && cents(mtm)!==cents(t.r)) throw Error('Risultato non riconciliato '+t.id);
      // Primo intervallo con spread intero. All'uscita coincide al centesimo con il registro.
      const current=k+1===end ? t.r : mtm;
      pnl[k+1]+=current-last;
      last=current;
    }
    costStress+=cents(mark(t,t.sessions,t.exit,higher));
  }
  let peak=0,equity=0,maxDrawdownR=0,activeDays=0,repeatedDays=0,maxPositions=0;
  let largest=null;
  for (let i=0;i<days.length;i++) {
    equity+=pnl[i];
    peak=Math.max(peak,equity);
    maxDrawdownR=Math.max(maxDrawdownR,peak-equity);
    const {count,legs:byLeg}=exposure[i];
    if (!count) continue;
    activeDays++;
    maxPositions=Math.max(count,maxPositions);
    if (Object.values(byLeg).some(v=>v>=2)) repeatedDays++;
    for (const [leg,n] of Object.entries(byLeg)) {
      if (!largest || n>largest.n) largest={n,leg,day:days[i]};
    }
  }
  const base=summary(trades);
  if (Math.abs(equity-base.totalR)>1e-7) throw Error('Risultato cumulato incongruente');
  const losses=-total(trades.filter(t=>t.r<0));
  return {pnl,stats:{...base,maxDrawdownR,profitFactor:losses>0 ? total(trades.filter(t=>t.r>0))/losses : null,
    doubleCostsTotalR:costStress/100,missingCarry:trades.filter(t=>t.carry?.base==null || t.carry?.quote==null).length,
    exposure:{activeDays,repeatedDays,maxPositions,largest}}};
}

function windowStats(input,ledgers,from,until,keys) {
  const {cfg,replay}=input;
  const dates=replay.dates;
  const start=dates.findIndex(d=>d>=from), last=dates.findLastIndex(d=>d<=until);
  if (last<start || start===-1 || last+6>=dates.length) throw Error('Periodo senza esiti completi');
  const days=dates.slice(start,last+1);
  // Primo incremento dopo il fixing di ingresso. Le coorti precedenti non concorrono al risultato.
  const path=dates.slice(start+1,last+7);
  const prices=Object.fromEntries(replay.prices.map(p=>[p.b+p.q,p.price.slice(start+1,last+7)]));
  const trades=mapKeys(keys,key=>ledgers[key].filter(t=>t.signal_day>=from && t.signal_day<=until));
  const series=mapKeys(keys,key=>metrics(trades[key],path,prices,cfg));
  const stats=mapKeys(keys,key=>series[key].stats);
  return {days,path,series,trades,report:{from:days[0],until:days.at(-1),sessions:days.length,stats}};
}

function opportunities(timeline,from,until) {
  const evenings=timeline.filter(d=>d.day>=from && d.day<=until);
  const cards=evenings.flatMap(d=>d.cards.filter(c=>c.best));
  return {evenings:evenings.filter(d=>d.cards.some(c=>c.best)).length,candidates:cards.length,
    usable:mapKeys(styles,k=>cards.filter(c=>Number.isFinite(c.signals[k])).length),
    insufficient:cards.filter(c=>c.forecast==null).length,
    confirmed:cards.filter(c=>c.directions.combined).length,
    differingWeightsDecisions:cards.filter(c=>c.directions.combined!==c.directions.equal).length};
}

export function evaluate(timeline,input,progress=()=>{}) {
  const {S,cfg,replay}=input;
  const dates=replay.dates, through=dates.at(-7);
  const ledgers=mapKeys(variants,key=>{
    const raw=replayLedger(S,{...cfg,horizons:[5]},scenario(timeline,key));
    progress(key);
    return complete(raw,dates);
  });
  const first=timeline[0].day;
  const full=windowStats(input,ledgers,first,through,primary).report;
  const preliminary=windowStats(input,ledgers,'2021-01-01','2023-12-31',primary).report;
  const w=windowStats(input,ledgers,'2024-01-01',through,variants);
  const {days,trades,series,report}=w;
  const {current,combined}=report.stats;
  const intervals=[20,60].map(k=>paired(days,trades.current,trades.combined,k));
  const factors=mapKeys(styles,k=>series[k].pnl.slice(1));
  const risk=mapKeys(primary,k=>alpha(series[k].pnl.slice(1),factors));
  const years=mapKeys([...new Set(days.map(d=>d.slice(0,4)))],year=>
    mapKeys(primary,k=>summary(trades[k].filter(t=>t.signal_day.startsWith(year)))));
  const prices=Object.fromEntries(replay.prices.map(p=>[p.b+p.q,p.price]));
  const idx=new Map(dates.map((d,i)=>[d,i]));
  const volatility=mapKeys(primary,k=>{
    const groups=Object.groupBy(trades[k],t=>volState(prices[t.pair],idx.get(t.signal_day),cfg).state || 'unknown');
    return mapKeys(Object.keys(groups),v=>summary(groups[v]));
  });
  const result={
    model:cfg.version,horizon:5,fixings:dates.length,lastFixing:dates.at(-1),pairs:replay.prices.length,
    evenings:timeline.length,activeEvenings:timeline.filter(d=>d.cards.some(c=>c.best)).length,
    full,preliminary,validation:{...report,opportunities:opportunities(timeline,days[0],through),
      years,volatility,alpha:risk,
      deltaMeanR:combined.n && current.n ? combined.meanR-current.meanR : null,intervals,
      ...verdict(current,combined,intervals)}
  };
  return {result,ledgers,paths:{dates:w.path,pnl:mapKeys(variants,k=>series[k].pnl)}};
}
