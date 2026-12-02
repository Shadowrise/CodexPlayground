import {Object3D,Texture} from 'three';
import {NetworkSession} from '../src/network';
import {createStarfall} from '../src/starfall';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createNpcs} from '../src/npcs';
import {KIRBY_VARIANTS} from '../src/variants';
import {Coaster} from '../src/coaster';
import {MountainLedges} from '../src/mountain-ledges';
import {Balloons} from '../src/balloons';
import {NightFireflies} from '../src/night-fireflies';
import {actorState} from '../src/network-actors';
import {PROTOCOL,validActor,validWorld} from '../src/network-protocol';
import {pidgieFixture} from './pidgie-fixture';
import {PidgieNpc} from '../src/pidgie-npc';
async function model(name:string){
 const data=await readFile(new URL('../public/models/'+name,import.meta.url)),loader=new GLTFLoader();
 // Node cannot decode DOM image bitmaps; load the shipped skin/animation with
 // a texture placeholder, as the exported-pigeon model test does.
 if(name==='pigeon-animated.glb')loader.register(()=>({name:'NodeTextureMetadata',loadTexture:()=>Promise.resolve(new Texture())}));
 return loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
}
test('actual world fits the shared wire contract and attachment budget',async()=>{
 const [gltf,bugs,pigeon]=await Promise.all([model('kirby-animated.glb'),model('firefly-animated.glb'),model('pigeon-animated.glb')]);
 const npcs=createNpcs(gltf.scene,gltf.animations,KIRBY_VARIANTS[0]),coaster=new Coaster(),balloons=new Balloons(),fireflies=new NightFireflies(bugs);
 npcs[0].greet(npcs[0].actor.position.clone().setX(npcs[0].actor.position.x+20));npcs[0].update(.4,[]);
 const round=(rows:number[][])=>rows.map(row=>row.map(x=>Math.round(x*1000)/1000));
 const w={npcs:npcs.map(n=>actorState(n,n.variant[0],KIRBY_VARIANTS.indexOf(n.variant))),npcLife:round(npcs.map(n=>n.networkLife())),carts:round(coaster.networkState()),balloons:balloons.networkState().map(r=>r.map(x=>typeof x==='number'?Math.round(x*1000)/1000:x)),bugs:round(fireflies.networkState())};
 assert(validWorld(w));assert(new TextEncoder().encode(JSON.stringify(w)).length<11000);
 const withPidgie={...w,pidgie:pidgieFixture()};
 assert(validWorld(withPidgie));assert(new TextEncoder().encode(JSON.stringify(withPidgie)).length<12500);
 const withLedges={...withPidgie,mountainSteps:new MountainLedges().networkState()};
 assert(validWorld(withLedges));assert(new TextEncoder().encode(JSON.stringify(withLedges)).length<12500);
 for(const bad of [[4,0,0],[1,4,0],[0,0,-1],[0,0,Number.NaN]]){
  const mountainSteps=withLedges.mountainSteps.map(r=>r.slice());mountainSteps[0]=bad;assert(!validWorld({...withLedges,mountainSteps}));
 }
 assert.equal(withPidgie.npcs.length,14);
 const pidgie=new PidgieNpc(pigeon,{safeGround:()=>true,seed:0x7bdea138});
 const approaching=pidgie.actor.position.clone();approaching.x+=9;
 pidgie.update(3.45,[approaching]);
 const actual={...w,pidgie:pidgie.networkState()};
 assert.equal(actual.pidgie.phase,'fly');assert.equal(actual.pidgie.fearCount,1);
 assert(validWorld(actual));assert(new TextEncoder().encode(JSON.stringify(actual)).length<12500);
 assert.equal(actual.npcs.length,14);
 assert.equal(w.npcs[0].state,'Hello');assert.equal(w.npcs[0].pose.length,5);
 await writeFile(tmpdir()+'/kirby-network-world.json',JSON.stringify(w));
 assert(!validWorld({...w,npcLife:[[]]}));assert(!validActor({...w.npcs[0],p:[Infinity,0,0]}));
 coaster.networkApply(w.carts);balloons.networkApply(w.balloons,npcs);fireflies.networkApply(w.bugs);
 assert.deepEqual(round(coaster.networkState()),w.carts);
 assert(validActor({...w.npcs[0],ride:{key:'bug:0',data:w.bugs[0]}}));
 w.bugs[0][9]=3.6;fireflies.networkApply(w.bugs);assert.equal(fireflies.networkState()[0][9],3.6);
});

