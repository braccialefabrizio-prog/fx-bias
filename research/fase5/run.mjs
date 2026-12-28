// Uso dalla radice del progetto: node research/fase5/run.mjs [--audit]
import fs from 'node:fs';
import { loadInputs, reconstruct } from './baseline.mjs';
import { scoreHistory } from './factors.mjs';
import { evaluate, variants } from './evaluate.mjs';

const args=process.argv.slice(2);
if (args.some(a=>a!=='--audit')) throw Error('Opzione ammessa: --audit');
if (process.env.FXB_DATA) throw Error('Rimuovere FXB_DATA per usare solo lo storico del progetto');
const save=(name,s)=>fs.writeFileSync(new URL(name,import.meta.url),s);
const precision=(_,v)=>{
  if (typeof v!=='number') return v;
  if (!Number.isFinite(v)) throw Error('Valore non finito');
  return +v.toFixed(8);
};
const json=x=>JSON.stringify(x,precision,2)+'\n';
const snapshot=d=>d && ({
  day:d.day,rank:d.panel,candidates:d.cards.filter(c=>c.best).map(c=>({
    pair:c.pair,strategy:c.best.strategy,dir:c.best.dir,votes:c.votes,grid:c.grid,
    signals:c.signals,...c.mix,forecast:c.forecast,confirmed:!!c.directions.combined
  }))
});

console.error('Ricostruzione delle decisioni serali');
const input=loadInputs();
const timeline=scoreHistory(reconstruct(input,(n,day)=>console.error(n,day)),input);
const {result,ledgers,paths}=evaluate(timeline,input,k=>console.error('Registro',k));
const {validation:v}=result;
const example=timeline.findLast(d=>d.day<=v.until && d.cards.some(c=>c.best));
const columns=['current','combined'];
const totals=[0,0];
const curve=paths.dates.map((day,i)=>[
  day,...columns.map((key,j)=>(totals[j]+=paths.pnl[key][i]).toFixed(6))
].join(','));

save('risultati.json',json(result));
save('fattori.json',json({latest:snapshot(timeline.at(-1)),lastEligibleEvening:snapshot(example) ?? null}));
save('curva.csv',['fixing,current_cumulative_R,combined_cumulative_R',...curve,''].join('\n'));
if (args.includes('--audit')) {
  // Standard output separato dai messaggi di stato. Nessuna nota bancaria o testo libero.
  const print=x=>console.log(JSON.stringify(x,precision));
  for (const d of timeline) print({type:'panel',...snapshot(d)});
  for (const key of variants) for (const t of ledgers[key]) {
    const {id,pair,signal_day,dir,entry_day,entry,stop_pct,carry,exit_day,exit,exit_why,cost_r,r}=t;
    print({type:'idea',key,id,pair,signal_day,dir,entry_day,entry,stop_pct,carry,exit_day,exit,exit_why,cost_r,r});
  }
}
console.error('Differenza in R per idea',v.deltaMeanR,'Criteri superati',v.eligibleForForwardTest);
