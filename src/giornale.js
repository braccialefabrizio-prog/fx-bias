// Serie pubbliche, compatte e senza interpolazione. Il giornale non modifica il motore FX.
import { readFileSync } from 'node:fs';
import { dailyCloses } from './dukascopy.js';
const iso = t=>new Date(t).toISOString().slice(0,10);
const read = file=>JSON.parse(readFileSync(file,'utf8'));
export const shares={NVDA:'nvdaususd',AAPL:'aaplususd',MSFT:'msftususd'};
const series=['fx.USD','fx.JPY','fx.CHF','fx.CAD','fx.AUD','fx.GBP','fx.NZD','ctx.GOLD','ctx.SP500','y2.USD','y2.EUR'];
const day=86400000;
function validDate(d) {
  return /^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&iso(d)===d;
}
export function observations(rows,now,yieldSeries=false,stock=false){
  const map=new Map();
  for(const {d,v,avail} of rows){
    if(!validDate(d)||(stock?d>=iso(now):d>iso(now))||!Number.isFinite(v)||(!yieldSeries&&v<=0))continue;
    if(!stock&&!(Date.parse(avail)<=now&&Date.parse(avail)>=Date.parse(d)))continue;
    if([0,6].includes(new Date(d).getUTCDay()))continue;
    map.set(d,v);
  }
  return [...map].sort(([a],[b])=>a.localeCompare(b)).slice(-96);
}
// I soli dati destinati alla pagina. Non trasferire note private o testo integrale dei feed.
export async function journal({previous,now=Date.now(),load=read,prices=dailyCloses}={}){
  const pack={date:iso(now),series:{},macro:[]};
  for(const name of series){
    try{
      const data=observations(load('data/series/'+name+'.json').obs,now,name.startsWith('y2.'));
      if(data.length)pack.series[name]=data;
    } catch { console.warn('Serie non disponibile',name); }
    pack.series[name]??=previous?.series?.[name]||[];
  }
  try{
    pack.macro=load('data/macro.json').filter(r=>r.unit==='%'&&[r.actual,r.previous,r.consensus].every(Number.isFinite)&&
        Date.parse(r.time_utc)<=now&&Date.parse(r.imported_at)<=now&&/^https:\/\//.test(r.source))
      .sort((a,b)=>Date.parse(b.time_utc)-Date.parse(a.time_utc)).slice(0,6)
      .map(({ccy,indicator,period,time_utc,actual,previous,previous_revised,consensus,source})=>
        ({ccy,indicator,period,time_utc,actual,previous,previous_revised,consensus,source}));
  }catch{ pack.macro=previous?.macro||[]; }
  // Una lettura giornaliera dei prezzi bid, sempre a giornata conclusa UTC.
  for(const [ticker,id] of Object.entries(shares)){
    let points=previous?.series?.[ticker]||[];
    if(previous?.date!==pack.date||!points.length){
      try{
        const data=observations(await prices(id,iso(now-155*day),pack.date),now,false,true);
        if(data.length>=21&&(!points.length||data.at(-1)[0]>=points.at(-1)[0]))points=data;
      }catch{ console.warn('Serie azionaria non disponibile',ticker); }
    }
    pack.series[ticker]=points;
  }
  return pack;
}
