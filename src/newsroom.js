// Fonti e misure indipendenti dall'engine dei bias. Tutte le date interne sono UTC.
import { SaxesParser } from 'saxes';
import { createHash } from 'node:crypto';

const MIN=60_000, H=60*MIN;
const iso = t=>new Date(t).toISOString();
const idOf = url=>createHash('sha256').update(url).digest('hex').slice(0,16);
import {subject,contextual,focusMarkets} from '../site/temi.js';
export const FEEDS = [
  ['RaiNews','https://www.rainews.it/rss/esteri'],
  ['RaiNews','https://www.rainews.it/rss/economiaefinanza'],
  ['RaiNews','https://www.rainews.it/rss/tutti'],
  ['Il Sole 24 Ore','https://www.ilsole24ore.com/rss/mondo.xml'],
  ['Il Sole 24 Ore','https://www.ilsole24ore.com/rss/finanza.xml'],
  ['Il Sole 24 Ore','https://www.ilsole24ore.com/rss/economia.xml'],
  ['BBC','https://feeds.bbci.co.uk/news/world/rss.xml'],
  ['BBC','https://feeds.bbci.co.uk/news/business/rss.xml'],
  ['Euronews','https://it.euronews.com/rss?level=theme&name=business'],
  ['ANSA','https://www.ansa.it/sito/notizie/economia/economia_rss.xml'],
  ['FinanzaOnline','https://www.finanzaonline.com/feed'],
  ['Wall Street Italia','https://www.wallstreetitalia.com/feed/'],
  ['Fed','https://www.federalreserve.gov/feeds/press_monetary.xml','USD'],
  ['BCE','https://www.ecb.europa.eu/rss/press.html','EUR'],
  ['Bank of England','https://www.bankofengland.co.uk/rss/news','GBP'],
  ['Bank of Japan','https://www.boj.or.jp/en/rss/whatsnew.xml','JPY'],
  ['Bank of Canada','https://www.bankofcanada.ca/content_type/press-releases/feed/','CAD'],
  ['RBA','https://www.rba.gov.au/rss/rss-cb-media-releases.xml','AUD']
].map(([name,url,ccy])=>({name,url,ccy}));
export const MARKETS = {
  dollaridxusd:'Indice USD', eurusd:'EUR/USD', usdjpy:'USD/JPY', usdchf:'USD/CHF',
  xauusd:'Oro', brentcmdusd:'Brent', usa500idxusd:'USA 500', usatechidxusd:'US Tech 100',
  gbpusd:'GBP/USD', audusd:'AUD/USD', usdcad:'USD/CAD', nzdusd:'NZD/USD'
};
export const WINDOWS=[5,30,120,1440];
const tidy = s=>s.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'”').replace(/&#39;/g,'’').replace(/\s+/g,' ').trim();
const fold = s=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,' ').replace(/\s+/g,' ').trim();

function fromItem(item,feed,now) {
  const title=tidy(item.title||''), stamp=(item.pubdate||item['dc:date']||'').trim();
  if(!title || !/(Z|GMT|UTC|[+-]\d\d:?\d\d)$/i.test(stamp))return;
  const time=Date.parse(stamp);
  if(!Number.isFinite(time)||time>now||now-time>72*H)return;
  let u;
  try { u=new URL(tidy(item.link||'')); } catch {return;}
  const domain=new URL(feed.url).hostname.replace(/^(www|feeds)\./,'');
  const hosts=feed.name==='BBC'? ['bbc.co.uk','bbc.com']:[domain];
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||
    !hosts.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))return;
  u.protocol='https:';u.hash='';
  for(const key of [...u.searchParams.keys()])if(/^(at_|utm_|ref$)/i.test(key))u.searchParams.delete(key);
  const summary=tidy(item.description||item.summary||'').slice(0,500);
  return {title:title.slice(0,300),url:u.href,source:feed.name,at:iso(time),ccy:feed.ccy,...(summary?{summary}:{})};
}

// Solo metadati da host configurati. Nessun recupero delle pagine puntate dai titoli.
export function parseFeed(xml,feed,now=Date.now()) {
  if(xml.length>2_000_000||/<!DOCTYPE/i.test(xml))throw Error('XML non ammesso');
  const data=[],p=new SaxesParser();let item=null,field='',depth=0,at=0,count=0;
  p.on('opentag',n=>{
    depth++;const name=n.name.toLowerCase();
    if(name==='item'){item={};at=depth;count++;}
    else if(item && depth===at+1 && ['title','link','pubdate','dc:date','description','summary'].includes(name))field=name;
  });
  const consume=s=>{if(item&&field)item[field]=(item[field]||'')+s;};
  p.on('text',consume);p.on('cdata',consume);
  p.on('closetag',node=>{
    if(item&&depth===at+1)field='';
    if(node.name.toLowerCase()==='item'&&item){
      const value=fromItem(item,feed,now);if(value)data.push(value);item=null;
    }
    depth--;
  });
  p.write(xml.trim()).close();
  if(!count)throw Error('Formato o feed vuoto');
  return data;
}

