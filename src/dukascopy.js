// Dati Dukascopy (archivio storico gratuito, senza chiave) tramite dukascopy-node.
// Usati per: rame giornaliero (COPPER.CMD/USD) e finestre intraday attorno ai dati macro.
// Il datafeed è protetto da un WAF: la libreria lo supera con Chrome headless (presente sui runner GitHub).
// Se qualcosa fallisce, il chiamante registra l'errore nella pagina Fonti e il resto del generatore prosegue.

let lib = null;
async function load() { if (!lib) lib = await import('dukascopy-node'); return lib; }

const BASE = { priceType: 'bid', format: 'json', volumes: false, batchSize: 5, pauseBetweenBatchesMs: 500, retryCount: 2, pauseBetweenRetriesMs: 1000, retryOnEmpty: true, failAfterRetryCount: false };

/** Nome strumento Dukascopy per una coppia G10 nell'ordine in cui esiste sul datafeed. */
export async function pairInstrument(b, q) {
  const { Instrument } = await load();
  const a = (b + q).toLowerCase(), r = (q + b).toLowerCase();
  return Instrument[a] ? { id: a, inverted: false } : Instrument[r] ? { id: r, inverted: true } : null;
}

/** Barre giornaliere: [{ d: 'YYYY-MM-DD', v: chiusura }]. */
export async function dailyCloses(instrument, from, to, fetcher = null) {
  const rows = fetcher ? await fetcher({ instrument, from, to, timeframe: 'd1' }) : await (await load()).getHistoricalRates({ ...BASE, instrument, timeframe: 'd1', dates: { from: new Date(from), to: new Date(to) } });
  return (rows || []).filter(r => r?.close != null).map(r => ({ d: new Date(r.timestamp).toISOString().slice(0, 10), v: r.close }));
}

/** Barre a 5 minuti in una finestra: [{ t: ms inizio barra, close }]. */
export async function bars(instrument, fromMs, toMs, fetcher = null) {
  const rows = fetcher ? await fetcher({ instrument, from: fromMs, to: toMs, timeframe: 'm5' }) : await (await load()).getHistoricalRates({ ...BASE, instrument, timeframe: 'm5', dates: { from: new Date(fromMs), to: new Date(toMs) } });
  return (rows || []).filter(r => r?.close != null).map(r => ({ t: +new Date(r.timestamp), close: r.close }));
}

/** Prezzo a fine barra prima dell'annuncio e a `afterMin` minuti dopo. Restituisce null se manca una delle due barre. */
export function prePost(bs, releaseMs, afterMin, barMin = 5) {
  const end = b => b.t + barMin * 60e3;
  let pre = null, post = null;
  for (const b of bs) { if (end(b) <= releaseMs) pre = b; if (end(b) <= releaseMs + afterMin * 60e3) post = b; }
  if (!pre || !post || post === pre || end(post) < releaseMs + (afterMin - barMin) * 60e3) return null;
  return { pre: pre.close, post: post.close, pre_t: new Date(end(pre)).toISOString(), post_t: new Date(end(post)).toISOString() };
}

/**
 * Reazione a `afterMin` minuti di una valuta a un annuncio: per ognuna delle sue coppie, rendimento in % con segno
 * (positivo = la valuta si rafforza). La normalizzazione per il range giornaliero la fa il motore, che ha gli storici.
 */
export async function intradayReaction(ccy, releaseIso, currencies, { afterMin = 30, beforeMin = 30, fetcher = null } = {}) {
  const t = Date.parse(releaseIso), pairs = [];
  for (const o of currencies) {
    if (o === ccy) continue;
    const ins = await pairInstrument(ccy, o); if (!ins) continue;
    const pp = prePost(await bars(ins.id, t - beforeMin * 60e3, t + (afterMin + 30) * 60e3, fetcher), t, afterMin);
    if (!pp) continue;
    // ins.inverted = la coppia esiste come o/ccy: un rialzo del prezzo è un indebolimento della valuta
    const ret = Math.log(pp.post / pp.pre) * 100 * (ins.inverted ? -1 : 1);
    pairs.push({ pair: ins.inverted ? o + ccy : ccy + o, ret_pct: Math.round(ret * 1e4) / 1e4, pre_t: pp.pre_t, post_t: pp.post_t });
  }
  return { ccy, time_utc: new Date(t).toISOString(), after_min: afterMin, pairs };
}

/** OHLC e volume bid per il profilo AMT. Le barre incomplete vengono
 * escluse dall'analisi. L'inversione scambia anche massimo e minimo. */
export async function profileBars(pair, from, to) {
  const instrument = await pairInstrument(pair.slice(0,3), pair.slice(3));
  if (!instrument) throw new Error('Strumento assente');
  const data = await (await load()).getHistoricalRates({ ...BASE, instrument:instrument.id,
    timeframe:'m15', volumes:true, retryCount:1, dates:{ from:new Date(from), to:new Date(to) } });
  return data.map(r => ({
    t: +new Date(r.timestamp), volume: r.volume,
    ...(instrument.inverted ? {open:1/r.open, high:1/r.low, low:1/r.high, close:1/r.close}
      : {open:r.open, high:r.high, low:r.low, close:r.close})
  }));
}
