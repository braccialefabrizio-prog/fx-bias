import { paired } from '../fase5/stats.mjs';
import { stress, summary } from '../fase5/evaluate.mjs';
import { zonedToUtc, tzOffsetMs } from '../../src/util.js';
import { step, day, plan, read, sha } from './archive.mjs';
import { settle } from './cohort.mjs';
import { scenarios, detect } from './auction.mjs';

const tally=rows=>Object.fromEntries(Object.entries(Object.groupBy(rows,x=>x)).map(([k,v])=>[k,v.length]));
const mapped=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]));
const keys=['grid','selection','timing'];
const traded=x=>scenarios.includes(x.signal.scenario);
const zero={r:0,marks:[]};
const calendar=(day,time)=>Date.parse(zonedToUtc(day,time,'Europe/Rome'));

// Solo analisi successiva. Mai usata per l'ingresso, lo stop o le uscite.
// Verifica le barre fino alle 13 locali del giorno d'uscita, escluso il weekend FX.
function weekend(t) {
  const local=new Date(t+offset(t));
  return local.getUTCDay()===6 || (local.getUTCDay()===5 && local.getUTCHours()>=17) ||
    (local.getUTCDay()===0 && local.getUTCHours()<17);
}
const offset=t=>tzOffsetMs(t,'America/New_York');

export function targetStudy(bars,signal,exitDay) {
  const {target,invalidation,dir,entryAt}=signal;
  if (target==null) return 'no_target';
  const until=calendar(exitDay,'13:00');
  let i=bars.findIndex(b=>b.t>=entryAt);
  for (let t=entryAt;t<until;t+=step) {
    if (i===-1 || bars[i]?.t!==t) {
      if (weekend(t)) continue;
      return 'unknown';
    }
    const b=bars[i++];
    const ok=dir>0 ? b.high>=target : b.low<=target;
    const invalid=dir>0 ? b.low<=invalidation : b.high>=invalidation;
    if (ok && invalid) return 'ambiguous';
    if (ok) return 'target_first';
    if (invalid) return 'edge_first';
  }
  return 'neither';
}

export function evaluateIdea(t,bars,cfg) {
  const signal=detect(t,bars,cfg.amt);
  const hasTrade=scenarios.includes(signal.scenario);
  const entry=t.fixings[0].price;
  const grid=settle(t,entry,cfg);
  const timing=hasTrade ? settle(t,signal.entry,cfg,true) : zero;
  const trial=stress(cfg);
  // Discrepanza in punti base al fixing, solo per il controllo della fonte.
  const refTime=calendar(t.entry_day,'14:15');
  const ref=bars.find(b=>b.t===refTime);
  const errorBp=ref ? Math.abs(Math.log(ref.open/entry))*10000 : null;
  return {id:t.id,pair:t.pair,dir:t.dir,signal_day:t.signal_day,published:t.opened_at,
    stop:t.stop_pct,method:t.strategy,entryDay:t.entry_day,signal,grid,selection:hasTrade?grid:zero,timing,
    errorBp,targetCheck:hasTrade?targetStudy(bars,signal,timing.exitDay):null,
    double:{grid:settle(t,entry,trial).r,timing:hasTrade?settle(t,signal.entry,trial,true).r:0}};
}

export function equity(rows,dates) {
  const byDay=new Map(dates.map(d=>[d,mapped(keys,()=>0)]));
  for (const x of rows) for (const key of keys) {
    const t=x[key];
    let last=0;
    for (const [j,mark] of t.marks.entries()) {
      // Come nella Fase 5, il fixing d'ingresso della griglia è lo zero.
      // Una posizione M15 invece è già aperta al primo fixing.
      const current=j===0 && key!=='timing' ? 0 : mark.r;
      byDay.get(mark.day)[key]+=current-last;
      last=current;
    }
  }
  const eq=mapped(keys,()=>0),peak={...eq},dd={...eq},curve=[];
  for (const [date,incr] of byDay) {
    for (const key of keys) {
      eq[key]+=incr[key];
      peak[key]=Math.max(peak[key],eq[key]);
      dd[key]=Math.max(dd[key],peak[key]-eq[key]);
    }
    curve.push({date,...eq});
  }
  for (const k of keys) if (Math.abs(eq[k]-rows.reduce((s,x)=>s+x[k].r,0))>1e-6) throw Error('Curva non riconciliata '+k);
  return {curve,dd};
}

