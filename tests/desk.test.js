import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coverageView, desk, deskGroups, editionStamp, levelGeometry, matchRates, profileView,
  strategyHistory, watchState
} from '../site/desk.js';
import { watchPage } from '../site/watch.js';

function example(pair='EURGBP', status='rialzista', group='active', dir=1) {
  return {
    pair, base:pair.slice(0,3), quote:pair.slice(3), method:'ois',
    h:{5:{status,delta:20.7,z:3.22},20:{status:'neutrale'}},
    watch:{5:{group,dir,reason:'esempio'},20:{group:'avoid',dir:0}},
    auction:{
      profile:{val:0.83597,poc:0.83710,vah:0.83890,session:'2026-12-17'},
      read:{price:0.83548,dir:0,state:'Sotto la VAL'}
    }
  };
}

test('Livelli AMT in scala con un prezzo esterno e distanze in pip',()=>{
  const a=example().auction;
  const g=levelGeometry(a,'GBP');
  const [lo,mid,hi]=g.marks;
  assert.ok(g.price<lo && lo<mid && mid<hi && hi<=100);
  assert.ok(Math.abs((mid-lo)/(hi-lo) - (0.83710-0.83597)/(0.83890-0.83597))<1e-8);
  assert.equal(g.ref,'VAL');
  assert.match(profileView(a,'GBP'),/4,9 pip sotto la VAL/);
  a.read.price=a.profile.val;
  assert.match(profileView(a,'GBP'),/Sul livello VAL/);
  a.read.price=a.profile.vah;
  assert.match(profileView(a,'GBP'),/Sul livello VAH/);
  a.read.price=0.83910;
  assert.match(profileView(a,'GBP'),/2,0 pip sopra la VAH/);
});

test('Il pip dello yen è un centesimo e il riferimento interno è il POC',()=>{
  const a={profile:{val:161.475,poc:162.115,vah:162.186},read:{price:161.871}};
  assert.equal(levelGeometry(a,'JPY').ref,'POC');
  assert.match(profileView(a,'JPY'),/24,4 pip sotto il POC/);
});

test('Livelli mancanti o manuali non producono prezzi o trigger inventati',()=>{
  assert.equal(levelGeometry(null,'GBP'),null);
  assert.equal(levelGeometry({profile:{val:1,poc:1.2,vah:1.1}},'GBP'),null);
  assert.match(profileView({profile:{val:0.9}},'GBP'),/non disponibile/);
  const a=example().auction;
  a.manual=true;
  a.profile.source='<MT5>';
  delete a.read.price;
  const html=profileView(a,'GBP');
  assert.match(html,/Manuale · &lt;MT5&gt;/);
  assert.match(html,/Nessun prezzo M15/);
  assert.doesNotMatch(html,/class="mark"|NaN|undefined/);
});

test('Il desk confronta il trigger con la strategia e la pagina AMT con il bias tassi',()=>{
  const r=example('EURGBP','ribassista');
  r.auction.read={dir:1,price:0.83650,state:'Rientro dalla VAL',trigger:'engulfing'};
  assert.match(desk({rows:[r]}),/1 con conferma AMT concorde/);
  assert.match(desk({rows:[r]},true),/Trigger contrario ai tassi/);
  for (const [status,expected] of Object.entries({rialzista:'with',ribassista:'against',neutrale:'flat',dati_insufficienti:'missing'})) {
    r.h[5].status=status;
    assert.equal(matchRates(r),expected);
  }
  r.auction.read.dir=0;
  assert.equal(matchRates(r),null);
  assert.deepEqual(deskGroups([r],true),[]);
});

test('I filtri della watchlist separano dati insufficienti ed esclusioni per orizzonte',()=>{
  const a=example('AUDUSD','dati_insufficienti','avoid',0);
  const b=example('EURUSD','neutrale','avoid',0);
  a.watch[5].reason='storico < 120';
  assert.equal(watchState(a),'missing');
  assert.equal(watchState({horizons:a.h,watch:a.watch}),'missing');
  assert.equal(watchState(a,20),'avoid');
  const L={rows:[a,b]};
  assert.match(coverageView(L),/1 valutabile/);
  assert.match(coverageView(L),/storico &lt; 120/);
  const available=watchPage(L,'5','avoid','USD');
  assert.match(available,/data-go="EURUSD"/);
  assert.doesNotMatch(available,/data-go="AUDUSD"/);
  assert.match(watchPage(L,20,'avoid','AUD'),/data-go="AUDUSD"/);
});

test('Il desk non promuove le coppie osservate quando la selezione è vuota',()=>{
  const a=example('EURGBP','rialzista','watch');
  const b=example('EURUSD','neutrale','avoid',0);
  const html=desk({rows:[a,b]},false,'EURUSD');
  assert.match(html,/0 idee selezionate/);
  assert.match(html,/data-pair="EURGBP" aria-pressed="true"/);
  assert.doesNotMatch(html,/data-pair="EURUSD"/);
  assert.match(desk({rows:[b]}),/Nessuna idea/);
  assert.match(desk({rows:[a,b]},true),/Nessun trigger/);
  assert.match(desk({rows:[]}),/Apri watchlist/);
});

test('Storico delle strategie separato dalle stime sperimentali e dagli esiti del registro',()=>{
  const r=example();
  r.estimate={5:{status:'ok',n:304,groups:171,p:0.513,p_ci:[0.456,0.562],r:-0.01,experimental:{p:0.558}}};
  const html=strategyHistory({rows:[r]});
  assert.match(html,/51,3%/);
  assert.match(html,/45,6% – 56,2%/);
  assert.match(html,/-0,01 R/);
  assert.doesNotMatch(html,/55,8%/);
  r.estimate[5].status='campione insufficiente';
  assert.equal(strategyHistory({rows:[r]}),'');
});

test('Le anteprime e i dati arretrati sono distinti da una chiusura confermata',()=>{
  const L={as_of:'2026-12-18',signal_instant:'2026-12-18T21:00:00Z',briefing:{mode:'Anteprima'}};
  assert.doesNotMatch(editionStamp(L),/22:00/);
  L.briefing.mode='Edizione confermata';
  assert.match(editionStamp(L),/Confermata · 22:00/);
  L.briefing.mode='Dati arretrati';
  assert.match(editionStamp(L),/Dati arretrati/);
  L.intraday=true;
  assert.match(editionStamp(L),/Anteprima intraday/);
});