test('malformed peer payloads fail validation without throwing',()=>{
 for(const value of [null,{},[],{ride:{key:7,data:[]}},{balloons:[null,null,null]}]){
  assert.equal(validActor(value),false);assert.equal(validWorld(value),false);
 }
});

test('solo checkpoints reduce messages while multiplayer keeps its update cadence',()=>{
 const actor={p:[0,0,0],q:[0,0,0,1],s:1,state:'Idle',pose:[],fruits:0,achievements:[],name:'Test',variant:0,star:0};
 const count=(peers:number)=>{
  const session=new NetworkSession();session.id='host';session.room={id:'test',host:'host',epoch:0,fruits:[],starAt:0,mill:false,locks:{}};session.peerCount=peers;
  const messages:any[]=[];(session as any).socket={readyState:1,bufferedAmount:0,send:(s:string)=>messages.push(JSON.parse(s))};
  for(let i=0;i<3000;i++){actor.p[0]=i/10;session.tick(.1,actor,()=>({} as any));}
  session.event({type:'mill',action:{kind:'start'}});session.tick(.1,actor,()=>({} as any));assert(messages.at(-1).events.some((e:any)=>e.type==='mill'));
  return messages.length;
 };
 assert(count(1)<=151);assert.equal(count(2),3001);
});

test('remote firefly follows interpolated rider and ignores conflicting world snapshots',async()=>{
 const fireflies=new NightFireflies(await model('firefly-animated.glb'));
 const actor=new Object3D();actor.position.set(5,4,0);
 const state={p:[10,4,0],ride:{key:'bug:0',data:[0,0,0,0,10,2,0,0,0,2]}} as any;
 fireflies.networkBlocked.add(0);fireflies.syncRemoteRider(0,{actor} as any,state,.016);
 const bug=fireflies.bugs[0];assert.equal(bug.carrier.position.x,5);assert.equal(bug.carrier.position.y,2);
 const snapshot=fireflies.networkState();snapshot[0][4]=100;fireflies.networkApply(snapshot);assert.equal(bug.carrier.position.x,5);
 actor.position.x=6;fireflies.syncRemoteRider(0,{actor} as any,state,.016);assert.equal(bug.carrier.position.x,6);
 assert(bug.firefly.object.scale.x>.65&&bug.firefly.object.scale.x<2);
});

test('remote rides keep their normal size even with stale enlarged snapshots',()=>{
 const coaster=new Coaster(),balloons=new Balloons(),carts=coaster.networkState(),rows=balloons.networkState();
 carts[0][3]=4;rows[0][5]=4;rows[0][1]='exiting';
 coaster.networkBlocked.add(0);balloons.networkBlocked.add(0);
 coaster.networkApply(carts);balloons.networkApply(rows,[]);coaster.update(.01);balloons.update(.01);
 assert.equal(coaster.networkState()[0][3],1);assert.equal(balloons.balloons[0].scale,1);
 coaster.networkBlocked.clear();balloons.networkBlocked.clear();
 for(let i=0;i<3;i++){
  coaster.networkApply(carts);balloons.networkApply(rows,[]);coaster.update(.01);balloons.update(.01);
  assert.equal(coaster.networkState()[0][3],1);assert.equal(balloons.balloons[0].group.scale.x,1);assert.equal(balloons.balloons[0].phase,'parked');
 }
});

