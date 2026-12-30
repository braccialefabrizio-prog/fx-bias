export const themes=['Forex','Azioni singole','Oro','Rendimenti','Geopolitica','Macroeconomia','Curiosità'];
export const slug=t=>t.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/ +/g,'-');
export function subject(headline){
  const t=slug(headline).replace(/[^a-z0-9]+/g,' ');
  if(/\b(sofix|borsa di sofia|mercati di frontiera|sorprese di borsa|record storico delle borse|borse emergenti|batte wall street)\b/.test(t))return themes[6];
  if(/\b(nvidia|apple|vodafonethree|officina stellare|microsoft|tesla|netflix|alphabet|google|meta platforms|amazon|super micro|supermicro|broadcom|samsung electronics|stmicroelectronics|unipol|stellantis|intesa sanpaolo|unicredit|leonardo spa|monte dei paschi|asml|ferrari|eni|enel|saipem|trimestrale|buyback|dividendo|fondo azionario|joint venture|azioni di|utili di)\b/.test(t))return themes[1];
  if(/\b(lingotti|metallo giallo|prezzo oro|oro spot|oro fisico|quotazioni dell oro|prezzo dell oro|oro ai|oro in|oro sale|oro vola|oro scende|oro supera|oro record|oro sotto|oro e argento|gold prices?|xau usd|xauusd|oncia)\b/.test(t)&&!t.includes('oro nero'))return themes[2];
  if(/\b(rendiment[io]|yields?|btp|bund|treasury|treasuries|titoli di stato|obbligazion\w*|bond)\b/.test(t))return themes[3];
  if(/\b(valut[ae]|cambi|cambio euro|forex|dollaro|franco svizzero|sterlina|yen|yuan|euro dollaro|eur usd|eurusd|gbp usd|usd jpy|fx market|dollar index|dxy)\b/.test(t))return themes[0];
  return '';
}
export function category(g){
  if(g.caseStudy||['Geopolitica','Commercio'].includes(g.topic))return themes[4];
  if(g.primary)return themes[5];
  return subject(g.it||g.title)||themes[5];
}
