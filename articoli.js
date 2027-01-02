import {sofia} from './sofia.js';
import {category,themes,instruments,focusMarkets} from './temi.js?v=giornale2';
import {newsStory,day,clock,percent,duration,periods,urlOK} from './redazione-model.js?v=giornale2';

export const num=(v,n=2)=>Number(v).toLocaleString('it-IT',{maximumFractionDigits:n});
export const signed=(v,n=2)=>(v>.000001?'+':v<-.000001?'−':'')+num(Math.abs(v),n);
const pct=x=>signed(x)+'%';
const data='https://github.com/braccialefabrizio-prog/fx-bias/blob/main/data/';
const fx=['BCE · tassi di riferimento','https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html'];
const stockNames={NVDA:'Nvidia',AAPL:'Apple',MSFT:'Microsoft'};
const change=(v,base)=>100*(v/base-1);
const isDay=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s));
// Una riga per data effettivamente comune. Nessun trascinamento nei giorni di chiusura.
export function align(a,b,f=(x,y)=>[x,y]){
  const second=new Map(b||[]);
  return (a||[]).filter(([d,x])=>isDay(d)&&Number.isFinite(x)&&Number.isFinite(second.get(d)))
    .map(([d,x])=>[d,...f(x,second.get(d))]).filter(r=>r.slice(1).every(Number.isFinite));
}
export function lineValues(points,n,rate=false){
  const p=points.slice(-n-1),first=p[0];
  return p.map(([d,x,y])=>[d,rate?100*(x-first[1]):change(x,first[1]),rate?100*(y-first[2]):change(y,first[2])]);
}
function market(id,series,date){
  const stock=Object.hasOwn(stockNames,id);
  const gold=id==='oro',rate=id==='rendimenti';
  const all=stock?align(series[id],series['ctx.SP500']):
    gold?align(series['ctx.GOLD'],series['fx.USD'],(x,y)=>[x,x/y]):
    rate?align(series['y2.USD'],series['y2.EUR']):align(series['fx.USD'],series['fx.JPY']);
  const points=all.filter(p=>(!date||p[0]<=date)&&(rate||p[1]>0&&p[2]>0));
  if(points.length<21||date&&points.at(-1)[0]!==date)return;
  const [at,x,y]=points.at(-1), [from,x0,y0]=points.at(-21);
  const delta=lineValues(points,20,rate),[,a,b]=delta.at(-1),[,short]=lineValues(points,5,rate).at(-1);
  const period=day(from)+' – '+day(at),gap=a-b;
  const peak=points.slice(-21).reduce((max,r)=>r[1]>=max[1]?r:max);
  const common={id:id.toLowerCase()+'-'+at,at,kind:'Analisi',by:'Easy Finance',period,stamp:day(at)};
  const chart=(title,names,caption)=>({title,names,caption,type:'line',points:points.slice(-61),rate});
  const diff=num(Math.abs(gap))+' punti percentuali';
  const lastFive='Negli ultimi cinque intervalli il movimento è stato del '+pct(short)+'.';
  if(stock){
    const name=stockNames[id],ahead=gap>0;
    const spread=Math.abs(gap)<.005?'viaggia al passo di Wall Street':a*b<0?(ahead?'sale mentre Wall Street arretra':'perde terreno mentre Wall Street avanza'):
      ahead?'stacca l’S&P 500 di '+num(gap)+' punti':'resta dietro all’S&P 500 di '+num(-gap)+' punti';
    return {...common,theme:themes[1],tickers:[[id,a],['S&P 500',b]],
      title:name+' '+spread+'. Quanto pesa il resto del mercato?',
      deck:'Da '+num(x0)+' a '+num(x)+' dollari. Quanto del movimento di '+name+' si ritrova anche nelle altre grandi società americane?',
      intro:[
        'Il '+day(from)+' un’azione '+name+' valeva circa '+num(x0)+' dollari. Venti rilevazioni più tardi ne vale '+num(x)+'.',
        'Nel frattempo l’S&P 500 è passato da '+num(y0)+' a '+num(y)+' punti.',
        'Mettendo i due investimenti sulla stessa base, il titolo segna '+pct(a)+' e il mercato americano '+pct(b)+'. La distanza è di '+diff+'.'
      ],
      chart:chart(name+' e il mercato americano',[id,'S&P 500'],'Variazione dal primo valore del periodo. Prezzo bid giornaliero dello strumento Dukascopy e indice dei prezzi da FRED. Gli orari di rilevazione possono differire. Nessun reinvestimento dei dividendi.'),
      sections:[
        ['Quello che si perde tra due chiusure',[
          'Il valore più alto rilevato per '+name+' nel periodo è di '+num(peak[1])+' dollari, il '+day(peak[0])+'. '+(x===peak[1]?'La serie termina proprio sul massimo.':'Da quel livello il titolo segna '+pct(change(x,peak[1]))+'.'),
          lastFive+' Per chi è entrato in quel momento, il prezzo di partenza cambia parecchio il racconto.'
        ]],
        ['Quanto pesa il resto del listino?',[
          'L’S&P 500 include anche '+name+'. Quando il titolo si muove, una parte della variazione entra nel termine di paragone. La distanza fra le linee indica la performance relativa, senza isolare il contributo di una singola notizia.',
          'Per capire se la differenza riguarda l’azienda o il settore, il passo successivo è confrontare i concorrenti nelle stesse sedute e controllare il calendario delle trimestrali.'
        ]]
      ],question:'Che cosa resta del movimento di '+name+' una volta considerato il mercato?',
      refs:[['Dukascopy · '+id+' in USD','https://www.dukascopy.com/swiss/english/marketwatch/historical/'],['FRED · S&P 500','https://fred.stlouisfed.org/series/SP500']]};
  }
  if(rate){
    const start=100*(x0-y0),end=100*(x-y);
    return {...common,theme:themes[3],tickers:[['USA 2Y',a,'pb'],['EUR 2Y',b,'pb']],
      title:'Due anni, due rendimenti. Il divario tra Stati Uniti e area euro '+(Math.abs(gap)<.005?'resta fermo':Math.abs(end)>Math.abs(start)?'si allarga':'si restringe'),
      deck:'Il differenziale fra il Treasury e la curva dei Paesi con rating AAA passa da '+signed(start,1)+' a '+signed(end,1)+' punti base. Quale delle due sponde ha pesato di più?',
      intro:[
        'Per seguire il dollaro c’è un numero che vale la pena leggere due volte. È il rendimento del titolo americano a due anni.',
        'La prima volta da solo. Dal '+day(from)+' al '+day(at)+' è passato dal '+num(x0)+'% al '+num(x)+'%.',
        'La seconda, accanto al suo termine di paragone europeo. Sulla curva dei titoli di Stato dell’area euro con rating AAA la stessa scadenza è passata dal '+num(y0)+'% al '+num(y)+'%.'
      ],chart:chart('Da dove arriva la variazione?',['USA 2 anni','Area euro AAA'],'Spostamento dei rendimenti in punti base dalla prima data. Un punto base equivale a 0,01 punti percentuali. La curva AAA è una stima per l’area euro.'),
      sections:[
        ['La differenza la fa anche l’altra sponda',[
          'Il movimento americano ammonta a '+signed(a,1)+' punti base. Quello europeo a '+signed(b,1)+'. Sottraendo il secondo dal primo si ottiene la variazione del differenziale, '+signed(gap,1)+' punti base.',
          'Se i due rendimenti salissero entrambi di un quarto di punto, il differenziale resterebbe identico. Il costo del denaro salirebbe per entrambi, senza cambiare la distanza che interessa a chi confronta le due valute.'
        ]],
        ['Che cosa cerco sul cambio',[
          'Sulla scadenza a due anni si riflettono anche le aspettative sulle prossime mosse di Fed e BCE. Per leggere EUR/USD guardo se a un nuovo dato sull’inflazione seguono variazioni persistenti su entrambe le curve.',
          'Il differenziale da solo lascia aperti il rischio di cambio, il costo di un’eventuale copertura e la domanda di liquidità in dollari. Anche per questo il cambio può muoversi in senso opposto.'
        ]]
      ],question:'Basta che si muova il Treasury per cambiare il vantaggio del dollaro?',
      refs:[['Federal Reserve · Treasury a due anni','https://fred.stlouisfed.org/series/DGS2'],['BCE · curva AAA a due anni',data+'series/y2.EUR.json']]};
  }
  if(gold){
    const usd=change(x/y,x0/y0),dollar=change(x0/y,x0/y0);
    return {...common,theme:themes[2],tickers:[['XAU/USD',a],['XAU/EUR',usd]],
      title:'Un’oncia d’oro, due risultati. Quanto ha contato il dollaro?',
      deck:'In dollari il metallo segna '+pct(a)+'. Convertito in euro arriva a '+pct(usd)+'. La differenza nasce al momento del cambio.',
      intro:[
        'Un’oncia è rimasta un’oncia. Eppure chi controlla il suo valore da Milano e chi lo guarda da New York possono raccontare due storie diverse.',
        'Il '+day(from)+' il prezzo di riferimento era di '+num(x0)+' dollari. Convertito al cambio BCE di quel giorno, equivaleva a circa '+num(y0)+' euro.',
        'Il '+day(at)+' il conto arriva a '+num(x)+' dollari, pari a '+num(y)+' euro.'
      ],chart:chart('Lo stesso oro visto da due valute',['Oro in USD','Oro in EUR'],'Prezzo di Londra in dollari per oncia diviso per il cambio EUR/USD della BCE per la serie in euro. Stima su date comuni, con orari di rilevazione diversi.'),
      sections:[
        ['Se il prezzo del metallo fosse rimasto fermo',[
          'Immaginiamo di bloccare il prezzo in dollari al primo giorno e cambiare solo il tasso di conversione. Per chi ragiona in euro il risultato sarebbe stato '+pct(dollar)+'.',
          'Il dollaro ha quindi '+(dollar>0?'aggiunto valore alla posizione in euro.':dollar<0?'ridotto il valore della posizione in euro.':'lasciato il risultato invariato.')+' Il divario osservato fra i due rendimenti è di '+diff+'.'
        ]],
        ['Da dove partire per leggere il prossimo movimento',[
          'La quotazione più alta in dollari nelle ultime ventuno osservazioni comuni è stata di '+num(peak[1])+' il '+day(peak[0])+'. '+lastFive,
          'Quando le due linee si allontanano torno a EUR/USD. Quando avanzano insieme la domanda successiva riguarda il metallo. Per parlare di domanda di protezione, però, servono riscontri anche sui rendimenti reali e sugli altri mercati.'
        ]]
      ],question:'Se il prezzo in dollari restasse fermo, quanto cambierebbe l’oro in euro?',
      refs:[['BCRP · prezzo di Londra, fonte Reuters','https://estadisticas.bcrp.gob.pe/estadisticas/series/diarias/resultados/PD04704XD/html'],fx]};
  }
  const cross=y/x,move=change(cross,y0/x0);
  return {...common,theme:themes[0],tickers:[['EUR/USD',a],['EUR/JPY',b]],
    title:a*b<0?'L’euro prende due direzioni diverse contro dollaro e yen':'Un euro, due cambi. Che cosa raccontano dollaro e yen?',
    deck:'EUR/USD segna '+pct(a)+' e EUR/JPY '+pct(b)+'. Per capire quale valuta ha fatto la differenza basta togliere l’euro dal confronto.',
    intro:[
      'Con cento euro il '+day(from)+' si ottenevano circa '+num(100*x0)+' dollari oppure '+num(100*y0,0)+' yen, ai cambi di riferimento della BCE.',
      'Il '+day(at)+' la stessa banconota valeva '+num(100*x)+' dollari o '+num(100*y,0)+' yen.',
      'In venti intervalli tra rilevazioni, il valore dell’euro è cambiato del '+pct(a)+' contro il dollaro e del '+pct(b)+' contro lo yen. Fra i due risultati ci sono '+diff+'.'
    ],chart:chart('Due quotazioni con l’euro al numeratore',['EUR/USD','EUR/JPY'],'Cambi di riferimento BCE, variazione percentuale dal primo giorno del periodo selezionato. Una linea sopra lo zero indica un euro più forte rispetto alla valuta indicata.'),
    sections:[
      ['Che cosa succede se togliamo l’euro',[
        'Dividendo gli yen acquistabili con un euro per i dollari acquistabili con lo stesso euro si ottiene USD/JPY. È un modo per confrontare Tokyo e New York alla stessa ora.',
        'Un dollaro valeva '+num(y0/x0)+' yen all’inizio della finestra. Alla fine ne vale '+num(cross)+'. La variazione è del '+pct(move)+'.'
      ]],
      ['La verifica su un periodo più breve',[
        'Su EUR/USD le ultime cinque variazioni giornaliere insieme valgono '+pct(short)+'. '+(short*a<0?'La direzione recente è opposta a quella dell’intero periodo.':short*a>0?'La direzione coincide con quella dell’intero periodo.':'Uno dei due confronti si chiude senza variazioni.'),
        'Al prossimo dato americano confronterei prima i due cambi dell’euro e poi USD/JPY. Se il movimento compare solo sulle coppie che contengono il dollaro, attribuirlo a una novità europea sarebbe prematuro.'
      ]]
    ],question:'Come distinguere la forza dell’euro da un movimento del dollaro?',refs:[fx]};
}

