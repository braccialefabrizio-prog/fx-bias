import {ranking} from './sofia.js';
import {linePath} from './grafici.js?v=giornale2';
import {lineValues,signed,num} from './articoli.js?v=giornale2';
import {day,clock,percent,duration,periods,urlOK} from './redazione-model.js?v=giornale2';

const ink='#101215', paper='#faf8f2',orange='#ff772e', dark='#b54008';
const sans='Inter, Arial, sans-serif', serif='Georgia, "Times New Roman", serif', mono='monospace';
const enc=new TextEncoder(), ascii=str=>enc.encode(str);
const css=(size,bold=true,family=sans,italic=false)=>(italic?'italic ':'')+(bold?'700 ':'400 ')+size+'px '+family;
function measure(g,txt,w){
  const out=[];
  for(const para of txt.split('\n')){
    let row='';
    for(let word of para.split(/\s+/)){
      if(!word)continue;
      if(row&&g.measureText(row+' '+word).width>w){out.push(row);row='';}
      while(g.measureText(word).width>w){
        let size=1;
        while(size<word.length&&g.measureText(word.slice(0,size+1)).width<w)size++;
        out.push(word.slice(0,size)); word=word.slice(size);
      }
      row+=(row?' ':'')+word;
    }
    out.push(row);
  }
  return out;
}
function block(g,text,x,top,width,height,size,color,{font=sans,bold=false,italic=false,min=28}={}){
  let lines,lh;
  do{
    g.font=css(size,bold,font,italic);
    lines=measure(g,text,width);lh=Math.ceil(size*1.17);
    if(lines.length*lh<=height||size<=min)break;
    size-=2;
  }while(size>0);
  const max=Math.floor(height/lh);
  if(lines.length>max){lines=lines.slice(0,max);lines[max-1]=lines[max-1].replace(/.{1,3}$/,'…');}
  g.fillStyle=color;
  lines.forEach((s,i)=>g.fillText(s,x,top+size+lh*i,width));
  return top+lines.length*lh;
}
function sheet(w,h,bg) {
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;
  const g=cv.getContext('2d'); g.fillStyle=bg;g.fillRect(0,0,w,h);return g;
}
function rect(g,x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h);}
function line(g,txt,x,y,size,color,bold=false,font=sans,align='left',mw=940){
  g.font=css(size,bold,font);g.textAlign=align;g.fillStyle=color;g.fillText(txt,x,y,mw);g.textAlign='left';
}
function mast(g,x,y,w,fg,mark){
  rect(g,x,y,60,60,orange);line(g,'eF',x+6,y+45,40,ink,true);
  line(g,'Easy Finance',x+77,y+44,39,fg,true);
  line(g,mark,x+w,y+42,26,fg,false,mono,'right',w-349);
}
// Riduzione statica per la newsletter e le card. Nell’articolo il lettore cambia la finestra.
function storyChart(g,s,x,y,w,h,fg,mut,ac){
  const c=s.article.chart;
  if(c.type==='line'){
    const rows=lineValues(c.points,20,c.rate);
    const {path}=linePath(rows,w,h-66,8);
    const last=rows.at(-1);
    c.names.forEach((name,j)=>{
      const color=j?fg:ac;
      const label=name+'  '+(c.rate?signed(last[j+1],1)+' pb':percent(last[j+1]));
      line(g,label,x+j*w/2,y+34,30,color,true,sans,'left',w*.47);
      g.save();g.translate(x,y+57);g.strokeStyle=color;g.lineWidth=5;g.stroke(new Path2D(path(j+1)));g.restore();
    });
    return;
  }
  const macro=c.type==='macro';
  const all=c.type==='sofia'?ranking(true).filter(r=>['Sofia','Budapest','Bucarest','Wall Street','Milano'].includes(r.name)).map(r=>[r.name,r.value]):
    macro?c.rows:(c.windows.find(d=>d.m===c.defaultFrame)||c.windows.at(-1)).rows;
  const rows=all.slice(0,5),mx=Math.max(.001,...rows.map(([,v])=>Math.abs(v)));
  const step=Math.min(78,h/rows.length),mid=x+.53*w;
  rect(g,mid,y,2,step*rows.length,mut);
  rows.forEach(([label,v],i)=>{
    const cy=y+step*(i+.5),bw=w*.225*v/mx;
    line(g,label,x,cy+11,31,fg,true,sans,'left',w*.27);
    rect(g,mid+Math.min(bw,0),cy-9,Math.abs(bw),18,v>0?ac:mut);
    line(g,macro?num(v)+'%':percent(v),x+w,cy+11,32,v>0?ac:fg,true,mono,'right',w*.22);
  });
}

