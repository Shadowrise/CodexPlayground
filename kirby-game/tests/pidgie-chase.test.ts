import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {PidgieNpc,type PidgieNpcOptions,type PidgiePlayer} from '../src/pidgie-npc';
import {PIGEON_CLIPS} from '../src/pigeon-clips';
import {validPidgieState} from '../src/pidgie-state';
import {validPigeonCheckpoint} from '../src/pigeon-flock-state';
import {applyBread,canFeedPidgie,grantBread,newBread} from '../src/bread-state';

const rig={scene:new T.Group(),animations:PIGEON_CLIPS.map(c=>new T.AnimationClip(c.name,c.duration,[]))};
const make=(options:Partial<PidgieNpcOptions>={})=>new PidgieNpc(rig,{seed:64,safeGround:()=>true,clockOnly:true,...options});
const baker=(bird:PidgieNpc):PidgiePlayer=>({id:'baker',isKhlebushek:true,hasBread:false,position:bird.actor.position.clone().add(new T.Vector3(0,0,6))});
const step=(bird:PidgieNpc,players:PidgiePlayer[],dt=.05)=>bird.update(dt,players.map(p=>p.position),undefined,players);
function until(bird:PidgieNpc,players:PidgiePlayer[],condition:()=>boolean,seconds=40){
 for(let i=0;i<seconds*20&&!condition();i++){step(bird,players);assert(validPidgieState(bird.networkState()));}
 assert(condition(),'unexpected state '+JSON.stringify(bird.networkState()));
}

test('one committed push drops five distinct crumbs, eats each at beak contact, celebrates each and sits for twenty seconds',()=>{
 let starts=0,hits=0,full=0;
 const bird=make({onChaseStart:()=>{starts++;},onChaseHit:()=>{hits++;},onChaseFull:()=>{full++;}}),player=baker(bird);
 until(bird,[player],()=>!!bird.crumbBatch);
 const batch=bird.crumbBatch!,drop=player.position.clone();
 assert.equal(new Set(batch.points.map(p=>p.join(','))).size,5);assert.equal(batch.id,1);assert.equal(hits,1);assert.equal(starts,1);
 for(const [x,z] of batch.points){const distance=Math.hypot(x-drop.x,z-drop.z);assert(distance>=4.8&&distance<=7.4);}
 player.position.x+=12;let joys=0,last='',previousMask=0;const pecks=new Set<number>();
 for(let i=0;i<1000&&bird.state!=='Sitting';i++){
  step(bird,[player]);const s=bird.networkState();assert(validPidgieState(s));
  if(s.hunt?.mode==='celebrate'&&last!=='celebrate')joys++;
  if(s.crumbs&&s.crumbs.eaten!==previousMask){
   const index=s.hunt!.index,[x,z]=batch.points[index];pecks.add(index);
   assert(Math.abs(Math.hypot(s.p[0]-x,s.p[2]-z)-1.4)<.056);previousMask=s.crumbs.eaten;
   if(previousMask===31){player.sheltered=true;assert(!bird.pushChase(player.id,1,0));}
  }
  last=s.hunt?.mode??'';
 }
 assert.equal(bird.state,'Sitting');assert.equal(full,1);assert.equal(joys,5);assert.equal(pecks.size,5);
 player.sheltered=false;player.position.copy(bird.actor.position).add(new T.Vector3(0,0,2));assert(!bird.pushChase('baker',0,1));
 step(bird,[player],19.9);assert.equal(bird.state,'Sitting');assert.equal(starts,1);
 step(bird,[player],.15);assert.equal(starts,2);assert.equal(bird.phase,'chase');assert(drop.distanceTo(bird.actor.position)>0);
});

test('a pigeon tracks an airborne Bready on the ground, waits below him and can strike after landing',()=>{
 const escapes:string[]=[],bird=make({onChaseEscape:id=>escapes.push(id)}),player=baker(bird);
 step(bird,[player]);assert.equal(bird.phase,'chase');
 const start=bird.actor.position.clone();player.position.z+=6;player.position.y=65;
 step(bird,[player],5);
 assert.equal(bird.phase,'chase');assert(bird.actor.position.distanceTo(start)>4);assert(!bird.crumbBatch);
 player.position.copy(bird.actor.position);player.position.y=3;
 step(bird,[player],8);assert.equal(bird.phase,'chase');assert(!bird.crumbBatch);assert.deepEqual(escapes,[]);
 player.position.y=0;until(bird,[player],()=>!!bird.crumbBatch);
 const giantBird=make(),giant=baker(giantBird);giant.size=6;
 step(giantBird,[giant]);assert.equal(giantBird.phase,'chase');
 giant.position.z+=72;giant.position.y=8;step(giantBird,[giant]);assert.equal(giantBird.phase,'chase');
});

