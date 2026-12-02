import type {StarfallState} from './starfall';
import {PushRoll,applyPushArms,pushClip,PUSH_HIT,PUSH_DURATION} from './push-motion';
import {PUSH_COOLDOWN_MS} from './push-target';
import type { ScoreAction } from './score';
import { EmotePose, type PlayerEmote } from './emotes';
import { AnimationAction, AnimationClip, AnimationMixer, Group, LoopOnce, LoopRepeat, Object3D, PropertyBinding, Quaternion, Vector3 } from 'three';
import { constrainToMeadow } from './world-bounds';
import { MAX_BODY_SIZE, MIN_BODY_SIZE } from './body-size';
import { FruitSpeedBoost } from './fruit-speed';
import { Flight, JUMP_SECONDS, flightClip, swimClip, flightCloud, updateFlightCloud } from './flight';
import {PIGEON_CLIP_BY_NAME, type PigeonClipName} from './pigeon-clips';
import {META_KNIGHT_CLIP_BY_NAME, type MetaKnightClipName} from './meta-knight-clips';
import {isPigeonGait,pigeonGaitRate,type PigeonGait} from './pigeon-locomotion';
import {MetaKnightPlayerDash,PLAYER_KNIGHT_DASH} from './meta-knight-player-dash';
import {MetaKnightBattleMotion} from './meta-knight-battle-motion';
import {MetaKnightDashSparks} from './meta-knight-dash-sparks';
import {MetaKnightBladeGlow} from './meta-knight-blade-glow';
import {DuelDazedPose} from './duel-dazed-pose';
import {PigeonFlightWings} from './pigeon-flight-wings';
import {PigeonDashMotion,pigeonDashTravel} from './pigeon-dash-motion';
import {MetapidgiePlayerDashFx} from './metapidgie-player-dash-fx';
import type {Camera} from 'three';
import {KirbyDashMotion} from './kirby-dash-motion';
import {FruitEatingPose} from './fruit-eating';
import {TURN_RATE} from './movement-input';
import {khlebushekClip,KhlebushekOverlay,setupKhlebushekCarry} from './khlebushek';

export type Input = { forward: boolean; backward?: boolean; left: boolean; right: boolean; jump?: boolean; jumpPressed?:boolean; dashPressed?:boolean; attack?: boolean; attackPressed?:boolean; eat?: boolean; steer?: number; moveYaw?:number; movementMultiplier?:number };

