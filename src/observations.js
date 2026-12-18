// Portafogli virtuali a regole fisse, indipendenti dal registro ufficiale.
// Tutti i candidati della sera restano nel diario, anche se una posizione
// sovrapposta impedisce di includerli nel campione statistico.
import { direction } from './watch.js';
import { riskUnit, tradeCostPct } from './uor.js';
import { round } from './util.js';

export function snapshot(cards, day, at, cfg) {
  const rows=[];
  for (const c of cards) for (const h of cfg.horizons) {
    const s=c.strategy[h], w=c.watch[h], amt=c.auction;
    rows.push({pair:c.pair,h,group:w.group,reason:w.reason,regime:c.macro_regime.name,
      macro:direction(c.horizons[h].status), macro_method:c.method,
      amt:amt?.read?.dir || 0, amt_at:amt?.read?.at || null, profile:amt?.profile || null,
      candidates:s.candidates.map(k=>({method:k.strategy,dir:k.dir,score:k.score,
        selected:!!(s.operativo && k.strategy===s.best?.strategy), study:k.study,
        reasons:k.blocks.length?k.blocks:s.contextOnly?['solo contesto']:k.strategy!==s.best?.strategy?['altra strategia selezionata']:[]}))});
  }
  return {day,at,version:cfg.version,rows};
}

function settle(x,c,day) {
  const {dates,price}=c.chart;
  const start=dates.findIndex((d,i)=>d>x.day && d<=day && price[i]>0);
  if (start<0) return;
  x.entry_day??=dates[start];
  x.entry??=price[start];
  let n=0, mae=0, mfe=0;
  for (let i=start+1;i<dates.length && dates[i]<=day;i++) {
    if (!(price[i]>0)) continue;
    const gross=x.dir*Math.log(price[i]/x.entry)*100/x.stop_pct;
    mae=Math.min(mae,gross); mfe=Math.max(mfe,gross);
    n++;
    if (gross<=-1 || n===x.h) {
      const cost=tradeCostPct(c.base,c.quote,x.entry,x.dir,n,x.carry?.base,x.carry?.quote,{costs:x.costs})/x.stop_pct;
      Object.assign(x,{exit_day:dates[i],exit:price[i],why:gross<=-1?'stop':'scadenza',
        cost:round(cost,4),r:round(gross-cost,4),mae:round(mae,3),mfe:round(mfe,3)});
      delete x.costs;
      return;
    }
  }
}

export function observe(previous, edition, cards, cfg) {
  if (previous?.through && previous.through>=edition.day) return previous;
  const byPair=new Map(cards.map(c=>[c.pair,c]));
  const trades=(previous?.trades||[]).map(t=>({...t}));
  const openKeys=new Set();
  for (const t of trades) if (!t.exit_day) {
    const c=byPair.get(t.pair);
    if (c) settle(t,c,edition.day);
    if (!t.exit_day) openKeys.add(t.key);
  }
  for (const row of edition.rows) {
    const {h,pair,macro,amt,regime}=row;
    const c=byPair.get(pair);
    if (!c?.chart?.price?.length || c.chart.dates.at(-1)!==edition.day) continue;
    const stop_pct=cfg.ideas.stopRange*riskUnit(c.chart.price,c.chart.price.length-1,h,cfg.uor.riskLookback);
    if (!(stop_pct>0)) continue;
    const add=(track,dir,details={})=>{
      const key=[track,pair,h].join('|');
      if (!dir || openKeys.has(key)) return;
      trades.push({key,track,pair,h,dir,regime,day:edition.day,version:edition.version,stop_pct,
        carry:c.carry,costs:cfg.costs,...details});
      openKeys.add(key);
    };
    add('macro',macro);
    // I due sottoinsiemi sono classificati al segnale e restano parte del
    // medesimo campione AMT. Una seduta neutra non è contro-bias.
    add('amt',amt,{match:!macro?'neutral':amt===macro?'with':'against'});
    for (const k of row.candidates) add('strategy.'+k.method,k.dir,{selected:k.selected,category:row.group,reasons:k.reasons});
  }
  return {through:edition.day,trades};
}

export function metrics(trades) {
  const closed=trades.filter(x=>x.exit_day && Number.isFinite(x.r));
  const n=closed.length, open=trades.length-n;
  if (!n) return {n,open};
  const days=new Map();
  let profit=0,loss=0,mae=0,mfe=0,wins=0;
  for (const x of closed) {
    if (x.r>0) { wins++; profit+=x.r; } else loss-=x.r;
    mae+=x.mae; mfe+=x.mfe;
    days.set(x.exit_day,(days.get(x.exit_day)||0)+x.r);
  }
  let peak=0,equity=0,dd=0;
  for (const day of [...days.keys()].sort()) {
    equity+=days.get(day); peak=Math.max(peak,equity); dd=Math.max(dd,peak-equity);
  }
  return {n,open,hit:round(wins/n*100,1),avg:round(equity/n,3),sum:round(equity,2),
    dd:round(dd,2),pf:loss?round(profit/loss,2):null,mae:round(mae/n,2),mfe:round(mfe/n,2)};
}

export function experimentReport(ledger,cfg) {
  return Object.fromEntries(cfg.horizons.map(h=>{
    const xs=(ledger?.trades||[]).filter(t=>t.h===h && t.version===cfg.version);
    const am=xs.filter(x=>x.track==='amt'), grid=xs.filter(x=>x.track.startsWith('strategy.'));
    const samples={macro:xs.filter(x=>x.track==='macro'),amt:am,with:am.filter(x=>x.match==='with'),
      against:am.filter(x=>x.match==='against'),selected:grid.filter(x=>x.selected),other:grid.filter(x=>!x.selected)};
    const table=rows=>Object.fromEntries(Object.entries(rows).map(([k,arr])=>[k,metrics(arr)]));
    const breakdown=field=>Object.fromEntries([...new Set(xs.map(field))].sort().map(key=>[key,
      table(Object.fromEntries(Object.entries(samples).map(([k,arr])=>[k,arr.filter(x=>field(x)===key)])))]));
    return [h,{all:table(samples),years:breakdown(x=>x.day.slice(0,4)),regimes:breakdown(x=>x.regime)}];
  }));
}
