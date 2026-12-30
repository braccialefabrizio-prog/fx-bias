import test from 'node:test';
import assert from 'node:assert/strict';
import {journal,observations} from '../src/giornale.js';
import {classify} from '../src/newsroom.js';
import {themes,category} from '../site/temi.js';
import {ranking,sofia} from '../site/sofia.js';
import {align,articleStory,currencyRace,lineValues,magazine,body} from '../site/articoli.js';
import {drafts,cards} from '../site/redazione-model.js';

const now=Date.parse('2026-12-30T09:00:00Z');
const sample=Array.from({length:68},(_,i)=>[new Date(now-(68-i)*86400000).toISOString().slice(0,10),i+100]);
const series=Object.fromEntries(['fx.USD','fx.JPY','fx.AUD','fx.GBP','fx.NZD','fx.CAD','fx.CHF','y2.USD','y2.EUR','ctx.GOLD','ctx.SP500','NVDA'].map(k=>[k,sample]));
const release={ccy:'JPY',indicator:'Tokyo Core CPI y/y',period:'2026-12',time_utc:'2026-12-24T23:30:00Z',consensus:3.2,actual:3.1,previous:2.9,previous_revised:2.8,source:'https://www.stat.go.jp/'};
const journalData={series,macro:[release]};
const news={id:'n1',at:'2026-12-29T05:10:01Z',title:'Tregua in Ucraina',topic:'Geopolitica',refs:[{source:'Test',url:'https://example.org/'}],windows:{5:{moves:{xauusd:.01}},30:{moves:{xauusd:-.04,usdjpy:.3}},120:{moves:{}}}};
const feed={groups:[news],markets:{xauusd:'Oro',usdjpy:'USD/JPY'}};

test('sezioni distinte anche per le notizie finanziarie e gli attacchi informatici',()=>{
  const texts=['Yen in calo dopo la riunione BoJ','Apple presenta la trimestrale','Il metallo giallo sale','Lo spread tra Btp e Bund','Raid a Cuba','L’inflazione accelera','La Borsa di Sofia batte Wall Street'];
  for(const [i,title] of texts.entries()){
    const item=classify({title});assert.ok(item,title);assert.equal(category({...item,title}),themes[i]);
  }
  assert.notEqual(classify({title:'Attacco informatico a VodafoneThree'})?.topic,'Geopolitica');
  assert.notEqual(classify({title:'Raccomandazioni a Wall Street'})?.topic,'Commercio');
  assert.equal(classify({title:'Dazi contro la Cina'}).topic,'Commercio');
});
test('nessun dato del futuro, ancora indisponibile o riportato nel fine settimana',()=>{
  const point={d:'2026-12-28',v:1.55,avail:'2026-12-28T15:00:00Z'};
  const a=observations([point,{...point,v:2,d:'2026-12-29',avail:'2026-12-30T14:00:00Z'},
    {...point,d:'2026-12-30'},{...point,d:'2026-12-27'},{...point,d:'2026-12-26'},{...point,d:'2026-12-25',v:null}],now);
  assert.deepEqual(a,[[point.d,1.55]]);
});
test('una serie assente non blocca il giornale e le azioni sono lette una volta al giorno',async()=>{
  let calls=0;
  const prices=async()=>{calls++;return sample.map(([d,v])=>({d,v}));};
  const load=()=>{throw Error('offline');};
  const j=await journal({now,load,prices});
  assert.equal(calls,3);
  const k=await journal({now,load,prices,previous:j});
  assert.equal(calls,3);assert.deepEqual(k,j);
  assert.deepEqual(magazine(null,k),[sofia]);
});
test('solo date in comune e unità coerenti fra percentuali e punti base',()=>{
  assert.deepEqual(align(sample.slice(0,2),sample.slice(1,3)),[[sample[1][0],101,101]]);
  const rows=[['2026-12-21',1,5],['2026-12-22',1.25,4.5]];
  assert.deepEqual(lineValues(rows,1,true)[1].slice(1),[25,-50]);
  assert.ok(Math.abs(lineValues(rows,1)[1][2]+10)<1e-8);
});
test('Sofia, conversioni già disponibili e inversione tra Romania e Ungheria',()=>{
  assert.equal(ranking().length,13);assert.equal(ranking(true).length,8);
  assert.equal(ranking()[1].name,'Bucarest');assert.equal(ranking(true)[1].name,'Budapest');
  assert.equal(ranking(true).find(r=>r.name==='Wall Street').value,19);
  assert.ok(!ranking(true).find(r=>r.name==='Oslo'));
  assert.equal(ranking(true)[0].value,95.5);
});
test('sette sezioni con testo, grafico e fonti. Le finestre senza prezzi sono escluse',()=>{
  const stories=magazine(feed,journalData);
  assert.deepEqual(new Set(stories.map(s=>s.theme)),new Set(themes));
  assert.equal(new Set(stories.map(s=>s.id)).size,stories.length);
  for(const s of stories){
    assert.ok(s.chart&&s.sections.length>=2&&s.intro.length>=2&&s.refs.length);
    assert.ok(!/undefined|NaN|Infinity/.test(body(s)));assert.match(s.id,/^[\w-]+$/);
  }
  const item=stories.find(a=>a.original==='n1');
  assert.deepEqual(item.chart.windows.map(w=>w.m),[5,30]);
  assert.equal(stories.find(a=>a.chart.type==='macro').chart.rows[0][1],2.8);
  assert.equal(magazine({...feed,groups:[{...news,windows:{}}]})[1].chart,null);
});
test('classifica delle valute invertita per un investitore che ritorna in euro',()=>{
  const date=sample.at(-1)[0];
  const a=currencyRace({...series,'fx.USD':[...sample.slice(0,-1),[date,73.5]]});
  assert.deepEqual(a.tickers[0],['USD',100]);assert.equal(a.chart.defaultFrame,20);
  assert.equal(currencyRace({...series,'fx.JPY':[]}),undefined);
});
test('il collegamento datato ricostruisce la finestra originale e la lettera mantiene i paragrafi',()=>{
  const previous='forex-'+sample.at(-3)[0];
  const a=magazine(feed,journalData,previous).find(a=>a.id===previous);
  assert.equal(a.chart.points.at(-1)[0],sample.at(-3)[0]);
  for(const s of [sofia,a]){
    const adapted=articleStory(s);
    const copy=drafts(adapted,'Osservazione personale');
    assert.ok(copy.Newsletter.includes(body(s)));assert.ok(copy.Newsletter.includes(s.refs[0][1]));
    assert.ok(copy.Telegram.includes('/art-'+s.id));assert.ok(copy.Instagram.includes('Osservazione personale'));
    assert.equal(cards(adapted).Telegram[0].frame,'article');
    assert.equal(cards(adapted).Instagram[1].frame,'article');
  }
});


