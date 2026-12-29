import test from 'node:test';
import assert from 'node:assert/strict';
import {FEEDS,MARKETS,parseFeed,classify,groupNews,quoteIndex,measure} from '../src/newsroom.js';
import {collect} from '../tools/redazione.mjs';
import {newsStory,deskStories,drafts,cards,urlOK,percent,verifiedName} from '../site/redazione-model.js';
import {buildTelegram} from '../src/telegram.js';

const MIN=60_000,T=Date.parse('2026-02-02T10:00:00Z');
const at=m=>new Date(T+m*MIN).toISOString();
const url='https://www.rainews.it/articolo';
const row={source:'RaiNews',title:'Attacco militare a Cuba',url,at:at(.5)};
const feed=(link=url,date=at(.5),title=row.title)=>'<rss><channel><item><title><![CDATA['+title+
  ']]></title><link>'+link+'</link><pubDate>'+date+'</pubDate></item></channel></rss>';
const bar=(end,close)=>({timestamp:T+(end-1)*MIN,close,high:close+.05,low:close-.05});
const seed=()=>groupNews([row],[],T+31*MIN);

test('metadati RSS, data esplicita, dominio e lingua',()=>{
  const [a]=parseFeed(feed(url+'?utm_source=news#id', 'Mon, 02 Feb 2026 11:00:30 +0100','<b>Attacco</b> a Cuba'),FEEDS[0],T+MIN);
  assert.equal(a.url,url);assert.equal(a.at,row.at);assert.equal(a.title,'Attacco a Cuba');
  assert.equal(classify(a).area,'Cuba');
  for(const s of [feed('https://rainews.it.example.org/falso'),feed('javascript:alert(1)'),feed(url,at(60)),feed(url,at(-5000)),feed(url,'2026-02-02T10:00:00')]){
    assert.deepEqual(parseFeed(s,FEEDS[0],T+MIN),[]);
  }
  assert.throws(()=>parseFeed('<!DOCTYPE rss>'+feed(),FEEDS[0],T+MIN));
  assert.equal(urlOK('data:text/html,test'),'');
  assert.equal(urlOK('https://user@example.com/'),'');
});
test('filtra le notizie, distingue comunicati e cronaca',()=>{
  assert.equal(classify({title:'Attacco di panico in aeroporto'}),null);
  assert.equal(classify({title:'US attacks in Havana'}).topic,'Geopolitica');
  assert.equal(classify({title:'Petrolio e Hormuz'}).topic,'Energia');
  assert.equal(classify({title:'Monetary policy statement',ccy:'USD',source:'Fed'}).topic,'Banche centrali');
  assert.equal(classify({title:'Public holiday',ccy:'JPY',source:'Bank of Japan'}),null);
});
test('URL deduplicati, due testate non certificano la notizia, la tregua è distinta',()=>{
  const b={source:'BBC',title:'Air strike on Havana',at:at(2),url:'https://bbc.com/news/1'};
  const c={...row,title:'Tregua a Cuba',url:url+'/2',at:at(4)};
  const original=seed(), groups=groupNews([row,b,b,c],original,T+6*MIN);
  assert.equal(groups.length,2);assert.equal(groups[1].refs.length,2);
  assert.equal(original[0].refs.length,1);assert.match(verifiedName(groups[1]),/da verificare/);
  assert.equal(groupNews([b],[{...original[0],caseStudy:true}],T+5*MIN).length,2);
  assert.deepEqual(groupNews([],original,T+8*86400000),[]);
});
test('prezzi M1 chiusi, esclusi duplicati discordanti e quotazioni ferme',()=>{
  const idx=quoteIndex([bar(0,100),bar(1,105),bar(1,110),bar(5,102),bar(6,103)],T+5*MIN+45000);
  assert.equal(idx(T),100);assert.equal(idx(T+MIN),null);
  assert.equal(idx(T+6*MIN),null);assert.equal(idx(T+4*MIN),null);
  assert.equal(quoteIndex([{...bar(0,100),high:100,low:100}],T)(T),null);
});
test('variazioni dalla stessa base, avviso per annunci simultanei, nessun riempimento',()=>{
  const idx=quoteIndex([bar(0,100),bar(5,101),bar(30,99)],T+30*MIN);
  const cal=[{ccy:'EUR',title:'CPI',impact:'high',time_utc:at(15)},{ccy:'JPY',title:'PPI',impact:'high',time_utc:at(33)}];
  const [a]=measure(seed(),{eurusd:idx,xauusd:()=>null},cal,T+30*MIN);
  assert.equal(a.windows[5].from,at(0));assert.equal(a.windows[30].to,at(30));
  assert.deepEqual(a.windows[5].moves,{eurusd:1});assert.equal(a.windows[30].moves.eurusd,-1);
  assert.equal(a.windows[120],undefined);assert.deepEqual(a.overlaps,['EUR · CPI']);
  measure([a],{eurusd:idx},cal,T+1440*MIN);
  assert.deepEqual(a.windows[1440].moves,{});assert.equal(a.windows[5].moves.eurusd,1);
});
test('aggiornamento ripetibile, prezzi mancanti ritentati e riferimenti conservati',async()=>{
  let count=0;
  const opts={now:T+31*MIN,readFeed:async f=>feed(new URL('/notizia',f.url).href,at(.5),f===FEEDS[0]?row.title:'Sport'),
    getBars:async id=>{count++;return id==='eurusd'?[bar(0,100),bar(5,101),bar(30,98)]:[];}};
  const first=await collect(opts);
  assert.equal(first.groups.length,1);assert.equal(first.sources.length,FEEDS.length);
  assert.equal(count,Object.keys(MARKETS).length);assert.ok(first.missing.includes('xauusd'));
  const second=await collect({...opts,previous:first,getBars:async id=>{
    assert.notEqual(id,'eurusd');return [bar(0,100),bar(5,98),bar(30,101)];}});
  assert.equal(second.groups.length,1);assert.equal(second.groups[0].windows[30].moves.eurusd,-2);
  assert.equal(second.groups[0].windows[30].moves.xauusd,1);assert.equal(second.missing.length,0);
});
test('bozze multicanale e versione legata ai dati, senza inventare prezzi',()=>{
  const [g]=seed(),s=newsStory(g,MARKETS),txt=drafts(s,'Appunto personale');
  assert.match(txt.Telegram,/attesa di quotazioni/);assert.match(txt.Newsletter,/Appunto personale/);
  assert.doesNotMatch(txt.Telegram,/NaN|undefined|0,00%/);
  assert.equal(percent(null),'—');
  const set=cards(s);
  assert.deepEqual([set.Telegram,set.TikTok,set.Instagram,set.Storie].map(x=>x.length),[1,4,6,2]);
  measure([g],{eurusd:quoteIndex([bar(0,100),bar(30,99),bar(120,102)],T+120*MIN)},[],T+120*MIN);
  const update=newsStory(g,MARKETS);
  assert.notEqual(update.version,s.version);assert.match(update.reversal,/−1,00%.*\+2,00%/);
  assert.ok(drafts(update).Verifica.includes(url));assert.match(cards(update).TikTok.at(-1).body,/Telegram/);
});
test('rubriche e rendimenti con periodo effettivo, nessuna serie ferma o futura',()=>{
  const obs=base=>Array.from({length:6},(_,i)=>({d:at((base+i)*1440).slice(0,10),v:2+i*.1}));
  const T=buildTelegram({as_of:'2026-02-02'},{series:{'y2.USD':{obs:[...obs(-5),...obs(1)]},'y2.GBP':{obs:obs(-16)}}},{now:at(0)});
  assert.match(T.brief.text,/28\/01 e il 02\/02/);assert.doesNotMatch(T.brief.text,/Regno Unito/);
  assert.equal(deskStories(T).length,T.posts.length);assert.deepEqual(deskStories(null),[]);
});
