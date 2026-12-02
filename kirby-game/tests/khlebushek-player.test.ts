import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Matrix4,Scene,SkinnedMesh,Texture,Vector3} from 'three';
import {GLTFLoader,type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {CharacterController} from '../src/controller';
import {CharacterUnlocks} from '../src/character-unlocks';
import {KHLEBUSHEK,KIRBY_VARIANTS} from '../src/variant-palette';
import {createPlayerModel} from '../src/player-model';
import {actorState,RemotePlayers} from '../src/network-actors';
import {validActor} from '../src/network-protocol';
import {RiverBoats} from '../src/river-boats';
import {setLocale,t} from '../src/i18n';
import {PLAYER_KNIGHT_DASH} from '../src/meta-knight-player-dash';
import {KirbyHome} from '../src/kirby-home';
import {BedQuilt,BED_MATTRESS_Y} from '../src/bed-quilt';

const variant=KIRBY_VARIANTS.find(v=>v[0]===KHLEBUSHEK)!;
let loading:Promise<GLTF>|undefined;
function asset(){
 return loading??=(async()=>{
  const bytes=await readFile(new URL('../public/models/khlebushek-animated.glb',import.meta.url));
  const loader=new GLTFLoader();loader.register(()=>({name:'test-no-image-decoding',loadTexture:()=>Promise.resolve(new Texture())}));
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 })();
}
async function player(){
 const model=await asset(),rig=createPlayerModel(model,variant,undefined,false,undefined,undefined,{},model);
 return new CharacterController(rig.model,rig.clips);
}

test('Khlebushek is an unlocked native selection with a stable multiplayer index and local names',async()=>{
 assert.equal(KIRBY_VARIANTS.indexOf(variant),24);
 assert(!new CharacterUnlocks().isLocked(KHLEBUSHEK));
 for(const [locale,name] of [['ru','Хлебушек'],['en','Bready'],['bg','Хлебчо']] as const){
  setLocale(locale);assert.equal(t(KHLEBUSHEK),name);
 }
 setLocale('ru');
 const c=await player(),source=await asset();
 assert(c.isKhlebushek&&c.hasNativeAnimations&&!c.isPigeon&&!c.isMetaKnight);
 assert.equal(source.animations.length,34);
 for(const sourceClip of source.animations){
  if(sourceClip.name==='Attack')continue;
  const clip=c.actions.get(sourceClip.name)?.getClip();
  assert(clip,sourceClip.name);
  assert.equal(clip.duration,sourceClip.duration,sourceClip.name);
 }
 assert(c.actions.get('Dash')!.getClip().tracks.some(track=>track.name==='Body_motion.quaternion'));
 assert(c.actions.get('Eat')!.getClip().tracks.some(track=>track.name==='Myakish_face.scale'));
 const input={forward:false,left:false,right:false},start=c.actor.position.clone();
 for(let i=0;i<70;i++)c.update(.01,{...input,dashPressed:i===0});
 assert(Math.abs(c.actor.position.z-start.z-PLAYER_KNIGHT_DASH.distance)<1e-6);
});

test('Khlebushek one-shot phases and the fit scale reach a remote player without forcing a legacy pose',async()=>{
 const model=await asset(),c=await player(),scene=new Scene(),remote=new RemotePlayers(scene,model,undefined,undefined,undefined,undefined,{},model);
 c.setActivity('Trampoline');c.sampleActivity('Trampoline',.69,.2);
 c.animationRoot.parent!.scale.setScalar(.78);
 const snapshot=actorState(c,'Bread player',24);
 assert(validActor(snapshot));assert(!validActor({...snapshot,animationPhase:1.05}));
 assert.equal(snapshot.animationPhase,.69);
 remote.update(new Map([['bread',snapshot]]),.20);
 const peer=remote.players.get('bread')!;
 assert(peer.isKhlebushek);assert.equal(peer.state,'Trampoline');
 assert.equal(snapshot.pose.length,0);
 assert.equal(peer.animationRoot.parent!.scale.x,.78);
 assert(Math.abs(peer.actions.get('Trampoline')!.time-c.actions.get('Trampoline')!.time)<1e-6);
 assert(peer.actor.getObjectByName('Body_motion')!.position.distanceTo(c.actor.getObjectByName('Body_motion')!.position)<1e-6);
 remote.clear();
});

test('Khlebushek clears the boat canopy throughout boarding, riding and disembarking at every saved size',async()=>{
 const boats=new RiverBoats(),c=await player(),scene=new Scene();
 scene.add(boats.group,c.actor);
 const meshes:SkinnedMesh[]=[];
 c.actor.traverse(o=>{if(o instanceof SkinnedMesh)meshes.push(o);});
 const sample=new Vector3(),inverse=new Matrix4();
 for(const size of [.3,1,7]){
  for(const side of [-1,1]){
   boats.update(0,0);const boat=boats.boats[0];boat.updateWorldMatrix(true,false);
   c.resizeTo(size,true);c.actor.position.copy(boat.localToWorld(new Vector3(side*3,-boat.position.y,0)));
   assert(boats.board(c));
   let clearance=Infinity;
   const measure=()=>{
    c.actor.updateMatrixWorld(true);boat.updateWorldMatrix(true,false);inverse.copy(boat.matrixWorld).invert();
    for(const mesh of meshes)for(let i=0;i<mesh.geometry.attributes.position.count;i+=3){
     mesh.getVertexPosition(i,sample).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
     const radius=Math.hypot(sample.x,sample.z+.65);
     if(radius<=1.26)clearance=Math.min(clearance,2.49+.46*(1-radius/1.26)**1.4-sample.y);
    }
   };
   for(let i=0;i<74;i++){boats.update(1/20,i/20);measure();}
   assert(boats.disembark());
   for(let i=0;i<16;i++){boats.update(1/20,3.7+i/20);measure();}
   assert(clearance>.04,`boat canopy clearance ${clearance.toFixed(3)} at size ${size}, side ${side}`);
   assert.equal(c.animationRoot.parent!.scale.x,1);
   assert.equal(c.savedSize,size);
  }
 }
});

test('Khlebushek draws up the quilt, moves it aside before rising, and leaves room to step off the bed',async()=>{
 const c=await player(),home=new KirbyHome(),remoteHome=new KirbyHome();
 c.actor.position.copy(home.entrance);
 const quilt=home.group.getObjectByName('Soft blue bed quilt') as BedQuilt;
 const remote=remoteHome.group.getObjectByName('Soft blue bed quilt') as BedQuilt;
 const cloth=quilt.geometry.attributes.position,rest=Array.from(cloth.array);
 const advance=(seconds:number,peer=false)=>{
  for(let i=0;i<Math.round(60*seconds);i++){home.update(1/60);if(peer)remoteHome.update(1/60,c);}
 };
 assert(home.start(c));
 advance(.67,true);assert(cloth.getZ(12)>.8,'quilt is folded down while entering');
 advance(1.33,true);
 const mouth=c.actor.getObjectByName('Myakish_mouth')!.getWorldPosition(new Vector3()).sub(home.group.position);
 assert(Math.abs(cloth.getZ(12)+.44)<.015);
 assert(cloth.getZ(12)>mouth.z+.20,'leading edge is at the chest and leaves the face uncovered');
 assert(cloth.getY(12)>BED_MATTRESS_Y+.8,'leading edge is draped over the reclining body');
 assert.deepEqual(Array.from(remote.geometry.attributes.position.array),Array.from(cloth.array));
 home.wake();advance(.4,true);
 assert(cloth.getZ(12)>.79,'quilt clears the feet before the body rises');
 assert(c.actions.get('Wake')!.time<1e-6);
 assert.deepEqual(Array.from(remote.geometry.attributes.position.array),Array.from(cloth.array));
 advance(.66,true);
 assert(cloth.getX(0)>.7,'folded quilt moves to one side of the footboard');
 assert(c.actions.get('Wake')!.time>.2,'authored stretch plays after uncovering');
 advance(.57,true);assert.equal(c.state,'Walk');
 advance(1.30,true);assert(!home.active);assert.equal(c.state,'Idle');
 assert.equal(c.actor.position.y,0);
 assert.deepEqual(Array.from(cloth.array),rest);
});
