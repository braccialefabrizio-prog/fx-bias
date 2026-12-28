import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync,gunzipSync } from 'node:zlib';
import { plan,collect,read,normalize,step,day,iso } from './archive.mjs';
import { settle } from './cohort.mjs';
import { targetStudy,describe,decision,equity } from './study.mjs';

const at=Date.parse('2026-04-07T08:00:00Z');
const bar={t:at,open:11,low:10,high:12,close:11,volume:10};
test('Archivio M15, controlli, ripresa e integrità delle barre',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fx-amt6-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const c={pair:'EURUSD',id:'EURUSD_test',from:at,to:at+step};
  let calls=0;
  const fetcher=async()=>{calls++;return [bar,{...bar},{...bar,volume:0},{...bar,t:at+step}]};
  for (let i=0;i<2;i++) assert.deepEqual(await collect([c],dir,{fetcher,log:()=>{}}),[]);
  assert.equal(calls,1);
  assert.deepEqual(read(dir,c).bars,[bar]);
  assert.equal(read(dir,c).discarded,2);
  assert.throws(()=>normalize([bar,{...bar,close:10}],at,at+step));
  const file=path.join(dir,c.id+'.json.gz');
  const data=JSON.parse(gunzipSync(fs.readFileSync(file)));
  data.rows[0][1]=1000;
  fs.writeFileSync(file,gzipSync(JSON.stringify(data)));
  assert.throws(()=>read(dir,c),/alterato/);
});
test('Nessuna lacuna o duplicazione fra i blocchi di una stessa finestra',()=>{
  const dates=Array.from({length:160},(_,i)=>iso(at+i*day));
  const ideas=dates.slice(0,130).map((signal_day,i)=>({pair:'AUDCHF',signal_day,entry_day:dates[i+1]}));
  const tasks=plan(ideas,dates);
  assert.equal(tasks.length,2);
  assert.equal(tasks[0].to,tasks[1].from);
  assert.equal(tasks[1].to,Date.parse(dates[135])+day);
  assert.throws(()=>plan([{...ideas[0],entry_day:dates[2]}],dates));
});
const cfg={costs:{majors:['EURUSD'],crossesEurGbpJpy:true,spreadPips:{major:0,cross:0,other:0},swapMarkupPctYear:0}};
const idea={dir:1,pair:'EURUSD',stop_pct:1,
  fixings:[100,100.1,100.5,102,103,103].map((price,i)=>({day:iso(at+i*day),price,opposite:i===2}))};
test('Stop rivalutato sul prezzo effettivo e inversione solo al fixing successivo',()=>{
  const original=settle(idea,100,cfg);
  assert.equal(original.why,'invertita');
  assert.equal(original.sessions,3);
  assert.equal(original.r,1.98);
  const intra=settle(idea,102,cfg,true);
  assert.equal(intra.why,'stop');
  assert.equal(intra.sessions,0);
  assert.equal(intra.r,-1.98);
  assert.equal(settle({...idea,fixings:idea.fixings.map(f=>({...f,opposite:false}))},100,cfg).sessions,5);
});
test('Il costo entra anche se il primo fixing ferma l’operazione',()=>{
  const testCfg=structuredClone(cfg);
  testCfg.costs.spreadPips.major=1;
  const stopped=settle(idea,102,testCfg,true);
  assert.ok(stopped.costR>0);
});
test('Target e bordo nella stessa barra sono ambigui. Tratto assente e POC mancante restano distinti',()=>{
  const s={target:12,dir:1,entryAt:at,invalidation:10};
  const check=(bs,x=s)=>targetStudy(bs,x,iso(at));
  assert.equal(check([bar]),'ambiguous');
  assert.equal(check([{...bar,high:11.5}]),'edge_first');
  assert.equal(check([{...bar,low:10.1}]),'target_first');
  assert.equal(check([]),'unknown');
  assert.equal(check([bar],{...s,target:null}),'no_target');
});
test('La rinuncia pesa zero nella media per opportunità e viene esclusa dalla media per ingresso',()=>{
  const grid=settle(idea,100,cfg),timing=settle(idea,102,cfg,true);
  const entry={grid,selection:grid,timing,double:{grid:1.9,timing:-2},signal:{scenario:'reversal'}};
  const zero={r:0,marks:[]};
  const none={grid,selection:zero,timing:zero,double:{grid:1.9,timing:0},signal:{scenario:'no_trade'}};
  const rows=[entry,none],s=describe(rows);
  assert.equal(s.timing.meanR,-1.98);
  assert.equal(s.timing.perOpportunity,-.99);
  assert.equal(s.grid.totalR,3.96);
  assert.equal(s.selection.totalR,1.98);
  const {curve,dd}=equity(rows,idea.fixings.map(f=>f.day));
  assert.equal(curve.at(-1).timing,-1.98);
  assert.equal(dd.timing,1.98);
});
test('Criteri di passaggio con soglie indipendenti e intervalli positivi',()=>{
  const s={timing:{n:100,doubleCostsR:1}},p={intervals:[20,60].map(block=>({block,ci95:[.01,.2]}))};
  const dd={grid:2,timing:2};
  assert.ok(decision(.9,s,p,dd).eligibleForForwardTest);
  assert.ok(!decision(.89,s,p,dd).eligibleForForwardTest);
  assert.ok(!decision(.97,s,p,{...dd,timing:2.1}).eligibleForForwardTest);
  p.intervals[1].ci95=null;
  assert.ok(!decision(1,s,p,dd).eligibleForForwardTest);
});
