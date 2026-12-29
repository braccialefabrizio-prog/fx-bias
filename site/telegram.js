// Pagina «Telegram»: bozza del briefing della sera da copiare e grafico della forza delle valute da scaricare in PNG.
// Niente viene pubblicato da qui: Fabrizio controlla, modifica e incolla.
import { esc, rome } from './format.js';

const ORANGE = '#EF6C1A';
const COL = { USD: '#2563eb', EUR: '#16a34a', GBP: '#9333ea', JPY: '#dc2626', CHF: '#db2777', CAD: '#ea580c', AUD: '#0891b2', NZD: '#ca8a04' };

export function telegramPage(T) {
  if (!T) return '<section class="band"><div class="empty"><p>Bozze non ancora disponibili: compariranno dopo il prossimo run.</p></div></section>';
  const posts = T.posts || [{ id: 'sera', title: T.title, when: 'ogni sera', text: T.brief.text }];
  const why = T.why?.pairs && Object.keys(T.why.pairs).length ? T.why : null;
  return `<section class="band"><div class="head"><div><h1>Telegram</h1>
    <p>Bozze per il canale, costruite con i dati del run del ${rome(T.generated_at)}. Controllale e modificale prima di pubblicare: qui non parte nulla in automatico. Compaiono solo i contenuti per cui oggi ci sono dati.</p></div></div>
    <nav class="tg-index small">${posts.map(p => `<a href="#telegram" data-go="tg-${esc(p.id)}">${esc(p.title)}</a>`).join(' · ')}</nav>
    ${posts.map(p => `<div class="blk" id="tg-${esc(p.id)}"><h2>${esc(p.title)} <span class="mut small">· ${esc(p.when)}</span></h2>
      <textarea class="tg-text" rows="${Math.min(30, Math.max(5, p.text.split('\n').length + Math.ceil(p.text.length / 120)))}" aria-label="Testo: ${esc(p.title)}">${esc(p.text)}</textarea>
      <div class="tdrow"><button class="btn tg-copy" type="button">Copia testo</button><span class="small mut tg-info">${p.text.length} caratteri</span></div>
      ${p.chart === 'strength' && T.chart ? `<p class="small mut">Immagine consigliata: il grafico della forza delle valute, più sotto.</p>` : ''}</div>`).join('')}
    ${T.chart ? `<div class="blk"><h2>Grafico: forza delle valute</h2>
      <div class="seg" id="tg-mode"><button data-m="5" class="on">Forza a 5 sedute</button><button data-m="cum">Percorso cumulato</button><span class="sep"></span><button data-w="20" class="on">20 sedute</button><button data-w="60">60 sedute</button></div>
      <canvas id="tg-canvas" width="1080" height="1080" class="tg-canvas" aria-label="Anteprima del grafico della forza delle valute"></canvas>
      <div class="tdrow"><button class="btn" id="tg-png" type="button">Scarica PNG</button><span class="small mut">Formato quadrato 1080×1080, adatto a Telegram.</span></div>
    </div>` : ''}
    ${why ? `<div class="blk"><h2>Grafico: perché si muove</h2>
      <p class="small">Il cambio a confronto con la differenza tra i tassi a 2 anni dei due paesi, ultime 60 sedute. Proposta automatica: la coppia in cui i due si muovono più insieme.</p>
      <div class="seg" id="tg-why">${Object.entries(why.pairs).map(([k, v]) => `<button data-p="${k}" class="${k === why.best ? 'on' : ''}">${k.slice(0, 3)}/${k.slice(3)} <span class="mut">${v.corr.toFixed(2).replace('.', ',')}</span></button>`).join('')}</div>
      <canvas id="tg-why-canvas" width="1080" height="1080" class="tg-canvas" aria-label="Anteprima del grafico cambio contro tassi"></canvas>
      <div class="tdrow"><button class="btn" id="tg-why-png" type="button">Scarica PNG</button><span class="small mut">Il numero accanto alla coppia è la correlazione: vicino a 1 vuol dire che cambio e tassi si muovono insieme.</span></div>
    </div>` : ''}
    <p class="small mut">${esc(T.disclaimer)} Niente segnali operativi: coppie da comprare o vendere e livelli d'ingresso restano fuori dai contenuti pubblici. Le view delle banche si pubblicano solo come conteggi, senza nomi né citazioni.</p>
  </section>`;
}