function graph(g,s,frame,x,y,w,h,fg,mut,ac) {
  if(s.article?.chart)return storyChart(g,s,x,y,w,h,fg,mut,ac);
  const idx=periods.indexOf(frame);
  const series=s.rows.filter(r=>Number.isFinite(r.values[idx])).slice(0,5);
  if(!series.length)return;
  const mx=Math.max(.01,...series.map(r=>Math.abs(r.values[idx])));
  const step=Math.min(82,h/series.length),mid=x+.53*w;
  rect(g,mid,y,2,step*series.length,mut);
  series.forEach((r,i)=>{
    const val=r.values[idx],cy=y+step*(i+.5);
    line(g,r.label,x,cy+12,35,fg,true,sans,'left',w*.255);
    const bw=w*.232*val/mx;
    rect(g,mid+Math.min(bw,0),cy-10,Math.abs(bw),20,val>0?orange:mut);
    line(g,percent(val),x+w,cy+12,34,val>0?ac:fg,true,mono,'right',w*.215);
  });
}
export function draw(s,channel,card,index,len) {
  const tall=['TikTok','Storie'].includes(channel),square=channel==='Telegram';
  const h=tall?1920:square?1080:1350;
  const bg=index%2?paper:ink,fg=index%2?ink:paper,ac=index%2?dark:orange,mut=index%2?'#53555a':'#c3c6c8';
  const g=sheet(1080,h,bg),x=76,y=tall?235:60,w=tall?837:928;
  const b=tall?1490:h-122;
  mast(g,x,y,w,fg,'DIETRO IL CAMBIO');
  rect(g,x,y+92,w,2,index%2?'#cbcbc5':'#3e4246');
  rect(g,x,y+145,21,21,ac);
  line(g,card.kicker.toUpperCase(),x+35,y+166,28,mut,false,mono,'left',w-245);
  line(g,day(s.date).toUpperCase(),x+w,y+166,26,fg,false,mono,'right',220);
  const isGraph=!!card.frame;
  const titleH=isGraph?(square?215:285):(square?320:430);
  const bottom=block(g,card.head,x,y+205,w,titleH,isGraph?82:104,fg,{font:serif,bold:true,min:30});
  if(isGraph){
    const noteY=bottom+25,limit=square?90:154;
    const chY=block(g,card.body,x,noteY,w,limit,40,mut,{min:29})+26;
    graph(g,s,card.frame,x,chY,w,b-68-chY,fg,mut,ac);
  }else{
    rect(g,x,bottom+57,86,8,ac);
    const textY=bottom+102;
    const space=b-70-textY-(channel==='Storie'?190:0);
    block(g,card.body,x,textY,w,Math.max(112,space),channel==='Storie'?50:49,fg,{min:30});
    if(channel==='Storie'&&index===0)line(g,'SCEGLI LA TUA RISPOSTA',x,b-130,27,ac,true,mono);
  }
  line(g,s.foot,x,b-27,24,mut,false,mono,'left',w);
  rect(g,x,b,w,2,index%2?'#cbcbc5':'#3e4246');
  line(g,'Fabrizio Bracciale',x,b+65,32,fg,true);
  const progress=len>1?(index+1)+' / '+len+(index+1<len?'   →':''):'ANALISI INFORMATIVA';
  line(g,progress,x+w,b+64,27,ac,true,mono,'right',w-320);
  if(tall)for(let i=0;i<len;i++)rect(g,x+i*w/len,y-66,w/len-8,6,i===index?ac:'#7b7c7c');
  return g.canvas;
}

