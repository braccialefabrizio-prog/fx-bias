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
  const o = (S.series['y2.' + ccy]?.obs || []).filter(x => Number.isFinite(x.v) && x.d <= instant.slice(0,10) && (!x.avail || Date.parse(x.avail) <= Date.parse(instant)));
  // Evita che una serie ferma da giorni sia presentata come un dato corrente.
  if (o.length <= n || Date.parse(instant.slice(0,10)) - Date.parse(o.at(-1).d) > 4 * DAYMS) return null;
  return { bp: Math.round((o.at(-1).v - o.at(-1 - n).v) * 100), last: o.at(-1).v, from: o.at(-1 - n).d, d: o.at(-1).d };
}

function eveningBrief(L, S, now) {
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
  const moves = rates.filter(x => x.d <= day && Math.abs(x.bp) >= 5).sort((a, b) => Math.abs(b.bp) - Math.abs(a.bp)).slice(0, 2);
  for (const x of moves) {
    const up = x.bp > 0, pts = it((Math.abs(x.bp) / 100).toFixed(2));
    lines.push(`📈 ${cap(AREA[x.c])} il rendimento dei titoli di Stato a 2 anni è ${up ? 'salito' : 'sceso'} di ${pts} punti percentuali tra il ${dmy(x.from)} e il ${dmy(x.d)}.`);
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
  } else lines.push('', '🗓️ Nel calendario disponibile non risultano eventi ad alto impatto nelle prossime 30 ore.');

  lines.push('', DISCLAIMER);
  return { id: 'sera', title: `Il punto sul Forex · ${romeDay(day + 'T12:00:00Z')}`, when: 'ogni sera', text: lines.join('\n'), chart: 'strength', facts };
}

// ---------- utilità comuni ----------
const DAYMS = 864e5;
const curName = c => withArt(c);                       // «il dollaro», «l'euro»
const isRateDecision = t => /Rate Statement|Federal Funds Rate|Cash Rate|Official Bank Rate|Main Refinancing Rate|Overnight Rate|Policy Rate|Monetary Policy Statement|Interest Rate Decision/i.test(t);
const inverse = t => /Unemployment|Claims/i.test(t);  // sopra le attese = peggio per la valuta
const romeDate = iso => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
const romeHM = iso => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const post = (id, title, when, lines, extra = {}) => ({ id, title, when, text: [...lines, '', DISCLAIMER].join('\n'), ...extra });
const isoWeek = d => { const t = new Date(d + 'T12:00:00Z'); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t - y) / DAYMS - 3 + ((y.getUTCDay() + 6) % 7)) / 7); };

// ---------- 1. la settimana in arrivo (lunedì) ----------
function weekAhead(S, now) {
  const t0 = Date.parse(now), ev = (S.events || []).filter(e => e.impact === 'high' && Date.parse(e.time_utc) > t0 && Date.parse(e.time_utc) <= t0 + 7 * DAYMS && !/Holiday|Bank Holiday/i.test(e.title))
    .sort((a, b) => a.time_utc < b.time_utc ? -1 : 1);
  const lines = ['📅 Easy Finance · La settimana sul Forex'];
  if (!ev.length) return post('settimana', 'La settimana in arrivo', 'lunedì mattina', [...lines, 'Nel calendario disponibile non risultano appuntamenti ad alto impatto nei prossimi sette giorni. Ricontrolliamo il calendario a inizio settimana.']);
  let lastDay = '';
  for (const e of ev.slice(0, 10)) {
    const d = romeDate(e.time_utc);
    if (d !== lastDay) { lines.push('', `▪️ ${cap(d)}`); lastDay = d; }
    let why = '';
    if (isRateDecision(e.title)) why = ` — decisione sui tassi: conta soprattutto cosa ${BANK[e.ccy] ? 'dirà la ' + BANK[e.ccy] : 'dirà la banca centrale'} sui prossimi mesi.`;
    else if (e.consensus) why = ` — attese ${e.consensus} (precedente ${e.previous ?? 'n.d.'}). Un dato ${inverse(e.title) ? 'più basso' : 'più alto'} delle attese di solito sostiene ${curName(e.ccy)}.`;
    lines.push(`• ${romeHM(e.time_utc)} · ${cap(evName(e.title))} ${AREA[e.ccy] || e.ccy}${why}`);
  }
  if (ev.length > 10) lines.push('', `…e altri ${ev.length - 10} appuntamenti importanti in settimana.`);
  return post('settimana', 'La settimana in arrivo', 'lunedì mattina', lines);
}

