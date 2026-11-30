import {readFile, mkdir, writeFile, readdir, copyFile} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const types = {'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png'};
const assets = {'/index.html':{type:'text/html; charset=utf-8',content:await readFile(resolve(root,'src/index.html'),'utf8')}};
if(process.argv.includes('--preview-checks'))assets['/__checks/ocr']={type:'text/html; charset=utf-8',content:await readFile(resolve(root,'test/ocr-smoke.html'),'utf8')};
for (const file of await readdir(resolve(root,'src'))) {
  if (file==='index.html') continue;
  const extension = file.slice(file.lastIndexOf('.'));
  if (!types[extension]) continue;
  assets['/assets/'+file] = {type:types[extension],content:await readFile(resolve(root,'src',file), extension === '.png' ? 'base64' : 'utf8'), ...(extension === '.png'?{encoding:'base64'}:{})};
}
for (const file of await readdir(resolve(root,'data'))) {
  if (file.endsWith('.json')) assets['/data/'+file] = {type:types['.json'],content:await readFile(resolve(root,'data',file),'utf8')};
}
let router = await readFile(resolve(root,'worker/router.js'),'utf8');
router = router.replace(/^export /gm,'');
await mkdir(resolve(root,'dist/server'),{recursive:true});
await mkdir(resolve(root,'dist/.openai'),{recursive:true});
await writeFile(resolve(root,'dist/server/index.js'),router+'\nconst assets = '+JSON.stringify(assets)+';\nexport default {fetch:createHandler(assets)};\n');
await copyFile(resolve(root,'.openai/hosting.json'),resolve(root,'dist/.openai/hosting.json'));
console.log('Built one self-contained Worker with '+Object.keys(assets).length+' embedded resources.');