test('festival end sends one final frame using server time even when normal ticks stop',()=>{
 const original=Date.now;let now=100000;Date.now=()=>now;
 try{
  const session=new NetworkSession(),festival=createStarfall(0,'Test'),messages:any[]=[];
  session.room={id:'test',host:'other',epoch:0,fruits:[],starAt:0,mill:false,locks:{},festival};
  (session as any).clockOffset=festival.endsAt-now-1;
  (session as any).socket={readyState:1,send:(s:string)=>messages.push(JSON.parse(s))};
  session.finishFestivalIfDue();assert.equal(messages.length,0);
  now++;for(let i=0;i<100;i++)session.finishFestivalIfDue();
  assert.equal(messages.length,1);assert.equal(messages[0].type,'frame');
 }finally{Date.now=original;}
});

test('admin disconnect notifies a connected client before the close handshake finishes',async()=>{
 const original=globalThis.WebSocket;let socket:any,closes=0;
 class FakeSocket {static OPEN=1;readyState=1;onmessage?:Function;onclose?:Function;constructor(){socket=this;}close(){closes++;}send(){}}
 globalThis.WebSocket=FakeSocket as any;
 const session=new NetworkSession(),reasons:string[]=[];session.onDisconnect=reason=>reasons.push(reason);
 try{
  const connected=session.connect('https://example.test',0,'Test');
  socket.onmessage({data:JSON.stringify({type:'welcome',protocolVersion:PROTOCOL,playerId:'test',players:[],room:{id:'room',host:'test',epoch:0,fruits:[],starAt:0,mill:false,locks:{}}})});await connected;
  const message='Ветерок пересоздал комнату.';
  socket.onmessage({data:JSON.stringify({type:'error',message})});assert.deepEqual(reasons,[message]);assert.equal(closes,1);
  socket.onclose({reason:'Admin recreated room'});assert.deepEqual(reasons,[message]);
 }finally{session.close();globalThis.WebSocket=original;}
});

test('boss deadline wakes a solo room once per stage without streaming boss transforms',()=>{
 const session=new NetworkSession();session.id='host';session.peerCount=1;
 session.room={id:'test',host:'host',epoch:0,fruits:[],starAt:0,mill:false,locks:{},centipede:{startedAt:1,stageAt:1,stage:'warning',cycle:1,hits:0,trail:[[0,0],[1,0]],from:[0,0],control:[0,1],to:[1,1],players:{}}};
 const messages:any[]=[];(session as any).socket={readyState:1,bufferedAmount:0,send:(s:string)=>messages.push(JSON.parse(s))};
 const actor={p:[140,0,-45],q:[0,0,0,1],s:1,state:'Idle',pose:[],fruits:0,achievements:[],name:'Test',variant:0,star:0};
 for(let i=0;i<12;i++)session.tick(.1,actor,()=>({} as any));
 assert.equal(messages.length,1);assert.deepEqual(messages[0].events,[{type:'centipede-step'}]);assert(!messages[0].world);
 session.room.centipede!.stage='charge';session.room.centipede!.stageAt=2;
 session.tick(.1,actor,()=>({} as any));assert.equal(messages.length,2);assert.deepEqual(messages[1].events,[{type:'centipede-step'}]);
 session.room.centipede!.stage='balls';session.room.centipede!.stageAt=Date.now();
 for(let i=0;i<4;i++)session.tick(.1,actor,()=>({} as any));assert.equal(messages.length,2,'ball rendering does not send trajectory frames');
 session.room.centipede!.stageAt=3;
 for(let i=0;i<4;i++)session.tick(.1,actor,()=>({} as any));assert.equal(messages.filter(m=>m.events.some((e:any)=>e.type==='centipede-step')).length,3);assert.deepEqual(messages[2].events,[{type:'centipede-step'}]);
});

