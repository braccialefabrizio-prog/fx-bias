// Conserva i permalink dopo l'uscita dall'edizione corrente. Nessun input dello Studio.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {magazine} from '../site/articoli.js';

export function storeEdition(directory){
  const articles=magazine(JSON.parse(readFileSync(join(directory,'redazione.json'),'utf8')));
  const folder=join(directory,'articoli');
  mkdirSync(folder,{recursive:true});
  for(const a of articles){
    if(!/^[a-zA-Z0-9_-]{1,140}$/.test(a.id))continue;
    writeFileSync(join(folder,a.id+'.json'),JSON.stringify(a)+'\n');
  }
  console.log('Articoli nell’edizione',articles.length,'· grafici',articles.filter(a=>a.chart).length);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)storeEdition(process.argv[2]);