const names={
  'Tokyo Core CPI y/y':'inflazione di fondo a Tokyo su base annua','Unemployment Rate':'tasso di disoccupazione',
  'Core PCE Price Index m/m':'indice PCE di fondo su base mensile','Retail Sales m/m':'vendite al dettaglio su base mensile',
  'Core Retail Sales m/m':'vendite al dettaglio di fondo su base mensile','CPI y/y':'inflazione annua','CPI m/m':'inflazione mensile',
  'Core CPI y/y':'inflazione di fondo annua','Core CPI m/m':'inflazione di fondo mensile',
  'Final GDP q/q':'PIL trimestrale, stima definitiva','GDP q/q':'PIL trimestrale','GDP m/m':'PIL mensile',
  'PPI m/m':'prezzi alla produzione su base mensile'
};
const countries={JPY:'Giappone',USD:'Stati Uniti',EUR:'Area euro',GBP:'Regno Unito',CAD:'Canada',AUD:'Australia',CHF:'Svizzera',NZD:'Nuova Zelanda'};
function macroArticle(r){
  const {actual:v,previous:reported,consensus:c,indicator,ccy,period,time_utc:at}=r;
  const p=Number.isFinite(r.previous_revised)?r.previous_revised:reported;
  if(![c,p,v,reported].every(Number.isFinite)||!urlOK(r.source)||!Number.isFinite(Date.parse(at)))return;
  const name=names[indicator]||indicator, place=countries[ccy]||ccy;
  const moves=(v-p)*(v-c)<0;
  const heading=v===c?'il dato centra le attese':v>c?'il dato supera le attese':'il dato è sotto le attese';
  const unit=x=>num(x)+'%';
  return {id:'macro-'+ccy+'-'+indicator.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+at.slice(0,10),theme:themes[5],at,stamp:day(at),by:'Easy Finance',kind:'Lettura del dato',
    title:place+', '+name+' ('+unit(v)+'). '+(moves?v>p?'Perché l’accelerazione delude le attese?':'Perché il rallentamento sorprende al rialzo?':v===c?'Il mercato se lo aspettava':'Quanto è distante dalle attese?'),
    deck:'Il valore precedente era '+unit(p)+', il consenso indicava '+unit(c)+'. '+(moves?'Come possono due confronti corretti raccontare storie opposte?':'Che cosa aggiunge la pubblicazione di '+period+' al quadro precedente?'),
    tickers:[['Scarto',100*(v-c),'pb']],period,question:'Conta di più il dato di prima o quello che il mercato si aspettava?',
    intro:['Due persone aprono lo stesso comunicato. La prima cerca il numero del mese o trimestre precedente. La seconda controlla le previsioni raccolte prima della pubblicazione.',
      'Per '+name+' ('+place+') il valore del periodo '+period+' è '+unit(v)+'. '+(v>p?'È un aumento rispetto al dato precedente':v<p?'È un calo rispetto al dato precedente':'È lo stesso dato del periodo precedente')+' ('+unit(p)+').',
      'Chi si aspettava '+unit(c)+' fa un altro conto. Rispetto al consenso '+heading+'.'],
    chart:{type:'macro',title:'Il dato e i suoi termini di paragone',rows:[['Precedente',p],['Consenso',c],['Effettivo',v]],caption:'Valori in percentuale. Il precedente tiene conto delle revisioni disponibili. Consenso registrato prima dell’uscita nel calendario del generatore.'},
    sections:[
      ['Il numero che il mercato conosceva già',[
        reported===p?'Prima dell’uscita il dato disponibile era '+unit(reported)+'. Era il punto di partenza di chi formulava la previsione.':'Il dato precedente era stato pubblicato al '+unit(reported)+' e poi rivisto al '+unit(p)+'. Usare la prima cifra cambierebbe la misura della variazione.',
        'Fra consenso e valore precedente ci sono '+signed((c-p)*100,1)+' punti base. È la parte del cambiamento che gli analisti si aspettavano. Lo scarto fra effettivo e consenso è di '+signed((v-c)*100,1)+' punti base.'
      ]],
      ['La domanda per chi segue '+ccy,[
        /CPI|PCE|PPI/.test(indicator)?'Per capire se la pressione sui prezzi sta cambiando, guarderei quali voci hanno guidato il dato e da quanto tempo si muovono nella stessa direzione.':'Per distinguere una svolta da una singola oscillazione cercherei conferma nelle revisioni e negli altri indicatori dello stesso periodo.',
        'Il consenso sintetizza le previsioni raccolte. Per capire che cosa fosse già nei prezzi servirebbe confrontare i tassi attesi prima e dopo l’uscita. Da questa sola differenza non si può dedurre la reazione di '+ccy+'.'
      ]]
    ],refs:[['Pubblicazione statistica · '+indicator,r.source],['Consenso e revisioni · archivio Easy Finance',data+'macro.json']]};
}
// I prezzi degli strumenti obbligazionari non sono rendimenti. Sulle azioni
// si confrontano esclusivamente titolo e mercato osservati alla stessa ora.
function marketContext(g,theme,windows,markets){
  const title=g.it||g.title;
  if(theme==='Rendimenti'){
    if(/btp.*bund|spread/i.test(title))return ['La distanza può cambiare anche se il BTP resta fermo',[
      'Per calcolare lo spread si sottrae il rendimento tedesco da quello italiano sulla stessa scadenza. Se il primo sale e il secondo resta fermo, il differenziale si restringe.',
      'Un restringimento, da solo, dice poco sul costo dei nuovi prestiti per l’Italia. Per quello guarderei il livello a cui il Tesoro riesce a finanziarsi nella prossima asta.',
      'Nel grafico le barre Euro Bund e US T-Bond, quando disponibili, rappresentano variazioni dei prezzi degli strumenti. Lo spread BTP-Bund si misura invece in punti base e qui manca la coppia di rendimenti necessaria per ricostruirlo minuto per minuto.'
    ]];
    return ['Una cedola fissa può valere di meno',[
      'Se una nuova emissione offre un rendimento più alto, chi rivende un titolo simile con una cedola più bassa può doverne ridurre il prezzo per trovare un compratore.',
      'La durata cambia la sensibilità del prezzo. Il grafico misura variazioni di prezzo degli strumenti disponibili, espresse in percentuale. Per seguire i rendimenti in punti base serve una curva di riferimento sulla stessa scadenza.'
    ]];
  }
  if(theme!=='Azioni singole')return;
  const ids=focusMarkets(g);
  const caption=[];
  for(const id of ids.filter(k=>instruments[k])){
    const base=id.endsWith('iteur')?'itaidxeur':'usa500idxusd';
    const value=(w,k)=>w.rows.find(([n])=>n===markets[k])?.[1];
    const w=windows.findLast(w=>[id,base].every(k=>Number.isFinite(value(w,k))));
    if(!w)continue;
    const diff=value(w,id)-value(w,base);
    caption.push('A '+w.label+' dal lancio, '+markets[id]+' segna '+percent(value(w,id))+' e '+markets[base]+' '+percent(value(w,base))+'. Il divario fra le due variazioni è di '+num(Math.abs(diff),3)+' punti percentuali.');
  }
  if(!caption.length)caption.push('Non abbiamo una coppia di prezzi simultanei per titolo e indice. Le variazioni degli indici descrivono il contesto di mercato e non misurano il risultato della singola azione.');
  if(/cede|cessione|rileva|acquisi|joint venture|fusione/i.test(title))return ['Quanto vale la quota che cambia di mano?',[
    'Chi vende una partecipazione può incassare subito e risparmiarsi investimenti futuri. Rinuncia però anche alla propria parte degli eventuali utili. Il prezzo dell’operazione è solo il primo termine del confronto.',
    'Nel prossimo bilancio cercherei quanto denaro è entrato davvero e quali impegni sono rimasti a carico della società. È una distinzione importante se l’accordo riguarda uno stabilimento che richiede ancora investimenti.',...caption]];
  if(/hack|violazione|informatic|furto|stolen/i.test(title))return ['Dove cercare il costo di un incidente informatico',[
    'Per un azionista il primo conto riguarda i costi per mettere in sicurezza i sistemi. Il secondo può richiedere mesi e riguarda eventuali ritardi nei prodotti o perdita di vantaggio sui concorrenti.',
    'Per distinguere le due cose seguirei le comunicazioni della società, le spese straordinarie e le date di consegna già indicate ai clienti.',...caption]];
  if(/contratt|commessa/i.test(title))return ['Quanto del contratto finirà negli utili?',[
    'Il valore di una commessa è spesso distribuito su più esercizi. Prima di tradurlo in utili servono almeno il calendario dei lavori e un’idea dei costi che l’azienda dovrà sostenere.',
    'Gli anticipi dei clienti e le scadenze dei pagamenti possono far arrivare la liquidità molto prima o molto dopo i ricavi iscritti a bilancio.',...caption]];
  return ['Quanto si è mosso il resto del mercato?',[...caption,
    'Per isolare il peso della notizia confronterei la società anche con i concorrenti diretti. Un movimento che si ritrova in tutto il settore lascia aperta una spiegazione diversa da quella legata alla singola azienda.']];
}

