import {drawLocalizedText,localizedCanvasTexture} from './localized-sign';
import {batchRigidMeshes} from './rigid-batch';
import {DogHouse} from './dog-house';
import {makeHomeModel} from './home-model';
import {BedQuilt,BED_REST,BED_MATTRESS_Y,BED_COVER_FOLD,BED_PIGEON_REST,BED_PIGEON_COVER_FOLD,BED_META_KNIGHT_REST,BED_META_KNIGHT_COVER_FOLD,BED_KHLEBUSHEK_REST,BED_KHLEBUSHEK_COVER_FOLD,type BedQuiltProfile} from './bed-quilt';
import {fitRider,restoreRider,riderFit} from './rider-size';
import { awardFirst } from './score';
import * as T from 'three';
import type { CharacterController } from './controller';
import { HOME_SITE } from './home-site';
import {KHLEBUSHEK_WAKE_SUPPORT} from './khlebushek-bed-profile';

const UNCOVER_END=.46,STAND_END=1.5,BED_EXIT_END=2.85,FOOTBOARD_Z=1.05;
const ease=T.MathUtils.smoothstep;
type BedHand={shoulder:T.Object3D;socket:T.Object3D;anchor:T.Object3D;side:number;rotation:T.Quaternion;position:T.Vector3};

