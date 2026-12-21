import { profileView, strategyHistory, watchState } from './desk.js?v=desk1';
import { esc, dIt, fmtPair, rome } from './format.js';

const labels={active:'Selezionate',watch:'In osservazione',dislocation:'Dislocazioni',avoid:'Escluse',missing:'Dati insufficienti'};
const singular={active:'Selezionata',watch:'In osservazione',dislocation:'Dislocazione',avoid:'Esclusa',missing:'Dati insufficienti'};
const groups=Object.keys(labels);
const names={macro:'Solo bias tassi',amt:'Solo AMT',with:'AMT concorde',against:'AMT contrario',selected:'Strategie selezionate',other:'Strategie escluse'};
const num=(v,d=2)=>Number.isFinite(v)?v.toLocaleString('it-IT',{minimumFractionDigits:d,maximumFractionDigits:d}):'–';
const side=d=>d?`<b class="${d>0?'up':'dn'}">${d>0?'Long':'Short'}</b>`:'<span class="mut">–</span>';
const pct=v=>v==null?'–':num(100*v,1)+'%';
const summary=(rows,h,filter='')=>groups.map(g=>`<button type="button" class="wl-count ${g}" data-group="${g}" aria-pressed="${filter===g}"><b>${rows.filter(r=>watchState(r,h)===g).length}</b><span>${labels[g]}</span></button>`).join('');
const horizon=h=>`<label class="hsel">Orizzonte <select id="wl-h"><option value="5" ${+h===5?'selected':''}>5 sedute</option><option value="20" ${+h===20?'selected':''}>20 sedute · contesto</option></select></label>`;
const tag=k=>`<span class="wl-tag ${k}">${singular[k]}</span>`;
const timing=a=>a?.read?`${side(a.read.dir)} ${esc(a.read.state)}`:'<span class="mut">Profilo assente</span>';
const note=h=>+h===20?'A 20 sedute osserviamo il contesto. Le nuove idee ufficiali sono a 5 sedute.':'Solo le coppie selezionate alla chiusura serale alimentano il registro. La conferma AMT è separata.';
export function watchPage(L,h,group,ccy) {
  const coverage=L.coverage||{};
  const selected=L.rows.filter(r=>r.watch?.[h] && (!ccy||r.base===ccy||r.quote===ccy));
  const rows=selected.filter(r=>!group||watchState(r,h)===group)
    .sort((a,b)=>groups.indexOf(watchState(a,h))-groups.indexOf(watchState(b,h))||a.pair.localeCompare(b.pair));
  const row=r=>{
    const w=r.watch[h], d=r.matched_rates, z=r.h[h].z;
    return `<tr class="rowlink" data-go="${r.pair}"><td><a href="#${r.pair}"><strong>${fmtPair(r.pair)}</strong></a><br>${tag(watchState(r,h))}</td>
    <td>${side(w.dir)}<div class="small mut">${z==null?'z non disponibile':'z '+num(z)}</div></td>
    <td>${esc(r.macro_regime?.name)}<div class="small mut">${d?'2Y al '+dIt(d.date)+' · '+num(d.bp,1)+' pb':'Nessuna data comune'}</div></td>
    <td>${timing(r.auction)}${w.align?`<div class="small mut">AMT ${esc(w.align)}</div>`:''}</td>
    <td class="wl-why">${w.method&&w.dir&&w.group!=='active'?`<strong>${esc(w.method)}</strong><br>`:''}${esc(w.reason)}</td></tr>`;
  };
  return `<section class="band"><div class="head"><div><h1>Watchlist e AMT</h1><p>${note(h)}</p></div>${horizon(h)}</div>
  <div class="wl-counts">${summary(selected,h,group)}</div>
  <div class="wl-meta"><label>Valuta <select id="wl-ccy"><option value="">Tutte</option>${Object.keys(coverage).map(k=>`<option ${ccy===k?'selected':''}>${esc(k)}</option>`).join('')}</select></label>
  <button type="button" data-group="" class="wl-clear">Tutti gli stati</button>
  <span class="mut small">${rows.length} ${rows.length===1?"coppia":"coppie"} · ${rows.filter(r=>r.auction?.profile).length}/${rows.length} profili AMT</span><a href="#ricerca">Confronta i risultati →</a></div>
  <details class="wl-method" id="coverage"><summary>Ultimi dati dei tassi a 2 anni · ${Object.values(coverage).filter(v=>!v.fresh).length} valute in ritardo</summary><div class="wl-feeds">${Object.entries(coverage).map(([k,v])=>`<span class="${v.fresh?'':'delayed'}"><b>${esc(k)}</b> ${dIt(v.date)}${v.fresh?'':' · in ritardo'}</span>`).join('')}</div>
  <p class="mut small">Ultima osservazione disponibile del biennale per valuta. Lo spread 2Y usa date comuni ed è indicativo. Lo z si riferisce al metodo tassi della scheda.</p></details>
  ${rows.length?`<div class="scroll"><table class="stack wl-table"><thead><tr><th>Coppia</th><th>Tesi</th><th>Contesto</th><th>AMT</th><th>Motivo</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`:'<p class="wl-empty">Nessuna coppia in questo gruppo con i filtri selezionati.</p>'}
  <p class="small mut">La watchlist richiede un segnale dei tassi con movimento di almeno una deviazione standard, un altro orizzonte concorde o una conferma AMT. Le dislocazioni isolate restano in osservazione. Dati insufficienti e conflitti sono evidenziati a parte.</p></section>`;
}

