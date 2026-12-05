import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeBriefings, recentJournal, reviewWindow, nextReview, saveEdition } from '../src/briefing.js';
import { eventScenarios, priceLevels } from '../src/quadro.js';
import { briefingPage, pairBriefings, scenarioText } from '../site/briefing.js';

function card(day, price = 1, strategy = 'media', dir = 1) {
  const best = { strategy, dir, label: strategy === 'media' ? 'Ritorno alla media' : 'Flussi', n: 56, score: 55, edge: 0.678, fallback: true };
  return { pair: 'EURGBP', base: 'EUR', quote: 'GBP', as_of: day, strategy: {5: { operativo: true, best, regime: 'range/bassa' }, 20: {operativo: false}},
    quality: {5:{level:'alta',dir,factors:[],strategy:best.label}}, horizons: {5:{status:'neutrale'}}, uor: {flows:{5:{roney:-1.26},20:{roney:1.75}}},
    chart: { dates:[day], price:[price] }, levels: {ref_date:day,ref:price,up:price+0.01,down:price-0.01}, scenarios:[] };
}
function run(c, journal = [], finalize = true, at = c.as_of + 'T21:45:00.000Z') {
  return makeBriefings([c], journal, {day:c.as_of, now:at, model:'test-v1', horizons:[5,20], finalize});
}

test('Il briefing spiega dislocazione, shock e COT con i rispettivi dati e controlli', () => {
  const c = card('2026-12-04', 1, 'disloc');
  c.uor.signals = { disloc_detail: { lookback: 8, drivers: ['tassi', 'petrolio'], z: -2.31, actual_pct: -1.6, implied_pct: 0.3 } };
  c.horizons[5].delta = -35;
  run(c);
  const b = c.briefings[5];
  assert.match(b.record.reason, /sotto il valore/);
  assert.match(b.record.reason, /8 sedute.+-1,6%.+0,3%.+tassi, petrolio/);
  assert.match(b.record.reason, /2,31 volte/);
  assert.match(b.action, /scarto si sta chiudendo/);
  for (const [strategy, reason, action] of [
    ['shock', /una seduta.+forte calo/, /riassorbito il salto/],
    ['cot', /quattro settimane.+favorisce GBP rispetto a EUR/, /pubblicazione del prossimo COT/],
    ['disloc', /sopra il valore/, /driver restano concordi/]
  ]) {
    const short = card('2026-12-04', 1, strategy, -1);
    run(short);
    assert.match(short.briefings[5].record.reason, reason);
    assert.match(short.briefings[5].action, action);
    assert.doesNotMatch(short.briefings[5].record.reason, /rendimenti governativi|undefined/);
  }
});

