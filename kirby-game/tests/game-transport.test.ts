import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gameRequest,GAME_SERVER} from '../src/game-transport';
import {NetworkSession} from '../src/network';
import {BUILD,PROTOCOL} from '../src/network-protocol';
import {deviceInfo} from '../src/history-types';

const relay='https://preview.test';
test('HTTP falls back on transport errors, broken bodies and 5xx, but not on success or 4xx',async()=>{
 for(const result of ['blocked','truncated',503,200,429,400]){
  const urls:string[]=[];
  const request:typeof fetch=async(url,options)=>{
   urls.push(String(url));assert(options?.signal);assert.equal(options.cache,'no-store');
   if(urls.length===1){
    if(result==='blocked')throw new Error('offline');
    if(result==='truncated')return new Response('{');
    if(typeof result==='number')return Response.json({players:1},{status:result});
   }
   return Response.json({players:2});
  };
  const data=await gameRequest(GAME_SERVER,'/players',{cache:'no-store'},request,relay);
  const fallback=typeof result==='string'||result===503;
  assert.deepEqual(urls,[GAME_SERVER+'/players',...(fallback?[relay+'/players']:[])]);
  assert.equal(data?.players,fallback?2:result===200?1:undefined);
 }
});
test('a report retry preserves its sequence, body and keepalive',async()=>{
 const attempts:string[]=[],body='{"id":"test","seq":7}';
 await gameRequest(GAME_SERVER,'/history/solo',{method:'POST',body,keepalive:true},async(url,options)=>{
  attempts.push(String(url));assert.equal(options?.body,body);assert(options?.keepalive);
  if(attempts.length===1)throw new Error('blocked');
  return new Response(null,{status:204});
 },relay);
 assert.deepEqual(attempts,[GAME_SERVER+'/history/solo',relay+'/history/solo']);
});

class Socket{
 static opened:Socket[]=[];
 closed=false;
 constructor(readonly url:URL){Socket.opened.push(this);}
 close(){this.closed=true;}
 onmessage!:(e:{data:string})=>void;
 onerror!:()=>void;
 onclose!:(e:{code:number;reason:string})=>void;
 message(packet:object){this.onmessage({data:JSON.stringify(packet)});}
 welcome(id:string){this.message({type:'welcome',protocolVersion:PROTOCOL,playerId:id,players:[],room:{id:'shared',epoch:0,locks:{},fruits:[]}});}
}
async function sockets(run:(session:NetworkSession,opened:Socket[])=>Promise<void>){
 const original=globalThis.WebSocket,session=new NetworkSession();
 Socket.opened=[];globalThis.WebSocket=Socket as unknown as typeof WebSocket;
 try{await run(session,Socket.opened);}finally{session.close();globalThis.WebSocket=original;}
}
test('one direct join, then relay with identical parameters and no stale events',()=>sockets(async(session,opened)=>{
 const reasons:(boolean|undefined)[]=[];session.onDisconnect=(_,renew)=>reasons.push(renew);
 const ready=session.connect(GAME_SERVER,3,'Тест + &',deviceInfo('Chrome'),false,relay);
 assert.equal(opened.length,1);opened[0].onerror();await Promise.resolve();
 assert(opened[0].closed);assert.equal(opened.length,2);
 const [direct,proxy]=opened;assert.equal(proxy.url.origin,'wss://preview.test');assert.equal(proxy.url.pathname,'/ws');
 assert.equal(proxy.url.search,direct.url.search);assert.equal(proxy.url.searchParams.get('build'),BUILD);
 assert.equal(proxy.url.searchParams.get('name'),'Тест + &');
 proxy.welcome('second');await ready;
 direct.welcome('stale');direct.onclose({code:1006,reason:''});assert.equal(session.id,'second');assert.deepEqual(reasons,[]);
 proxy.onclose({code:1012,reason:'Relay renewal'});assert.deepEqual(reasons,[true]);
}));
test('an accepted direct connection and an explicit rejection never open a second socket',async()=>{
 for(const success of [true,false])await sockets(async(session,opened)=>{
  const ready=session.connect(GAME_SERVER,0,'Test',undefined,false,relay);
  if(success){opened[0].welcome('one');await ready;}
  else{opened[0].message({type:'error',message:'Name taken'});await assert.rejects(ready,/Name taken/);}
  assert.equal(opened.length,1);
 });
});
test('cancellation stops fallback, renewal skips the blocked route and stops after one failure',async()=>{
 for(const renew of [false,true])await sockets(async(session,opened)=>{
  const ready=session.connect(GAME_SERVER,0,'Test',undefined,renew,relay);
  if(!renew)session.close();else assert.equal(opened[0].url.hostname,'preview.test');
  opened[0].onclose({code:1006,reason:''});await assert.rejects(ready);assert.equal(opened.length,1);
 });
});