function draw(cv, T, mode, win) {
  const P = T.chart.path, g = cv.getContext('2d'), W = 1080, H = 1080;
  const n = Math.min(win, P.dates.length), off = P.dates.length - n, dates = P.dates.slice(off);
  const data = Object.keys(COL).map(c => {
    let v = (mode === 'cum' ? P.cum[c] : P.roll[mode]?.[c]) || [];
    v = v.slice(off); if (mode === 'cum' && v.length) { const b = v[0] ?? 0; v = v.map(x => x == null ? null : x - b); }
    return [c, v];
  });
  const all = data.flatMap(([, v]) => v).filter(x => x != null), lo = Math.min(0, ...all), hi = Math.max(0, ...all), pad = (hi - lo) * 0.08 || 0.5;
  // sfondo e intestazione con il marchio
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = ORANGE; g.fillRect(0, 0, W, 150);
  g.fillStyle = '#ffffff'; g.font = '700 54px Inter, Arial, sans-serif'; g.fillText('Forza delle valute', 60, 92);
  g.font = '400 30px Inter, Arial, sans-serif';
  g.fillText(mode === 'cum' ? `Percorso cumulato · ultime ${n} sedute` : `Forza a ${mode} sedute · ultime ${n} sedute`, 60, 132);
  g.textAlign = 'right'; g.font = '700 34px Inter, Arial, sans-serif'; g.fillText('Easy Finance', W - 60, 92); g.textAlign = 'left';
  // area del grafico
  const l = 90, r = 190, t = 200, b = 930, x = i => l + (W - l - r) * (n > 1 ? i / (n - 1) : 0), y = v => t + (b - t) * (1 - (v - (lo - pad)) / ((hi + pad) - (lo - pad)));
  g.strokeStyle = '#e5e7eb'; g.lineWidth = 2; g.font = '400 24px Inter, Arial, sans-serif'; g.fillStyle = '#6b7280';
  for (const v of [lo, (lo + hi) / 2, hi]) { g.beginPath(); g.moveTo(l, y(v)); g.lineTo(W - r, y(v)); g.stroke(); g.textAlign = 'right'; g.fillText(v.toFixed(1), l - 12, y(v) + 8); }
  g.strokeStyle = '#9ca3af'; g.beginPath(); g.moveTo(l, y(0)); g.lineTo(W - r, y(0)); g.stroke();
  g.textAlign = 'center'; const step = Math.max(1, Math.round(n / 5));
  dates.forEach((d, i) => { if (i % step === 0 || i === n - 1) g.fillText(`${d.slice(8, 10)}/${d.slice(5, 7)}`, x(i), b + 40); });
  const ends = [];
  for (const [c, v] of data) {
    g.strokeStyle = COL[c]; g.lineWidth = 6; g.lineJoin = 'round'; g.beginPath(); let started = false;
    v.forEach((val, i) => { if (val == null) return; if (!started) { g.moveTo(x(i), y(val)); started = true; } else g.lineTo(x(i), y(val)); });
    g.stroke();
    const last = [...v].reverse().find(z => z != null); if (last != null) ends.push({ c, y: y(last), v: last });
  }
  ends.sort((p, q) => p.y - q.y); for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 34) ends[k].y = ends[k - 1].y + 34;
  g.textAlign = 'left'; g.font = '700 28px Inter, Arial, sans-serif';
  for (const e of ends) { g.fillStyle = COL[e.c]; g.fillText(`${e.c} ${e.v > 0 ? '+' : ''}${e.v.toFixed(1)}`, W - r + 16, e.y + 10); }
  // piede: fonte e avvertenza
  g.fillStyle = '#6b7280'; g.font = '400 22px Inter, Arial, sans-serif'; g.textAlign = 'left';
  g.fillText(`Dati al ${T.as_of.slice(8, 10)}/${T.as_of.slice(5, 7)}/${T.as_of.slice(0, 4)} · media del Roney Ratio contro le altre 7 valute`, 60, 1020);
  g.fillText('Analisi a scopo informativo, non è una raccomandazione d\'investimento.', 60, 1052);
}

