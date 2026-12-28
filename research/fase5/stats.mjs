// Confronto condizionato allo stesso calendario, con tutte le coppie della sera insieme.
const sum = xs => xs.reduce((a,b)=>a+b,0);

export function byDate(days,trades) {
  const pos=new Map(days.map((d,i)=>[d,i]));
  const rows=days.map(()=>[0,0]);
  for (const t of trades) {
    const row=rows[pos.get(t.signal_day)];
    if (!row || !Number.isFinite(t.r)) throw Error('Segnale fuori campione o senza esito');
    row[0]+=t.r;
    row[1]++;
  }
  return rows;
}

// Stesso blocco temporale per i due registri, rapporto fra somme per ogni replica.
export function paired(days,original,filtered,block,draws=5000,seed=20261228) {
  const a=byDate(days,original), b=byDate(days,filtered), n=days.length;
  if (!n || block<1 || !Number.isInteger(block)) throw Error('Calendario o blocco non valido');
  const diff=[];
  let state=seed>>>0;
  for (let r=0;r<draws;r++) {
    let ra=0,rb=0,na=0,nb=0;
    for (let k=0;k<n;k+=block) {
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const start=Math.floor(state*n/4294967296);
      for (let j=0;j<Math.min(n-k,block);j++) {
        const i=(start+j)%n;
        ra+=a[i][0]; na+=a[i][1];
        rb+=b[i][0]; nb+=b[i][1];
      }
    }
    if (na && nb) diff.push(rb/nb-ra/na);
  }
  diff.sort((x,y)=>x-y);
  const percentile=p=>{
    const i=p*(diff.length-1), f=Math.floor(i);
    return diff[f]+(i-f)*(diff[Math.ceil(i)]-diff[f]);
  };
  return {block,draws,seed,valid:diff.length,
    ci95:diff.length===draws ? [percentile(0.025),percentile(0.975)] : null};
}

// Minimi quadrati con intercetta, matrice 4x4. Non forzare l'inversa quando
// uno dei portafogli è assente o collineare.
function inverse(A) {
  const n=A.length, M=A.map((row,i)=>[...row,...A.map((_,j)=>Number(i===j))]);
  for (let i=0;i<n;i++) {
    let p=i;
    for (let j=i+1;j<n;j++) if (Math.abs(M[j][i])>Math.abs(M[p][i])) p=j;
    if (Math.abs(M[p][i])<1e-10) return null;
    [M[i],M[p]]=[M[p],M[i]];
    const pivot=M[i][i];
    M[i]=M[i].map(v=>v/pivot);
    for (let j=0;j<n;j++) if (j!==i) {
      const multiplier=M[j][i];
      M[j]=M[j].map((v,k)=>v-multiplier*M[i][k]);
    }
  }
  return M.map(row=>row.slice(n));
}
const dot=(a,b)=>sum(a.map((x,i)=>x*b[i]));

export function alpha(y,factors,lag=20) {
  const keys=Object.keys(factors), n=y.length;
  if (keys.some(k=>factors[k].length!==n)) throw Error('Serie disallineate');
  if (n<=Math.max(keys.length+1,lag)) return null;
  const cols=[Array(n).fill(1),...keys.map(k=>factors[k])];
  const inv=inverse(cols.map(a=>cols.map(b=>dot(a,b))));
  if (!inv) return null;
  const xy=cols.map(c=>dot(c,y)), beta=inv.map(row=>dot(row,xy));
  const X=y.map((_,i)=>cols.map(c=>c[i])), residual=y.map((v,i)=>v-dot(X[i],beta));
  // Varianza di Newey-West per la sola intercetta. Pesi di Bartlett.
  const infl=residual.map((v,i)=>v*dot(inv[0],X[i]));
  let variance=dot(infl,infl);
  for (let j=1;j<=lag;j++) variance+=2*(1-j/(lag+1))*dot(infl.slice(j),infl.slice(0,n-j));
  const se=Math.sqrt(Math.max(0,variance)), avg=sum(y)/n, sst=sum(y.map(v=>(v-avg)**2));
  return {n,lag,interceptRPerFixing:beta[0],ci95:[beta[0]-1.96*se,beta[0]+1.96*se],
    loadings:Object.fromEntries(keys.map((k,i)=>[k,beta[i+1]])),
    r2:sst>0 ? 1-dot(residual,residual)/sst : null};
}

export function verdict(original,filtered,intervals) {
  const checks={
    bothIntervalsPositive: [20,60].every(k=>intervals.find(b=>b.block===k)?.ci95?.[0]>0),
    positiveTotal:filtered.totalR>0,
    totalAtLeastOriginal:filtered.totalR>=original.totalR,
    drawdownNoWorse:filtered.maxDrawdownR<=original.maxDrawdownR,
    atLeast100:filtered.n>=100
  };
  return {checks,eligibleForForwardTest:Object.values(checks).every(Boolean)};
}