export class CharacterController {
  readonly actor = new Group();
  readonly mixer: AnimationMixer;
  readonly actions = new Map<string, AnimationAction>();
  readonly isPigeon: boolean;
  readonly isMetaKnight: boolean;
  readonly isKhlebushek: boolean;
  /** Native rigs supply their own poses instead of the original Kirby overlays. */
  readonly hasNativeAnimations: boolean;
  readonly fruitEating: FruitEatingPose;
  state = 'Idle';
  swimming = false;
  surfaceY = 0;
  positionConstraint?: (position: Vector3, size: number) => void;
  private constrainPosition() { (this.positionConstraint ?? constrainToMeadow)(this.actor.position, this.actor.scale.x); }
  yaw = 0;
  private active?: AnimationAction;
  private emotion?:Pick<EmotePose,'elapsed'|'clear'|'update'>&{kind:PlayerEmote};
  private readonly gaitFrom=new Vector3();
  private gaitFrame?:{state:PigeonGait;rate:number;mixerTime:number};
  startEmote(kind:PlayerEmote){
    if(kind==='Peck'&&(!this.isPigeon||this.state!=='Idle'))return false;
    if(this.emotion || this.flight.active || this.swimming || !['Idle','Run','WalkBackward','RotateLeft','RotateRight'].includes(this.state))return false;
    this.setActivity(kind);
    const duration=this.actions.get(kind)?.getClip().duration;
    this.emotion=this.hasNativeAnimations||kind==='Peck'?{kind,elapsed:0,clear(){},update(dt:number){this.elapsed+=dt;return this.elapsed>=(duration??2.4);}}:new EmotePose(kind,this.animationRoot);
    return true;
  }
  readonly flight = new Flight();
  readonly playerDash = new MetaKnightPlayerDash();
  /** Compatibility alias for the sword dash callers; every rig shares the press rules. */
  readonly knightDash = this.playerDash;
  private pigeonDashMotion?:PigeonDashMotion;
  private metapidgieDashFx?:MetapidgiePlayerDashFx;
  private metapidgieAbilityDash=false;
  setMetapidgieAbilityDash(active:boolean){this.metapidgieAbilityDash=active;}
  updateMetapidgieDashFx(dt:number,camera:Camera){
    const active=this.state==='Dash'||this.metapidgieAbilityDash;
    if(active&&this.isPigeon&&this.actor.getObjectByName('Metapidgie_beak_tip'))this.metapidgieDashFx??=new MetapidgiePlayerDashFx(this.actor);
    this.metapidgieDashFx?.update(active,dt,camera);
  }
  private kirbyDashMotion?:KirbyDashMotion;
  clearKirbyDashPose(){this.kirbyDashMotion?.clear();}
  updateKirbyDashVisual(){
    if(this.hasNativeAnimations)return;
    if(this.playerDash.charge>0||this.state==='Dash')this.kirbyDashMotion??=new KirbyDashMotion(this.animationRoot);
    this.kirbyDashMotion?.apply(this.playerDash.charge,this.playerDash.progress,this.state==='Dash');
  }
  clearPigeonDashPose(){this.pigeonDashMotion?.clear();}
  updatePigeonDashVisual(charge=this.playerDash.charge,progress=this.playerDash.progress,active=this.state==='Dash'){
    if(!this.isPigeon)return;
    if(charge>0||active)this.pigeonDashMotion??=new PigeonDashMotion(this.animationRoot.parent!,this.actions.get('Fly')!.getClip());
    this.pigeonDashMotion?.apply(charge,progress,active);
  }
  private dashMotion?:MetaKnightBattleMotion;
  private dashSparks?:MetaKnightDashSparks;
  private bladeGlow?:MetaKnightBladeGlow;
  private pigeonFlightWings?:PigeonFlightWings;
  clearPigeonFlightWings(){this.pigeonFlightWings?.clear();}
  updatePigeonFlightWings(flying=this.flight.active&&(this.state==='Fly'||this.airPush!==undefined)){
    if(!this.isPigeon)return;
    if(flying)this.pigeonFlightWings??=new PigeonFlightWings(this.animationRoot.parent!,this.actions.get('Fly')!.getClip());
    this.pigeonFlightWings?.update(this.mixer.time,flying);
  }
  private duelDazedPose?:DuelDazedPose;
  private khlebushekDaze?:{clip:AnimationClip;seated:KhlebushekOverlay;face:KhlebushekOverlay;since?:number;last?:number};
  clearDuelDazedPose(){this.duelDazedPose?.clear();this.khlebushekDaze?.face.clear();this.khlebushekDaze?.seated.clear();}
  updateDuelDazedPose(now:number,dazed:boolean,seat=true){
    if(this.khlebushekDaze){
      this.clearDuelDazedPose();
      const pose=this.khlebushekDaze;
      if(!dazed){
        if(pose.since!==undefined&&pose.last!==undefined&&now-pose.last<150){
          const held=(pose.last-pose.since)/1000;
          (seat?pose.seated:pose.face).apply(held%pose.clip.duration,Math.min(1,held/.15)*(1-Math.max(0,now-pose.last)/150));
        }else pose.since=undefined;
        return;
      }
      if(pose.since===undefined||pose.last!==undefined&&now-pose.last>500)pose.since=now;
      pose.last=now;
      const elapsed=Math.max(0,(now-pose.since)/1000);
      (seat?pose.seated:pose.face).apply(elapsed%pose.clip.duration,Math.min(1,elapsed/.15));
      return;
    }
    if(!dazed){this.clearDuelDazedPose();return;}
    this.duelDazedPose??=new DuelDazedPose(this.actor,this.isMetaKnight?'meta-knight':this.isPigeon?'pigeon':'kirby');this.duelDazedPose.apply(now,seat);
  }
  clearKnightDashPose(){this.dashMotion?.clear();}
  updateKnightBladeGlow(now=this.mixer.time*1000,charged=this.state==='Dash'||this.state==='Push',visible=true){this.bladeGlow?.update(now,charged,visible);}
  updateKnightDashVisual(){
    this.updateKnightBladeGlow();
    const active=this.isMetaKnight&&this.state==='Dash';
    if(active){
      this.dashMotion??=new MetaKnightBattleMotion(this.actor);
      this.dashSparks??=new MetaKnightDashSparks(this.actor.getObjectByName('Galaxia')!);
      this.dashMotion.applyThrust();
    }
    this.dashSparks?.update(this.mixer.time*1000,active);
  }
  disposeEffects(){this.metapidgieDashFx?.dispose();this.metapidgieDashFx=undefined;this.clearKirbyDashPose();this.kirbyDashMotion=undefined;this.fruitEating.dispose();this.clearKnightDashPose();this.dashSparks?.dispose();this.dashSparks=undefined;this.bladeGlow?.dispose();this.bladeGlow=undefined;this.duelDazedPose?.dispose();this.duelDazedPose=undefined;this.pigeonFlightWings?.dispose();this.pigeonFlightWings=undefined;this.pigeonDashMotion?.dispose();this.pigeonDashMotion=undefined;}
  readonly roll=new PushRoll();
  takePush(dx:number,dz:number){if(this.roll.active)return false;this.setActivity('Roll');this.roll.start(dx,dz,this.surfaceY);return true;}
  readonly cloud = flightCloud();
  private jumpWasHeld = false;
  private attackElapsed: number | undefined;
  private airPush:number|undefined;
  private airPose:{arm:Object3D;p:Vector3;q:Quaternion}[]=[];
  private clearAirPose(){for(const p of this.airPose){p.arm.position.copy(p.p);p.arm.quaternion.copy(p.q);}this.airPose=[];}
  private pushReady = 0;
  get pushAvailable(){return this.pushReady<=0&&!this.roll.active&&!this.playerDash.active&&this.eatElapsed===undefined&&(this.flight.active||this.attackElapsed===undefined);}
  get jumpAvailable(){return !this.roll.active&&!this.playerDash.active&&this.eatElapsed===undefined&&(this.flight.active||this.attackElapsed===undefined)&&this.flight.canPress;}
  get dashAvailable(){return !this.roll.active&&(!this.swimming||this.flight.active)&&this.eatElapsed===undefined&&this.attackElapsed===undefined&&this.airPush===undefined&&this.playerDash.cooldown===0&&!this.playerDash.active;}
  private pushArmed = false;
  private readonly pushArms:{arm:Object3D;q:Quaternion;p:Vector3;side:number}[]=[];
  private attackWasHeld = false;
  attackHit = false;
  eatBite = false;
  eatPull = false;
  private eatElapsed: number | undefined;
  private eatWasHeld = false;
  fruitsEaten = 0;
  bonusPoints=0;
  eventPoints=0;
  skyCheckpoint=0;
  mountainCheckpoint=0;
  festival?:StarfallState;
  readonly achievements=new Set<ScoreAction>();
  starBlessed = false;
  starRemaining = 0;
  collectedCrumbRemainder=0;
  starCooldown = 0;
  activateStarPower(){this.starRemaining=30;}
  private flightBoost = 1;
  readonly fruitBoost = new FruitSpeedBoost();
  // Keep the size used for speed when the fountain changes only the body.
  private movementScale?: number;
  private growth?: { from: number; to: number; speedFrom: number; speedTo: number; elapsed: number };
  private duelSize?:{body:number;speed:number};
  beginDuel(){if(this.duelSize)return;const body=this.savedSize,speed=this.savedSpeedSize;this.resizeTo(1,true);this.duelSize={body,speed};}
  endDuel(){const saved=this.duelSize;if(!saved)return;this.duelSize=undefined;this.resizeTo(saved.body,true);this.restoreMovementSpeed(saved.speed);this.actor.visible=true;}
  get savedSize() { return this.duelSize?.body ?? this.growth?.to ?? this.actor.scale.x; }
  get sizeSpeedMultiplier() { return Math.max(1, this.movementScale ?? this.actor.scale.x); }
  get savedSpeedSize() { return this.duelSize?.speed ?? this.growth?.speedTo ?? this.movementScale ?? this.actor.scale.x; }
  restoreMovementSpeed(size: number) { this.movementScale = Math.max(MIN_BODY_SIZE, size); }
  shrink(amount:number){
    if(amount<=0)return;
    this.movementScale ??= this.actor.scale.x;
    const floor=(size:number)=>Math.max(MIN_BODY_SIZE,size-amount);
    this.actor.scale.setScalar(floor(this.actor.scale.x));
    if(this.growth){this.growth.from=floor(this.growth.from);this.growth.to=floor(this.growth.to);}
  }
  resizeTo(size:number,immediate=false){
    const to=Math.min(MAX_BODY_SIZE,Math.max(MIN_BODY_SIZE,size));
    if(immediate){this.growth=undefined;this.actor.scale.setScalar(to);this.movementScale=to;return;}
    if(Math.abs(this.savedSize-to)<.001)return;
    this.growth={from:this.actor.scale.x,to,speedFrom:this.movementScale??this.actor.scale.x,speedTo:to,elapsed:0};
  }
  eatFruit() {
    this.fruitBoost.eat();
    this.fruitsEaten++;
    // Swallowing finishes the action; the unused Eat tail must not lock controls.
    this.eatElapsed = undefined;
  }
  readonly animationRoot: Object3D;
  private readonly khlebushekClips=new Map<string,NonNullable<ReturnType<typeof khlebushekClip>>>();
  get speed() { return this.duelSize?6.8:6.8 * this.sizeSpeedMultiplier * this.fruitBoost.multiplier * (this.starRemaining > 0 ? 2 : 1); }
  get backwardSpeed() { return this.duelSize?2.8:1.65 * this.sizeSpeedMultiplier * this.fruitBoost.multiplier * (this.starRemaining > 0 ? 2 : 1); }

