// Passaggio facoltativo, isolato dalla raccolta notizie. Nessuna chiamata a provider esterni.
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {editEdition} from '../src/editoriale.js';
const output=process.argv[2],queue=process.env.EF_QUEUE;
if(!output||!queue)throw Error('Indicare il file notizie e la coda della redazione');
const load=p=>JSON.parse(readFileSync(p,'utf8'));
const feed=load(output), tasks=load(queue);
const before=feed.editorial.ready;
await editEdition(feed,tasks,undefined,{deadline:Date.now()+285000,save:f=>{
  writeFileSync(output+'.next',JSON.stringify(f)+'\n');
  renameSync(output+'.next',output);
}});
console.log('Nuove letture IA',feed.editorial.ready-before,'di',tasks.length,'· pronte in totale',feed.editorial.ready);
if(tasks.length&&before===feed.editorial.ready)console.warn('::warning::Nessuna nuova lettura accettata. Restano disponibili le schede dati.');
