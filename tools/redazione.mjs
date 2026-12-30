// Aggiornamento autonomo, senza ricalcolo dei segnali. Input e output sono solo dati pubblici.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FEEDS, MARKETS, WINDOWS, parseFeed, groupNews, measure, quoteIndex } from '../src/newsroom.js';

import {contextual,focusMarkets} from '../site/temi.js';
import {journal} from '../src/giornale.js';
import {planEdition} from '../src/editoriale.js';
const hour=3600_000;
async function read(feed) {
  const r=await fetch(feed.url,{signal:AbortSignal.timeout(14000),headers:{Accept:'application/rss+xml, application/xml, text/xml, */*'}});
  if(!r.ok)throw Error('HTTP '+r.status);
  const chunks=[];let total=0;
  for await (const chunk of r.body){
    total+=chunk.length;
    if(total>2_000_000)throw Error('Feed troppo grande');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
async function prices(instrument,from,to) {
  const { getHistoricalRates }=await import('dukascopy-node');
  return getHistoricalRates({instrument,dates:{from:new Date(from),to:new Date(to)},timeframe:'m1',
    priceType:'bid',format:'json',volumes:false,batchSize:3,pauseBetweenBatchesMs:500,
    retryCount:1,failAfterRetryCount:false});
}
async function pool(items,limit,fn){
  const queue=items.slice();
  await Promise.all(Array.from({length:limit},async()=>{while(queue.length)await fn(queue.shift());}));
}
export async function collect({previous=null,calendar=[],latest=null,queue=[],now=Date.now(),readFeed=read,getBars=prices}={}){
  const health=[],rows=[],quotes={};
  await pool(FEEDS,4,async f=>{
    const report={name:f.name,url:f.url};
    try {
      const feed=parseFeed(await readFeed(f),f,now);
      report.items=feed.length; rows.push(...feed);report.ok=true;
    } catch(e){report.ok=false;console.warn('Feed non disponibile',f.url,e.message.slice(0,90));}
    health.push(report);
  });
  const groups=groupNews(rows.sort((a,b)=>a.url.localeCompare(b.url)),previous?.groups||[],now);
  const markets={...MARKETS};
  const relevant=new Map(groups.map(g=>[g,focusMarkets(g)]));
  for(const ids of relevant.values())for(const id of ids)if(contextual[id])markets[id]=contextual[id];
  const instruments=Object.keys(markets), missing=[];
  // Un solo scarico per strumento, anche se gli eventi si sovrappongono.
  await pool(instruments,2,async id=>{
    const todo=groups.filter(g=>{
      if(!MARKETS[id]&&!relevant.get(g).includes(id))return false;
      const t=Date.parse(g.at);
      return now-t<=74*hour && WINDOWS.some(n=>t+n*60000<=now && g.windows[n]?.moves?.[id]==null);
    });
    if(!todo.length)return;
    const from=Math.min(...todo.map(g=>Date.parse(g.at)))-7*60000;
    try{
      const data=await getBars(id,from,now);
      if(!data?.length)throw Error('Nessuna barra');
      quotes[id]=quoteIndex(data,now);
    }catch{missing.push(id);}
  });
  measure(groups,quotes,calendar,now);
  const edition={version:1,collected_at:new Date(now).toISOString(), generated_at:new Date(now).toISOString(), markets,
    sources:health.sort((a,b)=>a.url.localeCompare(b.url)),missing:missing.sort(),groups};
  queue.push(...planEdition(edition,latest,rows,now));
  return edition;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const out=process.argv[2]||'site/data/redazione.json';
  const file=existsSync(out)?out:'site/data/redazione.json';
  const previous=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null;
  const calendar=JSON.parse(readFileSync('data/events.json','utf8'));
  const queue=[];
  let latest=null;
  try { latest=JSON.parse(readFileSync('site/data/latest.json','utf8')); }catch{ console.warn('Desk non disponibile'); }
  const next=await collect({previous,calendar,latest,queue});
  try{ next.journal=await journal({previous:previous?.journal}); }
  catch{ next.journal=previous?.journal;console.warn('::warning::Giornale, mantengo le ultime serie disponibili.'); }
  if(process.env.EF_QUEUE)writeFileSync(process.env.EF_QUEUE,JSON.stringify(queue),{mode:0o600});
  if(process.env.GITHUB_OUTPUT&&process.env.EF_QUEUE)writeFileSync(process.env.GITHUB_OUTPUT,'pending='+queue.length+'\n',{flag:'a'});
  console.log('IA editoriale',next.editorial.ready,'pronte,',queue.length,'da elaborare in questo ciclo');
  console.log(next.sources.filter(x=>x.ok).length,'fonti disponibili,',next.groups.length,'storie, mercati non letti:',next.missing.join(', ')||'nessuno');
  if(!next.sources.some(s=>s.ok))console.warn('::warning::Nessuna fonte disponibile. Conservo le storie recenti e segnalo il problema.');
  writeFileSync(out,JSON.stringify(next)+'\n');
}
