// I segnali sono confrontabili tramite ranghi, non probabilità.
import { valueAt } from '../../src/store.js';
import { corr, mean } from '../../src/util.js';

export const styles = ['carry','momentum','value'];
const dayMs = 86400000;
const families = [['ois','proxy2y','shock','disloc'],['flussi','media'],['cot']];

// L'archivio BIS ha una data di disponibilità stimata. Per lo storico iniziale
// aggiungiamo prudenza. Per i punti nuovi conta anche il primo avvistamento.
export function realSeries(series) {
  const obs=series?.obs || [];
  const first=obs.reduce((m,o)=>o.fetched && (!m || o.fetched<m) ? o.fetched : m,null);
  return obs.map(o=>({
    ...o, known:Math.max(Date.parse(o.d)+45*dayMs, Date.parse(o.avail),
      o.fetched && o.fetched!==first ? Date.parse(o.fetched) : 0)
  })).filter(o=>Number.isFinite(o.known)).sort((a,b)=>a.d.localeCompare(b.d));
}

export function valueScore(obs,instant) {
  const at=Date.parse(instant), used=[];
  for (let k=obs.length-1;k>=0 && used.length<120;k--) {
    const o=obs[k];
    if (o.known>at) continue;
    const value=valueAt(o,instant);
    if (!Number.isFinite(value) || value<=0) continue;
    if (!used.length && at-Date.parse(o.d)>120*dayMs) return null;
    used.push(value);
  }
  return used.length>=60 ? Math.log(mean(used)/used[0]) : null;
}

export function ranks(values) {
  const rows=Object.entries(values).filter(([,v])=>Number.isFinite(v)).sort((a,b)=>a[1]-b[1]);
  const out=Object.fromEntries(Object.keys(values).map(c=>[c,null]));
  if (rows.length<4) return out;
  for (let j=0;j<rows.length;) {
    let end=j+1;
    while (end<rows.length && rows[end][1]===rows[j][1]) end++;
    const pct=(j+end-1)/(2*(rows.length-1));
    for (;j<end;j++) out[rows[j][0]]=pct;
  }
  return out;
}

export function currencyPanel({cfg,S,replay}) {
  const currencies=cfg.currencies;
  const byCurrency=fn=>Object.fromEntries(currencies.map(c=>[c,fn(c)]));
  const bis=byCurrency(c=>realSeries(S.series['reer.'+c]));
  // fx.CCY è il numero di unità della valuta per un euro. Invertire per misurare la forza della valuta.
  const fx=byCurrency(c=>S.series['fx.'+c]?.obs);
  return i=>{
    const carry=byCurrency(c=>replay.A.proxy2y[c].v[i]);
    const momentum=byCurrency(c=>i<252 ? null : c==='EUR' ? 0 : Math.log(fx[c][i-252].v/fx[c][i].v));
    const value=byCurrency(c=>valueScore(bis[c],replay.instants[i]));
    return { carry:ranks(carry), momentum:ranks(momentum), value:ranks(value) };
  };
}

export function spread(panel,b,q) {
  return Object.fromEntries(styles.map(s=>{
    const x=panel[s][b], y=panel[s][q];
    return [s,Number.isFinite(x) && Number.isFinite(y) ? x-y : null];
  }));
}

export function familyVote(votes) {
  const active=families.map(keys=>keys.map(k=>votes[k]).filter(x=>Math.abs(x)===1))
    .filter(group=>group.length).map(x=>mean(x));
  return active.length ? mean(active) : null;
}

export function blend(signals,history) {
  const keys=styles.filter(k=>Number.isFinite(signals[k]));
  if (keys.length<2) return {score:null,equal:null,weights:{},correlations:{}};
  const divisor=Object.fromEntries(keys.map(k=>[k,1])), correlations={};
  for (let i=0;i<keys.length;i++) for (let j=i+1;j<keys.length;j++) {
    const a=keys[i], b=keys[j], x=[], y=[];
    for (const row of history.slice(-252)) {
      if (Number.isFinite(row[a]) && Number.isFinite(row[b])) {
        x.push(row[a]); y.push(row[b]);
      }
    }
    const rho=x.length>=60 ? corr(x,y) : null;
    correlations[a+'_'+b]={n:x.length,rho};
    const penalty=Math.max(0,rho ?? 0);
    divisor[a]+=penalty;
    divisor[b]+=penalty;
  }
  const total=keys.reduce((s,k)=>s+1/divisor[k],0);
  const weights=Object.fromEntries(keys.map(k=>[k,1/(total*divisor[k])]));
  return { score:keys.reduce((s,k)=>s+weights[k]*signals[k],0),
    equal:mean(keys.map(k=>signals[k])), weights, correlations };
}

export function confirmed(dir,grid,external) {
  if (!dir || !Number.isFinite(grid) || !Number.isFinite(external)) return false;
  return dir*(grid+external)/2 > 0.5+1e-12;
}

// Una coppia sottrae la valuta quotata e aggiunge quella base se long, viceversa se short.
export const legs=(pair,dir)=>dir>0 ? [pair.slice(0,3),pair.slice(3)] : [pair.slice(3),pair.slice(0,3)];

export function deduplicate(cards) {
  const chosen=new Set(), bought=new Set(), sold=new Set();
  for (const c of cards.filter(c=>c.best).sort((a,b)=>b.best.score-a.best.score || a.pair.localeCompare(b.pair))) {
    const [buy,sell]=legs(c.pair,c.best.dir);
    if (bought.has(buy) || sold.has(sell)) continue;
    chosen.add(c.pair); bought.add(buy); sold.add(sell);
  }
  return chosen;
}

export function scoreHistory(days,inputs) {
  const panelAt=currencyPanel(inputs), memory=new Map();
  const timeline=[];
  for (let i=Math.max(0,days[0].i-252);i<days[0].i;i++) {
    const panel=panelAt(i);
    for (const {b,q} of inputs.replay.prices) {
      if (!memory.has(b+q)) memory.set(b+q,[]);
      memory.get(b+q).push(spread(panel,b,q));
    }
  }
  for (const [k,d] of days.entries()) {
    if (d.i!==days[0].i+k || d.day!==inputs.replay.dates[d.i]) throw Error('Cronologia incongruente');
    const panel=panelAt(d.i), unique=deduplicate(d.cards);
    const cards=d.cards.map(c=>{
      const history=memory.get(c.pair)||[], signals=spread(panel,c.base,c.quote);
      // La stima finisce a t-1. Gli stili si osservano anche quando la griglia si astiene.
      const mix=c.best || k===days.length-1 ? blend(signals,history) : null;
      history.push(signals);
      if (history.length>252) history.shift();
      memory.set(c.pair,history);
      const grid=c.best ? familyVote(c.votes) : null;
      if (c.best && grid==null) throw Error('Manca una strategia ammessa per '+c.pair);
      const forecast=grid!=null && mix?.score!=null ? (grid+mix.score)/2 : null;
      const dir=c.best?.dir || 0;
      const directions={
        current:dir, combined:confirmed(dir,grid,mix?.score) ? dir : 0,
        equal:confirmed(dir,grid,mix?.equal) ? dir : 0,
        unique:unique.has(c.pair) ? dir : 0,
        rates:!dir ? 0 : c.rate==='rialzista' ? 1 : c.rate==='ribassista' ? -1 : 0,
        ...Object.fromEntries(styles.map(s=>[s,dir && signals[s]!=null ? Math.sign(signals[s]) : 0]))
      };
      return {...c,signals,grid,mix,forecast,directions};
    });
    timeline.push({...d,panel,cards});
  }
  return timeline;
}