export function detail(c) {
  if (!c.watch) return '';
  const w=c.watch[5], a=c.auction, p=a?.profile, t=a?.read, mr=c.macro_regime, d=c.matched_rates;
  const levels=profileView(a,c.quote)+(p && t?`
    ${p.bars?`<p class="small mut">${p.bars} barre · ${pct(p.share)} del volume · sessione UTC</p>`:''}
    <p>${timing(a)}${t.trigger?' · '+esc(t.trigger)+' alle '+rome(t.at):''}${w.align?' · '+esc(w.align)+' con la tesi':''}</p>
    ${t.dir?`<p>Verifica il rientro sul grafico. Primo riferimento POC, poi ${t.dir>0?'VAH':'VAL'}. La conferma perde validità con accettazione ${t.dir>0?'sotto la VAL':'sopra la VAH'}.</p>`:w.dir?`<p>Osserva un rifiuto ${w.dir>0?'dei prezzi sotto la VAL':'dei prezzi sopra la VAH'} e due chiusure dentro il valore. Attendi un engulfing o una rottura delle quattro barre precedenti prima del POC.</p>`:''}`:
    '');
  const study=w.study;
  return `<div class="wl-detail"><div><h2>${tag(watchState(c))} ${side(w.dir)} <small>5 sedute</small></h2>
  <p>${esc(w.reason)}</p><p><strong>${esc(mr?.name)}</strong> · ${esc(mr?.why)}</p>
  ${d?`<p class="small">Spread biennale al ${dIt(d.date)} su data comune <b>${num(d.bp,1)} pb</b>${d.from?' · variazione dal '+dIt(d.from)+' di '+num(d.delta_bp,1)+' pb':''}. Solo contesto.</p>`:''}
  ${study?`<details><summary>Stima sperimentale · ${esc(w.method)}</summary><p class="small">Esito netto positivo a scadenza ${pct(study.p)} · deviazione standard ${pct(study.sd)}. Frequenza aggregata ${pct(study.base)}. ${study.pair_n} osservazioni sulla coppia, ${study.regime_n} nello stesso regime, ${study.n} sulla strategia. La stima non determina l’operatività.</p></details>`:''}
  <p class="small mut">20 sedute · ${esc(c.watch[20]?.reason)} · solo contesto</p></div>
  <div>${levels}</div></div>`;
}