  constructor(model: Object3D, clips: AnimationClip[]) {
    let pigeon=false,metaKnight=false;
    model.traverse(node=>{if(node.userData.character==='pigeon')pigeon=true;if(node.userData.character==='meta-knight')metaKnight=true;});
    this.isPigeon=pigeon;
    this.isMetaKnight=metaKnight;
    this.isKhlebushek=model.userData.character==='khlebushek';
    this.hasNativeAnimations=pigeon||metaKnight||this.isKhlebushek;
    this.actor.add(model);
    const eat=clips.find(clip=>clip.name==='Eat');
    this.fruitEating=new FruitEatingPose(this.actor,this.isKhlebushek?'khlebushek':metaKnight?'meta-knight':pigeon?'pigeon':'kirby',this.isKhlebushek&&eat?new KhlebushekOverlay(this.actor,eat,'face'):undefined);
    this.actor.add(this.cloud);
    this.mixer = new AnimationMixer(model);
    // Scene and root share a GLB name; GLTFLoader renames the animated node Kirby_1.
    // Find the actual target via animation bindings instead of a display name.
    const rootTrack = clips.find(clip => clip.name === 'RotateLeft')?.tracks.find(track => {
      const binding = PropertyBinding.parseTrackName(track.name);
      const target = PropertyBinding.findNode(model, binding.nodeName);
      return binding.propertyName === 'quaternion' && target instanceof Object3D && (target === model || target.parent === model);
    });
    if (!rootTrack) throw new Error('Не найден анимированный корень персонажа');
    const root = PropertyBinding.findNode(model, PropertyBinding.parseTrackName(rootTrack.name).nodeName);
    if (!(root instanceof Object3D)) throw new Error('Некорректный корень персонажа');
    this.animationRoot = root;
    if(this.isKhlebushek){
      setupKhlebushekCarry(this.actor,clips.find(c=>c.name==='CarryBread')!);
      const clip=clips.find(c=>c.name==='DuelDazed')!;
      this.khlebushekDaze={clip,seated:new KhlebushekOverlay(model,clip,'dazed'),face:new KhlebushekOverlay(model,clip,'face')};
    }
    for (const source of clips) {
      if(source.name==='Attack'&&!this.isMetaKnight)continue;
      const metadata=this.isKhlebushek?khlebushekClip(source):undefined;
      if(metadata)this.khlebushekClips.set(source.name,metadata);
      const clip = source.clone();
      if(source.name==='Jump'&&!this.hasNativeAnimations){
        // The controller owns the ballistic height; keep only the authored jump pose.
        const rate=JUMP_SECONDS/clip.duration;
        clip.duration=JUMP_SECONDS;
        for(const track of clip.tracks){
          for(let i=0;i<track.times.length;i++)track.times[i]*=rate;
          const binding=PropertyBinding.parseTrackName(track.name);
          if(binding.propertyName==='position'&&PropertyBinding.findNode(model,binding.nodeName)===this.animationRoot)track.values.fill(0);
        }
      }
      // Heading belongs to the game actor. Strip the GLB root yaw from ALL clips
      // so returning to Run/Idle never undoes a completed 90-degree turn.
      clip.tracks = clip.tracks.filter(track => {
        const binding = PropertyBinding.parseTrackName(track.name);
        return binding.propertyName !== 'quaternion' || PropertyBinding.findNode(model, binding.nodeName) !== this.animationRoot;
      });
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
    const idleClip=clips.find(c=>c.name==='Idle')!;
    if(!this.hasNativeAnimations)this.actions.set('Fly',this.mixer.clipAction(flightClip(idleClip,model)));
    if(!this.hasNativeAnimations)this.actions.set('Push',this.mixer.clipAction(pushClip(idleClip,model)));
    for(const [label,side] of [['Left',-1],['Right',1]] as const){
      const arm=model.getObjectByName(`${label}_shoulder`);if(!arm)continue;
      const rotation=idleClip.tracks.find(track=>track.name===arm.name+'.quaternion');
      const position=idleClip.tracks.find(track=>track.name===arm.name+'.position');
      this.pushArms.push({arm,side,q:rotation?new Quaternion().fromArray(Array.from(rotation.values).slice(0,4)):arm.quaternion.clone(),p:position?new Vector3().fromArray(Array.from(position.values).slice(0,3)):arm.position.clone()});
    }
    for (const name of ['Idle', 'Run', 'RotateLeft', 'RotateRight', 'WalkBackward', 'Jump', 'Push', 'Eat']) {
      if (!this.actions.has(name)) throw new Error(`В модели отсутствует анимация ${name}`);
    }
    if(!this.hasNativeAnimations)this.actions.set('Swim',this.mixer.clipAction(swimClip(clips.find(c=>c.name==='Idle')!,model)));
    if(!this.isKhlebushek){const dash=this.actions.get('Fly')!.getClip().clone();dash.name='Dash';this.actions.set('Dash',this.mixer.clipAction(dash));}
    this.play('Idle');
    if(this.isMetaKnight){this.bladeGlow=new MetaKnightBladeGlow(this.actor.getObjectByName('Galaxia')!);this.updateKnightBladeGlow();}
  }

  private play(name: string) {
    if (this.active && this.state === name) return;
    const next = this.actions.get(name)!;
    const clip=next.getClip(),gameDuration=this.isKhlebushek?(name==='Jump'?JUMP_SECONDS:name==='Dash'?PLAYER_KNIGHT_DASH.duration:name==='Roll'?.95:undefined):undefined;
    next.reset().setEffectiveTimeScale(gameDuration?clip.duration/gameDuration:name==='Run'&&!this.isPigeon?2:1).setEffectiveWeight(1);
    const nativeClip=this.isKhlebushek?this.khlebushekClips.get(name):this.isPigeon?PIGEON_CLIP_BY_NAME[name as PigeonClipName]:this.isMetaKnight?META_KNIGHT_CLIP_BY_NAME[name as MetaKnightClipName]:undefined;
    const turning = this.hasNativeAnimations ? !(nativeClip?.loop??true) : name === 'Push' || name === 'Eat' || name === 'Jump';
    next.setLoop(turning ? LoopOnce : LoopRepeat, turning ? 1 : Infinity);
    next.clampWhenFinished = turning;
    next.fadeIn(.12).play();
    if(this.active!==next)this.active?.fadeOut(.12);
    this.active = next;
    this.state = name;
  }
  private replayPush() {
    const next = this.actions.get('Push')!;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
    next.setLoop(LoopOnce, 1);
    next.clampWhenFinished = true;
    next.fadeIn(.05).play();
    if (this.active !== next) this.active?.fadeOut(.05);
    this.active = next;
    this.state = 'Push';
  }
  private beginPush(input: Input) {
    // Galaxia reaches the target after the lunge's windup, at PUSH_HIT.
    this.attackHit = !this.isMetaKnight&&!this.isKhlebushek;
    this.pushArmed = this.isMetaKnight||this.isKhlebushek;
    this.pushReady = PUSH_COOLDOWN_MS / 1000;
    this.attackElapsed = 0;
    if (!this.hasNativeAnimations && (input.forward || input.backward)) this.state = 'Push';
    else this.replayPush();
  }

  private locomotion(input: Input) {
    if(this.swimming)return 'Swim';
    if (input.forward === !!input.backward) return 'Idle';
    return input.forward ? 'Run' : 'WalkBackward';
  }

  setActivity(name:string,useAuthoredClip=false) {
    this.metapidgieAbilityDash=false;
    this.clearKirbyDashPose();
    this.clearPigeonDashPose();
    this.fruitEating.clear();
    this.clearPigeonFlightWings();
    this.clearDuelDazedPose();
    this.clearKnightDashPose();this.knightDash.cancel();this.dashSparks?.update(0,false);
    this.clearAirPose();this.airPush=undefined;
    this.roll.reset();
    this.emotion?.clear();this.emotion=undefined;
    this.flight.reset();this.cloud.visible=false;
    this.attackElapsed=this.eatElapsed=undefined;this.attackHit=false;this.pushArmed=false;
    this.play((useAuthoredClip||this.hasNativeAnimations||name==='Fly'||name==='Jump')&&this.actions.has(name)?name:'Idle');this.state=name;
    this.animationRoot.rotation.set(0,0,0);this.animationRoot.scale.setScalar(1);
  }

  /** Ride physics supplies phase, so the squash and landing meet the moving support. */
  sampleActivity(name:string,phase:number,dt:number){
    const action=this.actions.get(name);
    if(action&&this.active===action){action.paused=true;action.time=phase*action.getClip().duration;}
    this.mixer.update(dt);
  }

  get authoredPhase(){
    return this.active&&this.khlebushekClips.get(this.state)?.loop===false
      ?Math.max(0,Math.min(1,this.active.time/this.active.getClip().duration)):undefined;
  }

  private move(dt: number, input: Input, factor = 1) {
    if(this.swimming)factor*=.55;
    factor*=input.movementMultiplier??1;
    const direction = Number(input.forward) - Number(!!input.backward);
    const speed = direction > 0 ? this.speed : this.backwardSpeed;
    const yaw=input.moveYaw??this.yaw;
    this.actor.position.x += Math.sin(yaw) * speed * direction * dt * factor;
    this.actor.position.z += Math.cos(yaw) * speed * direction * dt * factor;
  }

  /** Winged native characters fly with their wings; Kirby keeps his flight puffs. */
  updateFlightVisual(levitating=this.flight.levitating){
    if(this.hasNativeAnimations||this.state==='Dash')this.cloud.visible=false;
    else updateFlightCloud(this.cloud,this.flight,levitating);
  }

  /** Native stance travel determines cadence, including size and boosts. */
  syncPigeonLocomotion(dt:number,distance:number){
    if(!(this.isPigeon||this.isKhlebushek)||this.flight.active||this.swimming||!isPigeonGait(this.state))return false;
    const model=this.animationRoot.parent;
    const visualScale=this.actor.scale.x*(model&&model!==this.actor?model.scale.x:1);
    const action=this.actions.get(this.state)!;
    const stride=this.khlebushekClips.get(this.state)?.strideDistance;
    action.setEffectiveTimeScale(stride?(dt>0?distance*action.getClip().duration/(dt*Math.abs(stride)*visualScale):0):pigeonGaitRate(this.state,distance,dt,visualScale));
    return true;
  }

  private advanceGroundMixer(dt:number){
    if((this.isPigeon||this.isKhlebushek)&&isPigeonGait(this.state)){
      this.constrainPosition();
      const distance=Math.hypot(this.actor.position.x-this.gaitFrom.x,this.actor.position.z-this.gaitFrom.z);
      if(this.syncPigeonLocomotion(dt,distance)){
        this.gaitFrame={state:this.state,rate:this.actions.get(this.state)!.getEffectiveTimeScale(),mixerTime:this.mixer.time+dt};
      }
    }
    this.mixer.update(dt);
  }

  /** Correct the current gait after walls or deck movement resolve the actor position. */
  finishPigeonGroundMovement(dt:number,previousX:number,previousZ:number){
    const frame=this.gaitFrame;this.gaitFrame=undefined;
    if(dt<=0||!(this.isPigeon||this.isKhlebushek)||!isPigeonGait(this.state)||this.flight.active||this.swimming)return;
    const action=this.actions.get(this.state)!;
    const consumed=frame&&frame.state===this.state&&Math.abs(frame.mixerTime-this.mixer.time)<1e-8?frame.rate:action.getEffectiveTimeScale();
    const distance=Math.hypot(this.actor.position.x-previousX,this.actor.position.z-previousZ);
    this.syncPigeonLocomotion(dt,distance);
    const correction=(action.getEffectiveTimeScale()-consumed)*dt,duration=action.getClip().duration;
    if(Math.abs(correction)>1e-9){
      action.time=((action.time+correction)%duration+duration)%duration;
      this.mixer.update(0);
    }
  }

  private updateGrowth(dt:number){
    const g=this.growth;if(!g)return;
    g.elapsed+=dt;
    const t=Math.min(1,g.elapsed/.45),blend=t*t*(3-2*t);
    this.actor.scale.setScalar(g.from+(g.to-g.from)*blend);
    this.movementScale=g.speedFrom+(g.speedTo-g.speedFrom)*blend;
    if(t===1){this.actor.scale.setScalar(g.to);this.growth=undefined;}
  }

  /** A mount moves the actor while its native pose and growth continue. */
  updateActivity(dt:number){
    this.clearKirbyDashPose();
    this.clearPigeonDashPose();
    this.fruitEating.clear();
    this.clearPigeonFlightWings();
    this.clearDuelDazedPose();
    this.clearKnightDashPose();this.knightDash.tick(dt);
    this.updateGrowth(dt);this.pushReady=Math.max(0,this.pushReady-dt);
    this.mixer.update(dt);
    this.updateKnightDashVisual();
  }

  update(dt: number, input: Input) {
    this.clearKirbyDashPose();
    this.clearPigeonDashPose();
    this.fruitEating.clear();
    this.clearPigeonFlightWings();
    this.updateKnightBladeGlow((this.mixer.time+dt)*1000);
    this.clearDuelDazedPose();
    this.clearKnightDashPose();this.knightDash.tick(dt);
    this.dashSparks?.update(0,false);
    this.gaitFrame=undefined;
    this.clearAirPose();
    this.roll.clearPose();
    this.updateGrowth(dt);
    this.constrainPosition();
    this.gaitFrom.copy(this.actor.position);
    this.attackHit = false;
    this.eatBite = false;
    this.eatPull = false;
    if(this.roll.active){this.mixer.update(dt);if(this.roll.update(dt,this.actor,this.surfaceY)){if(!this.hasNativeAnimations)this.roll.applyPose(this.animationRoot,this.yaw);}else this.play('Idle');this.constrainPosition();return;}
    if(this.emotion){
      this.emotion.clear();
      if(input.forward || input.backward || input.left || input.right || input.steer || input.jump || input.dashPressed || input.attack || input.eat){if(this.emotion.kind==='Peck')this.actions.get('Peck')!.stop();this.emotion=undefined;this.play('Idle');}
      else {
        this.mixer.update(dt);
        const emote=this.emotion;
        if(emote.kind==='Fear' && emote.elapsed<.3){const step=Math.min(dt,.3-emote.elapsed)*2*this.actor.scale.x;this.actor.position.x-=Math.sin(this.yaw)*step;this.actor.position.z-=Math.cos(this.yaw)*step;this.constrainPosition();}
        if(emote.update(dt)){emote.clear();this.emotion=undefined;this.play('Idle');}
        return;
      }
    }
    this.pushReady = Math.max(0, this.pushReady - dt);
    const eatPressed = !!input.eat && !this.eatWasHeld;
    this.eatWasHeld = !!input.eat;
    const attackPressed = !!input.attackPressed || !!input.attack && !this.attackWasHeld;
    this.attackWasHeld = !!input.attack;
    const jumpPressed = !!input.jumpPressed || !!input.jump && !this.jumpWasHeld;
    this.jumpWasHeld = !!input.jump;
    if(jumpPressed && this.flight.active)this.flight.press();
    if(!this.knightDash.active&&this.flight.active&&attackPressed&&this.pushReady<=0){
      this.attackHit=!this.isMetaKnight&&!this.isKhlebushek;this.pushArmed=this.isMetaKnight||this.isKhlebushek;this.pushReady=PUSH_COOLDOWN_MS/1000;this.airPush=0;
      if(this.hasNativeAnimations)this.replayPush();
    }
    if (!this.flight.active && this.eatElapsed === undefined && attackPressed && this.pushReady <= 0) this.beginPush(input);
    if (!this.flight.active && this.attackElapsed === undefined && this.eatElapsed === undefined) {
      if (eatPressed) {
        this.play('Eat');
        this.eatElapsed = 0;
      } else if (jumpPressed) {
        this.play('Jump');
        this.flightBoost = this.starRemaining > 0 ? 2 : 1;
        this.flight.press();
      }
    }
    if(input.dashPressed&&this.playerDash.press(this.dashAvailable)){
      if(!this.flight.active){this.flight.press();this.flightBoost=this.starRemaining>0?2:1;}
      this.flight.sustain();
      this.play('Dash');
    }
    if(this.knightDash.active){
      const previous=this.playerDash.progress,step=this.playerDash.step(dt);
      const distance=(!this.isMetaKnight?(pigeonDashTravel(this.playerDash.progress)-pigeonDashTravel(previous))*PLAYER_KNIGHT_DASH.distance:step*PLAYER_KNIGHT_DASH.distance/PLAYER_KNIGHT_DASH.duration)*this.sizeSpeedMultiplier;
      this.actor.position.x+=Math.sin(this.yaw)*distance;this.actor.position.z+=Math.cos(this.yaw)*distance;
      this.flight.update(dt);this.actor.position.y=this.surfaceY+this.flight.height*Math.max(1,this.actor.scale.x)*this.flightBoost;
      this.updateFlightVisual();this.mixer.update(dt);
      if(!this.knightDash.active)this.play(this.flight.active?'Fly':this.locomotion(input));
      this.constrainPosition();this.updateKnightDashVisual();this.updatePigeonDashVisual();this.updateKirbyDashVisual();return;
    }
    if(!this.isPigeon)this.actions.get('Run')!.setEffectiveTimeScale(input.forward && !input.backward ? 2 : 1);
    if (this.eatElapsed !== undefined) {
      const previous = this.eatElapsed;
      this.eatElapsed += dt;
      this.eatBite = previous < .95 && this.eatElapsed >= .95;
      this.eatPull = previous < .18 && this.eatElapsed >= .18;
      this.mixer.update(dt);
      if (this.eatElapsed >= this.actions.get('Eat')!.getClip().duration - 1e-6) {
        this.eatElapsed = undefined;
        this.play(this.locomotion(input));
      }
    } else if (this.attackElapsed !== undefined) {
      const previous = this.attackElapsed;
      this.attackElapsed += dt;
      if(this.pushArmed && previous < PUSH_HIT && this.attackElapsed >= PUSH_HIT){this.attackHit=true;this.pushArmed=false;}
      const steering=input.steer!==undefined?Math.max(-1,Math.min(1,input.steer)):Number(input.left)-Number(input.right);
      if(steering){this.yaw+=steering*TURN_RATE*dt;this.actor.rotation.y=this.yaw;}
      this.move(dt, input);
      const moving=!!(input.forward||input.backward);
      if(!this.hasNativeAnimations && moving && this.active!==this.actions.get('Run') && this.active!==this.actions.get('WalkBackward')){this.play(this.locomotion(input));this.state='Push';}
      this.mixer.update(dt);
      if(moving && !this.hasNativeAnimations)applyPushArms(this.pushArms,this.attackElapsed);
      if (this.attackElapsed >= this.actions.get('Push')!.getClip().duration - 1e-6) {
        this.attackElapsed = undefined;
        const next=this.locomotion(input);
        if(this.active===this.actions.get(next))this.state=next;else this.play(next);
      }
    } else if (this.flight.active) {
      if(this.hasNativeAnimations&&this.airPush!==undefined)this.play('Push');
      else if(this.flight.levitating)this.play('Fly');
      else if(this.state==='Push'){
        this.play('Jump');this.actions.get('Jump')!.time=this.actions.get('Jump')!.getClip().duration*.65;
      }
      this.yaw+=(input.steer ?? (Number(input.left)-Number(input.right)))*TURN_RATE*dt;
      this.actor.rotation.y=this.yaw;
      this.move(dt, this.flight.gliding?{...input,forward:true,backward:false}:input, .8);
      this.flight.update(dt);this.actor.position.y=this.surfaceY+this.flight.height*Math.max(1,this.actor.scale.x)*this.flightBoost;
      if(this.state==='Fly'&&!this.flight.levitating){
        this.play('Jump');
        this.actions.get('Jump')!.time=this.actions.get('Jump')!.getClip().duration*.65;
      }
      this.updateFlightVisual();
      this.mixer.update(dt);
      this.updatePigeonFlightWings();
      if(this.airPush!==undefined){const previous=this.airPush;this.airPush+=dt;if(this.pushArmed&&previous<PUSH_HIT&&this.airPush>=PUSH_HIT){this.attackHit=true;this.pushArmed=false;}if(!this.hasNativeAnimations){this.airPose=this.pushArms.map(({arm})=>({arm,p:arm.position.clone(),q:arm.quaternion.clone()}));applyPushArms(this.pushArms,this.airPush);}if(this.airPush>=PUSH_DURATION)this.airPush=undefined;}
      if(!this.flight.active){this.cloud.visible=false;this.airPush=undefined;this.pushArmed=false;this.play(this.locomotion(input));}
    } else {
      const steering=input.steer!==undefined?Math.max(-1,Math.min(1,input.steer)):Number(input.left)-Number(input.right);
      this.yaw+=steering*TURN_RATE*dt;
      this.actor.rotation.y=this.yaw;
      const motion=this.locomotion(input);
      this.play(motion==='Idle' && steering!==0 ? (steering>0?'RotateLeft':'RotateRight') : motion);
      if(this.state.startsWith('Rotate')) {
        const action=this.actions.get(this.state)!;
        // Native preview clips are one-shot; held steering keeps footwork cycling.
        const speed=Math.max(.35,Math.abs(steering));
        action.setLoop(LoopRepeat,Infinity).setEffectiveTimeScale(this.isKhlebushek?speed*1.25:2*speed*action.getClip().duration/.4);
      } else if(this.state==='Run'&&!this.isPigeon) {
        this.actions.get('Run')!.setEffectiveTimeScale(2);
      }
      this.move(dt, input);
      this.advanceGroundMixer(dt);
    }
    this.constrainPosition();
    this.updatePigeonDashVisual();
    this.updateKirbyDashVisual();
  }
}