function eventArticle(g,markets){
  const theme=category(g),primary=g.itSource||g.refs[0].source;
  const test={'Azioni singole':/utili|aziend|azion[ei]|titolo|società|settore|bilancio/i,Rendimenti:/tassi|titoli|obbligaz|rendiment/i,Oro:/oro|oncia|lingott/i}[theme];
  const s=newsStory(g,markets,!test||test.test(g.ai?.copy?.lettura||''));
  const at=g.at,stamp=day(at)+' · '+clock(at),cuba=g.caseStudy;
  const rows=s.rows.slice().sort((a,b)=>Number(theme==='Oro'&&b.id==='xauusd')-Number(theme==='Oro'&&a.id==='xauusd'));
  const windows=periods.map((m,i)=>({m,label:duration(m),rows:rows.filter(r=>Number.isFinite(r.values[i])).map(r=>[r.label,r.values[i]])})).filter(w=>w.rows.length);
  const last=windows.at(-1),first=windows[0];
  const align=first?.rows.find(([key])=>last.rows.some(([name])=>name===key));
  const other=last?.rows.find(([k])=>k!==align?.[0]);
  const end=last?.rows.find(([k])=>k===align?.[0])?.[1];
  const origin=(g.primary||primary==='BBC')&&!g.it?'Il titolo originale di '+primary+' è «'+g.title+'».':'La notizia è riportata da '+primary+'.';
  const cover=cuba?'Un rialzo del petrolio nei primi trenta minuti, una chiusura in rosso. Come possono essere vere entrambe le cose?':
    !last?'Mancano ancora prezzi confrontabili per misurare il movimento.':
    align&&first!==last?align[0]+' segnava '+percent(align[1])+' dopo '+first.label+'. A '+last.label+' la variazione era '+percent(end)+'.':
    'A '+last.label+' dalla pubblicazione, '+last.rows.slice(0,2).map(([k,v])=>k+' '+percent(v)).join(' e ')+'.';
  const intro=cuba?[cover,s.base,'Per leggere i prezzi ho preso come riferimento il lancio Reuters delle '+clock(at)+' di Roma del 28 dicembre. La scelta del minuto cambia il risultato.']:
    [cover,s.ai&&g.ai.incipit,origin+' Per misurare il movimento partiamo dalle '+clock(at)+' di Roma del '+day(at)+'.',
    g.refs.length<2&&!g.primary?'Per ora la ricostruzione dipende da una sola fonte.':g.refs.length>1?'Più articoli seguono la vicenda e potrebbero risalire allo stesso lancio.':''].filter(Boolean);
  const sections=[];
  const context=marketContext(g,theme,windows,markets);
  if(context)sections.push(context);
  if(cuba)sections.push(['Il petrolio ha due punti di partenza',[
    'A mezz’ora dal lancio il Brent quotava '+percent(g.windows[30]?.moves?.brentcmdusd)+' rispetto al minuto di riferimento. Reuters ha poi riportato per il future una variazione di seduta del −0,7%.',
    'La prima misura parte dalla mattina del 28, la seconda dalla chiusura precedente. Cambiano anche lo strumento e l’ora di arrivo. Si può risalire rispetto a un prezzo del mattino e finire comunque sotto la chiusura del giorno prima.',
    'Quel giorno circolavano anche notizie sul Medio Oriente. Attribuire l’intero movimento del greggio a Cuba richiederebbe di separare l’effetto delle due vicende.'
  ]]);
  if(!cuba&&last){
    const who=align?.[0]||last.rows[0][0];
    const peak=windows.flatMap(w=>w.rows.filter(([k])=>k===who).map(([,v])=>[w.label,v])).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))[0];
    const details=align&&first!==last?(align[1]*end<0?'Il segno della variazione si è invertito.':Math.abs(end)<Math.abs(align[1])?'Una parte del primo movimento si è riassorbita.':Math.abs(end)>Math.abs(align[1])?'La distanza dal prezzo di partenza si è ampliata.':'La distanza dal livello iniziale è rimasta uguale.'):'';
    sections.push(['Che cosa si vede sui prezzi',[
      details+' Fra le finestre disponibili, lo scostamento maggiore di '+who+' dal livello iniziale si osserva a '+peak[0]+' ('+percent(peak[1])+').',
      other&&align?'Nello stesso arco di '+last.label+', '+other[0]+' segna '+percent(other[1])+'. '+(end*other[1]<0?'I due prezzi si sono mossi in direzioni opposte.':'Ogni variazione è misurata rispetto allo stesso minuto di partenza.'):'',
      theme==='Rendimenti'?'Il segno della variazione di un prezzo obbligazionario può essere opposto a quello del suo rendimento.':''
    ].filter(Boolean).map(t=>t.trim())]);
  }
  if(s.ai||s.evidence||cuba)sections.push([s.ai?.domanda||'Che cosa è successo ai beni rifugio?',[
    s.ai?.lettura,test?s.reversal:s.evidence||s.reversal,test?'':s.ai?.verifica,
    cuba?'Per verificare la tenuta del primo movimento confronto i prezzi a distanza di 24 ore con la stessa base di partenza, lasciando a parte il dato di chiusura.':''
  ].filter(Boolean)]);
  if(s.desk&&['Forex','Macroeconomia','Geopolitica'].includes(theme))sections.push(['Il quadro di '+s.desk.pair,[s.desk.full,'La fotografia del desk è datata e può essere successiva al lancio. I dati sul posizionamento descrivono un orizzonte diverso dai primi minuti della notizia.']]);
  sections.push(['Che cosa resta da verificare',[
    g.overlaps?.length?'Nella mezz’ora prima o dopo la pubblicazione figurano anche '+g.overlaps.join(', ')+'.':'',
    s.ai||context?'':s.context,last?.m===1440?'':s.check,
    'La pubblicazione può seguire il fatto e la prima reazione degli operatori. Il confronto misura ciò che è accaduto in quell’intervallo. Per stabilirne la causa servono altre evidenze.'
  ].filter(Boolean)]);
  return {id:'news-'+g.id,theme,stamp,at,by:primary,kind:cuba?'Caso di studio':!last?'In attesa di dati':s.ai?'Lettura IA':'In breve',
    original:g.id,ai:!!s.ai,title:cuba?'USA e Cuba, perché il Brent è salito e ha chiuso in calo':s.title,deck:cover,intro,sections,question:context?.[0]||s.why,
    tickers:last?.rows.slice(0,2)||[],period:last?'Dal lancio · '+last.label:'',refs:g.refs.map(r=>[r.source,r.url]),
    chart:last?{type:'event',title:theme==='Rendimenti'?'Prezzi di mercato dopo il lancio':theme==='Azioni singole'?'Titoli e indici con prezzi disponibili':'I mercati dopo la pubblicazione',windows,caption:'Dukascopy, prezzi bid al minuto. Base comune del '+stamp+' (ora di Roma). Sono visibili solo gli strumenti con prezzi confrontabili. Le finestre più lunghe possono includere altri eventi.'}:null};
}
// Confronto a rotazione. Per chi parte con euro conta il reciproco della quotazione BCE.
export function currencyRace(series,date){
  const ccys=['USD','JPY','GBP','CHF','CAD','AUD','NZD'];
  const values=ccys.map(k=>new Map(series['fx.'+k]||[]));
  const dates=[...values[0].keys()].filter(d=>isDay(d)&&(!date||d<=date)&&values.every(m=>Number.isFinite(m.get(d))&&m.get(d)>0)).sort();
  if(dates.length<21||date&&dates.at(-1)!==date)return;
  const at=dates.at(-1),start=dates.at(-21);
  const windows=[5,20,60].filter(n=>dates.length>n).map(n=>({m:n,label:n+' intervalli',
    rows:ccys.map((k,i)=>[k,change(values[i].get(dates.at(-n-1)),values[i].get(at))]).sort((a,b)=>b[1]-a[1])}));
  const main=windows[1],[[first,high]]=main.rows,[last,low]=main.rows.at(-1);
  const original=1000*values[ccys.indexOf(first)].get(start);
  const end=1000+high*10;
  const currency={USD:'dollaro USA',JPY:'yen giapponese',GBP:'sterlina britannica',CAD:'dollaro canadese',AUD:'dollaro australiano',CHF:'franco svizzero',NZD:'dollaro neozelandese'};
  const top=currency[first],bottom=currency[last];
  return {id:'viaggio-'+at,theme:themes[6],at,stamp:day(at),by:'Easy Finance',kind:'L’esperimento',
    title:'Mille euro in sette valute. Quale busta sarebbe stato meglio riaprire oggi?',
    deck:'Il '+day(start)+' abbiamo simulato sette cambi di valuta. Ora tra il primo e l’ultimo posto ci sono '+num((high-low)*10)+' euro.',
    intro:['Sette amici partono per sette Paesi diversi. Ognuno cambia mille euro e mette i contanti in una busta. Il viaggio salta, i soldi restano nel cassetto.',
      'Il '+day(at)+' tornano tutti allo sportello. Quanto ricevono indietro?',
      'La busta in '+top+' ('+first+') vale '+num(end)+' euro. Quella in '+bottom+' ('+last+') restituisce '+num(1000+low*10)+' euro.',
      high<0?'Il dettaglio curioso è che anche la valuta arrivata prima avrebbe restituito meno di mille euro.':low>0?'Tutte e sette le buste avrebbero restituito più della somma di partenza.':'Fra le sette buste ci sono risultati diversi anche se nessuno ha speso un centesimo.'],
    period:day(start)+' – '+day(at),tickers:[[first,high],[last,low]],
    chart:{type:'event',title:'Il valore della busta una volta tornati in euro',windows,defaultFrame:20,
      caption:'Simulazione con cambi BCE. Variazioni in euro fino al '+day(at)+' a partire da 5, 20 o 60 intervalli prima, su date comuni. Esclusi interessi, commissioni e differenziale fra acquisto e vendita.'},
    sections:[
      ['La divisione che cambia il risultato',[
        'Con i mille euro iniziali avremmo ricevuto '+num(original)+' '+first+'. Per tornare in euro occorre dividere quella quantità per il nuovo tasso di riferimento, '+num(values[ccys.indexOf(first)].get(at),5)+' '+first+' per euro.',
        'Se il cambio indica quante unità straniere compriamo con un euro, un numero più basso alla fine del viaggio gioca a favore di chi ha già in mano la valuta estera.'
      ]],
      ['Se il viaggio fosse durato meno',[
        'Restringendo il confronto agli ultimi cinque intervalli, il primo posto va a '+currency[windows[0].rows[0][0]]+' con una variazione del '+pct(windows[0].rows[0][1])+'. '+(windows[0].rows[0][0]===first?'La classifica in testa quindi regge.':'La valuta al primo posto cambia.'),
        'Al banco di cambio il conto sarebbe diverso. Il prezzo applicato quando si acquistano i contanti e quello offerto quando si rivendono possono assorbire anche tutto il vantaggio di un movimento favorevole.'
      ]]
    ],question:'Tra sette buste di valuta estera, quale avresti scelto?',refs:[fx]};
}