export function researchPage(D,h,key,L) {
  const e=D.experiments[h], b=D.bayes[h], controls=[['all','Intero periodo'],...Object.keys(e.years).map(k=>['y'+k,k]),...Object.keys(e.regimes).map(k=>['r'+k,k])];
  const sample=(key[0]==='y'?e.years[key.slice(1)]:e.regimes[key.slice(1)])||e.all;
  const hasClosed=Object.values(sample).some(x=>x.n>0);
  const row=([k,x])=>`<tr><td><b>${names[k]}</b></td><td>${x.open}</td><td>${x.n}</td><td>${x.n?num(x.hit,1)+'%':'–'}</td>${hasClosed?`<td>${num(x.avg,3)}</td><td>${num(x.pf)}</td><td>${num(x.dd)}</td><td>${num(x.mae)}</td><td>${num(x.mfe)}</td>`:''}</tr>`;
  return `<section class="band"><div class="head"><div><h1>Risultati e ricerca</h1><p>Simulazioni registrate dalla prima chiusura serale della Fase 4. ${D.through?'Ultimo aggiornamento '+dIt(D.through)+'.':'In attesa della prima chiusura.'}</p></div>${horizon(h)}</div>
  ${L && +h===5?strategyHistory(L):''}
  <div class="split-title"><h2>Simulazioni registrate</h2><a href="#validazione">Validazione →</a></div>
  <div class="wl-meta"><label>Campione <select id="wl-sample">${controls.map(([k,t])=>`<option value="${esc(k)}" ${key===k?'selected':''}>${esc(t)}</option>`).join('')}</select></label><a href="#watchlist">Apri watchlist →</a></div>
  <div class="scroll"><table class="research-table"><thead><tr><th>Simulazione</th><th>Aperte¹</th><th>Chiuse</th><th>Positive</th>${hasClosed?'<th>Media R</th><th>Profit factor</th><th>Drawdown R</th><th>MAE R</th><th>MFE R</th>':''}</tr></thead><tbody>${Object.entries(sample).map(row).join('')}</tbody></table></div>
  ${hasClosed?'':'<p class="small mut">In attesa dei primi esiti per questo campione.</p>'}
  <p class="small mut">¹ Include le attese. R misura il rischio iniziale. Il drawdown usa la somma giornaliera dei risultati chiusi. MAE e MFE misurano le escursioni sfavorevoli e favorevoli ai fixing. Un trattino indica un dato assente o un rapporto indefinito.</p>
  <details class="wl-method"><summary>Come leggere i quattro confronti e le strategie scartate</summary>
  <p>Il bias segue il differenziale dei tassi. Solo AMT usa i rientri tecnici anche con bias neutrale o assente. I gruppi concorde e contrario sono sottoinsiemi di Solo AMT. La direzione viene congelata la sera. Si esclude la sovrapposizione per coppia, orizzonte e metodo.</p>
  <p>Le ultime due righe confrontano i candidati scelti e quelli esclusi con le stesse uscite, senza inversioni. A 20 sedute i candidati sono tutti di ricerca. Ingresso al fixing successivo, stop a 1,5 range, uscita a scadenza o stop ai fixing. Spread e swap sono stimati. Non sono esecuzioni del broker.</p>
  <p>Il profilo della precedente giornata feriale UTC distribuisce il volume bid delle barre Dukascopy M15 sul loro intervallo. La Value Area include almeno il 70% di questo volume. I livelli manuali recenti hanno precedenza. Il trigger resta da confermare sul grafico.</p></details>
  <div class="blk"><h2>Il modello gerarchico migliora la stima?</h2>
  <p>Test storico separato dai registri, su tutti i segnali a ${h} sedute. Ad ogni inizio anno si usano solo gli esiti chiusi negli anni precedenti. Il punteggio di Brier misura l’errore della probabilità di risultato netto positivo a scadenza. Più basso è meglio.</p>
  ${b.n?`<div class="sum"><div><b>${b.n.toLocaleString('it-IT')}</b><span>Segnali valutati</span></div><div><b>${num(b.model,4)}</b><span>Gerarchico</span></div><div><b>${num(b.base,4)}</b><span>Frequenza strategia</span></div><div><b>${b.groups}</b><span>Gruppi di esposizione</span></div></div>
  <p>Intervallo al 95% della differenza di errore, da ${num(b.diff_ci[0],5)} a ${num(b.diff_ci[1],5)}. Il modello resta sperimentale e non modifica i segnali.</p>
  <details><summary>Risultati annuali</summary><div class="scroll"><table><thead><tr><th>Anno</th><th>Casi</th><th>Gerarchico</th><th>Riferimento</th></tr></thead><tbody>${b.years.map(y=>`<tr><td>${y.year}</td><td>${y.n}</td><td>${num(y.model,4)}</td><td>${num(y.base,4)}</td></tr>`).join('')}</tbody></table></div></details>`:'Campione insufficiente.'}</div></section>`;
}
