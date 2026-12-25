// Pagina «Profili»: volume profile dell'area di equilibrio per le coppie qualificate, con prezzo quasi in tempo reale.
// I profili e le candele arrivano dal run (Dukascopy). Il prezzo live viene da Twelve Data con la chiave dell'utente,
// salvata solo nel suo browser: non è mai nel sito pubblico.
import { esc, rome, dIt } from './format.js';

const LWC = 'https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.3/dist/lightweight-charts.standalone.production.mjs';
const KEY = 'fxb-td-key', USE = 'fxb-td-use', DAY_CAP = 790, PER_MIN = 7;
const GROUP = { active: 'Operativa', watch: 'In osservazione', dislocation: 'Dislocazione' };
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };
const digits = q => q === 'JPY' ? 3 : 5, pip = q => q === 'JPY' ? 100 : 10000;
const fmt = (v, q) => v == null ? '–' : Number(v).toFixed(digits(q));
const todayRome = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
function usage() { let u = {}; try { u = JSON.parse(ls.get(USE) || '{}'); } catch {} return u.day === todayRome() ? u : { day: todayRome(), n: 0 }; }
const intervalSec = n => Math.max(60, Math.ceil(60 * n / PER_MIN));

let live = null; // stato della pagina aperta: timer, grafici, ultimo prezzo

export function profilesPage(P) {
  const pairs = P?.pairs || [];
  const key = ls.get(KEY), u = usage();
  const cards = pairs.map(p => {
    const dir = p.dir > 0 ? '<span class="chip up">Long</span>' : p.dir < 0 ? '<span class="chip dn">Short</span>' : '<span class="chip">Neutrale</span>';
    const pr = p.profile || {}, span = pr.sessions > 1 && pr.from ? `Equilibrio dal ${dIt(pr.from)} · ${pr.sessions} sedute NY` : 'Nessun equilibrio · ultima seduta';
    return `<article class="pcard" data-pair="${esc(p.pair)}">
      <header><div><a href="#${esc(p.pair)}"><b>${esc(p.base)}/${esc(p.quote)}</b></a> ${dir} <span class="chip">${esc(GROUP[p.group] || p.group)}</span>${p.stars ? ` <span class="mut">${'★'.repeat(p.stars)}</span>` : ''}</div>
        <div class="plive"><b class="px" id="px-${esc(p.pair)}">${fmt(p.read?.price, p.quote)}</b> <span class="mut small" id="pt-${esc(p.pair)}">${p.read?.bar_end ? 'run ' + rome(p.read.bar_end) : ''}</span></div></header>
      <div class="pchart" id="pc-${esc(p.pair)}"></div>
      <div class="plev small"><span>VAL <b>${fmt(pr.val, p.quote)}</b></span><span>POC <b>${fmt(pr.poc, p.quote)}</b></span><span>VAH <b>${fmt(pr.vah, p.quote)}</b></span>
        <span class="mut" id="pd-${esc(p.pair)}">${esc(p.read?.state || '')}</span></div>
      <p class="small mut">${esc(p.reason || p.method || '')} · ${esc(span)}</p>
    </article>`;
  }).join('');
  return `<section class="band"><div class="head"><div><h1>Profili</h1>
    <p>Volume profile dell'ultima area di equilibrio (sedute di New York, area di valore al 70%) per le coppie operative, in osservazione o in dislocazione a 5 sedute. Candele H1 e profilo dal run del ${rome(P?.generated_at)}; il prezzo si aggiorna dal browser con circa un minuto di ritardo.</p></div></div>
    <details class="ctx" id="tdkey"${key ? '' : ' open'}><summary>Prezzo live · ${key ? 'chiave inserita' : 'inserisci la chiave Twelve Data'}</summary>
      <div class="tdbox"><p class="small">Chiave gratuita da twelvedata.com (piano Basic). Resta salvata solo in questo browser e non viene pubblicata. Ogni aggiornamento consuma un credito per coppia: limite 8 al minuto e 800 al giorno. Il prezzo è medio e può differire di qualche pip da quello del broker.</p>
        <div class="tdrow"><input id="td-in" type="password" autocomplete="off" placeholder="${key ? 'Chiave salvata' : 'Chiave API'}" aria-label="Chiave API Twelve Data"><button class="btn" id="td-save" type="button">Salva</button>${key ? '<button class="btn" id="td-del" type="button">Rimuovi</button>' : ''}</div></div></details>
    <p class="small" id="td-status" role="status">${key ? `Prezzo live: in avvio · crediti usati oggi ${u.n}/800` : 'Prezzo live spento: senza chiave vedi il prezzo dell\'ultimo run.'}</p>
    ${pairs.length ? `<div class="pgrid">${cards}</div>` : '<div class="empty"><p>Nessuna coppia qualificata nell\'ultimo run.</p></div>'}
  </section>`;
}