export function describe(rows) {
  const entries=rows.filter(traded);
  return mapped(keys,k=>{
    const active=k==='grid' ? rows : entries;
    const s=summary(active.map(t=>t[k]));
    const more=active.reduce((a,t)=>a+Math.round(100*t.double[k==='timing'?'timing':'grid']),0);
    return {...s,perOpportunity:rows.length ? s.totalR/rows.length : null,
      doubleCostsR:more/100,exits:tally(active.map(t=>t[k].why))};
  });
}
function compare(rows,days) {
  const asReturns=k=>rows.map(x=>({signal_day:x.signal_day,r:x[k].r}));
  const grid=asReturns('grid'),timed=asReturns('timing');
  const delta=rows.length ? (summary(timed).totalR-summary(grid).totalR)/rows.length : null;
  return {n:rows.length,delta,intervals:[20,60].map(size=>paired(days,grid,timed,size))};
}
export function decision(coverage,stats,primary,dd) {
  const checks={
    coverage:coverage>=.90,
    entries:stats.timing.n>=100,
    intervals:[20,60].every(k=>primary.intervals.find(b=>b.block===k)?.ci95?.[0]>0),
    drawdown:dd.timing<=dd.grid,
    stress:stats.timing.doubleCostsR>0
  };
  return {checks,eligibleForForwardTest:Object.values(checks).every(Boolean)};
}
const quartile=(xs,q)=>xs.length?xs[Math.floor(q*(xs.length-1))]:null;
export function report(rows,book,arch) {
  const eligible=rows.filter(x=>x.signal.scenario!=='unavailable');
  const trades=eligible.filter(traded);
  const coverage=eligible.length/rows.length;
  const errors=rows.map(x=>x.errorBp).filter(Number.isFinite).sort((a,b)=>a-b);
  const primary=compare(eligible,book.signals),timingOnly=compare(trades,book.signals);
  const span=book.dates.slice(book.dates.indexOf(book.signals[0]),book.dates.indexOf(book.signals.at(-1))+7);
  const {curve,dd}=equity(eligible,span);
  const stats=describe(eligible);
  const groups=mapped([...scenarios,'no_trade'],kind=>{
    const set=eligible.filter(x=>x.signal.scenario===kind);
    const s=describe(set);
    return {n:set.length,gridR:s.grid.totalR,netR:s.timing.totalR,meanR:s.timing.meanR,
      winsPct:s.timing.winPct,accumulated:set.filter(x=>x.signal.accumulation).length,
      targets:tally(set.map(x=>x.targetCheck).filter(Boolean))};
  });
  const years=mapped([...new Set(rows.map(r=>r.signal_day.slice(0,4)))],y=>{
    const year=eligible.filter(x=>x.signal_day.startsWith(y)), s=describe(year);
    return {covered:year.length,entered:s.timing.n,gridR:s.grid.totalR,selectionR:s.selection.totalR,timedR:s.timing.totalR};
  });
  const all=describe(rows);
  const statsAll={reference:all.grid,withAbstentions:all.timing,
    deltaPerOpportunity:(all.timing.totalR-all.grid.totalR)/rows.length};
  return {curve,result:{
    signalFrom:book.signals[0],signalUntil:book.signals.at(-1),lastFixing:span.at(-1),
    nights:book.signals.length,pairs:new Set(rows.map(r=>r.pair)).size,
    opportunities:rows.length,covered:eligible.length,coverage,entered:trades.length,
    missing:tally(rows.filter(x=>x.signal.scenario==='unavailable').map(x=>x.signal.reason)),
    originalFingerprint:book.fingerprint,archive:arch,
    controlBp:{n:errors.length,median:quartile(errors,.5),p95:quartile(errors,.95),max:errors.at(-1)??null},
    stats,drawdownR:dd,groups,years,primary,timingOnly,all:statsAll,
    ...decision(coverage,stats,primary,dd)
  }};
}

export function runStudy(book,cfg,dir) {
  const chunks=plan(book.rows,book.dates),manifest=[],rows=[];
  for (const [pair,parts] of Object.entries(Object.groupBy(chunks,c=>c.pair))) {
    const bars=[];
    for (const c of parts) {
      const part=read(dir,c);
      if (!part) throw Error('Archivio incompleto, riprendere la raccolta per '+c.id);
      manifest.push([c.id,part.bars.length,part.digest]);
      bars.push(...part.bars);
    }
    for (const t of book.rows.filter(t=>t.pair===pair)) {
      const from=Date.parse(t.signal_day)-28*day,until=Date.parse(t.fixings.at(-1).day)+day;
      rows.push(evaluateIdea(t,bars.filter(b=>b.t>=from && b.t<until),cfg));
    }
  }
  rows.sort((a,b)=>a.id.localeCompare(b.id));
  const arch={source:'Dukascopy M15 bid',bars:manifest.reduce((n,x)=>n+x[1],0),chunks:manifest.length,
    digest:sha(JSON.stringify(manifest))};
  return {rows,manifest,...report(rows,book,arch)};
}
