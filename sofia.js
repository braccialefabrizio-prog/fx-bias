// Confronto editoriale datato. Una cella nulla significa che manca la conversione, mai zero.
const markets=[
  ['Sofia','SOFIX','EUR',95.5,95.5],['Bucarest','BET','RON',45.4,38],
  ['Budapest','BUX','HUF',33.5,41],['Varsavia','Polonia','PLN',33,null],
  ['Oslo','Norvegia','NOK',29.9,null],['Milano','Italia','EUR',14.8,14.8],
  ['Madrid','Spagna','EUR',13,13],['Londra','Regno Unito','GBP',10.2,null],
  ['Francoforte','Germania','EUR',8.2,8.2],['Wall Street','S&P 500','USD',8,19],
  ['Parigi','Francia','EUR',3,3],['Praga','Cechia','CZK',-2.1,null],
  ['Reykjavík','Islanda','ISK',-10.9,null]
];
export function ranking(euros=false){
  const column=euros?4:3;
  return markets.filter(row=>Number.isFinite(row[column])).map(([name,label,currency,local,eur])=>
    ({name,label,currency,local,eur,value:euros?eur:local})).sort((a,b)=>b.value-a.value);
}
export const sofia={
  id:'sofia-2026',theme:'Curiosità',at:'2026-12-30',stamp:'29 dicembre 2026',kind:'Speciale',by:'Easy Finance',
  title:'Sofia batte Wall Street. Quanto resta del vantaggio se si fanno i conti in euro?',
  deck:'Il listino bulgaro ha quasi raddoppiato il proprio valore. Tra Budapest e Bucarest, invece, basta cambiare valuta per cambiare il vincitore.',
  tickers:[['SOFIX',95.5],['S&P 500',8]],period:'Da inizio anno, in valuta locale',
  intro:[
    'Mille euro a Sofia, mille a New York. Chi avesse diviso così i propri risparmi alla fine del 2025 si ritroverebbe oggi con due somme molto diverse.',
    'Da una parte 1.955 euro. Dall’altra circa 1.190.',
    'È una simulazione sui principali indici, senza costi, imposte o copertura valutaria. La cifra che merita un secondo sguardo è quella americana. Come ci si arriva se l’S&P 500 è salito appena dell’8%?',
    'La risposta sta in un secondo investimento che si fa spesso senza pensarci. Insieme alle azioni americane si comprano dollari.'
  ],
  chart:{type:'sofia',title:'La geografia dei rendimenti',caption:'Dal 31 dicembre 2025 al 29 dicembre 2026. Selezione dal confronto di Euronews. Le conversioni di Stati Uniti, Romania e Ungheria sono arrotondate. Per gli altri mercati fuori dall’euro manca un dato comparabile.'},
  sections:[
    ['A Sofia è cambiata la moneta. E anche il pubblico',[
      'Fra i 24 mercati europei messi a confronto da Euronews, 21 hanno superato Wall Street in valuta locale. In Bulgaria il SOFIX ha guadagnato il 95,5%. Per capire quanto sia insolito, basta tornare a ottobre. Solo allora la borsa ha superato il massimo che resisteva dal 2007.',
      'Il primo gennaio la Bulgaria è entrata nell’euro. Per un gestore italiano è venuto meno un passaggio molto concreto, la conversione in lev. Già nelle prime cinque sedute il listino aveva guadagnato più del 14%.',
      'A giugno MSCI ha annunciato l’ingresso della Bulgaria fra i mercati di frontiera, previsto per maggio 2027. In ottobre il GAFI ha rimosso il Paese dall’elenco delle giurisdizioni sotto osservazione rafforzata.',
      'La distinzione tra annuncio e ingresso effettivo conta. Un fondo può studiare oggi le società bulgare e aspettare mesi prima di acquistare il primo titolo.'
    ]],
    ['Quanto costa uscire dalla porta di un mercato piccolo?',[
      'A metà dicembre il controvalore degli scambi dall’inizio dell’anno era vicino a un miliardo di euro. È l’altro numero da tenere accanto al rialzo del SOFIX.',
      'Immaginate di dover vendere un pacchetto di azioni. Se al prezzo dell’ultimo scambio c’è un solo compratore, disposto a prenderne una piccola parte, per il resto bisognerà aspettare oppure accettare prezzi più bassi. È qui che il rendimento di un indice può allontanarsi da quello che un investitore riesce a realizzare.'
    ]],
    ['A Bucarest si guarda sotto il Mar Nero',[
      'Il BET rumeno ha guadagnato il 45,4% in lei. Chi prova a spiegarlo guardando solo alla crescita dell’economia nazionale si perde un pezzo della storia.',
      'Il 17 dicembre OMV Petrom e Romgaz hanno comunicato di aver concluso la perforazione dei dieci pozzi di produzione di Neptun Deep. La prima estrazione di gas è prevista nella prima metà del 2027.',
      'Le due società, insieme a Banca Transilvania e Hidroelectrica, pesano per circa due terzi sul BET. Quando quattro aziende contano tanto, una novità sui tempi di un progetto può interessare chi possiede l’intero indice.'
    ]],
    ['La classifica che vede un risparmiatore italiano',[
      'In moneta locale Budapest, con il 33,5%, segue Bucarest di quasi dodici punti. In euro il fiorino spinge la prima a circa il 41%, mentre il leu porta la seconda intorno al 38%. L’ordine si inverte.',
      'Lo stesso calcolo cambia il confronto più vicino a casa. Milano segna il 14,8%. In dollari Wall Street le resta dietro, in euro la supera.',
      'Per rifare il conto si prende il valore finale in valuta locale e lo si converte al cambio finale. Si converte anche il guadagno sulle azioni. Ecco perché sommare semplicemente le due percentuali può portare fuori strada.'
    ]],
    ['Che cosa guardare nel 2027',[
      'A Sofia terrei d’occhio il valore degli scambi nei mesi intorno alla riclassificazione di maggio. Se la platea degli investitori si allarga davvero, il primo segnale da cercare è la facilità con cui le azioni passano di mano.',
      'Per Bucarest il calendario da seguire è quello dei primi flussi di gas. Per chi ha scelto New York, infine, c’è una verifica che si può fare già oggi. Quanto del risultato arriva dalle società in portafoglio e quanto dal dollaro?'
    ]]
  ],
  question:'Se il cambio si muove, chi vince davvero tra Milano e New York?',
  refs:[
    ['Euronews · confronto di 24 mercati europei','https://it.euronews.com/2026/12/30/borsa-di-sofia-batte-wall-street-i-mercati-europei-che-hanno-brillato-nel-2026'],
    ['BCE · ingresso della Bulgaria nell’euro','https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.pr260101~c830245e42.en.html'],
    ['MSCI · classificazione dei mercati','https://www.msci.com/downloads/documents/press-releases/media-room/MSCI_2026_MCR_PR.pdf'],
    ['GAFI · sessione di ottobre','https://www.fatf-gafi.org/en/publications/Fatfgeneral/outcomes-fatf-plenary-october-2026.html'],
    ['OMV Petrom e Romgaz · Neptun Deep','https://www.omvpetrom.com/en/media/latest-news/2026/omv-petrom-and-romgaz-have-completed-the-drilling-of-the-ten-production-wells-for-neptun-deep']
  ]
};