function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'; }
const romeTime = t => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t * 1000));
const romeTick = (t, type) => new Intl.DateTimeFormat('it-IT', type < 3 ? { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit' } : { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(new Date(t * 1000));

function makeChart(LW, el, p) {
  const C = p.chart, pr = p.profile || {}, q = p.quote;
  const chart = LW.createChart(el, { autoSize: true, height: 360,
    layout: { background: { type: 'solid', color: 'transparent' }, textColor: css('--mut'), fontFamily: 'Inter, system-ui, sans-serif' },
    grid: { vertLines: { color: css('--line') + '55' }, horzLines: { color: css('--line') + '55' } },
    rightPriceScale: { borderColor: css('--line') }, timeScale: { borderColor: css('--line'), timeVisible: true, tickMarkFormatter: romeTick, rightOffset: 4 },
    localization: { timeFormatter: romeTime, priceFormatter: v => v.toFixed(digits(q)) }, crosshair: { mode: 0 } });
  const series = chart.addCandlestickSeries({ upColor: css('--up'), downColor: css('--dn'), borderVisible: false, wickUpColor: css('--up'), wickDownColor: css('--dn'),
    priceFormat: { type: 'price', precision: digits(q), minMove: 1 / 10 ** digits(q) },
    autoscaleInfoProvider: orig => { const r = orig(); if (!r || !pr.val) return r; return { priceRange: { minValue: Math.min(r.priceRange.minValue, pr.val), maxValue: Math.max(r.priceRange.maxValue, pr.vah) } }; } });
  const bars = (C?.bars || []).map(([time, open, high, low, close]) => ({ time, open, high, low, close }));
  series.setData(bars);
  chart.timeScale().fitContent();
  for (const [k, col, w] of [['val', css('--blue'), 1], ['poc', css('--or'), 2], ['vah', css('--blue'), 1]])
    if (pr[k]) series.createPriceLine({ price: pr[k], color: col, lineWidth: w, lineStyle: k === 'poc' ? 0 : 2, axisLabelVisible: true, title: k.toUpperCase() });
  if (C?.balance_start) { const t = bars.find(b => b.time >= C.balance_start)?.time; if (t) series.setMarkers([{ time: t, position: 'aboveBar', color: css('--or'), shape: 'arrowDown', text: 'equilibrio' }]); }
  // istogramma del volume disegnato sopra il grafico, dall'inizio dell'equilibrio verso destra
  const cv = document.createElement('canvas'); cv.className = 'phist'; el.appendChild(cv);
  const draw = () => {
    const H = C?.hist; if (!H) return;
    const r = el.getBoundingClientRect(), dpr = devicePixelRatio || 1, W = r.width, Hh = r.height;
    cv.width = W * dpr; cv.height = Hh * dpr; cv.style.width = W + 'px'; cv.style.height = Hh + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Hh);
    const scaleW = chart.priceScale('right').width(), plotW = W - scaleW;
    let x0 = C.balance_start ? chart.timeScale().timeToCoordinate(bars.find(b => b.time >= C.balance_start)?.time) : null;
    if (x0 == null || x0 < 0) x0 = 0;
    const maxLen = Math.max(40, Math.min(plotW - x0, plotW * 0.35));
    H.w.forEach((w, i) => {
      const lo = H.lo + i * H.size, hi = lo + H.size, y1 = series.priceToCoordinate(hi), y2 = series.priceToCoordinate(lo);
      if (y1 == null || y2 == null) return;
      const inVa = hi > pr.val && lo < pr.vah;
      g.fillStyle = inVa ? 'rgba(255,144,79,0.38)' : 'rgba(174,186,204,0.22)';
      g.fillRect(x0, Math.min(y1, y2) + 0.5, maxLen * w / 1000, Math.max(1, Math.abs(y2 - y1) - 1));
    });
  };
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(draw));
  new ResizeObserver(() => requestAnimationFrame(draw)).observe(el);
  setTimeout(draw, 60);
  return { chart, series, bars, draw, p };
}

