import test from 'node:test';
import assert from 'node:assert/strict';
import { byDate, paired, alpha, verdict } from './stats.mjs';
import { scenario, complete, metrics, stress } from './evaluate.mjs';
import { tradeCostPct } from '../../src/uor.js';

const days=Array.from({length:10},(_,i)=>'2026-01-'+String(i+1).padStart(2,'0'));

test('Due posizioni nello stesso giorno restano unite, incluse le sedute vuote',()=>{
  const trades=[{signal_day:days[0],r:-1},{signal_day:days[0],r:3},{signal_day:days[2],r:1}];
  const bins=byDate(days,trades);
  assert.deepEqual(bins[0],[2,2]);
  assert.deepEqual(bins[1],[0,0]);
  assert.equal(bins.length,10);
  const a=days.map((signal_day,i)=>({signal_day,r:i}));
  assert.deepEqual(paired(days,a,a,3,200).ci95,[0,0]);
  const b=a.map(t=>({...t,r:t.r-1}));
  assert.ok(paired(days,a,b,3,200).ci95.every(x=>Math.abs(x+1)<1e-12));
  assert.equal(paired(days,a,[],2,50).ci95,null);
  assert.deepEqual(paired(days,a,b.slice(2),4,200),paired(days,a,b.slice(2),4,200));
});

test('L’intercetta recupera il valore noto e si astiene se la matrice è singolare',()=>{
  const x=Array.from({length:200},(_,i)=>Math.cos(i)), y=x.map((_,i)=>Math.sin(i)), z=x.map((_,i)=>i%3);
  const dep=x.map((v,i)=>.005+2*v-y[i]+.5*z[i]);
  const fit=alpha(dep,{x,y,z});
  assert.ok(Math.abs(fit.interceptRPerFixing-.005)<1e-10);
  assert.ok(Math.abs(fit.loadings.x-2)<1e-10);
  assert.ok(Math.abs(fit.loadings.y+1)<1e-10);
  assert.equal(fit.r2,1);
  assert.equal(alpha(dep,{x,y,z:x}),null);
  assert.throws(()=>alpha(dep,{x:x.slice(1)}));
});

test('Per la decisione servono entrambi gli intervalli e tutti i criteri',()=>{
  const a={n:200,maxDrawdownR:8,totalR:12},b={n:100,maxDrawdownR:8,totalR:12};
  const ci=[20,60].map(block=>({block,ci95:[.01,.22]}));
  assert.equal(verdict(a,b,ci).eligibleForForwardTest,true);
  assert.equal(verdict(a,{...b,n:99},ci).eligibleForForwardTest,false);
  assert.equal(verdict(a,{...b,totalR:11},ci).eligibleForForwardTest,false);
  assert.equal(verdict(a,b,[ci[0]]).eligibleForForwardTest,false);
  ci[1].ci95[0]=0;
  assert.equal(verdict(a,b,ci).eligibleForForwardTest,false);
});

test('Una chiusura anticipata entro gli ultimi sei fixing non rende matura la coorte',()=>{
  const t={signal_day:days[3],status:'chiusa',r:-1,entry_day:days[4],exit_day:days[5],sessions:1};
  const late={...t,signal_day:days[4],entry_day:days[5],exit_day:days[6]};
  assert.deepEqual(complete([t,late],days),[t]);
  assert.throws(()=>complete([{...t,status:'aperta'}],days));
  assert.throws(()=>complete([{...t,entry_day:days[3]}],days));
});

test('Ogni scenario conserva le coppie inattive e il prezzo di riferimento del registro',()=>{
  const best={strategy:'ois',score:40,dir:1};
  const cards=[{pair:'EURUSD',base:'EUR',quote:'USD',carry:{base:1,quote:3},best,directions:{current:1,combined:0}}];
  const rows=[{day:days[0],cards}];
  assert.deepEqual(scenario(rows,'current')[0].cards[0].strategy[5].best,best);
  const s=scenario(rows,'combined')[0].cards;
  assert.equal(s.length,1);
  assert.equal(s[0].strategy[5].operativo,false);
  assert.deepEqual(s[0].carry,cards[0].carry);
  assert.throws(()=>scenario(rows,'bad'));
});

const cfg={costs:{majors:['EURUSD'],crossesEurGbpJpy:true,spreadPips:{major:1,cross:2,other:3},swapMarkupPctYear:1}};
test('Lo stress raddoppia solo spread e ricarico senza mutare il modello',()=>{
  const cost=(base,quote,c)=>tradeCostPct('EUR','USD',1,1,5,base,quote,c);
  const s=stress(cfg);
  assert.equal(cfg.costs.spreadPips.major,1);
  assert.ok(Math.abs(cost(2,1,s)-cost(2,1,cfg)-cost(0,0,cfg))<1e-10);
});

test('Esposizione tra ingresso e uscita, drawdown al fixing e riconciliazione in R',()=>{
  const zero={costs:{...cfg.costs,spreadPips:{major:0,cross:0,other:0},swapMarkupPctYear:0}};
  const path=[1,Math.exp(-.005),Math.exp(.01),1];
  const t={pair:'EURUSD',dir:1,entry_day:days[0],exit_day:days[2],entry:1,exit:path[2],sessions:2,stop_pct:1,r:1};
  const {pnl,stats}=metrics([t,{...t,pair:'EURGBP'}],days.slice(0,4),{EURUSD:path,EURGBP:path},zero);
  assert.equal(stats.totalR,2);
  assert.equal(stats.doubleCostsTotalR,2);
  assert.ok(Math.abs(stats.maxDrawdownR-1)<1e-9);
  assert.equal(pnl[3],0);
  assert.equal(stats.exposure.repeatedDays,2);
  assert.deepEqual(stats.exposure.largest,{n:2,leg:'+EUR',day:days[0]});
  assert.throws(()=>metrics([{...t,r:0}],days,{EURUSD:path},zero));
});