const regions=[
  ['Cuba',/\b(cub[ae]\w*|h?avana)\b/],
  ['Hormuz',/hormuz/],['Mar Rosso',/mar rosso|red sea|suez|houthi/],
  ['Ucraina',/ucrain|ukrain|kiev|kyiv/],['Taiwan',/taiwan/],['Iran',/\biran\w*|teheran|tehran/],
  ['Israele',/israel|gaza|hamas/],['Cina',/\bcina\b|cines|chin[ae]|beijing|pechino/],
  ['Russia',/russia|russ[oi]\b|russian|putin|mosca|moscow/],
  ['Giappone',/giappone|japan|\byen\b|\bboj\b|tokyo/],
  ['Regno Unito',/regno unito|\buk\b|britann|bank of england|\bboe\b|londra/],
  ['Eurozona',/eurozona|euro area|\bbce\b|\becb\b/],
  ['Canada',/canad|bank of canada/],['Australia',/australi|\brba\b/],
  ['Stati Uniti',/\b(usa|us|u s|fed|fomc|trump|washington|powell)\b|stati uniti|america|federal reserve/]
];
const topics=[
  ['Energia',/hormuz|petrolier|greggio|petrolio|\bbrent\b|\bwti\b|\boil\b|\bopec|gas naturale|gasdotto|tankers?|oilfield|suez|gas prices|raffiner/],
  ['Geopolitica',/\battacc(?:o|hi)\b(?! informatic| hacker| cyber)|\battacks?\b|missil|raid\b|bombard|bombing|air ?strike|strikes?\b|invasion|tregua|cessate il fuoco|ceasefire|bloc[cak]\w* naval|naval blockade|operazione militare|escalation|embargo|pace in ucraina|peace deal/],
  ['Commercio',/\bdazi(?:o)?\b|tariff|export control|sanzion|sanctions|stretta sui chip|chip curbs|restrizioni.*(?:chip|export)|guerra commerciale|trade (?:deal|war)|terre rare|rare earth/],
  ['Banche centrali',/federal reserve|\b(fed|fomc|bce|ecb|boe|boj|rbnz|rba|snb|bns)\b|bank of (?:england|canada|japan)|christine lagarde|central bank|banca centrale|tassi (?:di interesse|d interesse)|intervent\w*.*yen/],
  ['Macroeconomia',/inflazion|inflation|payrolls?|\b(pce|cpi|pil|gdp|pmi|ism|ppi|nfp)\b|disoccupazion|unemployment|occupazione usa|retail sales|recession|vendite al dettaglio|debito pubblico|shutdown|deficit/],
  ['Mercati',/nasdaq|wall street|yen\b|sterlina|euro dollaro|\bdollaro\b|\bgold price|oro (?:sale|scende|record|in calo)|treasur(?:y|ies)|bond yields|titoli di stato|spread btp|s p 500|borse\b|dow jones|default bancario|bank run|crisi bancaria|bitcoin/]
];
const metaphor=/opposizion\w* all attacco|all attacco (?:del governo|della maggioranza)|attacco (?:politico|verbale|in parlamento|della maggioranza)|attaccante|contro il governo|military strike in films/;
const exclude=/attacco (?:di panico|cardiaco)|campionat|champions league|calciatore|calcio|serie a\b|partita di|sciopero|workers? strike|football|sportiv|military strike in films/;
const policy=/monetary policy|fomc|bank rate|overnight rate|policy rate|interest rate decision|economic outlook|outlook for economic|summary of opinions|press conference|governor|inflation|lagarde|exchange rate|rate statement|cash rate|taux directeur/;

export function classify(item) {
  const t=fold(item.title);
  if(exclude.test(t)||metaphor.test(t)||/buy e sell|raccomandazioni sui principali titoli/.test(t))return null;
  let topic=/cyber ?attac|attacc(?:o|hi) (?:informatic|hacker)/.test(t)?'Mercati':topics.find(([,re])=>re.test(t))?.[0];
  if(item.ccy){
    if(!policy.test(t)&&!['Macroeconomia','Banche centrali'].includes(topic))return null;
    topic='Banche centrali';
  }
  if(!topic&&subject(t))topic='Mercati';
  if(!topic)return null;
  const area=item.ccy?item.source:(regions.find(([,re])=>re.test(t))?.[0]||'');
  const tags=t.split(' ').filter(k=>k.length>4&&!/^(della|delle|sulla|dello|degli|nella|dalla|after|about|their|could|perche|prima|dopo|contro|nuova|mondo|conferenza)$/.test(k));
  return {topic,area,tags:[...new Set(tags)].slice(0,18)};
}
const shared=(a,b)=>a.filter(x=>b.includes(x)).length;
const hoursBetween=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/H;
const score=e=> (e.primary?4:0)+(['Energia','Geopolitica','Commercio'].includes(e.topic)?3:e.topic==='Mercati'?0:2)+Math.min(3,new Set(e.refs.map(r=>r.source)).size);
const action = t=>/cessate il fuoco|tregua|ceasefire|peace deal/.test(t)?'tregua':
  /attacc|strike|bombard|raid\b|missil/.test(t)?'attacco':
  /inflation|inflazion|cpi\b/.test(t)?'inflazione':/daz|tariff/.test(t)?'dazi':'';
