import test from 'node:test';
import assert from 'node:assert/strict';
import { realSeries, valueScore, ranks, spread, familyVote, blend, confirmed,
  legs, deduplicate, scoreHistory } from './factors.mjs';

test('Ranghi medi, dati assenti e almeno quattro valute',()=>{
  const rank=ranks({USD:0,EUR:1,JPY:1,CAD:2,GBP:null,CHF:NaN});
  assert.deepEqual(rank,{USD:0,EUR:.5,JPY:.5,CAD:1,GBP:null,CHF:null});
  const cross=spread({carry:rank,momentum:rank,value:rank},'CAD','GBP');
  assert.equal(cross.carry,null);
  assert.equal(ranks({USD:0,EUR:1,CAD:2}).CAD,null);
});

test('REER con ritardo minimo, prima disponibilità, revisione e limite di anzianità',()=>{
  const obs=Array.from({length:60},(_,i)=>({
    d:new Date(Date.UTC(2019,i+1,0)).toISOString().slice(0,10),
    avail:new Date(Date.UTC(2019,i+1,20)).toISOString(),fetched:'2024-01-21T00:00:00Z',v:100
  }));
  obs.at(-1).rev=[{at:'2024-02-20T00:00:00Z',v:80}];
  const series=realSeries({obs});
  assert.equal(valueScore(series,'2024-02-13'),null);
  assert.equal(valueScore(series,'2024-02-14'),0);
  assert.ok(valueScore(series,'2024-02-20')>0);
  assert.equal(valueScore(series,'2024-05-01'),null);
  obs.at(-1).fetched='2024-03-15T00:00:00Z';
  assert.equal(valueScore(realSeries({obs}),'2024-03-14'),null);
  obs.at(-1).avail='2024-03-22T00:00:00Z';
  assert.equal(valueScore(realSeries({obs}),'2024-03-21'),null);
});

test('Ogni famiglia pesa una volta anche con più segnali sui tassi',()=>{
  assert.equal(familyVote({ois:1,shock:1,proxy2y:1,media:-1}),0);
  assert.equal(familyVote({ois:1,shock:-1,cot:1}),.5);
  assert.equal(familyVote({}),null);
});

test('Due fattori correlati condividono la penalità, quello opposto è indipendente nel calcolo',()=>{
  const past=Array.from({length:60},(_,i)=>({carry:i,momentum:i,value:-i}));
  const signal={carry:1,momentum:1,value:-1};
  const m=blend(signal,past);
  assert.deepEqual(m.weights,{carry:.25,momentum:.25,value:.5});
  assert.equal(m.score,0);
  assert.equal(m.equal,1/3);
  assert.equal(blend(signal,past.slice(1)).score,m.equal);
  assert.equal(blend({carry:0,momentum:null,value:null},past).score,null);
  assert.equal(blend(signal,Array(253).fill(past[0])).correlations.carry_value.n,252);
  assert.equal(blend(signal,[...past,...Array(220).fill({})]).correlations.carry_value.rho,null);
});

test('Soglia stretta, astensione e nessuna inversione',()=>{
  assert.equal(confirmed(1,1,0),false);
  assert.equal(confirmed(-1,-1,-.01),true);
  assert.equal(confirmed(1,-1,-1),false);
  assert.equal(confirmed(0,1,1),false);
  assert.equal(confirmed(-1,-1,null),false);
});

test('Gambe comuni nello stesso verso, ordine per punteggio senza mutare le carte',()=>{
  assert.deepEqual(legs('EURGBP',-1),['GBP','EUR']);
  const c=(pair,dir,score)=>({pair,best:{dir,score}});
  const cards=[c('EURGBP',1,27),c('USDJPY',-1,31),c('EURUSD',1,50),c('GBPJPY',-1,29),c('USDCAD',1,28)];
  assert.deepEqual([...deduplicate(cards)],['EURUSD','GBPJPY','USDCAD']);
  assert.equal(cards[0].pair,'EURGBP');
});

test('La forza della valuta inverte il cambio contro euro. Futuro e finestra corrente restano esclusi',()=>{
  const currencies=['EUR','USD','CAD','AUD'];
  const dates=Array.from({length:320},(_,i)=>new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10));
  const series={}, proxy2y={};
  for (const [j,c] of currencies.entries()) {
    series['fx.'+c]={obs:dates.map((d,i)=>({d,v:1-(j===1 ? 1 : -j)*i/1000}))};
    proxy2y[c]={v:dates.map(()=>j)};
  }
  const input={cfg:{currencies},S:{series},replay:{dates,instants:dates,prices:[{b:'EUR',q:'USD'}],A:{proxy2y}}};
  const days=dates.slice(-2).map((day,k)=>({day,i:dates.length-2+k,cards:[{
    pair:'EURUSD',base:'EUR',quote:'USD',best:{dir:-1,score:40},votes:{proxy2y:-1},rate:'ribassista'
  }]}));
  const [a,b]=scoreHistory(days,input);
  assert.equal(a.panel.momentum.USD,1);
  assert.equal(a.cards[0].mix.correlations.carry_momentum.n,66);
  assert.equal(b.cards[0].mix.correlations.carry_momentum.n,67);
  assert.equal(a.cards[0].directions.combined,-1);
  series['fx.USD'].obs.at(-1).v=40;
  proxy2y.USD.v[319]=-1;
  const [again,changed]=scoreHistory(days,input);
  assert.deepEqual(again,a);
  assert.notDeepEqual(changed.panel,b.panel);
});
