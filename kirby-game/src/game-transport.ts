export const GAME_SERVER='https://kirby-game-server.kirby-game-server.workers.dev';

// The deployed rewrites target the shared room. Never mix a local or custom server with it.
export function relayOrigin(base:string){
 if(import.meta.env?.PROD&&base.replace(/\/$/,'')===GAME_SERVER&&location.origin!==GAME_SERVER)return location.origin;
}

export async function gameRequest(base:string,path:'/players'|'/room'|'/history/solo',options:RequestInit,request:typeof fetch=fetch,relay=relayOrigin(base)){
 const send=async(origin:string,ms:number)=>{
  const response=await request(origin.replace(/\/$/,'')+path,{...options,signal:AbortSignal.timeout(ms)});
  if(response.status>=500)throw Error('Game server unavailable');
  // Read the snapshot inside the timeout: a connection can stall after the headers.
  if(response.ok&&path!=='/history/solo')return response.json();
  return undefined;
 };
 if(!relay)return send(base,5000);
 // Reuse the serialized report so retries have the same visit ID and sequence.
 try{return await send(base,3000);}catch{return send(relay,5000);}
}