export class KirbyHome {
  readonly group=new T.Group();
  readonly dogHouse=new DogHouse();
  readonly entrance=new T.Vector3(HOME_SITE.x,0,HOME_SITE.z+6);
  night=false;
  nightAmount?:number;
  private quilt=new BedQuilt();
  private quiltLift=0;
  private quiltFold=0;
  private wakeQuiltLift=0;
  private wakeQuiltFold=0;
  private remoteWakeElapsed=0;
  private remoteBreadSleep=0;
  private remoteWasWaking=false;
  private quiltProfile:BedQuiltProfile='kirby';
  private get coverFold(){return this.quiltProfile==='khlebushek'?BED_KHLEBUSHEK_COVER_FOLD:this.quiltProfile==='meta-knight'?BED_META_KNIGHT_COVER_FOLD:this.quiltProfile==='pigeon'?BED_PIGEON_COVER_FOLD:BED_COVER_FOLD;}
  private quiltSize=1;
  private quiltPose(lift:number,fold:number,tug=0,aside=0){this.quilt.setPose(lift,fold,this.quiltProfile,this.quiltSize,tug,aside);}
  private hands:BedHand[]=[];
  private holdingQuilt=false;
  private eyelid?:T.Object3D;
  private previousEyelid?:number;
  private readonly handTarget=new T.Vector3();
  private readonly anchorPoint=new T.Vector3();
  private readonly handDirection=new T.Vector3();
  private readonly handRotation=new T.Quaternion();
  private readonly bedCamera=new T.Vector3(HOME_SITE.x+3.1,4.35,HOME_SITE.z+2.35);
  private readonly bedLook=new T.Vector3(HOME_SITE.x,1.67,HOME_SITE.z-.35);
  private waking=false;
  private wakeRequested=false;
  private wakeScale=1;
  private sleeper?:CharacterController;
  private elapsed=0;
  private from=new T.Vector3();
  private fromRotation=new T.Quaternion();
  private roof=new T.Group();
  private windows=new T.MeshStandardMaterial({color:'#ffe0a2',emissive:'#ffc36b',emissiveIntensity:.12});
  get active(){return !!this.sleeper;}
  frameBed(camera:T.Vector3,target:T.Vector3){
    if(!this.sleeper?.isKhlebushek)return;
    const weight=this.waking?1-ease(this.elapsed,1.65,2.55):ease(this.elapsed,.28,.96);
    camera.lerp(this.bedCamera,weight);target.lerp(this.bedLook,weight);
  }
  constructor(){
    this.group.name='Kirby home and bed';this.group.position.set(HOME_SITE.x,0,HOME_SITE.z);
    this.group.add(makeHomeModel(this.windows,this.roof));
    if(typeof document!=='undefined'){const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;const ctx=canvas.getContext('2d');if(ctx){ctx.fillStyle='#704f49';ctx.fillRect(0,0,512,128);ctx.fillStyle='#fff0c4';ctx.textAlign='center';ctx.font='bold 45px sans-serif';drawLocalizedText(ctx,'ДОМИК КИРБИ',256,78);const sign=new T.Mesh(new T.PlaneGeometry(4.6,1.15),new T.MeshBasicMaterial({map:localizedCanvasTexture(canvas)}));sign.position.set(0,4.7,3.44);this.group.add(sign);}}
    batchRigidMeshes(this.dogHouse);
    this.group.add(this.quilt);
    this.group.add(this.dogHouse);
  }
  prompt(position:T.Vector3,size=1){return this.active?'E — встать с кровати':position.distanceTo(this.entrance)<6+.6*size && position.y<.6 ? 'E — лечь в кровать':'';}
  private fit(c:CharacterController,amount=1){this.group.scale.setScalar(1);fitRider(c,1,amount);}
  private bed(){const s=this.group.scale.x,rest=this.quiltProfile==='khlebushek'?BED_KHLEBUSHEK_REST:this.quiltProfile==='meta-knight'?BED_META_KNIGHT_REST:this.quiltProfile==='pigeon'?BED_PIGEON_REST:BED_REST;return new T.Vector3(HOME_SITE.x,(BED_MATTRESS_Y+(rest.y-BED_MATTRESS_Y)*this.quiltSize)*s,HOME_SITE.z+rest.z*s);}
  private door(){
    const size=this.sleeper?.actor.scale.x??1,p=new T.Vector3(HOME_SITE.x,0,HOME_SITE.z+Math.max(6,3.9+.6*size));
    // Enlarged Kirby must also clear the neighbouring dog house after waking.
    for(let i=0;i<4;i++)this.constrain(p,size);
    return p;
  }
  start(c:CharacterController){
    if(this.active||!this.prompt(c.actor.position,c.actor.scale.x)||c.flight.active)return false;
    this.sleeper=c;this.quiltProfile=c.isKhlebushek?'khlebushek':c.isMetaKnight?'meta-knight':c.isPigeon?'pigeon':'kirby';
    this.quiltSize=Math.min(1,c.actor.scale.x);this.from.copy(c.actor.position);this.fromRotation.copy(c.actor.quaternion);
    this.elapsed=0;this.waking=this.wakeRequested=false;c.setActivity('Sleep');this.fit(c,0);
    if(c.isKhlebushek){
      this.eyelid=c.actor.getObjectByName('Right_eyelid_pivot');
      this.hands=(['Right','Left'] as const).map((side,i)=>({
        side:i===0?-1:1,shoulder:c.actor.getObjectByName(side+'_shoulder')!,
        socket:c.actor.getObjectByName(side+'_hand_attachment')!,anchor:c.actor.getObjectByName(side+'_arm_anchor')!,
        rotation:new T.Quaternion(),position:new T.Vector3(),
      }));
    }
    return true;
  }
  savePosition(c:CharacterController){return this.sleeper===c?this.door():undefined;}
  wake(){
    if(!this.sleeper||this.waking)return;
    if(this.sleeper.isKhlebushek&&this.elapsed<1){this.wakeRequested=true;return;}
    this.wakeRequested=false;
    this.sleeper.setActivity('Wake');
    if(this.sleeper.hasNativeAnimations&&!this.sleeper.isKhlebushek)this.sleeper.actions.get('Wake')!.setEffectiveTimeScale(this.sleeper.actions.get('Wake')!.getClip().duration/.95);
    this.wakeQuiltLift=this.quiltLift;this.wakeQuiltFold=this.quiltFold;this.wakeScale=riderFit(this.sleeper);this.waking=true;this.elapsed=0;this.from.copy(this.sleeper.actor.position);this.fromRotation.copy(this.sleeper.actor.quaternion);
  }
  cancel(){
    if(!this.sleeper)return;
    this.clearQuiltGesture();
    for(const side of ['Left','Right']){const eye=this.sleeper.actor.getObjectByName(`${side}_eyelid_pivot`);if(eye)eye.scale.y=1;}
    restoreRider(this.sleeper);this.sleeper.setActivity('Idle');this.sleeper=undefined;this.waking=this.wakeRequested=false;this.hands=[];this.eyelid=undefined;
    this.quiltLift=this.quiltFold=0;this.quiltPose(0,0);
  }
  private uncover(t:number){
    // Pull the leading edge past the feet first. Lower it only after it clears
    // Kirby; spread it back across the mattress once he has left the bed.
    this.quiltLift=this.wakeQuiltLift*(1-T.MathUtils.smoothstep(t,.32,.5));
    this.quiltFold=T.MathUtils.lerp(this.wakeQuiltFold,1,T.MathUtils.smoothstep(t,0,.32))*(1-T.MathUtils.smoothstep(t,.7,.95));
    this.quiltPose(this.quiltLift,this.quiltFold);
  }
  private pullQuiltAside(t:number){
    const tug=ease(t,0,.12)*(1-ease(t,.27,UNCOVER_END));
    this.quiltLift=this.wakeQuiltLift*(1-ease(t,UNCOVER_END,.63));
    this.quiltFold=T.MathUtils.lerp(this.wakeQuiltFold,1,ease(t,0,UNCOVER_END))*(1-ease(t,2.1,2.72));
    this.quiltPose(this.quiltLift,this.quiltFold,tug,ease(t,.32,.65)*(1-ease(t,2.1,2.72)));
    return tug;
  }
  private pullQuiltOver(t:number){
    const cover=ease(t,1.04,1.8);
    const tug=ease(cover,.43,.70)*(1-ease(cover,.87,1));
    this.quiltLift=ease(t,.93,1.04);
    this.quiltFold=ease(t,0,.45)*(1-cover)+this.coverFold*cover;
    this.quiltPose(this.quiltLift,this.quiltFold,tug);
    return tug;
  }
  /** Rotate the mittens towards the moving edge while preserving their skin anchors. */
  private holdQuilt(weight:number){
    if(weight<=0)return;
    this.holdingQuilt=true;
    const size=this.quiltSize,edge=T.MathUtils.lerp(-1.15,.9,this.quiltFold);
    for(const {shoulder,socket,anchor,side,rotation,position} of this.hands){
      rotation.copy(shoulder.quaternion);position.copy(anchor.position);
      anchor.getWorldPosition(this.anchorPoint);
      socket.getWorldPosition(this.handTarget);
      this.handTarget.x=HOME_SITE.x+side*.97*size;
      this.handTarget.y+=.10*size;
      this.handTarget.z=HOME_SITE.z+BED_KHLEBUSHEK_REST.z+(T.MathUtils.clamp(edge,-.53,.1)-BED_KHLEBUSHEK_REST.z)*size;
      shoulder.parent!.worldToLocal(this.handTarget).sub(shoulder.position).normalize();
      this.handDirection.copy(socket.position).applyQuaternion(shoulder.quaternion).normalize();
      this.handRotation.setFromUnitVectors(this.handDirection,this.handTarget).multiply(shoulder.quaternion);
      // The short mittens have a limited reach. The cloth continues sliding after release.
      shoulder.quaternion.rotateTowards(this.handRotation,.36*weight);
      anchor.position.copy(shoulder.worldToLocal(this.anchorPoint));
    }
  }
  private clearQuiltGesture(){
    if(this.holdingQuilt){
      for(const {shoulder,anchor,rotation,position} of this.hands){
        shoulder.quaternion.copy(rotation);anchor.position.copy(position);
      }
      this.holdingQuilt=false;
    }
    if(this.previousEyelid!==undefined&&this.eyelid){this.eyelid.scale.y=this.previousEyelid;this.previousEyelid=undefined;}
  }
  private breadWake(c:CharacterController,t:number,dt:number){
    const tug=this.pullQuiltAside(t),actor=c.actor,door=this.door();
    if(t<STAND_END){
      const phase=ease(t,UNCOVER_END,STAND_END);
      c.sampleActivity('Wake',phase,dt);
      const step=phase*(KHLEBUSHEK_WAKE_SUPPORT.length-1),lo=Math.floor(step);
      const base=T.MathUtils.lerp(KHLEBUSHEK_WAKE_SUPPORT[lo],KHLEBUSHEK_WAKE_SUPPORT[Math.min(lo+1,KHLEBUSHEK_WAKE_SUPPORT.length-1)],step-lo);
      actor.position.copy(this.from);
      actor.position.z=T.MathUtils.lerp(this.from.z,HOME_SITE.z+FOOTBOARD_Z,ease(t,1,STAND_END));
      actor.position.y=T.MathUtils.lerp(this.from.y,BED_MATTRESS_Y-base*this.quiltSize,ease(t,UNCOVER_END,.67));
      this.holdQuilt(tug);
      if(this.eyelid&&t<.74){
        this.previousEyelid=this.eyelid.scale.y;
        this.eyelid.scale.y=Math.max(this.previousEyelid,.6*ease(t,.04,.24)*(1-ease(t,.48,.74)));
      }
      return;
    }
    if(c.state!=='Walk')c.setActivity('Walk');
    const previous=actor.position.z,progress=ease(t,STAND_END,BED_EXIT_END);
    actor.position.lerpVectors(this.bed(),door,progress);
    actor.position.z=T.MathUtils.lerp(HOME_SITE.z+FOOTBOARD_Z,door.z,progress);
    const stepOff=ease(actor.position.z-HOME_SITE.z,1.91,2.87);
    actor.position.y=BED_MATTRESS_Y*(1-stepOff)+.055*Math.sin(Math.PI*stepOff);
    c.syncPigeonLocomotion(dt,Math.abs(actor.position.z-previous));c.mixer.update(dt);
    c.animationRoot.parent!.scale.setScalar(T.MathUtils.lerp(this.wakeScale,1,ease(t,2.39,BED_EXIT_END)));
    if(t>=BED_EXIT_END){restoreRider(c);actor.position.copy(door);c.yaw=0;actor.rotation.set(0,0,0);c.setActivity('Idle');this.sleeper=undefined;this.hands=[];this.eyelid=undefined;}
  }
  update(dt:number,remoteSleeper?:Pick<CharacterController,'actor'|'state'> & Partial<Pick<CharacterController,'isPigeon'|'isMetaKnight'|'isKhlebushek'>>){
    this.windows.emissiveIntensity=.12+1.38*(this.nightAmount??Number(this.night));const c=this.sleeper;
    if(!c){
      if(remoteSleeper)this.quiltProfile=remoteSleeper.isKhlebushek?'khlebushek':remoteSleeper.isMetaKnight?'meta-knight':remoteSleeper.isPigeon?'pigeon':'kirby';
      // Use the existing online actor/bed lock; no new network messages.
      const breadLeaving=remoteSleeper?.isKhlebushek&&this.remoteWasWaking&&remoteSleeper.state==='Walk';
      if(remoteSleeper?.state==='Wake'||breadLeaving){
        if(!this.remoteWasWaking){this.remoteWakeElapsed=0;this.wakeQuiltLift=this.quiltLift;this.wakeQuiltFold=this.quiltFold;}
        this.remoteWasWaking=true;this.remoteWakeElapsed+=dt;
        if(remoteSleeper?.isKhlebushek)this.pullQuiltAside(this.remoteWakeElapsed);else this.uncover(this.remoteWakeElapsed);
        return;
      }
      this.remoteWasWaking=false;
      if(remoteSleeper?.state==='Sleep')this.quiltSize=Math.min(1,remoteSleeper.actor.scale.x);
      if(remoteSleeper?.isKhlebushek&&remoteSleeper.state==='Sleep'){
        this.remoteBreadSleep+=dt;
        this.pullQuiltOver(this.remoteBreadSleep);
        return;
      }
      this.remoteBreadSleep=0;
      const occupied=remoteSleeper?.state==='Sleep'&&remoteSleeper.actor.position.distanceToSquared(this.bed())<.64;
      const target=occupied?1:0,blend=1-Math.exp(-dt*7);
      this.quiltLift=T.MathUtils.lerp(this.quiltLift,target,blend);
      if(Math.abs(this.quiltLift-target)<.001)this.quiltLift=target;
      this.quiltFold=T.MathUtils.lerp(this.quiltFold,target*this.coverFold,blend);
      if(Math.abs(this.quiltFold-target*this.coverFold)<.001)this.quiltFold=target*this.coverFold;
      this.quiltPose(this.quiltLift,this.quiltFold);
      return;
    }
    this.elapsed+=dt;const t=this.elapsed;this.clearQuiltGesture();
    if(this.waking&&c.isKhlebushek){this.breadWake(c,t,dt);return;}
    c.mixer.update(dt);
    if(this.waking){
      this.uncover(t);
      const u=T.MathUtils.smoothstep(t,.5,.95),door=this.door();
      c.actor.position.lerpVectors(this.from,door,u);
      c.actor.position.y=T.MathUtils.lerp(this.from.y,door.y,T.MathUtils.smoothstep(t,.7,.95));
      c.actor.quaternion.slerpQuaternions(this.fromRotation,new T.Quaternion(),T.MathUtils.smoothstep(t,.32,.55));
      c.animationRoot.parent!.scale.setScalar(T.MathUtils.lerp(this.wakeScale,1,T.MathUtils.smoothstep(t,.7,.95)));c.animationRoot.scale.setScalar(1);
      if(!c.isKhlebushek)for(const side of ['Left','Right']){const eye=c.actor.getObjectByName(`${side}_eyelid_pivot`);if(eye)eye.scale.y=1;}
      if(t>=.95){restoreRider(c);this.group.scale.setScalar(1);c.actor.position.copy(this.door());c.yaw=0;c.actor.rotation.set(0,0,0);c.setActivity('Idle');this.sleeper=undefined;}
      return;
    }
    // Fold down during the approach, then pull up over Kirby, leaving his face free.
    this.quiltSize=Math.min(1,c.actor.scale.x);
    let tug=0;
    if(c.isKhlebushek)tug=this.pullQuiltOver(t);
    else{
      const cover=ease(t,.8,1.55);
      this.quiltLift=cover;this.quiltFold=ease(t,0,.45)*(1-cover)+this.coverFold*cover;
      this.quiltPose(this.quiltLift,this.quiltFold);
    }
    this.fit(c,T.MathUtils.smoothstep(t,0,1));
    const bed=this.bed(),sleepRotation=c.isMetaKnight||c.isKhlebushek?new T.Quaternion():c.isPigeon?new T.Quaternion().setFromEuler(new T.Euler(0,BED_PIGEON_REST.yaw,0)):new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),BED_REST.pitch);
    const u=T.MathUtils.smoothstep(t,0,1);c.actor.position.lerpVectors(this.from,bed,u);c.actor.quaternion.slerpQuaternions(this.fromRotation,sleepRotation,u);
    if(tug>0)this.holdQuilt(tug);
    if(t>=1){awardFirst(c,'sleep');if(!c.isKhlebushek){for(const side of ['Left','Right']){const eye=c.actor.getObjectByName(`${side}_eyelid_pivot`);if(eye)eye.scale.y=.06;}c.animationRoot.scale.setScalar(1+.008*Math.sin(t*4));}}
    if(this.wakeRequested&&t>=1)this.wake();
  }
  constrain(p:T.Vector3,size:number){
    this.dogHouse.constrain(p,.6*size);
    const s=this.group.scale.x,x=p.x-HOME_SITE.x,z=p.z-HOME_SITE.z,r=.6*size,hx=5.3*s,hz0=4.5*s,hz1=3.4*s;
    if(Math.abs(x)<hx+r && z>-hz0-r && z<hz1+r){const ds=[x+hx+r,hx+r-x,z+hz0+r,hz1+r-z],side=ds.indexOf(Math.min(...ds));if(side<2)p.x=HOME_SITE.x+(side===0?-hx-r:hx+r);else p.z=HOME_SITE.z+(side===2?-hz0-r:hz1+r);}
  }
}