export function magazine(feed,backup,target=''){
  const journal=feed?.journal?.series?feed.journal:backup;
  const articles=[sofia];
  if(journal){
    for(const k of ['forex','NVDA','oro','rendimenti','AAPL','MSFT']){
      const current=market(k,journal.series);
      if(current)articles.push(current);
      const old=target.slice(k.length+1);
      if(target.startsWith(k.toLowerCase()+'-')&&isDay(old)&&current?.id!==target){
        const previous=market(k,journal.series,old);
        if(previous)articles.push(previous);
      }
    }
    const trip=currencyRace(journal.series);
    if(trip)articles.push(trip);
    if(target.startsWith('viaggio-')&&target!==trip?.id&&isDay(target.slice(8))){
      const older=currencyRace(journal.series,target.slice(8));
      if(older)articles.push(older);
    }
    for(const r of journal.macro||[]){
      const a=macroArticle(r);
      if(a)articles.push(a);
    }
  }
  for(const g of feed?.groups||[]){
    if(g.refs.some(r=>r.url===sofia.refs[0][1]))continue;
    const a=eventArticle(g,feed.markets);
    articles.push(a);
  }
  return articles;
}
export function body(a){return [...a.intro,...a.sections.flatMap(([title,p])=>[title,...p])].join('\n\n');}
export function credit(a){return a.refs.filter(([,url])=>urlOK(url)).map(([label,url])=>label+'\n'+url).join('\n');}
export function articleStory(a){
  const stamp=a.stamp,bullets=[a.deck,a.intro[1]||a.intro[0],a.sections[0][1][0],a.sections[0][1][1],a.sections.at(-1)[1][0]].filter(Boolean);
  const link='https://braccialefabrizio-prog.github.io/fx-bias/#redazione/art-'+a.id;
  const text=body(a),links=credit(a);
  const chartTitle=a.chart?.type==='sofia'?'Rendimenti in euro · 2026 al 29 dicembre · stime':
    a.chart?.type==='line'?'Variazioni · '+a.period:a.chart?.type==='macro'?'Il precedente, le attese e il dato · '+a.period:
    a.chart?.defaultFrame?'Dal '+a.period:'Dal lancio · '+(a.chart?.windows?.at(-1)?.label||'');
  return {id:'post-'+a.id,article:a,chartTitle,topic:a.theme,title:a.title,why:a.question,date:a.at,stamp,foot:'Easy Finance · '+(a.chart?.type==='sofia'?'Dati Euronews':a.chart?.type==='event'&&!a.chart.defaultFrame?'Prezzi Dukascopy':a.theme),
    bullets,base:a.deck,lead:bullets[1],focus:bullets[2],note:bullets.at(-1),check:a.question,links:link,
    sourceLine:'Easy Finance · '+stamp+(a.ai?' · Con assistenza IA':''),status:a.kind,rows:[],refs:[{source:'Grafico interattivo',url:link},...a.refs.map(([source,url])=>({source:source.split(' · ')[0],url}))],version:text+links,
    disclosure:'Contenuto informativo. Le variazioni osservate non dimostrano un nesso causale.',
    longText:text+'\n\nFonti\n'+links,original:{text}};
}

