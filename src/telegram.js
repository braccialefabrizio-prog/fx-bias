// Bozze per il canale Telegram (Easy Finance): briefing della sera costruito solo con i dati del run.
// Analisi e contesto, mai segnali operativi: nessuna coppia da comprare o vendere, nessun livello d'ingresso.

const DISCLAIMER = "Analisi a scopo informativo: non è una raccomandazione d'investimento.";
const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const num = (v, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d).replace('.', ',');
const it = v => String(v).replace('.', ',');
const romeTime = iso => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const romeDay = iso => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
const dmy = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const list = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + (/^[eE]/.test(a.at(-1)) ? ' ed ' : ' e ') + a.at(-1);
// nomi semplici per il pubblico
const NAME = { USD: 'dollaro', EUR: 'euro', GBP: 'sterlina', JPY: 'yen', CHF: 'franco svizzero', CAD: 'dollaro canadese', AUD: 'dollaro australiano', NZD: 'dollaro neozelandese' };
const AREA = { USD: 'negli Stati Uniti', EUR: "nell'Eurozona", GBP: 'nel Regno Unito', JPY: 'in Giappone', CHF: 'in Svizzera', CAD: 'in Canada', AUD: 'in Australia', NZD: 'in Nuova Zelanda' };
const BANK = { USD: 'Fed', EUR: 'BCE', GBP: "Banca d'Inghilterra", JPY: 'Banca del Giappone', CHF: 'Banca nazionale svizzera', CAD: 'Banca del Canada', AUD: 'Banca centrale australiana', NZD: 'Banca centrale neozelandese' };
// articoli: il dollaro, l'euro, la sterlina, lo yen, il franco
const ART = { USD: 'il', EUR: "l'", GBP: 'la', JPY: 'lo', CHF: 'il', CAD: 'il', AUD: 'il', NZD: 'il' };
const SU = { il: 'sul ', "l'": "sull'", la: 'sulla ', lo: 'sullo ' };
const withArt = c => ART[c] === "l'" ? "l'" + NAME[c] : ART[c] + ' ' + NAME[c];
const sul = c => SU[ART[c]] + NAME[c];
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
// titoli del calendario più comuni, tradotti; gli altri restano in originale
const EVT = [[/FOMC Meeting Minutes/i, 'verbali della Fed'], [/Federal Funds Rate|FOMC Statement/i, 'decisione sui tassi della Fed'], [/Non-Farm Employment Change/i, 'occupazione (non agricola)'],
  [/Unemployment Rate/i, 'tasso di disoccupazione'], [/Core CPI/i, 'inflazione di fondo'], [/CPI/i, 'inflazione'], [/GDP/i, 'PIL'], [/Retail Sales/i, 'vendite al dettaglio'],
  [/ISM Manufacturing PMI/i, 'indice ISM manifatturiero'], [/ISM Services PMI/i, 'indice ISM dei servizi'], [/Manufacturing PMI/i, 'indice PMI manifatturiero'], [/Services PMI/i, 'indice PMI dei servizi'],
  [/Cash Rate|Official Bank Rate|Main Refinancing Rate|Overnight Rate|Policy Rate|SNB Policy Rate|Monetary Policy Statement/i, 'decisione sui tassi'], [/Press Conference/i, 'conferenza stampa della banca centrale'],
  [/Employment Change/i, 'occupazione'], [/Average Hourly Earnings/i, 'salari orari'], [/Core PCE/i, "inflazione PCE di fondo (l'indice preferito dalla Fed)"]];
const evName = t => (EVT.find(([re]) => re.test(t)) || [null, t])[1];

/** Variazione in punti base del 2 anni nelle ultime `n` osservazioni disponibili alla sera del segnale. */
function y2Change(S, ccy, instant, n = 5) {
  const o = (S.series['y2.' + ccy]?.obs || []).filter(x => x.v != null && (!x.avail || x.avail <= instant));
  if (o.length <= n) return null;
  return { bp: Math.round((o.at(-1).v - o.at(-1 - n).v) * 100), last: o.at(-1).v, d: o.at(-1).d };
}

