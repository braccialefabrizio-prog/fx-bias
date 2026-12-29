// Pagina «Telegram»: bozza del briefing della sera da copiare e grafico della forza delle valute da scaricare in PNG.
// Niente viene pubblicato da qui: Fabrizio controlla, modifica e incolla.
import { esc, rome } from './format.js';

const ORANGE = '#EF6C1A';
const COL = { USD: '#2563eb', EUR: '#16a34a', GBP: '#9333ea', JPY: '#dc2626', CHF: '#db2777', CAD: '#ea580c', AUD: '#0891b2', NZD: '#ca8a04' };

export function telegramPage(T) {
  if (!T) return '<section class="band"><div class="empty"><p>Bozze non ancora disponibili: compariranno dopo il prossimo run.</p></div></section>';
  return `<section class="band"><div class="head"><div><h1>Telegram</h1>
    <p>Bozze per il canale, costruite con i dati del run del ${rome(T.generated_at)}. Controllale e modificale prima di pubblicare: qui non parte nulla in automatico.</p></div></div>
    <div class="blk"><h2>${esc(T.title)}</h2>
      <textarea id="tg-text" class="tg-text" rows="16" aria-label="Testo del briefing">${esc(T.brief.text)}</textarea>
      <div class="tdrow"><button class="btn" id="tg-copy" type="button">Copia testo</button><span class="small mut" id="tg-info">${T.brief.chars} caratteri · le modifiche restano solo in questa pagina</span></div>
    </div>
    ${T.chart ? `<div class="blk"><h2>Grafico: forza delle valute</h2>
      <div class="seg" id="tg-mode"><button data-m="5" class="on">Forza a 5 sedute</button><button data-m="cum">Percorso cumulato</button><span class="sep"></span><button data-w="20" class="on">20 sedute</button><button data-w="60">60 sedute</button></div>
      <canvas id="tg-canvas" width="1080" height="1080" class="tg-canvas" aria-label="Anteprima del grafico per Telegram"></canvas>
      <div class="tdrow"><button class="btn" id="tg-png" type="button">Scarica PNG</button><span class="small mut">Formato quadrato 1080×1080, adatto a Telegram.</span></div>
    </div>` : ''}
    <p class="small mut">${esc(T.disclaimer)} Niente segnali operativi: coppie da comprare o vendere e livelli d'ingresso restano fuori dai contenuti pubblici.</p>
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

export function bindTelegram(T) {
  const ta = document.getElementById('tg-text'), info = document.getElementById('tg-info');
  const copy = document.getElementById('tg-copy');
  if (copy) copy.onclick = async () => {
    try { await navigator.clipboard.writeText(ta.value); info.textContent = 'Testo copiato: incollalo nel canale.'; }
    catch { ta.select(); info.textContent = 'Seleziona il testo e copialo con Ctrl+C.'; }
  };
  if (ta) ta.oninput = () => { info.textContent = `${ta.value.length} caratteri · le modifiche restano solo in questa pagina`; };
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
