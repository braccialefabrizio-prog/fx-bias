import test from 'node:test';
import assert from 'node:assert/strict';
import { scan,profiles,windowOf } from './auction.mjs';
import { step,day } from './archive.mjs';

const levels={profile:{val:100,vah:120,poc:110},earlier:{poc:130}};
const t=Date.parse('2026-03-19T22:00:00Z');
const bar=(open,close,low,high,volume=100)=>({open,close,low,high,volume});
const waiting=bar(106,105,104,107);
const history=Array(20).fill(waiting);
const stamp=(xs)=>[...history,...xs].map((r,i)=>({...r,t:t+(i-20)*step}));
const run=xs=>scan(stamp(xs),levels,1,t,t+step*xs.length);
const rev=[bar(105,102,101,106),bar(101,106,100,107),bar(107,106,105,108)];
const fail=[bar(102,99,97,103,50),bar(99,101,98,102),bar(101,108,100,109),waiting];
const trend=[bar(118,121,117,122,155),bar(121,123,120,125),bar(123,124,122,126),
  bar(124,125,124,127),bar(121,124,120,125),bar(124,123,122,126)];

test('Rifiuto interno, seconda chiusura e apertura successiva. Prezzo e bersaglio si riferiscono alla posizione',()=>{
  const a=run(rev);
  assert.equal(a.scenario,'reversal');
  assert.equal(a.trigger,'engulfing');
  assert.equal(a.entryAt,t+2*step);
  assert.equal(a.entry,107);
  assert.equal(a.target,110);
  assert.equal(a.invalidation,100);
  assert.equal(run(rev.slice(0,-1)).scenario,'no_trade');
  assert.equal(run([rev[0],rev[1],bar(111,108,105,114)]).scenario,'no_trade');
});
test('Stesso segnale se cambiano futuro o estremi della barra di ingresso',()=>{
  const bars=stamp([...rev,waiting,waiting]);
  const a=scan(bars,levels,1,t,t+5*step);
  bars[22]={t:t+step*2,open:107};
  bars[23].high=2000;
  assert.deepEqual(scan(bars,levels,1,t,t+5*step),a);
});
test('Violazione debole e rientro rapido possono generare una falsa rottura',()=>{
  const a=run(fail);
  assert.equal(a.scenario,'failed_auction');
  assert.equal(a.trigger,'break4');
  assert.equal(a.relative,.5);
  assert.equal(a.entryAt,t+3*step);
  assert.equal(run([{...fail[0],volume:150},...fail.slice(1)]).scenario,'no_trade');
});
test('L’assenza di un rientro rapido o un POC già raggiunto annullano il setup',()=>{
  const outside=bar(99,98,97,99,55);
  assert.equal(run([fail[0],outside,outside,outside,...fail.slice(1)]).scenario,'no_trade');
  assert.equal(run([rev[0],{...rev[1],high:111},rev[2]]).scenario,'no_trade');
});
test('Quattro chiusure esterne con volume e retest, con POC precedente in direzione',()=>{
  const a=run(trend);
  assert.equal(a.scenario,'continuation');
  assert.equal(a.entryAt,t+5*step);
  assert.equal(a.target,130);
  assert.equal(a.invalidation,120);
  assert.equal(run(trend.map(b=>({...b,volume:100}))).scenario,'no_trade');
  assert.equal(run(trend.slice(0,4)).scenario,'no_trade');
  assert.equal(run([...trend.slice(0,4),bar(121,119,118,123),...trend.slice(4)]).scenario,'no_trade');
  assert.equal(scan(stamp(trend),{...levels,earlier:{poc:121}},1,t,t+6*step).target,null);
});
test('L’accumulo al bordo viene annotato senza aggiungere una condizione di ingresso',()=>{
  const near=bar(118,119,117,119,125);
  const a=run([...Array(5).fill(near),...trend]);
  assert.equal(a.scenario,'continuation');
  assert.equal(a.accumulation,true);
  assert.equal(run(trend).accumulation,false);
});
test('Simmetria del motore short per tutti gli scenari',()=>{
  for (const xs of [rev,fail,trend]) {
    const mirror=stamp(xs).map(b=>({...b,open:220-b.open,close:220-b.close,low:220-b.high,high:220-b.low}));
    const b=scan(mirror,{...levels,earlier:{poc:90}},-1,t,t+xs.length*step),a=run(xs);
    assert.equal(b.scenario,a.scenario);
    assert.equal(b.entry,220-a.entry);
    assert.equal(b.target,220-a.target);
    assert.equal(b.entryAt,a.entryAt);
  }
});
test('Un buco prima della conferma è distinto dalla rinuncia. Nessun recupero di trigger ante finestra',()=>{
  assert.equal(scan(stamp(rev).filter(b=>b.t!==t+step),levels,1,t,t+3*step).scenario,'unavailable');
  assert.equal(scan(stamp(rev),levels,1,t+2*step,t+3*step).scenario,'no_trade');
  assert.equal(run(Array(40).fill(waiting)).scenario,'no_trade');
  assert.equal(scan(stamp(rev),null,1,t,t+3*step).scenario,'unavailable');
});

test('Il calendario rispetta weekend e settimane di disallineamento fra Roma e New York',()=>{
  const idea={signal_day:'2026-03-13',opened_at:'2026-03-13T21:01:00Z',entry_day:'2026-03-16'};
  const a=windowOf(idea);
  assert.equal(a.from,Date.parse('2026-03-15T21:15:00Z'));
  assert.equal(a.until,Date.parse('2026-03-16T12:00:00Z'));
  assert.equal(a.anchor,Date.parse('2026-03-12T21:00:00Z'));
  const b=windowOf({...idea,opened_at:'2026-03-16T01:01:00Z'});
  assert.equal(b.from,Date.parse('2026-03-16T01:15Z'));
  assert.throws(()=>windowOf({...idea,opened_at:'2026-03-16T14:00Z'}));
});

test('Il profilo non cambia con nuove barre dopo il limite e rifiuta sedute obsolete',()=>{
  const start=Date.parse('2026-02-02T22:00Z'),anchor=start+day;
  const cfg={minBars:80,share:.7,bins:40,balance:{}};
  const bars=Array.from({length:96},(_,i)=>({...waiting,t:start+i*step,high:107+i%3}));
  const a=profiles(bars,anchor,cfg);
  assert.ok(a?.profile);
  assert.deepEqual(profiles([...bars,{...waiting,t:anchor,volume:1e6}],anchor,cfg),a);
  assert.equal(profiles(bars.slice(0,79),anchor,cfg),null);
  assert.equal(profiles(bars,anchor+6*day,cfg),null);
});