// ---------- 2. flash dopo il dato ----------
function flashes(S, now) {
  const t0 = Date.parse(now), out = [];
  const recs = (S.macro || []).filter(m => m.actual != null && m.consensus != null && Math.abs(m.actual - m.consensus) > 1e-9 && t0 - Date.parse(m.time_utc) <= 36 * 3600e3 && Date.parse(m.time_utc) <= t0)
    .sort((a, b) => a.time_utc < b.time_utc ? 1 : -1);
  for (const m of recs.slice(0, 3)) {
    const diff = m.actual - m.consensus, better = inverse(m.indicator) ? diff < 0 : diff > 0, same = Math.abs(diff) < 1e-9;
    const unit = m.unit === '%' ? '%' : (m.unit ? ' ' + m.unit : '');
    const r = (S.macroIntraday || []).find(x => x.ccy === m.ccy && x.time_utc === m.time_utc);
    let move = '';
    if (r?.pairs?.length) {
      const v = r.pairs.map(p => (p.pair.slice(0, 3) === m.ccy ? 1 : -1) * p.ret_pct).filter(Number.isFinite), avg = v.reduce((a, b) => a + b, 0) / v.length;
      if (Math.abs(avg) >= 0.05) move = `Nella mezz'ora successiva ${curName(m.ccy)} si è ${avg > 0 ? 'rafforzato' : 'indebolito'} in media dello ${it(Math.abs(avg).toFixed(2))}% contro le altre valute.`;
      else move = `La reazione del mercato nella mezz'ora successiva è stata minima.`;
    }
    const lines = [`⚡ ${cap(evName(m.indicator))} ${AREA[m.ccy] || m.ccy}: ${it(m.actual)}${unit} contro ${it(m.consensus)}${unit} atteso${m.previous != null ? ` (precedente ${it(m.previous_revised ?? m.previous)}${unit})` : ''}.`, ''];
    lines.push(same ? 'Dato in linea con le attese: nessuna sorpresa per il mercato.' : `Il dato è uscito ${better ? 'migliore' : 'peggiore'} del previsto: ${better ? 'di solito è una notizia positiva' : 'di solito pesa'} per ${curName(m.ccy)}${/CPI|PCE|Inflation/i.test(m.indicator) ? (diff > 0 ? ', perché un\'inflazione più alta rende più probabili tassi alti più a lungo' : ', perché un\'inflazione più bassa apre la strada a tassi più bassi') : ''}.`);
    if (move) lines.push(move);
    out.push(post(`flash-${m.ccy}-${m.time_utc}-${m.indicator}`, `Flash: ${evName(m.indicator)} ${m.ccy}`, 'subito dopo il dato', lines));
  }
  return out;
}

// ---------- 3. cosa dicono le banche (domenica), solo aggregati ----------
function banksWeekly(B, now) {
  if (!B) return null;
  const H = 'm1_3', rows = CCYS.map(c => {
    const it_ = B[c]?.[H]?.items || [];
    return { c, n: it_.length, bull: it_.filter(x => x.v > 0).length, bear: it_.filter(x => x.v < 0).length, mean: B[c]?.[H]?.mean,
      changes: it_.filter(x => x.prev != null && x.prev !== x.v && Date.parse(now) - Date.parse(x.date) <= 8 * DAYMS) };
  }).filter(r => r.n >= 2);
  if (rows.length < 3) return null;
  const lines = ['🏛️ Easy Finance · Cosa dicono le grandi banche', '', 'Le view delle principali banche d\'investimento sulle valute per i prossimi 1–3 mesi:', ''];
  for (const r of [...rows].sort((a, b) => (b.mean ?? 0) - (a.mean ?? 0))) {
    const lab = r.bull > r.bear ? '🟢' : r.bear > r.bull ? '🔴' : '⚪';
    lines.push(`${lab} ${cap(NAME[r.c])}: ${r.bull} ${r.bull === 1 ? 'rialzista' : 'rialziste'}, ${r.bear} ${r.bear === 1 ? 'ribassista' : 'ribassiste'} su ${r.n} banche`);
  }
  const ch = rows.flatMap(r => r.changes.map(x => ({ c: r.c, up: x.v > x.prev })));
  lines.push('');
  if (ch.length) lines.push(`🔄 Cambi di idea questa settimana: ${ch.map(x => `una banca è diventata più ${x.up ? 'positiva' : 'negativa'} ${sul(x.c)}`).join('; ')}.`);
  else lines.push('🔄 Nessuna banca ha cambiato idea questa settimana.');
  const top = rows.reduce((a, b) => ((b.mean ?? 0) > (a.mean ?? 0) ? b : a)), bot = rows.reduce((a, b) => ((b.mean ?? 0) < (a.mean ?? 0) ? b : a));
  lines.push(`La valuta più apprezzata è ${curName(top.c)}, la meno apprezzata ${curName(bot.c)}. Quando quasi tutte le banche la pensano allo stesso modo, gran parte della view è spesso già nei prezzi.`);
  return post('banche', 'Cosa dicono le banche', 'domenica', lines);
}