export function buildTelegram(L, S, { now = new Date().toISOString() } = {}) {
  const lines = [], facts = {};
  const day = L.as_of;
  lines.push(`📊 Easy Finance · Il punto sul Forex del ${dmy(day)}`, '');

  // forza delle valute a 5 sedute
  const st = L.uor?.strength?.['5']?.filter(x => x.roney != null) || [];
  if (st.length >= 6) {
    const top = st.slice(0, 2).map(x => x.ccy), bot = st.slice(-2).reverse().map(x => x.ccy);
    lines.push(`💪 Le valute più forti dell'ultima settimana: ${list(top.map(c => NAME[c]))}. Le più deboli: ${list(bot.map(c => NAME[c]))}.`);
    facts.strength = { top, bottom: bot };
  }

  // clima di rischio, spiegato
  const rk = L.uor?.risk;
  if (rk?.state && rk.vix != null) {
    const calm = rk.vix_pct <= 35 ? 'bassa rispetto al solito' : rk.vix_pct >= 70 ? 'alta rispetto al solito' : 'nella media';
    const mood = rk.state === 'risk-on' ? 'I mercati sono tranquilli e gli investitori comprano asset più rischiosi'
      : rk.state === 'risk-off' ? 'I mercati sono nervosi e gli investitori cercano rifugio (yen, franco, dollaro)' : 'Clima di mercato senza una direzione chiara';
    lines.push(`🌡️ ${mood}: la volatilità attesa sulla borsa americana (indice VIX ${it(rk.vix)}) è ${calm}.`);
  }

  // tassi a 2 anni: i due movimenti più ampi, con il significato
  const rates = CCYS.map(c => ({ c, ...y2Change(S, c, L.signal_instant || now) })).filter(x => x.bp != null && Number.isFinite(x.bp));
  const moves = rates.filter(x => Math.abs(x.bp) >= 5).sort((a, b) => Math.abs(b.bp) - Math.abs(a.bp)).slice(0, 2);
  for (const x of moves) {
    const up = x.bp > 0, pts = it((Math.abs(x.bp) / 100).toFixed(2));
    lines.push(`📈 ${cap(AREA[x.c])} il rendimento dei titoli di Stato a 2 anni è ${up ? 'salito' : 'sceso'} di ${pts} punti in una settimana: il mercato si aspetta tassi ${up ? 'più alti' : 'più bassi'} dalla ${BANK[x.c]}. Di solito ${up ? 'sostiene ' + withArt(x.c) : 'pesa ' + sul(x.c)}.`);
  }
  facts.rates = rates;

  // banche centrali: solo documenti recenti
  const cb = Object.entries(L.cb_tone || {}).filter(([, v]) => v?.recent && v.sintesi);
  for (const [c, v] of cb.slice(0, 2)) lines.push(`🏦 ${BANK[c]}: ${v.sintesi.split(/(?<=\.)\s/)[0]}`);

  // sorprese macro rilevanti
  const sp = Object.entries(L.surprise || {}).filter(([, v]) => v && v.n >= 3 && Math.abs(v.value) >= 0.5).sort((a, b) => Math.abs(b[1].value) - Math.abs(a[1].value));
  for (const [c, v] of sp.slice(0, 2)) lines.push(`📰 ${cap(AREA[c])} i dati economici delle ultime settimane sono usciti ${v.value > 0 ? 'migliori' : 'peggiori'} delle attese: ${v.value > 0 ? "l'economia va meglio" : "l'economia va peggio"} di quanto si pensava.`);

  // posizionamento estremo (COT), spiegato
  const cot = Object.values(L.cot || {}).filter(v => v?.percentile != null && (v.percentile >= 90 || v.percentile <= 10)).slice(0, 2);
  if (cot.length) {
    const yrs = Math.round((cot[0].hist_weeks || 156) / 52);
    lines.push(`🎯 Posizionamento dei grandi speculatori (dati CFTC al ${dmy(cot[0].report_date)}):`);
    for (const v of cot) {
      const buy = v.percentile >= 90;
      lines.push(`• ${sul(v.ccy)} sono tra i più ${buy ? 'comprati' : 'venduti'} degli ultimi ${yrs} anni;`);
    }
    lines.push('Quando quasi tutti sono dalla stessa parte, basta una notizia contraria per un movimento brusco nel verso opposto.');
  }

  // eventi ad alto impatto fino a domani sera
  const t0 = Date.parse(now), ev = (S.events || []).filter(e => e.impact === 'high' && Date.parse(e.time_utc) > t0 && Date.parse(e.time_utc) <= t0 + 30 * 3600e3)
    .sort((a, b) => a.time_utc < b.time_utc ? -1 : 1).slice(0, 5);
  if (ev.length) {
    lines.push('', '🗓️ Da seguire (ora italiana):');
    for (const e of ev) lines.push(`• ${romeTime(e.time_utc)} · ${evName(e.title)} ${AREA[e.ccy] || e.ccy}${e.consensus ? ` (attese ${e.consensus}, precedente ${e.previous ?? 'n.d.'})` : ''}`);
  } else lines.push('', '🗓️ Nessun appuntamento importante fino a domani sera.');

  lines.push('', DISCLAIMER);
  const text = lines.join('\n');
  return {
    generated_at: now, as_of: day, title: `Il punto sul Forex · ${romeDay(day + 'T12:00:00Z')}`,
    brief: { text, chars: text.length },
    chart: L.uor?.strength_path ? { kind: 'strength', sessions: 20, path: L.uor.strength_path } : null,
    facts, disclaimer: DISCLAIMER
  };
}
