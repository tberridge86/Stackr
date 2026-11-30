/** Export only committed collector source and the three attested recognition dependencies. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const destination=process.argv[2];
if(!destination||!destination.startsWith('/workspace/sites/'))throw new Error('Provide an absolute dedicated Site checkout under /workspace/sites.');
const git=(...args)=>execFileSync('git',args,{cwd:root,maxBuffer:5_000_000});
if(git('status','--porcelain','--','collector-web').toString().trim())throw new Error('Commit the collector source before exporting it.');
const commit=git('rev-parse','HEAD').toString().trim();
const manifest=JSON.parse(git('show',`${commit}:collector-web/.openai/hosting.json`).toString());
const existing=JSON.parse(await readFile(resolve(destination,'.openai/hosting.json'),'utf8'));
if(existing.project_id!==manifest.project_id)throw new Error('The Site identity does not match this collector.');
const files=git('ls-tree','-r','--name-only',commit,'collector-web').toString().trim().split('\n');
for(const file of files){const target=resolve(destination,file.slice('collector-web/'.length));await mkdir(dirname(target),{recursive:true});await writeFile(target,git('show',`${commit}:${file}`));}
const receipt=JSON.parse(git('show',`${commit}:collector-web/src/recognition-source.json`).toString());
for(const source of receipt.sources){
  const bytes=git('show',`${commit}:${source.path}`);
  if(createHash('sha256').update(bytes).digest('hex')!==source.sha256)throw new Error('Recognition dependency no longer matches its receipt.');
  const target=resolve(destination,'upstream',source.path);await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes);
}
await writeFile(resolve(destination,'source-revision.json'),JSON.stringify({repository:'https://github.com/tberridge86/Stackr',sourceCommit:commit,sourceDirectory:'collector-web',recognitionSources:receipt.sources},null,2)+'\n');
console.log(JSON.stringify({sourceCommit:commit,destination,files:files.length,recognitionDependencies:receipt.sources.length}));
