import { lastSignals } from '../src/run.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { f2Release, rateTimeline, lastCommon } from '../src/rate-calendar.js';
import { rateArrays, macroContext, rateSignal, alignAsOf } from '../src/engine.js';
import { signalInstant,addDays } from '../src/util.js';
import { updateIdeas } from '../src/ideas.js';
import { selectStrategies } from '../src/decide.js';
import { sampleIndex, posterior, compareModels } from '../src/bayes.js';
import { collectAMT, priorSession, volumeProfile, readAuction, findBalance, sessionKey, sessionStart, sessionsFromBars } from '../src/amt.js';
import { classify, macroRegime } from '../src/watch.js';
import { observe, metrics, experimentReport } from '../src/observations.js';
import { snbDailyCsv } from '../src/sovereign-yields.js';
import { tradeCostPct } from '../src/uor.js';
import { reserveYields } from '../src/sources.js';
import { mergeSeries, loadSeries } from '../src/store.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const cfg=JSON.parse(fs.readFileSync(new URL('../config/model.json',import.meta.url)));
const day='2026-12-17', at=signalInstant(day,cfg), late='2026-12-17T22:35:00.000Z';

test('F2 del mercoledì disponibile il venerdì, il giovedì slitta di una settimana',()=>{
  assert.equal(f2Release('2026-12-09'),'2026-12-11T03:00:00.000Z');
  assert.equal(f2Release('2026-12-10'),'2026-12-18T03:00:00.000Z');
  assert.equal(f2Release('2026-07-08'),'2026-07-10T04:00:00.000Z');
});
test('F2 storica, primo scarico effettivo, nessuna propagazione oltre la soglia',()=>{
  const obs=[{d:'2023-12-01',v:3,avail:'2023-12-01T06:00Z',fetched:'2026-11-28T15:00Z'},
    {d:'2026-12-09',v:4,avail:'2026-12-09T06:00Z',fetched:'2026-12-11T12:00Z'}];
  const series={meta:{source:'RBA'},obs};
  const rows=rateTimeline(series,'y2.AUD',cfg);
  assert.equal(rows[0].avail.slice(0,10),'2023-12-01');
  assert.equal(rows[1].avail,'2026-12-11T12:00:00.000Z');
  const ds=['2026-12-10','2026-12-11','2026-12-14'];
  assert.deepEqual(rateArrays({series:{'y2.AUD':series}},cfg,ds,ds.map(d=>signalInstant(d,cfg))).proxy2y.AUD.v,[null,4,null]);
  assert.equal(obs[1].avail,'2026-12-09T06:00Z');
});
test('SNB giornaliera e mensile mantengono calendari distinti',()=>{
  const obs=['2026-11-30','2026-12-02'].map((d,i)=>({d,v:i+1,avail:d+'T10:00Z',x:{feed:i?'rendoblid':'rendeiduebd'}}));
  const rows=rateTimeline({obs},'y2.CHF',cfg);
  assert.equal(rows[0].avail.slice(0,10),'2026-12-02');
  assert.equal(rows[1].avail.slice(0,10),'2026-12-02');
  assert.deepEqual(alignAsOf({obs:rows},[day],[at],4).v,[null]);
});
test('CSV SNB seleziona il biennale, scarta duplicati e HTML',()=>{
  const s='header\n"Date";"D0";"Value"\n"2026-12-10";"2J";"-0.12"\n"2026-12-10";"1J";"0.3"';
  assert.equal(snbDailyCsv(s,'2J')[0].v,-0.12);
  assert.throws(()=>snbDailyCsv(s+'\n"2026-12-10";"2J";"0.5"','2J'));
  assert.throws(()=>snbDailyCsv('<html>error</html>','2J'));
});
test('spread di contesto solo a data comune e senza revisione futura',()=>{
  const us=new Map([[day,{v:3}],[addDays(day,-1),{v:2,rev:[{at:late,v:4}]}]]);
  const au=new Map([[addDays(day,-1),{v:3}]]);
  assert.equal(lastCommon({us,au},'us','au',at).bp,-100);
});
test('la sorpresa importata dopo il cutoff non entra nella decisione',()=>{
  const m={ccy:'USD',indicator:'CPI',time_utc:day+'T12:00Z',imported_at:late,actual:3,consensus:2};
  assert.equal(macroContext([m],'USD','2026-12-10',at,cfg).length,0);
  assert.equal(macroContext([m],'USD','2026-12-10',late,cfg).length,1);
});
function fixture(d=day,dir=-1) {
  const dates=Array.from({length:300},(_,i)=>addDays(d,i-299));
  return {base:'EUR',quote:'USD',pair:'EURUSD',carry:{base:3,quote:4},
    chart:{dates,price:dates.map((dt,i)=>i===299?1.1:1.10+0.001*(i%3))},
    strategy:{5:{operativo:true,best:{strategy:'ois',score:40,label:'Tassi',dir}}}};
}
const opts=day=>({day,now:day+'T22:00Z',model:cfg.version});
test('inversione serale, uscita e nuova entrata allo stesso fixing futuro, costi su durata effettiva',()=>{
  const old={pair:'EURUSD',h:5,dir:1,signal_day:addDays(day,-3),entry_day:addDays(day,-2),status:'aperta',entry:1.1,stop_pct:2,carry:{base:3,quote:4}};
  const evening=updateIdeas({ideas:[old]},[fixture()],cfg,opts(day));
  assert.equal(evening.ideas[0].status,'aperta');
  assert.equal(evening.ideas[1].status,'in attesa');
  const d=addDays(day,1), next=updateIdeas(evening,[fixture(d)],cfg,opts(d));
  assert.equal(next.ideas.length,2);
  assert.equal(next.ideas[0].exit_why,'invertita');
  assert.equal(next.ideas[0].exit_day,d);
  assert.equal(next.ideas[1].entry_day,d);
  assert.equal(next.ideas[0].cost_r,Math.round(tradeCostPct('EUR','USD',1.1,1,3,3,4,cfg)/2*100)/100);
});
test('una strategia robusta resta di contesto a 20 sedute e non passa senza dati a 5',()=>{
  const c={pair:'EURUSD',horizons:{5:{status:'dati_insufficienti'},20:{status:'rialzista'}},method:'ois',uor:{regime:'range/alta',signals:{cot:1}}};
  const G={get:()=>({score:55,n:45,edge:0.6})};
  selectStrategies([c],G,cfg);
  assert.equal(c.strategy[5].operativo,false);
  assert.equal(c.strategy[20].eligible,true);
  assert.equal(c.strategy[20].operativo,false);
  assert.equal(classify(c,5,cfg).group,'avoid');
});
const signal={method:'ois',pair:'EURUSD',h:5,regime:'misto/alta',date:'2022-01-03',exit:'2022-01-11',dir:1,netHit:true};
test('la gerarchia usa solo dati maturati ed esiti disgiunti',()=>{
  const signals=Array.from({length:100},(_,i)=>({...signal,pair:i<96?'CADJPY':'EURUSD',netHit:i>=96}));
  const p=posterior(sampleIndex(signals,day),signal,cfg);
  assert.equal(p.pair_n,4); assert.equal(p.samples.reduce((a,b)=>a+b),100);
  assert.ok(p.p>p.base && p.p<0.5);
  assert.equal(posterior(sampleIndex(signals,'2022-01-10'),signal,cfg),null);
  assert.deepEqual(posterior(sampleIndex([...signals,{...signal,exit:'2027-01-01'}],day),signal,cfg),p);
});
test('test annuale con esclusione degli esiti ancora aperti il primo gennaio',()=>{
  const prior=Array.from({length:60},()=>({...signal,exit:'2023-01-02'}));
  const next={...signal,date:'2023-01-05',exit:'2023-01-13'};
  assert.equal(compareModels([...prior,next],cfg)[5].n,0);
  assert.equal(compareModels([...prior.map(k=>({...k,exit:'2022-12-30'})),next],cfg)[5].n,1);
});
const bar=(day,i,open=1.1,close=1.101,low=1.099,high=1.102,volume=100)=>({t:Date.parse(day+'T00:00Z')+900000*i,open,close,low,high,volume});
const profile={val:1.09,poc:1.12,vah:1.15};
const bs=Array.from({length:6},(_,i)=>bar(day,i)).concat([bar(day,6,1.1,1.092,1.085,1.103),bar(day,7,1.091,1.104,1.0905,1.105)]);
test('AMT esclude weekend, duplicati e barre senza volume',()=>{
  assert.equal(priorSession('2026-12-14'),'2026-12-11');
  const raw=Array.from({length:96},(_,i)=>bar(day,i));
  const p=volumeProfile(raw,day,cfg.amt);
  assert.ok(p.val<=p.poc && p.poc<=p.vah && p.share>=0.7);
  assert.equal(volumeProfile(Array(96).fill(raw[0]),day,cfg.amt),null);
  assert.equal(volumeProfile(raw.map(b=>({...b,volume:0})),day,cfg.amt),null);
});
test('AMT rifiuto e engulfing senza anticipare la chiusura, invalidazione dopo POC o gap',()=>{
  assert.equal(readAuction(bs,day,day+'T01:59Z',profile).dir,0);
  assert.equal(readAuction(bs,day,day+'T02:00Z',profile).dir,1);
  assert.equal(readAuction(bs,day,day+'T02:00Z',profile,Date.parse(day+'T01:45Z')).dir,0);
  assert.equal(readAuction([...bs,bar(day,8,1.101,1.12,1.099,1.121)],day,day+'T02:15Z',profile).dir,0);
  assert.equal(readAuction([...bs,bar(day,10)],day,day+'T02:45Z',profile).dir,0);
  assert.equal(readAuction(bs,day,at,profile).dir,0);
});
test('un problema del feed AMT su una coppia non blocca le altre',async()=>{
  const prev=priorSession(day),raw=Array.from({length:96},(_,i)=>bar(prev,i));
  const f=await collectAMT([{pair:'EURUSD'},{pair:'USDJPY'}],day,at,cfg.amt,async p=>{
    if (p==='USDJPY') throw new Error('test');
    return raw;
  });
  assert.equal(f.health.rows,1); assert.equal(f.health.status,'parziale');
  assert.equal(f.results.EURUSD.read.dir,0);
});
test('classificazione separata per rientri, watchlist, direzione e conflitto',()=>{
  const k={strategy:'ois',dir:1,label:'Tassi',n:60,score:42,global_edge:1,recent_edge:-1};
  const c={method:'ois',horizons:{5:{status:'rialzista',z:1.1}},strategy:{5:{candidates:[k]}},uor:{signals:{disloc_detail:{z:2}}}};
  assert.equal(classify(c,5,cfg).group,'watch');
  c.strategy[5].candidates.push({...k,strategy:'disloc'});
  assert.equal(classify(c,5,cfg).group,'dislocation');
  c.auction={read:{dir:-1}};
  assert.equal(classify(c,5,cfg).group,'avoid');
  Object.assign(c.strategy[5],{operativo:true,eligible:true,best:k});
  assert.equal(classify(c,5,cfg).group,'active');
});
test('regime macro con evidenza osservata, senza inventare driver assenti',()=>{
  const c={base:'EUR',quote:'USD'};
  assert.equal(macroRegime(c,null,{}).name,'Misto');
  assert.equal(macroRegime(c,null,{USD:[{indicator:'Core CPI',surprise_z:1.5}]}).name,'Inflazione');
  assert.equal(macroRegime(c,{state:'risk-off'},{}).name,'Risk-off');
});
test('registri congelati a ogni chiusura, AMT neutro separato, nessun doppione o sovrapposizione',()=>{
  const row={pair:'EURUSD',h:5,macro:1,amt:-1,regime:'Misto',candidates:[{method:'ois',dir:1,selected:false,reasons:['test']}]};
  const edition={day,version:cfg.version,rows:[row]};
  let l=observe({},edition,[fixture()],cfg);
  assert.equal(l.trades.length,3);
  assert.equal(observe(l,edition,[fixture()],cfg),l);
  const d=addDays(day,1);
  l=observe(l,{...edition,day:d},[fixture(d)],cfg);
  assert.equal(l.trades.length,3);
  assert.ok(l.trades.every(t=>t.entry_day===d));
  const last=addDays(day,6);
  l=observe(l,{...edition,day:last,rows:[]},[fixture(last)],cfg);
  const s=experimentReport(l,cfg)[5].all;
  assert.equal(s.against.n,1); assert.equal(s.with.n,0); assert.equal(s.other.n,1);
  const neutral=observe({},{...edition,rows:[{...row,macro:0}]},[fixture()],cfg);
  assert.equal(experimentReport(neutral,cfg)[5].all.against.open,0);
});
test('drawdown aggregato per chiusura e profit factor',()=>{
  const closed=[1,-0.8,-1,0.2].map((r,i)=>({r,mae:-1,mfe:1,exit_day:addDays(day,Math.floor(i/2))}));
  assert.deepEqual(metrics(closed),{n:4,open:0,hit:50,avg:-0.15,sum:-0.6,dd:0.8,pf:0.67,mae:-1,mfe:1});
});