function onPrice(G, price, at) {
  const p = G.p, t = Math.floor(at / 3600000) * 3600, last = G.bars.at(-1);
  if (!last || t > last.time) G.bars.push({ time: t, open: price, high: price, low: price, close: price });
  else Object.assign(last, { high: Math.max(last.high, price), low: Math.min(last.low, price), close: price });
  G.series.update(G.bars.at(-1)); requestAnimationFrame(G.draw);
  const pr = p.profile || {}, q = p.quote, px = document.getElementById('px-' + p.pair), pt = document.getElementById('pt-' + p.pair), pd = document.getElementById('pd-' + p.pair);
  if (px) px.textContent = fmt(price, q);
  if (pt) pt.textContent = 'live ' + new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(new Date(at));
  if (pd && pr.val) {
    const ref = price >= pr.vah ? ['sopra la VAH', price - pr.vah] : price <= pr.val ? ['sotto la VAL', price - pr.val] : ['nel valore · dal POC', price - pr.poc];
    pd.textContent = `${ref[0]} ${(ref[1] * pip(q) > 0 ? '+' : '')}${(ref[1] * pip(q)).toFixed(1)} pip · trigger AMT letto solo dal run`;
  }
}

async function poll() {
  if (!live || location.hash !== '#profili') return stop();
  const key = ls.get(KEY), status = document.getElementById('td-status');
  if (!key || document.hidden) return schedule();
  const syms = live.graphs.map(G => `${G.p.base}/${G.p.quote}`), u = usage();
  if (u.n + syms.length > DAY_CAP) { if (status) status.textContent = `Crediti del giorno esauriti (${u.n}/800): il prezzo live riprende domani.`; return; }
  try {
    const r = await fetch(`https://api.twelvedata.com/price?symbol=${encodeURIComponent(syms.join(','))}&apikey=${encodeURIComponent(key)}`);
    const j = await r.json(); u.n += syms.length; ls.set(USE, JSON.stringify(u));
    if (j.status === 'error') throw new Error(j.message || 'errore del fornitore');
    const now = Date.now();
    live.graphs.forEach((G, i) => { const x = syms.length === 1 ? j : j[syms[i]]; const v = +x?.price; if (v > 0) onPrice(G, v, now); });
    if (status) status.textContent = `Prezzo live attivo · aggiornamento ogni ${intervalSec(syms.length)} s · crediti usati oggi ${u.n}/800`;
  } catch (e) {
    if (status) status.textContent = 'Prezzo live non disponibile: ' + (e.message === 'Failed to fetch' ? 'il fornitore non risponde dal browser' : e.message);
  }
  schedule();
}
function schedule() { if (!live) return; clearTimeout(live.timer); live.timer = setTimeout(poll, intervalSec(live.graphs.length) * 1000); }
function stop() { if (live) clearTimeout(live.timer); live = null; }

export async function bindProfiles(P) {
  stop();
  const save = document.getElementById('td-save'), del = document.getElementById('td-del'), input = document.getElementById('td-in');
  if (save) save.onclick = () => { const v = input.value.trim(); if (v) { ls.set(KEY, v); input.value = ''; dispatchEvent(new HashChangeEvent('hashchange')); } };
  if (del) del.onclick = () => { ls.del(KEY); dispatchEvent(new HashChangeEvent('hashchange')); };
  const pairs = (P?.pairs || []).filter(p => p.chart?.bars?.length);
  if (!pairs.length) return;
  let LW;
  try { LW = await import(LWC); } catch { for (const p of pairs) { const el = document.getElementById('pc-' + p.pair); if (el) el.innerHTML = '<p class="mut small">Libreria del grafico non raggiungibile.</p>'; } return; }
  if (location.hash !== '#profili') return;
  live = { graphs: [], timer: null };
  for (const p of pairs) { const el = document.getElementById('pc-' + p.pair); if (el) live.graphs.push(makeChart(LW, el, p)); }
  if (ls.get(KEY)) poll();
}
document.addEventListener('visibilitychange', () => { if (live && !document.hidden && ls.get(KEY)) { clearTimeout(live.timer); poll(); } });
