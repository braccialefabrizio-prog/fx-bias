import { sampleIndex, posterior } from './bayes.js';
import { coverageTable, lastCommon } from './rate-calendar.js';
import { round } from './util.js';

export const direction = status => status==='rialzista' ? 1 : status==='ribassista' ? -1 : 0;

export function macroRegime(c, risk, macro) {
  const currencies=[c.base,c.quote], main=c.regime?.main, signals=[];
  const add=(name,why)=>signals.push({name,why});
  const unwind=currencies.find(k=>{
    const f=c.cot_tff?.[k];
    return f && f.lev_chg4w!=null && f.lev_pct_oi!=null && Math.abs(f.lev_pct_oi-f.lev_chg4w)-Math.abs(f.lev_pct_oi)>=5;
  });
  if (risk?.state==='risk-off') {
    if (unwind && c.uor?.vol?.state==='alta') add('Possibile riduzione della leva','Volatilità alta e forte variazione del posizionamento TFF su '+unwind);
    add('Risk-off','VIX al '+risk.vix_pct+'° percentile, S&P a 20 sedute '+(risk.spx20??'n.d.')+'%');
  }
  const news=currencies.flatMap(k=>macro?.[k]||[]).filter(m=>Math.abs(m.surprise_z??0)>=1).sort((a,b)=>Math.abs(b.surprise_z)-Math.abs(a.surprise_z));
  for (const m of news) {
    const why=m.ccy+' · '+m.indicator+' ('+m.surprise_z+'σ)';
    if (/cpi|pce|prices?|inflation|earnings|wage/i.test(m.indicator)) add('Inflazione',why);
    else if (/unemployment|claim|employment|payroll|pmi|ism|gdp|retail/i.test(m.indicator) && m.tone==='dovish') add('Rallentamento',why);
  }
  if (main) {
    const why=main.label+' · correlazione stabile '+main.r;
    if (['metals','gold','oil'].includes(main.key)) add('Materie prime',why);
    if (main.key==='rates' && Math.abs(c.horizons[5]?.z??0)>=0.5) add('Divergenza monetaria',why);
    if (main.key==='risk' && risk?.state==='risk-on') add('Risk-on',why);
  }
  return signals[0] || {name:'Misto',why:'Nessuna evidenza dominante nelle finestre osservate'};
}

export function blockers(k,c,h,cfg) {
  const out=[], min=cfg.uor.minSignalsOperativo;
  if (!c.method || c.horizons[h].status==='dati_insufficienti') out.push('tassi insufficienti');
  if (k.recent_edge==null) out.push('storico recente assente');
  else if (k.recent_edge<=0) out.push('edge recente non positivo');
  if (k.global_edge==null || k.global_edge<=0) out.push('regime senza vantaggio verificato');
  if ((k.n??0)<min) out.push((k.n??'meno di '+cfg.uor.gridMinSignals)+' casi su '+min+' richiesti');
  else if (k.score==null || k.score<cfg.uor.minScoreOperativo) out.push('score sotto soglia');
  return out;
}

export function classify(c,h,cfg) {
  const s=c.strategy[h], rate=direction(c.horizons[h].status), amt=c.auction?.read?.dir||0;
  const dis=s.candidates.find(k=>k.strategy==='disloc');
  const idea=s.best && s.eligible ? s.best : dis || s.candidates.find(k=>k.strategy===c.method) || s.candidates.find(k=>k.strategy==='shock');
  const dir=idea?.dir||0, conflict=dir && ((amt && amt!==dir) || (dis && rate && dis.dir!==rate));
  const result=(group,reason,d=dir)=>({group,dir:d,reason,method:idea?.label||null,
    study:idea?.study||null, context:s.contextOnly, trigger:amt, align:d&&amt?(d===amt?'concorde':'opposto'):null});
  if (!c.method || c.horizons[h].status==='dati_insufficienti')
    return result('avoid', c.horizons[h].reason || 'Dati tassi insufficienti',0);
  if (s.operativo) return result('active',idea.label+' · '+idea.n+' casi · score '+idea.score + (conflict?' · verificare il conflitto':''));
  if (!dir) return result('avoid','Nessuna tesi direzionale su tassi o dislocazione',0);
  if (conflict) return result('avoid','Indicazioni contrastanti fra prezzo, dislocazione e tassi',0);
  if (s.contextOnly && s.eligible) return result('watch','Solo contesto a '+h+' sedute');
  const why=blockers(idea,c,h,cfg).join(' · ');
  if (dis) return result('dislocation','Scarto '+c.uor.signals.disloc_detail?.z+' range · '+why);
  if (c.uor?.driver?.broken && !amt) return result('avoid','Legame con i tassi indebolito',0);
  if (rate && (amt===dir || Math.abs(c.horizons[h].z??0)>=1 || direction(c.horizons[h===5?20:5]?.status)===rate))
    return result('watch',why || 'Attesa di conferma sul grafico');
  return result('avoid',why || 'Conferme insufficienti',0);
}

export function enrichWatch(R,S,cfg,signals,auctions,at) {
  const idx=sampleIndex(signals,R.asOf);
  const {rows,map}=coverageTable(S,cfg,R.asOf,at);
  for (const c of R.cards) {
    const a=auctions?.[c.pair];
    c.auction=a?.day===R.asOf && Date.parse(a.at)<=Date.parse(at) && Date.parse(at)-Date.parse(a.at)<=3600e3 ? a :
      c.amt ? {day:R.asOf,profile:c.amt,manual:true,read:{dir:0,state:'Livelli manuali, verifica sul grafico'}} : null;
    c.macro_regime=macroRegime(c,R.uor?.risk,R.macro);
    c.matched_rates=lastCommon(map,c.base,c.quote,at);
    c.watch={};
    for (const h of cfg.horizons) {
      const s=c.strategy[h];
      for (const k of s.candidates) {
        const p=posterior(idx,{method:k.strategy,pair:c.pair,h,regime:s.regime},cfg);
        k.study=p?{p:round(p.p,4),sd:round(p.sd,4),base:round(p.base,4),n:p.n,pair_n:p.pair_n,regime_n:p.regime_n}:null;
        k.blocks=blockers(k,c,h,cfg);
      }
      c.watch[h]=classify(c,h,cfg);
    }
  }
  return rows;
}