test('La finestra segue il primo fixing dopo l’osservazione, le festività TARGET e l’ora di Roma', () => {
  assert.deepEqual(reviewWindow('2026-04-02','2026-04-02T20:45:00.000Z',5), {first:'2026-04-07',due:'2026-04-14'});
  assert.deepEqual(reviewWindow('2026-12-23','2026-12-23T21:45:00.000Z',5), {first:'2026-12-24',due:'2027-01-04'});
  assert.equal(reviewWindow('2026-12-02','2026-12-03T16:30:00.000Z',5).first,'2026-12-04');
  assert.equal(reviewWindow('2026-12-02','2026-12-03T11:00:00.000Z',5).first,'2026-12-03');
  assert.equal(nextReview('2026-07-06T14:00:00.000Z').at,'2026-07-06T14:30:00.000Z');
  assert.equal(nextReview('2026-12-04T22:30:00.000Z').at,'2026-12-05T21:45:00.000Z');
});
test('I livelli e la scadenza restano ancorati alla prima osservazione, incluso il riesame intraday', () => {
  const first=card('2026-12-01');const e=run(first).edition;
  const day2=card('2026-12-02',1.012);const preview=run(day2,[e],false);
  assert.equal(preview.edition,null);assert.equal(day2.briefings[5].record.state,'Confermata dal fixing');
  assert.deepEqual(day2.briefings[5].record.levels,first.levels);assert.deepEqual(day2.briefings[5].record.window,first.briefings[5].record.window);
  const e2=run(day2,[e]).edition;
  const day3=card('2026-12-03',0.988);run(day3,[e,e2]);assert.equal(day3.briefings[5].record.state,'In dubbio');
  assert.equal(day3.briefings[5].remaining,4);assert.equal(day3.briefings[5].history.length,3);
  const before=structuredClone(day2.briefings[5].record);const repeat=run(day2,[e,e2]);assert.equal(repeat.edition,null);assert.deepEqual(day2.briefings[5].record,before);
});
test('Cambi di strategia, perdita del filtro e mancanza di dati hanno esiti distinguibili', () => {
  const first=card('2026-12-01');const e=run(first).edition;
  const switched=card('2026-12-02',1,'flussi',-1);const e2=run(switched,[e]).edition;
  assert.match(switched.briefings[5].record.change,/sostituisce/);assert.notEqual(switched.briefings[5].record.window.due,first.briefings[5].record.window.due);
  const closed=card('2026-12-03');closed.strategy[5].operativo=false;const e3=run(closed,[e,e2]).edition;
  assert.equal(closed.briefings[5].active,false);assert.equal(closed.briefings[5].record.state,'Ritirata');
  const old=card('2026-12-04');old.strategy[5].operativo=false;run(old,[e,e2,e3]);assert.equal(old.briefings[5].record,null);assert.equal(old.briefings[5].history.at(-1).state,'Ritirata');
  const missing=card('2026-12-03');missing.chart.price=[null];missing.strategy[5].operativo=false;run(missing,[e,e2]);assert.equal(missing.briefings[5].record.state,'Dati da aggiornare');
});
test('Una tesi scaduta non viene riaperta da un retry o dalla sola persistenza del segnale sullo stesso fixing', () => {
  const c=card('2026-12-01');const e=run(c).edition;const due=card(c.briefings[5].record.window.due);
  const e2=run(due,[e]).edition;assert.equal(due.briefings[5].record.state,'Finestra conclusa');assert.equal(due.briefings[5].active,false);assert.equal(due.briefings[5].remaining,0);
  run(due,[e,e2]);assert.equal(due.briefings[5].record.state,'Finestra conclusa');
  const next=card('2026-12-10');run(next,[e,e2]);assert.equal(next.briefings[5].active,true);assert.notEqual(next.briefings[5].record.opened_at,c.briefings[5].record.opened_at);
});
test('Diario immutabile per fixing, nessuna scrittura retrodatata e modello tracciato', t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fx-brief-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const c=card('2026-12-02');const e=run(c).edition;
  assert.equal(saveEdition(dir,e),true);assert.equal(saveEdition(dir,{...e,model:'other'}),false);assert.equal(recentJournal(dir)[0].model,'test-v1');
  assert.equal(run(card('2026-12-01'),recentJournal(dir)).edition,null);assert.deepEqual(fs.readdirSync(dir),['2026-12-02.json']);
});
test('Gli scenari seguono ogni orizzonte anche con strategie opposte e senza consenso', () => {
  const c=card('2026-12-02');c.strategy[20]={operativo:true,best:{dir:-1}};
  const when='2026-12-03T10:00:00.000Z', base={ccy:'GBP',time_utc:when,impact:'high',title:'Unemployment Rate',consensus:'4.5%'};
  const parsed=eventScenarios(c,[base,{...base,title:'CPI',consensus:null},{...base,title:'FOMC Press Conference',consensus:'1'}],'2026-12-02T20:00:00.000Z');
  assert.equal(parsed[0].by_horizon[5].above,'rafforza');assert.equal(parsed[0].by_horizon[20].above,'indebolisce');assert.deepEqual(parsed[1].by_horizon,{});assert.deepEqual(parsed[2].by_horizon,{});
  assert.match(scenarioText(parsed[0],20),/indebolire la tesi/);assert.match(scenarioText(parsed[1],5),/Consenso assente/);
  assert.equal(priceLevels({quote:'GBP',chart:{dates:['2026-12-01','2026-12-02'],price:[1,null]},uor:{flows:{5:{risk_unit_pct:1}}}}).ref_date,'2026-12-01');
});
test('Briefing generale e schede motivano soltanto le idee operative e proteggono il testo delle fonti', () => {
  const c=card('2026-12-02');const e=run(c);const b=c.briefings[5];
  const l={briefing:e.schedule,as_of:c.as_of, generated_at:e.edition.at, model:{horizons:[5,20]},rows:[{...c,briefings:{5:{...b,reason:b.record.reason,due:b.record.window.due,state:b.record.state}}}]};
  assert.match(briefingPage(l),/#EURGBP\/5/);assert.doesNotMatch(briefingPage(l),/#EURGBP\/20/);assert.match(briefingPage(l),/1,26/);
  c.scenarios=[{title:'<script>test</script>',ccy:'GBP',time_utc:'2026-12-03T10:00:00.000Z',consensus:null}];const page=pairBriefings(c,l,'5');
  assert.match(page,/56 segnali/);assert.match(page,/Diario serale/);assert.match(page,/&lt;script&gt;/);assert.doesNotMatch(page,/<script>/);
});