function compatible(group,row,c) {
  if(group.topic!==c.topic||hoursBetween(row.at,group.at)>12)return false;
  if(group.caseStudy||group.primary||row.ccy)return false;
  if(c.area&&group.area&&c.area!==group.area)return false;
  const a=action(fold(group.title)), b=action(fold(row.title));
  if(a&&b&&a!==b)return false;
  const terms=shared(group.tags,c.tags);
  return (a==='attacco'&&a===b&&c.area&&group.area===c.area&&['Cuba','Hormuz','Mar Rosso'].includes(c.area))||
    (terms>=2&&terms/Math.max(1,Math.min(group.tags.length,c.tags.length))>=.48);
}

export function groupNews(rows,previous=[],now=Date.now()) {
  const groups=structuredClone(previous).filter(g=>!metaphor.test(fold(g.title))&&Date.parse(g.at)<=now && (g.caseStudy||now-Date.parse(g.at)<7*24*H));
  const known=new Set(groups.flatMap(g=>g.refs.map(r=>r.url)));
  for(const row of [...rows].sort((a,b)=>a.at.localeCompare(b.at))){
    const c=classify(row);
    if(!c||known.has(row.url)||!Number.isFinite(Date.parse(row.at))||Date.parse(row.at)>now)continue;
    const ref={source:row.source,url:row.url,at:row.at};
    const g=groups.find(e=>compatible(e,row,c));
    if(g){
      // Due testate sullo stesso tema non sono di per sé due conferme indipendenti.
      if(g.refs.length<8&&g.refs.filter(r=>r.source===ref.source).length<2)g.refs.push(ref);
      if(g.refs[0].source==='BBC'&&row.source!=='BBC'&&!g.it){g.it=row.title;g.itSource=row.source;}
    } else {
      groups.push({id:idOf(row.url),...c,title:row.title,at:row.at,seen:iso(now),primary:!!row.ccy,
        refs:[ref],windows:{},overlaps:[]});
    }
    known.add(row.url);
  }
  for(const g of groups)g.rank=score(g);
  return groups.sort((a,b)=>(Number(!!b.caseStudy)-Number(!!a.caseStudy))||b.at.localeCompare(a.at)).slice(0,180);
}

// Ancora arrotondata per difetto. Solo minuti chiusi, nessun prezzo riportato
// dalla sessione precedente o da uno strumento rimasto fermo.
export function quoteIndex(bars,now) {
  const m=new Map(),bad=new Set();
  for(const b of bars||[]){
    const end=b.timestamp+MIN;
    if(!Number.isFinite(end)||end%MIN||end>now||!Number.isFinite(b.close)||b.close<=0)continue;
    if(m.has(end)&&m.get(end).close!==b.close)bad.add(end);
    m.set(end,b);
  }
  return end=>{
    const bar=m.get(end);
    if(!bar||bad.has(end))return null;
    let active=false;
    for(let i=0;i<5;i++){
      const b=m.get(end-i*MIN);
      if(!b||bad.has(end-i*MIN))continue;
      if(b.high>b.low||b.close!==bar.close)active=true;
    }
    return active?bar.close:null;
  };
}

export function measure(groups,quotes,calendar,now=Date.now()) {
  for(const g of groups) {
    const start=Math.floor(Date.parse(g.at)/MIN)*MIN;
    g.overlaps=[
      ...calendar.filter(e=>e.impact==='high'&&hoursBetween(e.time_utc,g.at)<=.5).map(e=>e.ccy+' · '+e.title),
      ...groups.filter(e=>e.id!==g.id&&hoursBetween(e.at,g.at)<=.5).map(e=>e.topic+(e.area?' · '+e.area:''))
    ].filter((v,i,all)=>all.indexOf(v)===i).slice(0,6);
    const related=focusMarkets(g);
    for(const n of WINDOWS){
      const end=start+n*MIN;
      if(end>now)continue;
      const w=g.windows[n]??={from:iso(start),to:iso(end),moves:{}};
      for(const [instrument,index] of Object.entries(quotes)){
        if(w.moves[instrument]!=null||(!MARKETS[instrument]&&!(contextual[instrument]&&related.includes(instrument))))continue;
        const pre=index(start), post=index(end);
        if(pre>0&&post>0)w.moves[instrument]=+((post/pre-1)*100).toFixed(4);
      }
    }
  }
  return groups;
}