import {opening} from '../src/editoriale.js';
import {storeEdition} from '../tools/archivia-editoriale.mjs';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('incipit facoltativo coerente con la rubrica, nessun copia e incolla della fonte',()=>{
  const text='Immagina di avere una fattura in dollari da pagare il mese prossimo. Quanto conta il cambio alla scadenza?';
  assert.equal(opening(text,'Forex'),text);
  assert.equal(opening(text,'Rendimenti'),undefined);
  assert.equal(opening(text,'Forex',[{sintesi:text}]),undefined);
  assert.equal(opening(text.replace('il mese','il 25 del mese'),'Forex'),undefined);
  assert.equal(opening(text.replace('il cambio','il cambio di Milano'),'Forex'),undefined);
});
test('l’archivio mantiene i link dopo la rotazione del feed e conserva solo testo e dati pubblici',()=>{
  const folder=mkdtempSync(join(tmpdir(),'articoli-'));
  try{
    const dump=f=>writeFileSync(join(folder,'redazione.json'),JSON.stringify(f));
    dump({...feed,notes:'APPUNTO RISERVATO',journal:journalData});
    storeEdition(folder);
    dump({...feed,groups:[]});storeEdition(folder);
    const file=readFileSync(join(folder,'articoli','news-n1.json'),'utf8');
    assert.equal(JSON.parse(file).id,'news-n1');
    assert.doesNotMatch(file,/APPUNTO RISERVATO/);
  }finally{rmSync(folder,{force:true,recursive:true});}
});

import {focusMarkets,contextual} from '../site/temi.js';
import {MARKETS,measure} from '../src/newsroom.js';
test('confronto intraday fra azione e indice pertinente, senza inserire azioni in notizie estranee',()=>{
  const equity={...news,id:'s1',title:'Saipem ottiene un contratto',topic:'Mercati',windows:{}};
  const gold={...news,id:'s2',title:'Prezzo oro in calo',topic:'Mercati',windows:{}};
  const reference=Math.floor(Date.parse(news.at)/60000)*60000;
  const price=v=>t=>t===reference?100:t===reference+300000?100+v:null;
  measure([equity,gold],{itaidxeur:price(1),spmiteur:price(2),xauusd:price(3)},[],reference+400000);
  assert.deepEqual(equity.windows[5].moves,{itaidxeur:1,spmiteur:2,xauusd:3});
  assert.deepEqual(gold.windows[5].moves,{xauusd:3});
  const all=magazine({groups:[equity,gold],markets:{...MARKETS,...contextual}});
  const a=all.find(x=>x.original==='s1');
  assert.match(body(a),/Saipem segna \+2,00% e Italy 40 \+1,00%/);
  assert.deepEqual(a.tickers,[['Saipem',2],['Italy 40',1]]);
  assert.ok(!body(a).includes('Non abbiamo'));
  assert.ok(!JSON.stringify(all.find(x=>x.original==='s2').chart).includes('Saipem'));
});
test('prezzi dei contratti obbligazionari separati dallo spread e dai rendimenti',()=>{
  const g={...news,title:'Spread tra Btp e Bund in calo',topic:'Mercati'};
  assert.deepEqual(focusMarkets(g),['bundtreur','ustbondtrusd']);
  const a=magazine({groups:[g],markets:MARKETS}).at(-1);
  assert.match(body(a),/spread BTP-Bund si misura invece in punti base/);
});
