// Archivio di ricerca locale. Nessuna scrittura in data/, nei segnali o nel sito.
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync,gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { pairInstrument } from '../../src/dukascopy.js';
import { addDays } from '../../src/util.js';

export const step=900000, day=86400000;
export const iso=t=>new Date(t).toISOString().slice(0,10);
export const sha=s=>createHash('sha256').update(s).digest('hex');
export const valid=b=>Number.isSafeInteger(b.t) && b.t%step===0 &&
  [b.open,b.high,b.low,b.close,b.volume].every(n=>Number.isFinite(n) && n>0) &&
  b.low<=Math.min(b.open,b.close) && b.high>=Math.max(b.open,b.close);
const fields=['t','open','high','low','close','volume'];
export function normalize(raw,from,to) {
  const map=new Map();
  let discarded=0;
  for (const b of raw) {
    if (!valid(b) || b.t<from || b.t+step>to) {discarded++;continue;}
    const v=fields.map(k=>b[k]), old=map.get(b.t);
    if (old && old.some((p,i)=>p!==v[i])) throw Error('Barre diverse per lo stesso istante '+b.t);
    map.set(b.t,v);
  }
  return {rows:[...map.values()].sort((a,b)=>a[0]-b[0]),discarded};
}

// Date determinate solo da calendario, orizzonte e serata di emissione.
export function plan(ideas,dates) {
  const chunks=[];
  for (const [pair,ts] of Object.entries(Object.groupBy(ideas,t=>t.pair)).sort()) {
    if (!/^[A-Z]{6}$/.test(pair)) throw Error('Coppia non valida');
    const intervals=[];
    for (const t of ts.slice().sort((a,b)=>a.signal_day.localeCompare(b.signal_day))) {
      const i=dates.indexOf(t.signal_day);
      if (i<0 || !dates[i+6] || dates[i+1]!==t.entry_day) throw Error('Segnale senza calendario '+t.id);
      const from=Date.parse(addDays(t.signal_day,-28)),to=Date.parse(dates[i+6])+day;
      const prev=intervals.at(-1);
      if (prev && prev.to>=from) prev.to=Math.max(prev.to,to);
      else intervals.push({from,to});
    }
    for (const w of intervals) for(let start=w.from;start<w.to;start+=90*day){
      const end=Math.min(w.to,start+90*day);
      chunks.push({pair,from:start,to:end,id:pair+'_'+iso(start)+'_'+iso(end)});
    }
  }
  return chunks;
}

async function fromDukascopy(pair,from,to) {
  const inst=await pairInstrument(pair.slice(0,3),pair.slice(3));
  if (!inst) throw Error('Coppia non supportata '+pair);
  const {getHistoricalRates}=await import('dukascopy-node');
  const src=await getHistoricalRates({
    instrument:inst.id,timeframe:'m15',dates:{from:new Date(from),to:new Date(to)},
    priceType:'bid',format:'json',volumes:true,batchSize:8,pauseBetweenBatchesMs:650,
    retryCount:1,pauseBetweenRetriesMs:1200,retryOnEmpty:false,failAfterRetryCount:false
  });
  return src.map(r=>({
    t:+new Date(r.timestamp),volume:r.volume,
    ...(inst.inverted ? {open:1/r.open,high:1/r.low,low:1/r.high,close:1/r.close} :
      {open:r.open,high:r.high,low:r.low,close:r.close})
  }));
}

const file=(dir,c)=>path.join(dir,c.id+'.json.gz');
export function read(dir,c) {
  if (!fs.existsSync(file(dir,c))) return null;
  const doc=JSON.parse(gunzipSync(fs.readFileSync(file(dir,c))).toString());
  if (doc.id!==c.id || sha(JSON.stringify(doc.rows))!==doc.digest) throw Error('Archivio alterato '+c.id);
  const bars=doc.rows.map(([t,open,high,low,close,volume])=>({t,open,high,low,close,volume}));
  if (bars.some((b,i)=>!valid(b) || b.t<c.from || b.t+step>c.to || (i && b.t<=bars[i-1].t))) throw Error('Barra non valida '+c.id);
  return {bars,digest:doc.digest,discarded:doc.discarded};
}
export async function collect(chunks,dir,{workers=2,fetcher=fromDukascopy,log=console.error}={}) {
  fs.mkdirSync(dir,{recursive:true});
  const queue=chunks.slice(),errors=[];
  let done=0;
  async function worker() {
    while(queue.length) {
      const c=queue.shift();
      try {
        let saved=read(dir,c);
        if (!saved) {
          const {rows,discarded}=normalize(await fetcher(c.pair,c.from,c.to),c.from,c.to);
          if (!rows.length) throw Error('Nessuna barra');
          const payload={id:c.id,digest:sha(JSON.stringify(rows)),discarded,rows};
          fs.writeFileSync(file(dir,c)+'.tmp',gzipSync(JSON.stringify(payload)));
          fs.renameSync(file(dir,c)+'.tmp',file(dir,c));
          saved=read(dir,c);
        }
        log(++done+'/'+chunks.length,c.id,saved.bars.length);
      } catch(e) {errors.push(c.id);log('ERRORE',c.id,e.message.slice(0,140));}
    }
  }
  await Promise.all(Array.from({length:workers},worker));
  return errors;
}