test('escape is announced once at actual takeoff, including an arena transfer, and never for a disconnect or a grounded retreat',()=>{
 for(const reason of ['shelter','distance','arena','disconnect','no refuge']){
  let canLand=true;const escapes:string[]=[];
  const bird=make({safeGround:()=>canLand,playerInArena:id=>id==='baker'&&reason==='arena',onChaseEscape:id=>{
   assert.equal(bird.phase,'takeoff');assert(!bird.networkState().hunt);escapes.push(id);
  }}),player=baker(bird);
  step(bird,[player]);assert.equal(bird.phase,'chase');
  if(reason==='distance')player.position.x+=65;
  else player.sheltered=true;
  if(reason==='no refuge')canLand=false;
  const present=reason==='arena'||reason==='disconnect'?[]:[player];
  step(bird,present);assert.equal(bird.phase,canLand?'takeoff':'wander');
  step(bird,present,.5);
  assert.deepEqual(escapes,reason==='disconnect'||!canLand?[]:[player.id],reason);
 }
});

test('a narrow clearing gets five reachable, shorter throws',()=>{
 const center=new T.Vector3(),bird=make({walkGround:(x,z)=>Math.hypot(x-center.x,z-center.z)<3.6}),player=baker(bird);
 center.copy(bird.actor.position).add(new T.Vector3(0,0,1.8));player.position.copy(center);
 until(bird,[player],()=>!!bird.crumbBatch);
 const points=bird.crumbBatch!.points;assert.equal(new Set(points.map(p=>p.join(','))).size,5);
 for(const [x,z] of points)assert(Math.hypot(x-center.x,z-center.z)<3.6);
});

test('a defensive shove interrupts the wind-up and an interrupted ground peck leaves the crumb available to any Bready',()=>{
 const picks:string[]=[],bird=make({onCrumbPickup:(p,id,i)=>picks.push([p,id,i].join('/'))}),player=baker(bird);
 until(bird,[player],()=>bird.state==='Push');assert(bird.pushChase(player.id,1,0));step(bird,[player],.35);
 assert.equal(bird.state,'Roll');assert(!bird.crumbBatch);
 until(bird,[player],()=>!!bird.crumbBatch);
 player.position.x+=8;until(bird,[player],()=>bird.state==='Peck',5);
 const c=bird.crumbBatch!,i=bird.networkState().hunt!.index,[x,z]=c.points[i];
 assert(bird.pushChase(player.id,0,-1));const second={...player,id:'guest',position:new T.Vector3(x,0,z)};
 step(bird,[player,second],.7);assert(c.taken&(1<<i));assert(!(c.eaten&(1<<i)));assert.equal(picks.filter(k=>k===`guest/1/${i}`).length,1);
 for(const [x,z] of c.points){second.position.set(x,0,z);step(bird,[player,second]);}
 until(bird,[player,second],()=>!bird.crumbBatch);assert.equal(picks.length,5);
});

test('a bread-carrying Bready can offer a loaf mid-chase; the friend returns to it after a late join and escape',()=>{
 const bird=make(),player=baker(bird);player.hasBread=true;step(bird,[player]);assert.equal(bird.phase,'chase');
 const at=bird.actor.position.clone(),actor={id:player.id,p:player.position.toArray(),yaw:Math.PI,size:1,available:true},loaf=grantBread(newBread(),actor,0);
 const offering=applyBread(loaf,{kind:'feed'},actor,10,undefined,bird.networkState()).offering;assert(offering);
 assert(!canFeedPidgie(loaf,{...actor,yaw:0},bird.networkState()));
 assert(bird.acceptBread(offering));until(bird,[player],()=>bird.phase==='feast');
 player.hasBread=false;until(bird,[player],()=>!!bird.crumbBatch);
 assert(!bird.acceptBread(offering));assert.equal(bird.phase,'chase');assert(!canFeedPidgie(loaf,actor,bird.networkState()));
 const snapshot=JSON.parse(JSON.stringify(bird.networkState())),next=make();assert(next.applyNetworkState(snapshot,true));
 player.sheltered=true;step(next,[player]);assert.equal(next.phase,'takeoff');assert.deepEqual(next.networkState().destination,[at.x,at.z]);
 until(next,[player],()=>next.phase==='feast');assert.deepEqual(next.networkState().friend,offering);
});

test('a rolling target receives no second burst, interrupted strikes can miss, and remote presentation emits no gameplay callbacks',()=>{
 let hits=0;const h=make({onChaseHit:()=>{hits++;}}),p=baker(h);p.rolling=true;
 step(h,[p],3);assert.equal(hits,0);p.rolling=false;until(h,[p],()=>h.state==='Push');
 p.position.x+=5;step(h,[p],.7);assert.equal(hits,0);until(h,[p],()=>!!h.crumbBatch);assert.equal(hits,1);
 const r=make({onChaseHit:()=>{throw Error('remote hit');},onCrumbPickup:()=>{throw Error('remote pickup');}});
 assert(r.applyNetworkState(h.networkState(),true));const age=r.crumbBatch!.age;r.updateRemote(.3);assert(r.crumbBatch!.age>age);
 const saved=h.networkState();assert(!validPidgieState({...saved,crumbs:{...saved.crumbs,points:[]}}));
 assert(!validPidgieState({...saved,crumbs:{...saved.crumbs,taken:5,eaten:4}}));
 assert(!validPigeonCheckpoint({id:'summoned',bird:saved,helloIn:1,helloRemaining:0,helloCount:0}));
});
