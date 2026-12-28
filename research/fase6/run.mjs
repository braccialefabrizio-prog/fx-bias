// Uso: node research/fase6/run.mjs --archive /percorso/locale [--collect] [--audit]
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { plan,collect } from './archive.mjs';
import { rebuild } from './cohort.mjs';
import { runStudy } from './study.mjs';

const precision=(_,v)=>{
  if (typeof v!=='number') return v;
  if (!Number.isFinite(v)) throw Error('Numero non finito');
  return +v.toFixed(8);
};
const instant=ms=>ms==null ? '' : new Date(ms).toISOString();
const save=(name,data)=>fs.writeFileSync(new URL(name,import.meta.url),data);

export function writeOutputs({rows,manifest,curve,result},audit=false) {
  save('risultati.json',JSON.stringify(result,precision,2)+'\n');
  const data=curve.map(r=>[r.date,...[r.grid,r.selection,r.timing].map(x=>x.toFixed(6))].join(','));
  save('curva.csv',['fixing,grid_R,selection_R,timing_R',...data,''].join('\n'));
  save('archivio.csv',['part,bars,sha256',...manifest.map(r=>r.join(',')),''].join('\n'));
  const detail=rows.map(t=>{
    const a=t.signal;
    return [t.id,t.dir,a.scenario,a.reason||'',instant(a.entryAt),a.trigger||'',
      a.accumulation==null?'':+a.accumulation,t.grid.r,t.selection.r,t.timing.r,t.timing.why||'',
      t.targetCheck||''].join(',');
  });
  save('idee.csv',['id,dir,scenario,reason,entry_utc,trigger,edge_build_up,grid_R,filter_R,amt_R,exit,target_path',
    ...detail,''].join('\n'));
  if (audit) for (const r of rows) console.log(JSON.stringify(r));
}

async function main(args) {
  if (process.env.FXB_DATA) throw Error('Rimuovere FXB_DATA per leggere il progetto');
  const i=args.indexOf('--archive');
  if (i<0 || !args[i+1] || args[i+1].startsWith('--') ||
    args.some((a,j)=>j!==i+1 && !['--archive','--collect','--audit'].includes(a))) {
    throw Error('Uso: node research/fase6/run.mjs --archive CARTELLA [--collect] [--audit]');
  }
  const dir=path.resolve(args[i+1]);
  if (args.includes('--collect')) fs.mkdirSync(dir,{recursive:true});
  if (!fs.statSync(dir).isDirectory()) throw Error('Percorso archivio non valido');
  const {book,cfg}=rebuild((n,d)=>console.error('Griglia',n,d));
  const parts=plan(book.rows,book.dates);
  console.error('Registro riconciliato',book.rows.length,'idee',parts.length,'blocchi');
  if (args.includes('--collect')) {
    const errors=await collect(parts,dir,{workers:cfg.amt.workers});
    if (errors.length) throw Error('Riprendere i blocchi mancanti con --collect. Conteggio '+errors.length);
  }
  const report=runStudy(book,cfg,dir);
  writeOutputs(report,args.includes('--audit'));
  const v=report.result;
  console.error('Copertura',v.covered,'Ingressi',v.entered,'Differenza per opportunità',v.primary.delta);
  console.error('Criteri superati',v.eligibleForForwardTest);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) await main(process.argv.slice(2));