// ---------- 4. il numero della settimana ----------
function numberOfWeek(L, S, now) {
  const c = [];
  for (const r of L.rows || []) for (const [k, v] of Object.entries(r.reer || {})) if (v?.pct != null) c.push({ kind: 'reer', ccy: k, pct: v.pct, from: Math.min(2000, +v.month.slice(0, 4)), score: Math.abs(v.pct - 50) });
  for (const v of Object.values(L.cot || {})) if (v?.percentile != null) c.push({ kind: 'cot', ccy: v.ccy, pct: v.percentile, net: v.net, yrs: Math.round((v.hist_weeks || 156) / 52), score: Math.abs(v.percentile - 50) - 3 });
  for (const ccy of CCYS) { const y = y2Change(S, ccy, L.signal_instant || now, 20); if (y) c.push({ kind: 'rate', ccy, ...y, score: Math.min(50, Math.abs(y.bp) / 1.2) }); }
  const seen = new Set(), best = c.filter(x => { const k = x.kind + x.ccy; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => b.score - a.score)[0];
  if (!best || best.score < 35) return null;
  let lines;
  if (best.kind === 'reer') lines = [`🔢 Il numero della settimana: ${best.pct}°`, '', `${cap(curName(best.ccy))} è al ${best.pct}° percentile del suo valore reale dal 2000: ${best.pct <= 50 ? 'più economico' : 'più caro'} che nel ${best.pct <= 50 ? 100 - best.pct : best.pct}% dei mesi degli ultimi 25 anni.`, '',
    `Il «valore reale» (calcolato dalla BIS) confronta la valuta con quelle dei partner commerciali, tenendo conto dell'inflazione. Una valuta ${best.pct <= 50 ? 'molto economica' : 'molto cara'} non cambia direzione da un giorno all'altro, ma col tempo questi estremi tendono a ridursi.`];
  else if (best.kind === 'cot') lines = [`🔢 Il numero della settimana: ${best.pct}°`, '', `I grandi speculatori sono ${best.pct >= 50 ? 'comprati' : 'venduti'} ${sul(best.ccy)} come raramente negli ultimi ${best.yrs} anni: ${best.pct}° percentile.`, '',
    `È il dato settimanale della CFTC sui futures di Chicago. Quando il posizionamento è così estremo, chi doveva ${best.pct >= 50 ? 'comprare' : 'vendere'} lo ha già fatto: una sorpresa contraria può far muovere la valuta in fretta nel verso opposto.`];
  else lines = [`🔢 Il numero della settimana: ${best.bp > 0 ? '+' : '−'}${it((Math.abs(best.bp) / 100).toFixed(2))} punti percentuali`, '', `Tra il ${dmy(best.from)} e il ${dmy(best.d)} si è mosso così il rendimento dei titoli di Stato a 2 anni ${AREA[best.ccy]}, ora al ${it(best.last.toFixed(2))}%.`, '',
    `Il 2 anni riflette i tassi che il mercato si aspetta dalla ${BANK[best.ccy]} nei prossimi due anni: un movimento così ampio di solito ${best.bp > 0 ? 'sostiene ' + curName(best.ccy) : 'pesa ' + sul(best.ccy)}.`];
  return post('numero', 'Il numero della settimana', 'metà settimana', lines);
}

// ---------- 5. sondaggio prima di una banca centrale ----------
function poll(S, now) {
  const t0 = Date.parse(now), e = (S.events || []).filter(x => isRateDecision(x.title) && Date.parse(x.time_utc) > t0 && Date.parse(x.time_utc) <= t0 + 10 * DAYMS).sort((a, b) => a.time_utc < b.time_utc ? -1 : 1)[0];
  if (!e) return null;
  const lines = [`🗳️ Sondaggio: cosa farà la ${BANK[e.ccy] || 'banca centrale'} ${romeDate(e.time_utc)}?`, '', 'Opzioni da inserire nel sondaggio di Telegram:', '1) Alza i tassi', '2) Li lascia fermi', '3) Li taglia', '',
    'Dopo la decisione pubblica il risultato del sondaggio accanto a quello vero: chi ci aveva preso?'];
  return post('sondaggio', `Sondaggio: ${BANK[e.ccy] || e.ccy}`, 'qualche giorno prima della decisione', lines);
}

// ---------- 6. capire il Forex in 60 secondi (a rotazione settimanale) ----------
function lesson(L, S, now) {
  const st = L.uor?.strength?.['5'] || [], rk = L.uor?.risk, us = y2Change(S, 'USD', now, 1), jp = y2Change(S, 'JPY', now, 1);
  const cotX = Object.values(L.cot || {}).sort((a, b) => Math.abs(b.percentile - 50) - Math.abs(a.percentile - 50))[0];
  const L0 = [
    ['Perché i tassi muovono le valute', [`I capitali vanno dove rendono di più. Se i tassi di un paese salgono, o il mercato si aspetta che salgano, comprare quella valuta diventa più conveniente e di solito si rafforza.`,
      us && jp && us.d === jp.d ? `Al ${dmy(us.d)} il titolo di Stato USA a 2 anni rende il ${it(us.last.toFixed(2))}%, quello giapponese il ${it(jp.last.toFixed(2))}%. Quanto di questa differenza è già scontato dal cambio?` : '']],
    ['Cos\'è il COT', [`Ogni venerdì la CFTC americana pubblica quante posizioni hanno i grandi speculatori sui futures delle valute, aggiornate al martedì. Non dice dove andrà il prezzo, ma quanto il mercato è già sbilanciato da una parte.`,
      cotX ? `Esempio di oggi: ${sul(cotX.ccy)} sono al ${cotX.percentile}° percentile degli ultimi 3 anni, cioè ${cotX.percentile >= 50 ? 'molto comprati' : 'molto venduti'}.` : '']],
    ['Il VIX, il termometro della paura', [`Il VIX misura quanto il mercato si aspetta che la borsa americana oscilli nel prossimo mese. Quando sale, gli investitori cercano rifugio e di solito si rafforzano yen, franco svizzero e dollaro; quando scende, guadagnano le valute più legate alla crescita, come il dollaro australiano.`,
      rk?.vix != null ? `Oggi il VIX è a ${it(rk.vix)}, ${rk.vix_pct <= 35 ? 'un livello basso' : rk.vix_pct >= 70 ? 'un livello alto' : 'nella media'}.` : '']],
    ['Le banche centrali e le attese', [`Sul Forex non conta solo cosa decide una banca centrale, ma la differenza tra la decisione e quello che il mercato si aspettava. Un rialzo già previsto può far scendere la valuta, se la banca lascia capire che è l'ultimo.`, '']],
    ['Valute care e valute economiche', [`La BIS calcola il «valore reale» di ogni valuta contro quelle dei partner commerciali, al netto dell'inflazione. Gli estremi non sono segnali immediati, ma raccontano dove il cambio si è spinto troppo in là.`,
      (() => { const r = (L.rows || []).flatMap(x => Object.entries(x.reer || {})).sort((a, b) => a[1].pct - b[1].pct); return r.length ? `Oggi la più economica è ${curName(r[0][0])} (${r[0][1].pct}° percentile), la più cara ${curName(r.at(-1)[0])} (${r.at(-1)[1].pct}°).` : ''; })()]],
    ['Le sorprese dei dati', [`Il mercato si muove sulle sorprese, non sui dati in sé. Un'occupazione forte già prevista fa poco; un dato molto diverso dalle attese può spostare una valuta in pochi minuti.`, '']],
    ['La forza delle valute', [`Invece di guardare una coppia alla volta, si può misurare ogni valuta contro tutte le altre. Così si vede chi guida il mercato: se il dollaro sale contro tutte, il motivo è negli Stati Uniti, non nell'altra valuta della coppia.`,
      st.length >= 6 ? `Questa settimana guida ${curName(st[0].ccy)}, in coda ${curName(st.at(-1).ccy)}.` : '']],
    ['L\'area di valore', [`Nel volume profile l'area di valore è la zona di prezzo dove si è scambiato circa il 70% dei volumi: il prezzo che il mercato ha «accettato». Quando il prezzo esce dall'area e non riesce a restare fuori, spesso torna verso il centro, il POC.`, '']]
  ];
  const k = (isoWeek(L.as_of) - 1) % L0.length, [title, [a, b]] = L0[k];
  return post('pillola', `Capire il Forex: ${title.toLowerCase()}`, '1–2 volte a settimana', [`🎓 Capire il Forex in 60 secondi · ${title}`, '', a, ...(b ? ['', b] : [])]);
}

// ---------- 7. il mese sul Forex ----------
function monthRecap(L, S, now) {
  const P = L.uor?.strength_path, m = L.as_of.slice(0, 7);
  if (!P) return null;
  const i0 = P.dates.findIndex(d => d.slice(0, 7) === m); if (i0 < 0) return null;
  const base = i0 > 0 ? i0 - 1 : i0, rank = CCYS.map(c => ({ c, v: (P.cum[c]?.at(-1) ?? 0) - (P.cum[c]?.[base] ?? 0) })).sort((a, b) => b.v - a.v);
  const mesi = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'], mese = mesi[+m.slice(5) - 1];
  const lines = [`🗓️ Easy Finance · Il mese di ${mese} sul Forex`, '', `🥇 Le migliori: ${list(rank.slice(0, 2).map(x => NAME[x.c]))}. Le peggiori: ${list(rank.slice(-2).reverse().map(x => NAME[x.c]))}.`];
  const dec = (S.cbTone || []).filter(x => x.date?.slice(0, 7) === m && x.doc === 'decisione');
  if (dec.length) lines.push('', '🏦 Le banche centrali del mese:', ...dec.map(x => `• ${BANK[x.ccy] || x.cb}: ${x.decision_bp > 0 ? `rialzo di ${it((x.decision_bp / 100).toFixed(2))} punti` : x.decision_bp < 0 ? `taglio di ${it((-x.decision_bp / 100).toFixed(2))} punti` : 'tassi fermi'}`));
  const n = P.dates.length - base - 1, rates = CCYS.map(c => ({ c, ...y2Change(S, c, now, Math.max(1, n)) })).filter(x => x.bp != null).sort((a, b) => Math.abs(b.bp) - Math.abs(a.bp)).slice(0, 2);
  if (rates.length) lines.push('', '📈 Rendimenti dei titoli di Stato a 2 anni', ...rates.map(x => `• ${cap(AREA[x.c])} ${num(x.bp,0)} punti base tra il ${dmy(x.from)} e il ${dmy(x.d)}.`));
  return post('mese', `Il mese sul Forex: ${mese}`, 'ultimo giorno del mese', lines);
}

// ---------- grafico «perché si muove»: cambio contro differenza dei tassi a 2 anni ----------
function whyChart(S, now, n = 60) {
  const pairs = ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'NZDUSD', 'USDCHF'], out = {};
  const ser = id => new Map((S.series[id]?.obs || []).filter(o => o.v != null && (!o.avail || o.avail <= now)).map(o => [o.d, o.v]));
  for (const p of pairs) {
    const b = p.slice(0, 3), q = p.slice(3), fb = b === 'EUR' ? null : ser('fx.' + b), fq = q === 'EUR' ? null : ser('fx.' + q), yb = ser('y2.' + b), yq = ser('y2.' + q);
    const days = [...(fq || fb).keys()].sort(), rows = []; let lb, lq;
    for (const d of days) {
      if (yb.has(d)) lb = yb.get(d); if (yq.has(d)) lq = yq.get(d);
      const px = (fq ? fq.get(d) : 1) / (fb ? fb.get(d) : 1);
      if (Number.isFinite(px) && lb != null && lq != null) rows.push([d, +px.toFixed(5), +(lb - lq).toFixed(3)]);
    }
    const r = rows.slice(-n); if (r.length < 20) continue;
    const xs = r.map(z => z[1]), ys = r.map(z => z[2]), mx = xs.reduce((a, c) => a + c) / xs.length, my = ys.reduce((a, c) => a + c) / ys.length;
    let cv = 0, vx = 0, vy = 0; for (let k = 0; k < xs.length; k++) { cv += (xs[k] - mx) * (ys[k] - my); vx += (xs[k] - mx) ** 2; vy += (ys[k] - my) ** 2; }
    out[p] = { dates: r.map(z => z[0]), px: xs, diff: ys, corr: +(cv / Math.sqrt(vx * vy || 1)).toFixed(2) };
  }
  const best = Object.entries(out).sort((a, b) => b[1].corr - a[1].corr)[0]?.[0] || null;
  return { kind: 'why', best, pairs: out };
}

export function buildTelegram(L, S, { now = new Date().toISOString(), banks = null } = {}) {
  const posts = [eveningBrief(L, S, now), weekAhead(S, now), ...flashes(S, now), banksWeekly(banks, now), numberOfWeek(L, S, now), poll(S, now), lesson(L, S, now), monthRecap(L, S, now)].filter(Boolean);
  const day = L.as_of;
  return {
    generated_at: now, as_of: day, title: posts[0].title, brief: { text: posts[0].text, chars: posts[0].text.length }, posts,
    chart: L.uor?.strength_path ? { kind: 'strength', sessions: 20, path: L.uor.strength_path } : null,
    why: whyChart(S, now), disclaimer: DISCLAIMER
  };
}