const blobOf=(cv,kind='image/png')=>new Promise((resolve,reject)=>cv.toBlob(b=>b?resolve(b):reject(Error('Immagine non disponibile')),kind,.92));
export function save(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
export const savePng=async(cv,name)=>save(await blobOf(cv),name+'.png');

// Lettera in formato mobile. Il testo completo viene impaginato in più pagine se necessario.
export function letter(s,text) {
  const pages=[],stamp=s.g?day(s.date)+' · '+clock(s.date)+' Roma':day(s.date);
  let g,y;
  function next(){
    g=sheet(1080,1610,paper);pages.push(g.canvas);rect(g,0,0,1080,14,orange);
    mast(g,70,53,940,ink,stamp.toUpperCase());rect(g,70,141,940,2,ink);
    line(g,'Dietro il cambio',68,250,101,ink,true,serif);
    line(g,'La lettera di Fabrizio Bracciale',70,310,35,dark,true);y=370;
    rect(g,70,1498,940,2,ink);
    line(g,'Easy Finance   /   Analisi informativa',70,1557,26,'#56585a');
    s.refs.filter(r=>urlOK(r.url)).slice(0,4).forEach((r,j)=>line(g,r.source+' ↗',70+j*226,1592,20,dark,true,sans,'left',214));
    line(g,String(pages.length).padStart(2,'0'),1010,1557,28,ink,true,mono,'right');
  }
  next();
  const clean=text.replace(/^Dietro il cambio\s*\n/i,'').trim();
  const paras=clean.split(/\n{2,}/g).filter(p=>p.trim()!==s.stamp && !/^Easy Finance  \/  Fabrizio/.test(p));
  let graphed=false;
  for(let i=0;i<paras.length;i++){
    const p=paras[i],links=p.split(/\n/).map(urlOK).filter(Boolean);
    const isTitle=i===0||p===s.title;
    const subhead=s.article?.sections.some(([heading])=>heading===p);
    const linkToChart=links.length===1&&s.article&&links[0]===s.links;
    const part=linkToChart?'Apri il grafico dal collegamento a piè di pagina.':links.length?'Fonti consultabili   /   '+[...new Set(links.map(l=>new URL(l).hostname.replace(/^www\./,'')))].join('   ·   '):p;
    const sz=isTitle?58:subhead?41:links.length?29:36,lh=Math.ceil(sz*1.29);
    const font=css(sz,isTitle||subhead||p.startsWith('La mia lettura'),(isTitle||subhead)&&s.article?serif:sans);
    g.font=font;
    const lines=measure(g,part,940);
    if(y+(subhead?lines.length+2:Math.min(3,lines.length))*lh>1470)next();
    for(const l of lines){
      if(y+lh>1470)next();
      g.font=font;g.fillStyle=links.length?dark:ink;g.fillText(l,70,y+sz,940);y+=lh;
    }
    y+=isTitle?33:22;
    if(!graphed&&s.article?.chart&&i>=2){
      if(y>1025)next();
      rect(g,0,y,1080,395,ink);
      line(g,s.chartTitle,70,y+58,30,paper,true,sans,'left',940);
      storyChart(g,s,70,y+83,940,286,paper,'#bfc1c0',orange);
      y+=423;graphed=true;
    }
    if(!graphed&&s.window&&i>=1&&y<1050){
      rect(g,0,y,1080,400,ink);line(g,'Variazioni a '+duration(s.window)+'   /   Dukascopy',70,y+62,35,paper,true);
      graph(g,s,s.window,70,y+93,940,276,paper,'#bfc1c0',orange);
      y+=435;graphed=true;
    }
  }
  return pages;
}

// PDF delle pagine raster a piena risoluzione, con rimandi cliccabili alle fonti.
export async function makePDF(pages,refs=[]) {
  const list=[],offsets=[0];let pos=0;
  const add=chunk=>{const b=typeof chunk==='string'?ascii(chunk):chunk;list.push(b);pos+=b.length;};
  const obj=(n,body)=>{offsets[n]=pos;add(n+' 0 obj\n'+body+'\nendobj\n');};
  add('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Count '+pages.length+' /Kids [ '+pages.map((_,i)=>(3+3*i)+' 0 R').join(' ')+' ] >>');
  for(const [i,cv] of pages.entries()){
    const n=3+i*3;
    const jpg=new Uint8Array(await (await blobOf(cv,'image/jpeg')).arrayBuffer());
    const cmd='q 540 0 0 805 0 0 cm /Cover Do Q\n';
    const ann=refs.filter(r=>urlOK(r.url)).slice(0,4).map((r,j)=>{
      const uri=urlOK(r.url).replace(/([\\()])/g,'\\$1');
      return '<< /Type /Annot /Subtype /Link /Rect ['+(35+j*113)+' 3 '+(142+j*113)+' 20] /Border [0 0 0] /A << /S /URI /URI ('+uri+') >> >>';
    }).join(' ');
    obj(n,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 805] /Resources << /XObject << /Cover '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R /Annots ['+ann+'] >>');
    offsets[n+1]=pos;
    add((n+1)+' 0 obj\n<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Width 1080 /Height 1610 /Filter /DCTDecode /Length '+jpg.length+' >>\nstream\n');
    add(jpg);add('\nendstream\nendobj\n');
    obj(n+2,'<< /Length '+cmd.length+' >>\nstream\n'+cmd+'endstream');
  }
  const pointer=pos;
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const off of offsets.slice(1))add(String(off).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pointer+'\n%%EOF\n');
  return new Blob(list,{type:'application/pdf'});
}