test('boss start is queued once until acknowledgement and an empty-arena deadline wakes the room just once',()=>{
 const session=new NetworkSession();session.id='host';session.peerCount=1;
 session.room={id:'test',host:'host',epoch:0,fruits:[],starAt:0,mill:false,locks:{}};
 const messages:any[]=[];(session as any).socket={readyState:1,bufferedAmount:0,send:(s:string)=>messages.push(JSON.parse(s))};
 const actor={p:[0,0,0],q:[0,0,0,1],s:1,state:'Idle',pose:[],fruits:0,achievements:[],name:'Test',variant:0,star:0};
 for(let i=0;i<4;i++)session.event({type:'centipede-start',trail:[]});
 session.tick(.1,actor,()=>({} as any));assert.equal(messages[0].events.length,1);assert(session.centipedeStarting);
 session.event({type:'centipede-start',trail:[]});session.tick(.1,actor,()=>({} as any));assert.equal(messages.length,1);
 (session as any).centipedeStartPending=false;
 session.room.centipede={startedAt:1,stageAt:Date.now(),stage:'balls',emptySince:Date.now()-10001,cycle:1,hits:0,trail:[],from:[0,0],control:[0,1],to:[1,1],players:{}};
 session.event({type:'centipede-start',trail:[]});
 for(let i=0;i<4;i++)session.tick(.1,actor,()=>({} as any));
 assert.equal(messages.length,2);assert.deepEqual(messages[1].events,[{type:'centipede-step'}]);
});

test('an immediate escape retains both the start of the chase and the takeoff checkpoint',()=>{
 const session=new NetworkSession();session.id='host';session.peerCount=1;
 session.room={id:'test',host:'host',epoch:0,fruits:[],starAt:0,mill:false,locks:{}};
 const messages:any[]=[];(session as any).socket={readyState:1,bufferedAmount:0,send:(s:string)=>messages.push(JSON.parse(s))};
 const actor={p:[0,0,0],q:[0,0,0,1],s:1,state:'Idle',pose:[],fruits:0,achievements:[],name:'Test',variant:0,star:0};
 const notice={type:'wild-chase',bird:'pidgie',playerId:'host'} as const;
 session.event({...notice,action:'start'});session.tick(.016,actor,()=>({pidgie:{phase:'chase'}} as any));
 session.event({...notice,action:'escape'});session.tick(.1,actor,()=>({pidgie:{phase:'takeoff'}} as any));
 assert.deepEqual(messages.map(m=>[m.events[0].action,m.world.pidgie.phase]),[['start','chase'],['escape','takeoff']]);
 assert(messages.every(m=>m.events[0].notice.length===36));
});

test('a stationary player wakes only active pursuit at five frames a second',()=>{
 const session=new NetworkSession();session.id='host';session.peerCount=1;
 session.room={id:'test',host:'host',epoch:0,fruits:[],starAt:0,mill:false,locks:{},centipede:{startedAt:Date.now(),stageAt:Date.now(),stage:'gather',cycle:1,hits:3,trail:[],from:[140,-45],control:[140,-45],to:[140,-45],players:{}}};
 const messages:any[]=[];(session as any).socket={readyState:1,bufferedAmount:0,send:(s:string)=>messages.push(JSON.parse(s))};
 const actor={p:[140,0,-45],q:[0,0,0,1],s:1,state:'Idle',pose:[],fruits:0,achievements:[],name:'Test',variant:0,star:0};
 for(let i=0;i<20;i++)session.tick(.1,actor,()=>({} as any));
 assert.equal(messages.length,10);assert(messages.every(m=>m.actor&&m.events.length===0));
 const sent=messages.length;session.room.centipede!.stage='back';session.room.centipede!.stageAt=Date.now();
 for(let i=0;i<10;i++)session.tick(.1,actor,()=>({} as any));assert.equal(messages.length,sent,'ordinary boss phases keep sparse checkpoints');
 session.id='guest';session.peerCount=2;session.room.centipede!.stage='gather';
 for(let i=0;i<20;i++)session.tick(.1,actor,()=>({} as any));assert.equal(messages.length,sent,'stationary guests do not duplicate the host pursuit updates');
});
