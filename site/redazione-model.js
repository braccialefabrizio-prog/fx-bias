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
  return unique([local,...fav,...Object.keys(names)]).filter(id=>names[id]).map(id=>({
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
    const label=/missile/.test(s)?'Notizie sui missili':/ceasefire/.test(s)?'Sviluppi sulla tregua':/tariff/.test(s)?'Nuove indicazioni sui dazi':/inflation/.test(s)?'Dati sull’inflazione':/oil|tanker/.test(s)?'Mercato petrolifero':/attack|strike/.test(s)?'Sviluppi sul conflitto':g.topic;
    return label+(g.area?' · '+g.area:'')+'. Quali mercati si sono mossi?';
  }
  return g.title;
}
const sources=g=>unique(g.refs.map(x=>x.source.split(' · ')[0])).join(', ');
const sourceStamp=g=>day(g.at)+' alle '+clock(g.at)+' italiane';
const pricing='Prezzi bid Dukascopy a un minuto. Indici e materie prime sono strumenti del feed.';
export function newsStory(g,names) {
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
  const focus=g.caseStudy?'Nei primi 30 minuti il Brent è salito. A fine seduta il future ha chiuso a −0,7%. Reuters cita anche le notizie dal Medio Oriente per il petrolio e i limiti USA ai chip verso la Cina per le borse.':guide[g.topic]||guide.Mercati;
  const overlap=g.overlaps?.length?'Nello stesso intervallo di ±30 minuti sono presenti anche altre notizie o dati in calendario.':'';
  const next=periods.find(m=>!g.windows[m]);
  const check=next?'Prossimo controllo a '+duration(next)+' dal riferimento.':window===1440?'A distanza di un giorno, quale movimento è rimasto?':'Confronto incompleto. Mancano quotazioni utilizzabili in alcune finestre.';
  const src=sources(g);
  const why=g.caseStudy?'Se il petrolio sale dopo una notizia, perché può chiudere in calo?':pivot?'Il primo movimento si è invertito. Quanto è durato?':g.area?g.area+'. Quale mercato ha reagito di più?':'Che cosa è cambiato nei prezzi?';
  const anchors=unique([...(g.it?[g.refs.find(r=>r.source===g.itSource)?.url]:[]),...g.refs.map(r=>urlOK(r.url))]).filter(u=>urlOK(u));
  const links=anchors.slice(0,g.caseStudy?4:2).join('\n');
  const foot=src+' · Dukascopy';
  const note=g.caseStudy?'Il dato delle 24 ore usa come base lo stesso minuto del giorno prima. La variazione di seduta usa la chiusura precedente.':overlap||'L’orario della pubblicazione può essere successivo al fatto e alla prima reazione.';
  const bullets=[base,at,lead,follow,reversal,focus,note,check].filter(Boolean);
  return {id:g.id,title,topic:g.topic,date:g.at,refs:g.refs,rows,g,window,first,why,foot,links,
    bullets,focus,check,lead,follow,base,note,reversal,
    status:verifiedName(g),stamp:sourceStamp(g),sourceLine:foot+' · '+day(g.at),
    version:[g.title,g.it,window,g.refs.length,JSON.stringify(rows.map(r=>r.values)),g.overlaps?.join('/')].join('|'),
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
  const telegram=join('EASY FINANCE  /  '+s.topic.toUpperCase(),s.title,original,...s.bullets,opinion,footer);
  const call='Su Telegram trovi il confronto completo. Cerca Easy Finance · Dietro il cambio.';
  const hook=s.g?s.why:s.title;
  const story=s.g?join(s.title,original,s.reversal||s.lead):s.base;
  const tiktok=join(hook,story,opinion,s.stamp,call,s.foot+' · Analisi informativa.');
  const instagram=join(s.title,original,s.g?s.lead:s.base,s.g?s.follow:s.lead,opinion||s.focus,s.note,s.check,call,s.sourceLine+' · Analisi informativa.');
  const voice=join(hook,s.g?s.title:s.base,s.reversal||s.lead,personal.trim()||s.focus,s.check,call);
  const poll=s.g?'Il primo movimento durerà fino a domani?':'Vuoi un approfondimento su questo tema?';
  const storyNote=join(opinion,'Sondaggio',s.window===1440?'Quale grafico ti ha sorpreso di più?':poll,s.window===1440?'Oro · Petrolio · Valute · Borse':'Sì · No · Non so', 'Nella seconda storia aggiungi il link al tuo canale Telegram.');
  const newsletter=join('Dietro il cambio',s.stamp,s.title,original,...s.bullets,opinion,'Easy Finance  /  Fabrizio Bracciale',footer);
  const follow=join('RIFACCIAMO IL CONTO',s.title,s.stamp,s.lead,s.follow,s.reversal,s.note,opinion,footer);
  return {Telegram:telegram,TikTok:tiktok,Instagram:instagram,Storie:storyNote,Newsletter:newsletter,Voce:voice,Verifica:follow};
}

export function cards(s,personal='') {
  const lines=s.bullets, last='Su Telegram, la lettera completa e i prossimi controlli. Cerca Easy Finance.';
  const c=(kicker,head,body,frame=null)=>({kicker,head,body,frame});
  const row=s.g&&s.window;
  const intro=c(s.topic,s.title,s.g?'I prezzi prima e dopo la pubblicazione.':s.base);
  const fig=c('Il confronto',row?'Dopo '+duration(s.first):'Il primo dato',row?'Rispetto all’ultimo minuto chiuso prima del riferimento.':s.lead||s.base,s.first);
  const details=c('Il seguito',row&&s.first!==s.window?'Dopo '+duration(s.window):'Cosa tenere a mente',row&&s.first!==s.window?s.reversal||'Variazione dalla stessa base iniziale.':s.focus,row&&s.first!==s.window?s.window:null);
  const note=c('La lettura',personal.trim()?'La mia lettura':'Il contesto',personal.trim()||s.focus);
  const go=c('Dietro il cambio','Segui la verifica',last);
  const quiz=c('La domanda',s.why,s.g?'Guarda i prezzi prima di dare una risposta.':'Quale punto vuoi approfondire?');
  const info=c(s.topic,s.g?.caseStudy?'Il 28 dicembre':'La notizia',s.g?.caseStudy?s.base:s.g?s.title:lines[0]);
  const second=s.g?(row&&s.first!==s.window?details:c('Il seguito','Il prossimo controllo',s.check)):c('In dettaglio','Un passo in più',lines[3]||s.check);
  return {
    Telegram:[row?c(s.topic,s.title,'Dopo '+duration(s.window)+' dal riferimento delle '+clock(s.date)+'.',s.window):intro],
    TikTok:[quiz,s.g?info:fig,row?fig:note,c('La verifica','E dopo?',(s.reversal||s.check)+' '+last)],
    Instagram:[intro,fig,second,note,c('Il metodo','Prima di concludere',s.note||lines[4]||s.check),go],
    Storie:[quiz,c('La risposta',s.g?'Il confronto':'Dal desk',s.reversal||s.lead||s.base)],
    Newsletter:[intro]
  };
}