test('Riserva 2Y integra solo date mancanti recenti, dal primo scarico',async()=>{
  const opt={url:'https://example.test/tassi.csv',sources:['Tesoro']};
  const data='date,currency,yield_pct,source\n';
  const lines='2026-12-17,AUD,4.4,Tesoro\n2026-12-16,AUD,4.1,Tesoro\n2026-12-02,NZD,3.8,Tesoro\n';
  const s={AUD:{obs:[{d:'2026-12-16'}]}};
  const r=await reserveYields(opt,s,at,async()=>data+lines);
  assert.equal(r.health.rows,1);
  assert.equal(r.rows.AUD[0].d,day);
  assert.ok(r.rows.AUD[0].avail>=at);
  for(const bad of ['2026-12-17,CHF,1,Altro','2026-12-16,CHF,84,Tesoro','2026-12-19,CHF,1,Tesoro','2026-12-17,AUD,4.4,Tesoro']){
    const v=await reserveYields(opt,s,at,async()=>data+lines+bad);
    assert.deepEqual(v.rows,{});
    assert.equal(v.health.status,'errore');
  }
});
test('Un import successivo conserva il calendario F2 dei vecchi rendimenti AUD',()=>{
  const prev=process.env.FXB_DATA,dir=fs.mkdtempSync(join(tmpdir(),'fx-rate-'));
  process.env.FXB_DATA=dir;
  try {
    mergeSeries('y2.AUD',{source:'RBA'},[{d:'2026-12-10',v:3,avail:'2026-12-10T10:00Z'}],at);
    mergeSeries('y2.AUD',{source:'import CSV'},[{d:day,v:4,avail:at,x:{feed:'csv'}}],late);
    const x=rateTimeline(loadSeries('y2.AUD'),'y2.AUD',cfg);
    assert.equal(x[0].avail,f2Release('2026-12-10'));
    assert.equal(x[1].avail,late);
  } finally {
    if(prev==null) delete process.env.FXB_DATA; else process.env.FXB_DATA=prev;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('Due versioni allo stesso istante non duplicano i segnali al rilancio',()=>{
  const dir=fs.mkdtempSync(join(tmpdir(),'fx-signals-'));
  try {
    const rows=['v2','v3','v3'].map(model_version=>({signal_date:day,generated_at:late,model_version}));
    fs.writeFileSync(join(dir,'2026-12.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
    assert.deepEqual(lastSignals(dir),rows.slice(1));
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('sedute di New York con ora legale e ricerca dell\'equilibrio',()=>{
  assert.equal(new Date(sessionStart('2026-12-22')).toISOString(),'2026-12-21T22:00:00.000Z');
  assert.equal(new Date(sessionStart('2026-07-15')).toISOString(),'2026-07-14T21:00:00.000Z');
  assert.equal(sessionKey(Date.parse('2026-12-21T21:45:00Z')),'2026-12-21'); assert.equal(sessionKey(Date.parse('2026-12-21T22:00:00Z')),'2026-12-22');
  const D=(key,o,h,l,c)=>({key,o,h,l,c,from:Date.parse(key+'T00:00Z'),to:Date.parse(key+'T23:59Z')});
  // trend al ribasso, poi una seduta che scende e chiude dentro la zona successiva, poi 5 sedute di rotazione
  const days=[D('2026-12-14',175,175.4,174.6,174.8),D('2026-12-15',174.8,174.9,174.1,174.2),D('2026-12-16',174.2,174.3,172.7,173.1),
    D('2026-12-17',173.1,173.5,172.6,173.2),D('2026-12-18',173.2,173.4,172.5,172.8),D('2026-12-21',172.8,173.3,172.1,173.0),D('2026-12-22',173.0,173.2,172.6,172.7)];
  const b=findBalance(days,cfg.amt.balance);
  assert.equal(b.from,'2026-12-16'); assert.equal(b.sessions,5); assert.ok(b.balance);
  assert.ok(b.origin,'la discesa del 16 chiude dentro la zona: è l\'avvio dell\'equilibrio');
  // trend lento: sedute che si sovrappongono ma spostano la zona ogni giorno
  const slow=[0,1,2,3,4,5].map(i=>D('2026-12-'+String(14+i).padStart(2,'0'),170+0.5*i,170.6+0.5*i,169.9+0.5*i,170.5+0.5*i));
  assert.equal(findBalance(slow,cfg.amt.balance).balance,false,'un trend lento non è un equilibrio');
  const t=findBalance([D('2026-12-21',170,171,169.9,170.9),D('2026-12-22',171,172.2,170.9,172.1)],cfg.amt.balance);
  assert.equal(t.sessions,1); assert.equal(t.balance,false,'in trend non c\'è equilibrio: resta l\'ultima seduta');
  const raw=[]; for (let i=0;i<96*3;i++) raw.push({t:Date.parse('2026-12-17T22:00Z')+900000*i,open:1.1,close:1.1,low:1.099,high:1.101,volume:10});
  const S=sessionsFromBars(raw.filter(b=>![6].includes(new Date(b.t).getUTCDay()) && !(new Date(b.t).getUTCDay()===0 && new Date(b.t).getUTCHours()<22)),sessionStart('2026-12-21'));
  assert.deepEqual(S.map(s=>s.key),['2026-12-18'],'il fine settimana non forma sedute, il lunedì è la seduta in corso');
});
