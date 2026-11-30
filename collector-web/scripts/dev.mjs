// Invoked only by the managed sites-preview daemon. Never used by production.
import {createServer} from 'node:http';
import {Buffer} from 'node:buffer';
import {stat} from 'node:fs/promises';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const file=resolve(root,'dist/server/index.js');
const portArg=process.argv.indexOf('--port');
const port=Number(process.env.PORT ?? (portArg>=0?process.argv[portArg+1]:3000));
createServer(async(req,res)=>{
  try {
    const stamp=(await stat(file)).mtimeMs;
    const worker=(await import(pathToFileURL(file).href+'?v='+stamp)).default;
    const headers = new Headers();
    for(const [key,value] of Object.entries(req.headers)) if(typeof value==='string') headers.set(key,value);
    headers.set('oai-authenticated-user-id','local-preview-only');
    const response=await worker.fetch(new Request('http://'+(req.headers.host??'localhost')+req.url,{method:req.method,headers}));
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {res.writeHead(500);res.end('Preview build unavailable.');}
}).listen(port,'0.0.0.0',()=>console.log('Collector preview ready on managed port '+port));
