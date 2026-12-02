import {MathUtils,Mesh,PropertyBinding,Quaternion,Vector3,type AnimationClip,type Object3D,type KeyframeTrack} from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {bindKhlebushekFace,type KhlebushekFaceLayout} from './khlebushek-face';

type ClipInfo={loop:boolean;strideDistance?:number;overlayBoneNames?:string[];events?:{swallowSeconds?:number;contactSeconds?:number}};
export function khlebushekClip(clip:AnimationClip|undefined){return (clip as (AnimationClip&{userData?:{myakish?:ClipInfo}})|undefined)?.userData?.myakish;}

export function cloneKhlebushek(source:GLTF){
 const model=clone(source.scene);
 model.userData.character='khlebushek';model.userData.characterShadow=true;
 model.traverse(o=>{
  if(!(o instanceof Mesh))return;
  o.material=Array.isArray(o.material)?o.material.map(m=>m.clone()):o.material.clone();
  o.castShadow=o.receiveShadow=true;
  // The bind-pose bounds omit lifted feet and raised arms. Actor visibility is culled on its root.
  o.frustumCulled=false;
 });
 bindKhlebushekFace(model,model.userData.faceAtlas as KhlebushekFaceLayout);
 return model;
}

const faceBones=new Set(['Myakish_face','Myakish_brows','Right_eyelid_pivot','Left_eyelid_pivot']);
type Sampler={evaluate:(time:number)=>ArrayLike<number>};
type NativeTrack=KeyframeTrack&{createInterpolant:()=>Sampler};

/** Sample only the authored bones of an overlay, preserving the locomotion pose. */
export class KhlebushekOverlay{
 private readonly channels:{target:Quaternion|Vector3;before:Quaternion|Vector3;sample:Sampler}[]=[];
 private readonly vector=new Vector3();
 private readonly rotation=new Quaternion();
 private applied=false;
 constructor(root:Object3D,clip:AnimationClip,kind:'face'|'carry'|'dazed'){
  const bones=kind==='face'?faceBones:new Set(khlebushekClip(clip)?.overlayBoneNames);
  for(const entry of clip.tracks){
   const {nodeName,propertyName}=PropertyBinding.parseTrackName(entry.name);
   if(kind!=='dazed'&&!bones.has(nodeName))continue;
   const node=root.getObjectByName(nodeName);if(!node)continue;
   const target=propertyName==='quaternion'?node.quaternion:propertyName==='position'?node.position:node.scale;
   this.channels.push({target,before:target.clone(),sample:(entry as NativeTrack).createInterpolant()});
  }
 }
 clear(){
  if(!this.applied)return;
  for(const {target,before} of this.channels){
   if(target instanceof Quaternion)target.copy(before as Quaternion);else target.copy(before as Vector3);
  }
  this.applied=false;
 }
 apply(time:number,weight=1){
  if(weight<=0)return;
  this.applied=true;
  for(const {target,before,sample} of this.channels){
   const value=sample.evaluate(time);
   if(target instanceof Quaternion){(before as Quaternion).copy(target);target.slerp(this.rotation.fromArray(value),weight);}
   else{(before as Vector3).copy(target);target.lerp(this.vector.fromArray(value),weight);}
  }
 }
}

export type KhlebushekCarry={pose:KhlebushekOverlay;clip:AnimationClip;hand:Object3D;clock:number;weight:number;active:boolean};
const carries=new WeakMap<Object3D,KhlebushekCarry>();
export function setupKhlebushekCarry(actor:Object3D,clip:AnimationClip){
 const hand=actor.getObjectByName('Right_hand_attachment')!;
 carries.set(actor,{pose:new KhlebushekOverlay(actor,clip,'carry'),clip,hand,clock:0,weight:0,active:false});
}
export function khlebushekCarry(actor:Object3D){return carries.get(actor);}
export function advanceKhlebushekCarry(actor:Object3D,dt:number){
 const carry=carries.get(actor);if(!carry)return;
 carry.weight=MathUtils.lerp(carry.weight,Number(carry.active),1-Math.exp(-dt*20));
 if(carry.weight>.001){
  carry.clock=(carry.clock+dt)%carry.clip.duration;
  carry.pose.apply(carry.clock,carry.weight);
 }
}
