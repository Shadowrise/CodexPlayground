import {FIREFLY_MODEL_FILE} from './firefly-asset';
export const GAME_MODEL_FILES=['kirby-animated.glb',FIREFLY_MODEL_FILE,'shiba.glb','centipede-animated.glb','pigeon-animated.glb?v=24','bread-slice.glb','meta-knight-animated.glb?v=8','snowball-animated.glb?v=6','ugolyok-animated.glb?v=7','ryzhik-animated.glb?v=7','kurlyk-animated.glb?v=7','metapidgie-animated.glb?v=5','khlebushek-animated.glb?v=2'] as const;
let assets:ReturnType<typeof startDownloads>|undefined;
export class AssetDownloadError extends Error{
 constructor(readonly file:string,reason:string){super(`Failed to load ${file}: ${reason}`);}
}

/** Start network transfers before importing or constructing the 3D scene. */
export function preloadGameAssets(base:string){
 return assets??=startDownloads(base);
}
function startDownloads(base:string){
 const hash=document.querySelector<HTMLMetaElement>('meta[name="kirby-environment"]')?.content;
 if(!hash||!/^[a-f0-9]{16}$/.test(hash))throw new Error('Unsupported meadow cache');
 const progress=new Map<string,number>(),retrying=new Set<string>();
 let completed=0;
 const download=async(path:string)=>{
  const file=path.split('?')[0].split('/').pop()!;
  const attempt=()=>transfer(base+path,file,bytes=>progress.set(file,bytes));
  const data=await attempt().catch(async error=>{
   if(!(error instanceof AssetDownloadError))throw error;
   retrying.add(file);progress.delete(file);
   await new Promise(resolve=>setTimeout(resolve,1000));
   return attempt().finally(()=>retrying.delete(file));
  });
  completed++;return data;
 };
 const environment=download('world/environment.bin.gz?v='+hash);
 const models=GAME_MODEL_FILES.map(file=>download('models/'+file));
 // Failures are reported by the startup UI when the corresponding stage awaits them.
 for(const promise of [...models,environment])void promise.catch(()=>{});
 return {models,environment,progress,retrying,get completed(){return completed;}};
}
// XHR reports progress without copying large models into JS chunks. Limit silence,
// not the total transfer time: on a slow link even one model can take minutes.
function transfer(url:string,file:string,progress:(bytes:number)=>void){
 return new Promise<ArrayBuffer>((resolve,reject)=>{
  const request=new XMLHttpRequest();
  request.open('GET',url);request.responseType='arraybuffer';
  const fail=(reason:string)=>reject(new AssetDownloadError(file,reason));
  const stalled=()=>{fail('no data for 30s');request.abort();};
  let timer=setTimeout(stalled,30000);
  request.onprogress=event=>{clearTimeout(timer);timer=setTimeout(stalled,30000);progress(event.loaded);};
  request.onloadend=()=>clearTimeout(timer);
  request.onerror=()=>fail('network error');
  request.onabort=()=>fail('aborted');
  request.onload=()=>{
   if(request.status!==200||!request.response?.byteLength){fail('HTTP '+request.status);return;}
   progress(request.response.byteLength);resolve(request.response);
  };
  request.send();
 });
}
