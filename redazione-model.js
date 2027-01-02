import {contextual,focusMarkets} from './temi.js?v=giornale2';
// Un dossier alimenta tutti i formati. I testi di Fabrizio restano sul suo dispositivo.
export const periods=[5,30,120,1440];
export const channels=['Telegram','TikTok','Instagram','Storie','Newsletter'];
export const duration = m=>({5:'5 min',30:'30 min',120:'2 ore',1440:'24 ore'})[m];
export const percent=v=>!Number.isFinite(v)?'—':(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(v!==0&&Math.abs(v)<.005?4:2).replace('.',',')+'%';
const dt=(date,opts)=>new Date(date).toLocaleString('it-IT',{timeZone:'Europe/Rome',...opts});
export const day=d=>dt(d,{day:'2-digit',month:'short',year:'numeric'});
export const clock=d=>dt(d,{hour:'2-digit',minute:'2-digit'});
const strip=s=>String(s||'').replace(/[📊💪🌡️📈🏦📰🎯🗓️⚡🔢🎓🏛️🟢🔴⚪🔄🥇📅🗳️▪]/gu,'').replace(/^\s*[•-]\s*/,'').trim();
const unique=arr=>[...new Set(arr.filter(Boolean))];
const disclaimer='Analisi informativa. Le variazioni osservate non dimostrano un rapporto di causa ed effetto.';
export const urlOK=u=>{try{const x=new URL(u);return x.protocol==='https:'&&!x.username&&!x.password?x.href:'';}catch{return '';}};
export const verifiedName=g=>g.caseStudy?'Caso documentato':g.primary?'Fonte primaria':new Set(g.refs.map(r=>r.source)).size>1?'Più testate · da verificare':'Una fonte · da verificare';
export function marketRows(g,names) {
  const fav=({
    Energia:['brentcmdusd','xauusd','usdcad','dollaridxusd','eurusd','usatechidxusd'],
    Commercio:['usatechidxusd','audusd','dollaridxusd','brentcmdusd','eurusd','usdjpy'],
    Geopolitica:['brentcmdusd','xauusd','usdjpy','eurusd','usatechidxusd','dollaridxusd'],
    'Banche centrali':['eurusd','usdjpy','dollaridxusd','xauusd','gbpusd','usatechidxusd']
  })[g.topic]||['eurusd','dollaridxusd','usdjpy','xauusd','brentcmdusd','usatechidxusd'];
  const local=({'Bank of Japan':'usdjpy',Giappone:'usdjpy','Regno Unito':'gbpusd','Bank of England':'gbpusd',
    'Bank of Canada':'usdcad',Canada:'usdcad',RBA:'audusd',Australia:'audusd',Fed:'dollaridxusd',BCE:'eurusd'})[g.area];
  return unique([...focusMarkets(g),local,...fav,...Object.keys(names).filter(id=>!contextual[id])]).filter(id=>names[id]).map(id=>({
    id,label:names[id],values:periods.map(k=>g.windows[k]?.moves?.[id]??null)
  }));
}
const guide={
  'Geopolitica':'Se il movimento è esteso, dovrebbe comparire anche su altri mercati. Il dollaro e l’oro raccontano la stessa storia?',
  Energia:'Se il movimento del greggio continua, controlliamo anche il dollaro canadese. Su USD/CAD un calo equivale a un rafforzamento del CAD.',
  Commercio:'Osserviamo se il movimento si estende dalla tecnologia americana alle valute più esposte al commercio, come il dollaro australiano.',
  'Banche centrali':'La decisione era già attesa? Il prossimo confronto utile è tra il cambio e i rendimenti a due anni, usando date comuni.',
  Macroeconomia:'Per interpretare il dato servono il consenso disponibile prima dell’uscita e le eventuali revisioni. Attenzione agli annunci simultanei.',
  Mercati:'Il movimento si vede anche sulle valute o resta concentrato in una singola classe di attività?'
};
function asItalian(g){
  if(g.caseStudy)return 'USA e Cuba. Che cosa è rimasto del primo movimento?';
  if(g.it)return g.it;
  if(g.primary){
    const type=/minutes|summary of opinions|account of/i.test(g.title)?'La sintesi della riunione':/decision|statement|rate|monetary policy/i.test(g.title)?'Aggiornamento di politica monetaria':'Nuova comunicazione';
    return type+' · '+g.area;
  }
  if(g.refs[0]?.source==='BBC'){
    const s=g.title.toLowerCase();
    // Titoli italiani curati per i singoli lanci, mai riutilizzati su un altro evento.
    const italian={
      '9c32e781adf6d172':'Google segnala il furto di codice durante un attacco informatico',
      '6a01f58908504070':'Singapore, accuse a Megaspeed sul caso dei chip Nvidia',
      'cced1adc806819f8':'Putin ammette l’ingresso di un missile russo nello spazio aereo finlandese',
      '5cedb7b65d82018b':'Il presidente finlandese racconta alla BBC le scuse di Putin per il missile russo',
      'b9ab2c5517a78d5e':'Attacco a Cuba, gli Stati Uniti difendono la propria posizione',
      '9d4664d1af0e3002':'Cuba, la ricostruzione della BBC sulle ragioni dell’attacco statunitense',
      'ecf1e93b7990a54f':'I funerali del comandante di Hezbollah nella ricostruzione della BBC'
    };
    if(Object.hasOwn(italian,g.id))return italian[g.id];
    const label=/missile/.test(s)?'Notizie sui missili':/ceasefire/.test(s)?'Sviluppi sulla tregua':/tariff/.test(s)?'Nuove indicazioni sui dazi':/inflation/.test(s)?'Dati sull’inflazione':/oil|tanker/.test(s)?'Mercato petrolifero':/attack|strike/.test(s)?'Sviluppi sul conflitto':g.topic;
    if(label===g.topic&&!g.area)return 'Dalla BBC · '+g.title;
    return label+(g.area?' · '+g.area:'')+'. Quali mercati si sono mossi?';
  }
  return g.title;
}
const sources=g=>unique(g.refs.map(x=>x.source.split(' · ')[0])).join(', ');
const sourceStamp=g=>day(g.at)+' alle '+clock(g.at)+' italiane';
const pricing='Prezzi bid Dukascopy a un minuto. Indici e materie prime sono strumenti del feed.';
const fmtPair=p=>p.slice(0,3)+'/'+p.slice(3);
const short=d=>d.slice(8,10)+'/'+d.slice(5,7);
export const hasEditorial=g=>!!(g?.ai?.model&&Number.isFinite(Date.parse(g.ai.at))&&
  ['domanda','lettura','verifica'].every(k=>typeof g.ai.copy?.[k]==='string'&&g.ai.copy[k].length>5&&g.ai.copy[k].length<=360));
function deskRead(g){
  const d=g.desk;
  if(!d?.asOf||!/^[A-Z]{6}$/.test(d.pair)||!Array.isArray(d.horizons))return null;
  const pair=fmtPair(d.pair);
  const available=d.horizons.filter(x=>x.bias!=='n.d.');
  const heading='Desk FX del '+short(d.asOf)+' · '+pair;
  const bias=available.length?d.horizons.map(x=>x.n+' sedute '+x.bias).join(' · ')+
    (available.some(x=>x.selected)?'.':'. Coppia esclusa dalla selezione operativa.'):'Dati insufficienti per il bias a 5 e 20 sedute.';
  const c=d.cot;
  const position=c?'COT del '+short(c.date)+' · Posizione netta degli speculatori '+({USD:'sul Dollar Index',JPY:'in yen',EUR:'in euro',AUD:'in dollari australiani',GBP:'in sterline',CAD:'in dollari canadesi'}[c.ccy]||c.ccy)+
    ' al '+c.pct+'° percentile delle ultime '+c.weeks+' settimane.':'';
  const auction=d.amt?'Profilo dei volumi del '+short(d.asOf)+' · '+d.amt.replace('sopra la VAH','sopra il limite alto dell’area di valore').replace('sotto la VAL','sotto il limite basso dell’area di valore')+'.':'';
  const related=d.cross?fmtPair(d.cross.pair)+' · Bias a 5 sedute '+d.cross.bias+(d.cross.selected?'.':' con filtri operativi non superati.'):'';
  return {heading,bias,position,auction,related,pair,full:[heading,bias,related,position,auction].filter(Boolean).join('\n')};
}
// Un riscontro descrittivo basato soltanto su due misure simultanee della medesima finestra.
export function comparison(g){
  const pair=(g.desk?.pair||'').toLowerCase();
  const keys=g.topic==='Geopolitica'&&(!pair||pair==='usdjpy')?['xauusd','usdjpy']:
    g.topic==='Energia'&&(!pair||pair==='usdcad')?['brentcmdusd','usdcad']:
    g.topic==='Commercio'&&(!pair||pair==='audusd')?['audusd','eurusd']:
    [pair||'eurusd',pair==='eurusd'||!pair?'gbpusd':'eurusd'];
  const [a,b]=keys;
  const m=periods.filter(k=>[a,b].every(id=>Number.isFinite(g.windows[k]?.moves?.[id]))).at(-1);
  if(!m)return '';
  const {moves}=g.windows[m];
  const x=moves[a],y=moves[b];
  const label=id=>({xauusd:'oro',brentcmdusd:'Brent'})[id]||fmtPair(id.toUpperCase());
  const line='A '+duration(m)+' · '+label(a)+' '+percent(x)+' e '+label(b)+' '+percent(y)+'. ';
  if(!x||!y)return line+'Uno dei due prezzi è invariato alla precisione disponibile.';
  if(a==='xauusd')return line+(x>0&&y<0?'Sia l’oro sia lo yen hanno guadagnato sul dollaro.':
    x<0&&y>0?'Né l’oro né lo yen hanno guadagnato sul dollaro.':x>0?'L’oro è salito, lo yen si è indebolito.':'Lo yen si è rafforzato, l’oro è sceso.');
  if(a==='brentcmdusd')return line+'Il dollaro canadese si è '+(y<0?'rafforzato':'indebolito')+' sul dollaro USA mentre il Brent '+(x>0?'saliva.':'scendeva.');
  if(a==='audusd'&&b==='eurusd'){
    const rel=100*((100+x)/(100+y)-1);
    return line+'Nello stesso intervallo AUD/EUR ha segnato '+percent(rel)+'.';
  }
  const both=(a.startsWith('usd')?x:-x)*(b.startsWith('usd')?y:-y)>0;
  return line+(both?'Il dollaro si è mosso nella stessa direzione contro entrambe le valute.':'Il dollaro si è mosso in direzioni opposte sui due cambi.');
}

export function newsStory(g,names,useAI=true) {
  const availableAI=hasEditorial(g);
  const ai=useAI&&availableAI?g.ai.copy:null,desk=deskRead(g);
  const evidence=ai?comparison(g):'';
  const rows=marketRows(g,names);
  const frames=periods.filter((m,j)=>rows.some(r=>Number.isFinite(r.values[j])));
  const window=frames.at(-1), wi=periods.indexOf(window), first=frames.includes(30)?30:frames[0], fi=periods.indexOf(first);
  const chosen=rows.filter(r=>Number.isFinite(r.values[wi])).slice(0,5);
  const quote=(i,rs=chosen)=>rs.filter(r=>r.values[i]!=null).map(r=>r.label+' '+percent(r.values[i])).join('  ·  ');
  const title=asItalian(g);
  const origin=g.itSource||g.refs[0]?.source||'Fonte';
  const base=g.caseStudy?'Il 28 dicembre gli Stati Uniti hanno colpito obiettivi militari all’Avana. Washington ha indicato come obiettivo armi e droni. Cuba ha contestato le motivazioni dell’attacco.':
    g.primary?g.area+' ha diffuso un aggiornamento. Il documento originale è collegato sotto.':
    origin==='BBC'?'BBC segnala uno sviluppo da verificare. Titolo originale in inglese riportato tra le fonti.':
    'La segnalazione arriva da '+origin+'. '+(g.refs.length>1?'Altri articoli trattano lo stesso tema.':'Attendiamo ulteriori riscontri.');
  const at='Riferimento per i prezzi — '+(g.caseStudy?'Reuters':g.refs[0].source)+', '+sourceStamp(g)+'.';
  const lead=first?'Dopo '+duration(first)+' — '+quote(fi,rows.filter(r=>r.values[fi]!=null).slice(0,5)):'In attesa di quotazioni confrontabili.';
  const follow=window&&window!==first?'Dopo '+duration(window)+' — '+quote(wi):'';
  const pivot=chosen.find(r=>r.values[fi]*r.values[wi]<0&&Math.abs(r.values[fi])>=.05&&Math.abs(r.values[wi])>=.05);
  const sample=pivot||chosen.find(r=>Math.abs(r.values[fi])>=.05&&Math.abs(r.values[wi])>=.05);
  const reversal=sample && wi!==fi?sample.label+' '+percent(sample.values[fi])+' dopo '+duration(first)+', '+percent(sample.values[wi])+' dopo '+duration(window)+'.':'';
  const context=g.caseStudy?'Nei primi 30 minuti il Brent è salito. A fine seduta il future ha chiuso a −0,7%. Reuters cita anche le notizie dal Medio Oriente per il petrolio e i limiti USA ai chip verso la Cina per le borse.':guide[g.topic]||guide.Mercati;
  const focus=ai?.lettura||context;
  const overlap=g.overlaps?.length?'Nello stesso intervallo di ±30 minuti sono presenti anche altre notizie o dati in calendario.':'';
  const next=periods.find(m=>!g.windows[m]);
  const check=next?'Prossimo controllo a '+duration(next)+' dal riferimento.':window===1440?'A distanza di un giorno, quale movimento è rimasto?':'Confronto incompleto. Mancano quotazioni utilizzabili in alcune finestre.';
  const src=sources(g);
  const why=ai?.domanda||(g.caseStudy?'Se il petrolio sale dopo una notizia, perché può chiudere in calo?':pivot?'Il primo movimento si è invertito. Quanto è durato?':g.area?g.area+'. Quale mercato ha reagito di più?':'Che cosa è cambiato nei prezzi?');
  const anchors=unique([...(g.it?[g.refs.find(r=>r.source===g.itSource)?.url]:[]),...g.refs.map(r=>urlOK(r.url))]).filter(u=>urlOK(u));
  const links=anchors.slice(0,g.caseStudy?4:2).join('\n');
  const foot=src+' · Dukascopy';
  const note=g.caseStudy?'Il dato delle 24 ore usa come base lo stesso minuto del giorno prima. La variazione di seduta usa la chiusura precedente.':overlap||'L’orario della pubblicazione può essere successivo al fatto e alla prima reazione.';
  const bullets=ai?[base,focus,ai.verifica,at,lead,follow,evidence||reversal,desk?.full,g.caseStudy?context:'',note,window===1440?'':check].filter(Boolean)
    :[base,at,lead,follow,reversal,focus,note,check].filter(Boolean);
  return {id:g.id,title,topic:g.topic,date:g.at,refs:g.refs,rows,g,window,first,why,foot,links,
    availableAI,ai,desk,evidence,context,bullets,focus,check,lead,follow,base,note,reversal,
    status:verifiedName(g),stamp:sourceStamp(g),sourceLine:foot+' · '+day(g.at)+(ai&&desk?' · Desk Easy Finance'+(desk.position?' e CFTC':''):''),
    version:[g.title,g.it,window,g.refs.length,JSON.stringify(rows.map(r=>r.values)),g.overlaps?.join('/')].join('|')+(ai?'|'+JSON.stringify(ai)+'|'+(desk?.full||''):''),
    disclosure:pricing+' '+disclaimer};
}

export function deskStories(T) {
  if(!T?.posts?.length)return [];
  return T.posts.map(p=>{
    const clean=p.text.split('\n').map(strip).filter(t=>t&&!/^(Easy Finance ·|Analisi a scopo|Opzioni da inserire|Dopo la decisione pubblica)/.test(t));
    const bullets=clean.length?clean:[p.title];
    const focus=bullets[Math.min(2,bullets.length-1)];
    const check=p.id==='settimana'?'Quale appuntamento vuoi seguire insieme?':p.id==='banche'?'Le banche stanno cambiando opinione o sono i prezzi a essersi mossi?':'Che cosa controlleresti nel prossimo aggiornamento?';
    const title=p.title.replace('Flash: ','').replace('Capire il Forex: ','Capire il Forex · ');
    const date=T.as_of+'T12:00:00Z';
    return {id:'desk-'+T.as_of+'-'+p.id,topic:'Rubriche',title,why:title,bullets,base:bullets[0],
      focus,lead:bullets[1]||'',follow:bullets[3]||'',note:'',check,foot:'Easy Finance · Desk FX',links:'',
      stamp:day(date),date,sourceLine:'Desk FX · '+day(date),version:p.text,refs:[],rows:[],
      status:p.when,disclosure:'Analisi a scopo informativo.',original:p};
  });
}

export function drafts(s,personal='') {
  const join=(...a)=>a.filter(Boolean).join('\n\n');
  const opinion=personal.trim()?'La mia lettura\n'+personal.trim():'';
  const footer=join(s.sourceLine,s.links,s.disclosure);
  const it=s.g?.refs[0]?.source==='BBC'&&!s.g?.it||s.g?.primary;
  const original=it?'Titolo della fonte — '+s.g.title:'';
  const headline=s.ai&&s.g.caseStudy?'':s.title;
  const telegram=join('EASY FINANCE  /  '+s.topic.toUpperCase(),s.ai?.domanda,headline,original,...s.bullets,opinion,footer);
  const call='Su Telegram trovi il confronto completo. Cerca Easy Finance · Dietro il cambio.';
  const hook=s.g||s.article?s.why:s.title;
  const story=s.g?join(s.g.caseStudy&&s.ai?s.base:s.title,original,s.ai?.lettura,s.evidence||s.reversal||s.lead):s.base;
  const tiktok=join(hook,story,opinion,s.stamp,call,s.foot+' · Analisi informativa.');
  const instagram=join(s.ai?.domanda,s.g?.caseStudy&&s.ai?s.base:s.title,original,s.g?s.lead:s.base,s.g?s.follow:s.lead,opinion||s.focus,s.ai?.verifica||s.note,s.check,call,s.sourceLine+' · Analisi informativa.');
  const voice=join(hook,s.g&&!(s.g.caseStudy&&s.ai)?s.title:s.base,personal.trim()||s.focus,s.evidence||s.reversal||s.lead,s.ai?.verifica||s.check,call);
  const poll=s.g?'Il primo movimento durerà fino a domani?':'Vuoi un approfondimento su questo tema?';
  const storyNote=join(s.ai?.domanda,opinion,'Sondaggio',s.window===1440?'Quale grafico ti ha sorpreso di più?':poll,s.window===1440?'Oro · Petrolio · Valute · Borse':'Sì · No · Non so', 'Nella seconda storia aggiungi il link al tuo canale Telegram.');
  const newsletter=join('Dietro il cambio',s.stamp,s.ai?.domanda,headline,original,...(s.article?[s.longText]:s.bullets),opinion,'Easy Finance  /  Fabrizio Bracciale',footer);
  const follow=join('RIFACCIAMO IL CONTO',s.title,s.stamp,s.ai?.verifica,s.lead,s.follow,s.evidence||s.reversal,s.note,opinion,footer);
  return {Telegram:telegram,TikTok:tiktok,Instagram:instagram,Storie:storyNote,Newsletter:newsletter,Voce:voice,Verifica:follow};
}

export function cards(s,personal='') {
  const lines=s.bullets, last='Su Telegram, la lettera completa e i prossimi controlli. Cerca Easy Finance.';
  const c=(kicker,head,body,frame=null)=>({kicker,head,body,frame});
  if(s.article?.chart){
    const a=s.article;
    const intro=c(a.theme,a.title,a.deck);
    const figure=c('Il confronto',a.chart.title,s.chartTitle,'article');
    const note=c('La lettura',personal.trim()?'La mia lettura':a.sections[0][0],personal.trim()||a.sections[0][1][0]);
    const question=c(a.theme,s.why,'Quale dato controlleresti per primo?');
    const end=c('Dietro il cambio',a.sections.at(-1)[0],a.sections.at(-1)[1][0]);
    const more=c('Easy Finance','Continua su Telegram','Su Dietro il cambio trovi l’articolo con i grafici interattivi e le fonti.');
    return {Telegram:[c(a.theme,a.title,s.chartTitle,'article')],TikTok:[question,intro,figure,note,more],
      Instagram:[intro,figure,note,end,more],Storie:[question,figure],Newsletter:[intro]};
  }
  const row=s.g&&s.window;
  const intro=c(s.topic,s.ai?.domanda||s.title,s.ai?s.g.caseStudy?s.base:s.title:s.g?'I prezzi prima e dopo la pubblicazione.':s.base);
  const fig=c('Il confronto',row?'Dopo '+duration(s.first):'Il primo dato',row?'Rispetto all’ultimo minuto chiuso prima del riferimento.':s.lead||s.base,s.first);
  const details=c('Il seguito',row&&s.first!==s.window?'Dopo '+duration(s.window):'Cosa tenere a mente',row&&s.first!==s.window?s.reversal||'Variazione dalla stessa base iniziale.':s.focus,row&&s.first!==s.window?s.window:null);
  const note=c('La lettura',personal.trim()?'La mia lettura':'Il contesto',personal.trim()||s.focus);
  const go=c('Dietro il cambio','Segui la verifica',last);
  const quiz=c('La domanda',s.why,s.g?'Guarda i prezzi prima di dare una risposta.':'Quale punto vuoi approfondire?');
  const info=c(s.topic,s.g?.caseStudy?'Il 28 dicembre':'La notizia',s.g?.caseStudy?s.base:s.g?s.title:lines[0]);
  const second=s.g?(row&&s.first!==s.window?details:c('Il seguito','Il prossimo controllo',s.check)):c('In dettaglio','Un passo in più',lines[3]||s.check);
  return {
    Telegram:[row?c(s.topic,s.ai?.domanda||s.title,'Dopo '+duration(s.window)+' dal riferimento delle '+clock(s.date)+'.',s.window):intro],
    TikTok:[quiz,s.g?info:fig,row?fig:note,c('La verifica','E dopo?',(s.evidence||s.reversal||s.check)+' '+last)],
    Instagram:[intro,fig,second,note,c('Il metodo',s.ai?'La verifica':'Prima di concludere',s.evidence||s.ai?.verifica||s.note||lines[4]||s.check),go],
    Storie:[quiz,c('La risposta',s.g?'Il confronto':'Dal desk',s.evidence||s.reversal||s.lead||s.base)],
    Newsletter:[intro]
  };
}