// Archivio ZIP (STORE) senza servizi esterni o dipendenze caricate dal browser.
export async function pack(files) {
  const blocks=[],catalogue=[];
  const ints=(...fields)=>{
    const buf=new Uint8Array(fields.reduce((n,f)=>n+f[0],0)),v=new DataView(buf.buffer);
    let at=0;for(const [n,val] of fields){if(n===2)v.setUint16(at,val,true);else v.setUint32(at,val,true);at+=n;}
    return buf;
  };
  let off=0,central=0;
  for(const [name,blob] of Object.entries(files)){
    const entry=ascii(name),b=typeof blob==='string'?ascii(blob):new Uint8Array(await blob.arrayBuffer());
    let crc=-1;for(const byte of b){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    const fields=[[2,20],[2,2048],[2,0],[2,0],[2,33],[4,~crc],[4,b.length],[4,b.length],[2,entry.length],[2,0]];
    const head=ints([4,0x04034b50],...fields);
    const dir=ints([4,0x02014b50],[2,20],...fields,[2,0],[2,0],[2,0],[4,0],[4,off]);
    blocks.push(head,entry,b);off+=head.length+entry.length+b.length;
    catalogue.push(dir,entry);central+=dir.length+entry.length;
  }
  const count=Object.keys(files).length;
  return new Blob([...blocks,...catalogue,ints([4,0x06054b50],[2,0],[2,0],[2,count],[2,count],[4,central],[4,off],[2,0])],{type:'application/zip'});
}
export async function editionZip(s,texts,cards) {
  const files={};
  for(const [k,v] of Object.entries(texts))files[k+'.txt']=v;
  for(const [channel,items] of Object.entries(cards)) {
    if(channel==='Newsletter')continue;
    for(const [i,c] of items.entries()){
      const cv=draw(s,channel,c,i,items.length);
      files[channel+'/'+String(i+1).padStart(2,'0')+'.png']=await blobOf(cv);
      cv.width=1;
    }
  }
  files['Dietro-il-cambio.pdf']=await makePDF(letter(s,texts.Newsletter),s.refs);
  files['Fonti.txt']=(s.article?s.article.refs.map(([source,url])=>source+'\n'+url).join('\n')+'\n\n':'')+s.sourceLine+'\n'+s.links+'\n'+s.disclosure;
  if(s.ai)files['Note-redazione.txt']=['Bozza assistita da '+s.g.ai.model,'Lettura generata il '+s.g.ai.at,s.ai.domanda,s.ai.lettura,s.ai.verifica,s.evidence,s.desk?.full,'Verifica i riferimenti e il testo prima di condividere.'].filter(Boolean).join('\n\n');
  return pack(files);
}
