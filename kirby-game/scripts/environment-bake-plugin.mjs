import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
import {environmentInputs} from './environment-inputs.mjs';
const run=promisify(execFile);

export function environmentBakePlugin(){
 let root,hash,inputs=new Set(),pending=Promise.resolve();
 const bake=()=>pending=pending.catch(()=>{}).then(async()=>{
  const current=await environmentInputs(root);inputs=new Set(current.paths);
  const result=await run(process.execPath,['--import','tsx',resolve(root,'scripts/bake-environment.ts')],{cwd:root,windowsHide:true,maxBuffer:1024*1024});
  hash=current.hash;
  if(result.stdout)process.stdout.write(result.stdout);if(result.stderr)process.stderr.write(result.stderr);
 });
 return {name:'prepared-meadow',async configResolved(config){root=config.root;await bake();},
  // The page can start the large meadow transfer without a separate manifest round trip.
  transformIndexHtml(){return [{tag:'meta',attrs:{name:'kirby-environment',content:hash}}];},
  async handleHotUpdate(context){if(inputs.has(resolve(context.file))){await bake();context.server.ws.send({type:'full-reload'});return [];}}
 };
}