function drawWhy(cv, T, pair) {
  const P = T.why.pairs[pair], g = cv.getContext('2d'), W = 1080, H = 1080, n = P.dates.length;
  const B = pair.slice(0, 3), Q = pair.slice(3);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = ORANGE; g.fillRect(0, 0, W, 150);
  g.fillStyle = '#ffffff'; g.font = '700 54px Inter, Arial, sans-serif'; g.textAlign = 'left'; g.fillText(`Perché si muove ${B}/${Q}`, 60, 92);
  g.font = '400 30px Inter, Arial, sans-serif'; g.fillText(`Cambio e differenza dei tassi a 2 anni · ultime ${n} sedute`, 60, 132);
  g.textAlign = 'right'; g.font = '700 34px Inter, Arial, sans-serif'; g.fillText('Easy Finance', W - 60, 92);
  const l = 120, r = 120, t = 230, b = 900, x = i => l + (W - l - r) * (n > 1 ? i / (n - 1) : 0);
  const scale = (arr) => { const lo = Math.min(...arr), hi = Math.max(...arr), pad = (hi - lo) * 0.08 || 0.001; return v => t + (b - t) * (1 - (v - (lo - pad)) / ((hi + pad) - (lo - pad))); };
  const yp = scale(P.px), yd = scale(P.diff), dg = Q === 'JPY' ? 2 : 4;
  g.strokeStyle = '#e5e7eb'; g.lineWidth = 2; for (let k = 0; k <= 4; k++) { const yy = t + (b - t) * k / 4; g.beginPath(); g.moveTo(l, yy); g.lineTo(W - r, yy); g.stroke(); }
  const line = (arr, y, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); arr.forEach((v, i) => i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v))); g.stroke(); };
  line(P.diff, yd, '#9ca3af', 6); line(P.px, yp, ORANGE, 7);
  g.font = '400 24px Inter, Arial, sans-serif';
  for (const v of [Math.min(...P.px), Math.max(...P.px)]) { g.fillStyle = ORANGE; g.textAlign = 'right'; g.fillText(v.toFixed(dg).replace('.', ','), l - 12, yp(v) + 8); }
  for (const v of [Math.min(...P.diff), Math.max(...P.diff)]) { g.fillStyle = '#6b7280'; g.textAlign = 'left'; g.fillText((v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',') + '%', W - r + 12, yd(v) + 8); }
  g.fillStyle = '#6b7280'; g.textAlign = 'center'; const step = Math.max(1, Math.round(n / 5));
  P.dates.forEach((d, i) => { if (i % step === 0 || i === n - 1) g.fillText(`${d.slice(8, 10)}/${d.slice(5, 7)}`, x(i), b + 40); });
  g.textAlign = 'left'; g.font = '700 28px Inter, Arial, sans-serif';
  g.fillStyle = ORANGE; g.fillText(`■ ${B}/${Q} (sinistra)`, 60, 200);
  g.fillStyle = '#6b7280'; g.fillText(`■ tasso 2 anni ${B} − ${Q} (destra)`, 470, 200);
  g.font = '400 22px Inter, Arial, sans-serif';
  g.fillText(`Dati al ${T.as_of.slice(8, 10)}/${T.as_of.slice(5, 7)}/${T.as_of.slice(0, 4)} · linea grigia in salita: i tassi di ${B} rendono di più rispetto a ${Q}`, 60, 1020);
  g.fillText('Analisi a scopo informativo, non è una raccomandazione d\'investimento.', 60, 1052);
}

export function bindTelegram(T) {
  document.querySelectorAll('.blk').forEach(box => {
    const ta = box.querySelector('.tg-text'), info = box.querySelector('.tg-info'), btn = box.querySelector('.tg-copy');
    if (!ta || !btn) return;
    btn.onclick = async () => { try { await navigator.clipboard.writeText(ta.value); info.textContent = 'Testo copiato: incollalo nel canale.'; } catch { ta.select(); info.textContent = 'Seleziona il testo e copialo con Ctrl+C.'; } };
    ta.oninput = () => { info.textContent = `${ta.value.length} caratteri · le modifiche restano solo in questa pagina`; };
  });
  document.querySelectorAll('[data-go]').forEach(a => a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.go)?.scrollIntoView({ behavior: 'smooth' }); });
  const wc = document.getElementById('tg-why-canvas');
  if (wc && T?.why?.pairs) {
    let pair = T.why.best || Object.keys(T.why.pairs)[0];
    document.querySelectorAll('#tg-why [data-p]').forEach(b => b.onclick = () => { pair = b.dataset.p; document.querySelectorAll('#tg-why [data-p]').forEach(z => z.classList.toggle('on', z === b)); drawWhy(wc, T, pair); });
    document.getElementById('tg-why-png').onclick = () => { const a = document.createElement('a'); a.download = `perche-si-muove-${pair}-${T.as_of}.png`; a.href = wc.toDataURL('image/png'); a.click(); };
    drawWhy(wc, T, pair);
  }
  const cv = document.getElementById('tg-canvas'); if (!cv || !T?.chart) return;
  let mode = '5', win = 20;
  const redraw = () => draw(cv, T, mode, win);
  document.querySelectorAll('#tg-mode [data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; document.querySelectorAll('#tg-mode [data-m]').forEach(z => z.classList.toggle('on', z === b)); redraw(); });
  document.querySelectorAll('#tg-mode [data-w]').forEach(b => b.onclick = () => { win = +b.dataset.w; document.querySelectorAll('#tg-mode [data-w]').forEach(z => z.classList.toggle('on', z === b)); redraw(); });
  document.getElementById('tg-png').onclick = () => {
    const a = document.createElement('a'); a.download = `forza-valute-${T.as_of}.png`; a.href = cv.toDataURL('image/png'); a.click();
  };
  redraw();
}
