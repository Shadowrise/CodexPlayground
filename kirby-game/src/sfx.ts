import {t} from './i18n';
import {numberSound,type NumberSound} from './number-garden-sounds';
import {centipedeSound} from './centipede-sounds';
import {knightSound,KNIGHT_SOUND_RATE,type KnightSound} from './meta-knight-sounds';
import {COSMIC_SOUNDS,isCosmicSound} from './meta-knight-cosmic-sounds';
import {METEOR_SOUNDS,isMeteorSound} from './meta-knight-cosmic-meteor-sounds';
import {REFUGE_SOUNDS,isRefugeSound} from './meta-knight-cosmic-refuge-sounds';
import {COSMIC_SPIN_SOUNDS} from './meta-knight-cosmic-spin-sounds';
import {FINALE_SOUNDS} from './meta-knight-cosmic-finale-sounds';
import {gravityCrackleLoop} from './meta-knight-gravity-charge-state';
import type {CentipedeStage} from './centipede-event';
import { WaterSoundEvents, waterSamples } from './water-sounds';
import type { Emote, PlayerEmote } from './emotes';
import { SoundEvents, type SoundActor, type SoundKind } from './sound-events';
import { readAudioSettings, saveAudioSettings } from './audio-settings';
import type { CharacterController } from './controller';
import type { KirbyNpc } from './npcs';
import { footstepProfile } from './footsteps';
import {createSoundOutput} from './sound-output';
import {FLOWER_SOUND_SECONDS,MUSICAL_FLOWERS,validFlowerIndex} from './musical-flower-site';
import {loadPigeonEmoteBuffers,preloadPigeonEmoteSounds} from './pigeon-voice';

function T_smoothstep(value: number) {
  const t=Math.max(0,Math.min(1,value));
  return t*t*(3-2*t);
}

type PlayingVoice = {source: AudioBufferSourceNode; gain: GainNode; protected?:boolean};

export class SoundEffects {
  private context?: AudioContext;
  private prepared=false;
  private master?: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private readonly pigeonVoiceData=preloadPigeonEmoteSounds();
  private pigeonVoices?:Promise<Map<Emote,AudioBuffer>>;
  private pigeonVoiceToken=0;
  private pigeonSoundGeneration=0;
  // Fetch once while the menu loads; an unavailable effect must never block play.
  private readonly fruitBiteData=fetch(`${import.meta.env.BASE_URL}audio/apple-bite.wav`)
    .then(response=>response.ok?response.arrayBuffer():undefined).catch(()=>undefined);
  private readonly dogBarkData=fetch(`${import.meta.env.BASE_URL}audio/shiba-bark.wav`)
    .then(response=>response.ok?response.arrayBuffer():undefined).catch(()=>undefined);
  private readonly hawkCryData=fetch(`${import.meta.env.BASE_URL}audio/hawk-dash.ogg`)
    .then(response=>response.ok?response.arrayBuffer():undefined).catch(()=>undefined);
  private readonly flowerNoteData=fetch(`${import.meta.env.BASE_URL}audio/flower-bells.wav`)
    .then(response=>response.ok?response.arrayBuffer():undefined).catch(()=>undefined);
  private active = new Set<PlayingVoice>();
  private events = new SoundEvents();
  private waterEvents=new WaterSoundEvents();
  private enabled = true;
  private volume = .45;
  private npcEffectAfter = 0;
  private voiceAfter = 0;
  private wheelAfter = 0;
  private cheerAfter = 0;
  private rewardAfter = 0;
  private buzz?: {source: AudioBufferSourceNode;gain: GainNode};
  constructor(private button: HTMLButtonElement, slider: HTMLInputElement) {
    const saved = readAudioSettings('sounds', .45);
    this.enabled = saved.enabled;
    this.volume = saved.volume;
    button.addEventListener('click', () => {
      this.enabled = !this.enabled;
      saveAudioSettings('sounds', this.enabled, this.volume);
      if (this.enabled) this.start();
      else this.stopAll();
      this.sync();
    });
    slider.value = String(Math.round(this.volume * 100));
    slider.addEventListener('input', () => {
      this.volume = Number(slider.value) / 100;
      saveAudioSettings('sounds', this.enabled, this.volume);
      this.sync();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.stopAll(); void this.context?.suspend(); }
      else if (this.enabled) void this.context?.resume().catch(() => {});
    });
    this.sync();
  }
  /** Keep the browser's gesture permission without doing synthesis before paint. */
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        const {master,limiter}=createSoundOutput(this.context);
        this.master=master;limiter.connect(this.context.destination);
      }
      void this.context.resume().catch(() => { this.enabled = false; this.sync(); });
    } catch { this.enabled = false; this.sync(); }
  }
  start() {
    this.unlock();
    if (!this.enabled||!this.context) return;
    try {
      if (!this.prepared) {
        for (const kind of ['jump', 'attack', 'death', 'revive', 'grow', 'step'] as const) this.buffers.set(kind, this.synthesize(kind, 0));
        for (let i = 0; i < 4; i++) this.buffers.set(`voice${i}`, this.synthesize('voice', i));
        this.buffers.set('hello', this.synthesize('voice', 4));
        this.buffers.set('wheel',this.rideBuffer(false));
        this.buffers.set('cheer',this.rideBuffer(true));
        // One cached phrase follows the gesture: cheerful Wii, then Hello.
        // A single protected source cannot lose the second word to voice limits.
        const intro=this.buffers.get('cheer')!,hello=this.buffers.get('hello')!,pause=Math.round(22050*.06);
        const greeting=this.context.createBuffer(1,intro.length+pause+hello.length,22050),phrase=greeting.getChannelData(0);
        phrase.set(intro.getChannelData(0).map(v=>v*.8));phrase.set(hello.getChannelData(0),intro.length+pause);
        this.buffers.set('npc-greeting',greeting);
        void this.loadFruitBite(this.context);
        void this.loadDogBark(this.context);
        void this.loadHawkCry(this.context);
        void this.loadFlowerNotes(this.context);
        this.pigeonVoices=this.pigeonVoiceData.then(()=>loadPigeonEmoteBuffers(this.context!));
        this.prepared=true;
      }
      void this.context.resume().catch(() => { this.enabled = false; this.sync(); });
      this.sync();
    } catch { this.enabled = false; this.sync(); }
  }
  private async loadFruitBite(context:AudioContext){
    try{
      const bytes=await this.fruitBiteData;
      if(bytes)this.buffers.set('eat',await context.decodeAudioData(bytes));
    }catch{/* Keep all other sounds available if downloading or decoding fails. */}
  }
  private async loadDogBark(context:AudioContext){
    try{const bytes=await this.dogBarkData;if(bytes)this.buffers.set('dog-bark',await context.decodeAudioData(bytes));}
    catch{/* A missing decorative bark must not interrupt gameplay. */}
  }
  private async loadHawkCry(context:AudioContext){
    try{const bytes=await this.hawkCryData;if(bytes)this.buffers.set('hawk-dash',await context.decodeAudioData(bytes));}
    catch{/* An optional voice file never blocks the game. */}
  }
  playPlayerDash(kind:'pigeon'|'kirby'){
    const ctx=this.context,buffer=this.buffers.get(kind==='pigeon'?'hawk-dash':'cheer');
    if(!ctx||!buffer||!this.enabled||document.hidden||ctx.state!=='running')return;
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;
    gain.gain.value=kind==='pigeon'?.7:.65;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain,undefined,undefined,true);
  }
  private async loadFlowerNotes(context:AudioContext){
    try{
      const bytes=await this.flowerNoteData;if(!bytes)return;
      const atlas=await context.decodeAudioData(bytes),frames=Math.round(FLOWER_SOUND_SECONDS*atlas.sampleRate);
      if(atlas.length<frames*MUSICAL_FLOWERS.length)return;
      MUSICAL_FLOWERS.forEach((_,i)=>{
        const note=context.createBuffer(atlas.numberOfChannels,frames,atlas.sampleRate);
        for(let channel=0;channel<atlas.numberOfChannels;channel++)note.copyToChannel(atlas.getChannelData(channel).subarray(i*frames,(i+1)*frames),channel);
        this.buffers.set(`flower-note-${i}`,note);
      });
    }catch{/* A missing musical effect must never prevent entering the meadow. */}
  }
  playNumber(kind:NumberSound,dx=0,dz=0,cameraAzimuth=0){
    const ctx=this.context,distance=Math.hypot(dx,dz);
    if(!ctx||!this.enabled||document.hidden||ctx.state!=='running'||distance>=38||this.active.size>=16)return;
    const key=`number-${kind}`;
    if(!this.buffers.has(key)){const samples=numberSound(kind),buffer=ctx.createBuffer(1,samples.length,22050);buffer.getChannelData(0).set(samples);this.buffers.set(key,buffer);}
    const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner();source.buffer=this.buffers.get(key)!;gain.gain.value=.75*(1-distance/38)**2;
    pan.pan.value=Math.max(-.7,Math.min(.7,(-Math.cos(cameraAzimuth)*dx+Math.sin(cameraAzimuth)*dz)/16));source.connect(gain);gain.connect(pan);pan.connect(this.master!);this.begin(source,gain,()=>pan.disconnect(),undefined,true);
  }
  playFlowerNote(index:number,dx=0,dz=0,cameraAzimuth=0,transpose=0){
    const ctx=this.context,buffer=this.buffers.get(`flower-note-${index}`),distance=Math.hypot(dx,dz);
    if(!validFlowerIndex(index)||!Number.isFinite(transpose)||!ctx||!buffer||!this.enabled||document.hidden||ctx.state!=='running'||distance>=34||this.active.size>=16)return;
    const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner();
    source.buffer=buffer;source.playbackRate.value=2**(Math.max(-12,Math.min(12,transpose))/12);gain.gain.value=.9*(1-distance/34)**2;
    pan.pan.value=Math.max(-.7,Math.min(.7,(-Math.cos(cameraAzimuth)*dx+Math.sin(cameraAzimuth)*dz)/16));
    source.connect(gain);gain.connect(pan);pan.connect(this.master!);
    this.begin(source,gain,()=>pan.disconnect(),undefined,true);
  }
  playDogBark(dx:number,dz:number,cameraAzimuth:number){
    const ctx=this.context,buffer=this.buffers.get('dog-bark'),distance=Math.hypot(dx,dz);
    if(!ctx||!buffer||!this.enabled||document.hidden||ctx.state!=='running'||distance>=24||this.active.size>=4)return;
    const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner();
    source.buffer=buffer;gain.gain.value=.42*(1-distance/24)**2;
    pan.pan.value=Math.max(-.8,Math.min(.8,(-Math.cos(cameraAzimuth)*dx+Math.sin(cameraAzimuth)*dz)/12));
    source.connect(gain);gain.connect(pan);pan.connect(this.master!);
    this.begin(source,gain,()=>pan.disconnect());
  }
  private sync() {
    this.button.textContent = t(this.enabled ? '♪ Звуки: вкл' : '♪ Звуки: выкл');
    this.button.setAttribute('aria-pressed', String(this.enabled));
    if (this.master && this.context) this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.context.currentTime, .03);
  }
  reset() {
    this.stopAll();this.events=new SoundEvents();this.waterEvents=new WaterSoundEvents();
    this.npcEffectAfter=this.voiceAfter=this.wheelAfter=this.cheerAfter=0;
  }
  private stopAll() {
    this.pigeonVoiceToken++;
    this.pigeonSoundGeneration++;
    for (const voice of this.active) { try { voice.source.stop(); } catch { continue; } }
    this.active.clear(); this.buzz=undefined;this.knightCharge=undefined;this.knightCosmicSources.clear(); this.rewardAfter=0;
  }
  private begin(source: AudioBufferSourceNode, gain: GainNode, cleanup?: () => void, when?: number, protectedVoice=false) {
    const voice: PlayingVoice = {source, gain,protected:protectedVoice};
    this.active.add(voice);
    source.onended = () => {
      this.active.delete(voice);
      source.disconnect(); gain.disconnect();
      if (this.buzz?.source === source) this.buzz = undefined;
      cleanup?.();
    };
    const level = gain.gain.value;
    if (this.context && level > 0) {
      const startAt = Math.max(this.context.currentTime, when ?? 0);
      gain.gain.cancelScheduledValues(startAt);
      gain.gain.setValueAtTime(0, startAt);
      gain.gain.linearRampToValueAtTime(level, startAt + .025);
    }
    if (when === undefined) source.start(); else source.start(when);
  }
  private silence(voice: PlayingVoice) {
    const ctx = this.context;
    this.active.delete(voice);
    if (this.buzz?.source === voice.source) this.buzz = undefined;
    if (!ctx) { try { voice.source.stop(); } catch { return; } return; }
    const now = ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + .04);
    try { voice.source.stop(now + .04); } catch { return; }
  }

  private boatWaterAfter=0;
  updateBoat(dt:number,riding:boolean){
    if(!riding){this.boatWaterAfter=0;return;}
    this.boatWaterAfter-=dt;if(this.boatWaterAfter>0)return;this.boatWaterAfter=2.8+Math.random()*1.4;
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    const key='boat-water';if(!this.buffers.has(key)){const samples=waterSamples('paddle'),buffer=ctx.createBuffer(1,samples.length,22050);buffer.getChannelData(0).set(samples);this.buffers.set(key,buffer);}
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;source.playbackRate.value=.7;gain.gain.value=.09;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }

  updateWater(dt:number,swimming:boolean,moving:boolean,available=true){
    const kind=this.waterEvents.update(dt,swimming,moving,available),ctx=this.context;
    if(!kind || !ctx || !this.enabled || document.hidden || ctx.state!=='running')return;
    const key=`water-${kind}`;
    if(!this.buffers.has(key)){
      const samples=waterSamples(kind),buffer=ctx.createBuffer(1,samples.length,22050);
      buffer.getChannelData(0).set(samples);this.buffers.set(key,buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;
    source.playbackRate.value=.96+Math.random()*.08;
    gain.gain.value=kind==='enter'?.85:kind==='exit'?.6:kind==='paddle'?.18:.08;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }

  updateFireflyBuzz(level:number) {
    const ctx=this.context;
    if(!ctx || !this.enabled || document.hidden || ctx.state!=='running')return;
    const volume=Math.max(0,Math.min(1,level))*.075;
    if(!this.buzz && volume>0){
      // Integer periods make a seamless, gently modulated wing hum.
      let buffer=this.buffers.get('firefly-buzz');
      if(!buffer){
        const rate=22050;buffer=ctx.createBuffer(1,rate*2,rate);
        const data=buffer.getChannelData(0);
        for(let i=0;i<data.length;i++){
          const t=i/rate,phase=2*Math.PI*155*t+.7*Math.sin(2*Math.PI*3*t);
          data[i]=(Math.sin(phase)*.65+Math.sin(phase*2)*.22+Math.sin(phase*3)*.08)*(.8+.2*Math.sin(2*Math.PI*7*t));
        }
        this.buffers.set('firefly-buzz',buffer);
      }
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=buffer;source.loop=true;gain.gain.value=0;
      source.connect(gain);gain.connect(this.master!);
      this.buzz={source,gain};
      this.begin(source,gain);
    }
    this.buzz?.gain.gain.setTargetAtTime(volume,ctx.currentTime,.18);
  }

  playStarPickup(){
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get('grow')!;gain.gain.value=.8;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }
  playCrumbPickup(){
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    let buffer=this.buffers.get('crumb-chime');
    if(!buffer){
      const rate=22050;buffer=ctx.createBuffer(1,Math.ceil(rate*.31),rate);const data=buffer.getChannelData(0);
      for(let i=0;i<data.length;i++){
        const t=i/rate,phase=2*Math.PI*1180*t;
        const bell=Math.sin(phase)*Math.exp(-t*18)+.30*Math.sin(phase*2.51)*Math.exp(-t*34)+.09*Math.sin(phase*4.11)*Math.exp(-t*52);
        data[i]=bell*Math.min(1,t/.004,(data.length-1-i)/(rate*.012))*.57;
      }
      this.buffers.set('crumb-chime',buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=.62;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }
  playBoing(volume=1){
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running'||volume<=0)return;
    if(!this.buffers.has('push-boing')){const rate=22050,buffer=ctx.createBuffer(1,rate*.62,rate),data=buffer.getChannelData(0);let phase=0;
      for(let i=0;i<data.length;i++){const t=i/rate,u=t/.62;phase+=2*Math.PI*(170+240*Math.exp(-t*5)+110*Math.sin(t*43)*Math.exp(-t*5))/rate;data[i]=(Math.sin(phase)+.12*Math.sin(phase*2))*Math.min(1,t/.012)*Math.sin(Math.PI*u)*Math.exp(-u*2)*.32;}this.buffers.set('push-boing',buffer);}
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get('push-boing')!;gain.gain.value=Math.min(1,volume)*.65;source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }
  private knightCosmicSources=new Set<AudioBufferSourceNode>();
  private knightCharge?:PlayingVoice;
  private knightCosmicLoad?:Promise<void>;
  private knightBuffer(kind:KnightSound){
    const ctx=this.context!,key='knight-v2-'+kind;
    if(!this.buffers.has(key)){
      const samples=knightSound(kind),buffer=ctx.createBuffer(2,samples.left.length,KNIGHT_SOUND_RATE);
      // Reuse the credited Tesla, air rush and impact recordings under each layer.
      const bed=kind==='cosmic-spin'||kind==='cosmic-refuge-pull'?'cosmic-charge':kind==='cosmic-refuge-roll'||kind==='cosmic-fall'?'cosmic-ascent':kind==='cosmic-refuge-break'||kind==='cosmic-landing'?'cosmic-meteor-impact':undefined;
      const tesla=bed?this.buffers.get('knight-v2-'+bed):undefined;
      for(const [channel,data] of [samples.left,samples.right].entries()){
        if(tesla){const recorded=tesla.getChannelData(Math.min(channel,tesla.numberOfChannels-1));for(let i=0;i<data.length;i++){const t=i/KNIGHT_SOUND_RATE,u=i/data.length,edge=Math.min(1,t/.10,(data.length-1-i)/(KNIGHT_SOUND_RATE*.10));const at=t*(1.1+.45*u)*tesla.sampleRate;data[i]+=recorded[Math.floor(at)%recorded.length]*.30*edge;}}
        buffer.getChannelData(channel).set(data);
      }this.buffers.set(key,buffer);
    }
    return this.buffers.get(key)!;
  }
  prepareKnightCosmic(){
    const context=this.context;if(!context||!this.enabled)return Promise.resolve();
    return this.knightCosmicLoad??=Promise.all([...COSMIC_SOUNDS,...METEOR_SOUNDS].map(async kind=>{
      try{
        const response=await fetch(`${import.meta.env.BASE_URL}audio/meta-knight-cosmic/${kind}.wav`,{signal:AbortSignal.timeout(15000)});if(!response.ok)return;
        const buffer=await context.decodeAudioData(await response.arrayBuffer());this.buffers.set('knight-v2-'+kind,buffer);
      }catch{/* The generated effect remains available if a sample cannot load. */}
    })).then(async()=>{
      // Synthesizing the long roll/impact on first playback also stalls the frame.
      for(const kind of [...COSMIC_SOUNDS,...METEOR_SOUNDS,...COSMIC_SPIN_SOUNDS,...REFUGE_SOUNDS,...FINALE_SOUNDS]){
        this.knightBuffer(kind);await new Promise<void>(resolve=>setTimeout(resolve,0));
      }
      this.knightChargeBuffer();
    });
  }
  private knightChargeBuffer(){
    const key='knight-gravity-crackle';let buffer=this.buffers.get(key);
    if(!buffer){
      const ascent=this.knightBuffer('cosmic-ascent'),channels=Array.from({length:ascent.numberOfChannels},(_,channel)=>gravityCrackleLoop(ascent.getChannelData(channel),ascent.sampleRate));
      buffer=this.context!.createBuffer(channels.length,channels[0].length,ascent.sampleRate);channels.forEach((data,channel)=>buffer!.copyToChannel(data,channel));this.buffers.set(key,buffer);
    }return buffer;
  }
  /** One continuous ascent crackle follows the growing blue sphere, without retriggering. */
  updateKnightGravityCharge(level:number){
    const ctx=this.context;
    if(!ctx||!this.enabled||document.hidden||ctx.state!=='running'||level<=0){if(this.knightCharge){const voice=this.knightCharge;this.knightCharge=undefined;this.silence(voice);}return;}
    if(!this.knightCharge){
      const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.knightChargeBuffer();source.loop=true;gain.gain.value=0;
      source.connect(gain);gain.connect(this.master!);this.knightCharge={source,gain,protected:true};this.knightCosmicSources.add(source);
      this.begin(source,gain,()=>{this.knightCosmicSources.delete(source);if(this.knightCharge?.source===source)this.knightCharge=undefined;},undefined,true);
    }
    this.knightCharge.gain.gain.setTargetAtTime(Math.max(0,Math.min(.7,level)),ctx.currentTime,.06);
  }
  stopKnightCosmic(){for(const source of this.knightCosmicSources){try{source.stop();}catch{/* A source may have ended in the same audio quantum. */}}this.knightCosmicSources.clear();this.knightCharge=undefined;}
  playKnight(kind:KnightSound,playbackRate=1){
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    if(isCosmicSound(kind)||isMeteorSound(kind)||isRefugeSound(kind))void this.prepareKnightCosmic();
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.knightBuffer(kind);source.playbackRate.value=playbackRate;gain.gain.value=kind==='cosmic-orb'?.50:kind==='cosmic-spin'?.70:.85;source.connect(gain);gain.connect(this.master!);
    if(kind.startsWith('cosmic-')){this.knightCosmicSources.add(source);source.addEventListener('ended',()=>this.knightCosmicSources.delete(source),{once:true});}
    this.begin(source,gain,undefined,undefined,true);
  }
  playPrank(kind:import('./prank-effects').PrankSound,volume:number){
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running'||volume<=0)return;
    const key='prank-'+kind;
    if(!this.buffers.has(key)){
      const rate=22050,duration=kind==='quack'?.65:kind==='unbox'?.75:kind==='hiccup'?.26:.12,buffer=ctx.createBuffer(1,Math.ceil(rate*duration),rate),data=buffer.getChannelData(0);let phase=0;
      for(let i=0;i<data.length;i++){
        const t=i/rate,u=t/duration,env=Math.min(1,t/.018)*Math.pow(Math.sin(Math.PI*u),1.7);
        const hz=kind==='hiccup'?480-210*u+150*Math.sin(u*Math.PI):kind==='quack'?260-85*u+25*Math.sin(t*48):kind==='unbox'?[523.25,659.25,783.99,1046.5][Math.min(3,Math.floor(u*4))]:850-350*u;
        phase+=2*Math.PI*hz/rate;
        const voice=kind==='quack'?(Math.sin(phase)+.5*Math.sin(phase*3)+.26*Math.sin(phase*5))*(.65+.35*Math.sin(t*38)):Math.sin(phase)+.18*Math.sin(phase*2);
        data[i]=voice*env*.23;
      }this.buffers.set(key,buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;gain.gain.value=Math.min(1,volume);source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }
  playCentipede(stage:CentipedeStage,volume=1){
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    const key='centipede-'+stage;
    if(!this.buffers.has(key)){const samples=centipedeSound(stage),buffer=ctx.createBuffer(1,samples.length,22050);buffer.getChannelData(0).set(samples);this.buffers.set(key,buffer);}
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;gain.gain.value=.7*Math.min(1,volume);source.connect(gain);gain.connect(this.master!);this.begin(source,gain,undefined,undefined,true);
  }
  playMill(kind:'branch'|'gate'|'wrong'|'bag'|'finish'){
    if(kind==='wrong'){this.playBoing(.5);return;}
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    const key='mill-'+kind;
    if(!this.buffers.has(key)){
      const rate=22050,duration=kind==='finish'?2.8:kind==='branch'?.4:.35,buffer=ctx.createBuffer(1,Math.ceil(rate*duration),rate),data=buffer.getChannelData(0);
      let noise=0;const notes=kind==='finish'?[523.25,659.25,783.99,1046.5]:kind==='bag'?[659.25,880]:[220,330];
      for(let i=0;i<data.length;i++){const t=i/rate,u=t/duration;let v=0;noise=noise*.91+(Math.random()*2-1)*.09;
        for(let j=0;j<notes.length;j++){const age=t-j*(kind==='finish'?.22:.07);if(age<0)continue;v+=Math.sin(2*Math.PI*notes[j]*age)*T_smoothstep(age/.018)*Math.exp(-age*7)*.14;}
        if(kind==='finish'){
          v=0;
          for(let j=0;j<notes.length;j++){
            const age=t-j*.19;if(age<0)continue;
            const phase=2*Math.PI*notes[j]*age,env=T_smoothstep(age/.025)*Math.exp(-age*4.4);
            v+=(Math.sin(phase)+.2*Math.sin(phase*2))*env*.21;
          }
          const age=t-.86;
          if(age>=0)for(const hz of [261.63,523.25,659.25,783.99,1046.5]){
            const phase=2*Math.PI*hz*age,env=T_smoothstep(age/.045)*Math.exp(-age*2.1);
            v+=(Math.sin(phase)+.12*Math.sin(phase*2))*env*.08;
          }
        }
        if(kind==='branch')v=noise*.7*Math.sin(Math.PI*u)**2;
        data[i]=v*T_smoothstep((duration-t)/.1);
      }this.buffers.set(key,buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;gain.gain.value=kind==='finish'?.85:.55;source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }

  playTaskComplete(count=1){
    const ctx=this.context;
    if(!ctx || !this.enabled || document.hidden || ctx.state!=='running')return;
    const key='task-complete';
    if(!this.buffers.has(key)){
      const rate=22050,duration=1.25,buffer=ctx.createBuffer(1,Math.ceil(rate*duration),rate);
      const data=buffer.getChannelData(0),notes=[523.25,659.25,783.99,1046.5];
      for(let i=0;i<data.length;i++){
        const t=i/rate;let value=0;
        notes.forEach((frequency,n)=>{
          const age=t-n*.14;if(age<0)return;
          const envelope=T_smoothstep(age/.025)*Math.exp(-age*(n===3?4:7))*T_smoothstep((duration-t)/.2);
          const phase=2*Math.PI*frequency*age;
          value+=(Math.sin(phase)+.16*Math.sin(phase*2)*Math.exp(-age*5))*envelope*.18;
        });
        data[i]=value;
      }
      this.buffers.set(key,buffer);
    }
    for(let i=0;i<count;i++){
      const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;gain.gain.value=.55;
      source.connect(gain);gain.connect(this.master!);
      const start=Math.max(ctx.currentTime,this.rewardAfter);this.begin(source,gain,undefined,start);this.rewardAfter=start+1.25;
    }
  }

  playCharacterUnlock(){
    const ctx=this.context;if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    const key='character-unlock';
    if(!this.buffers.has(key)){
      const rate=22050,duration=1.8,buffer=ctx.createBuffer(1,Math.ceil(rate*duration),rate),data=buffer.getChannelData(0);
      const notes=[392,523.25,659.25,783.99,1046.5];
      for(let i=0;i<data.length;i++){
        const time=i/rate;let value=0;
        notes.forEach((frequency,n)=>{
          const age=time-n*.13;if(age<0)return;
          const envelope=T_smoothstep(age/.025)*Math.exp(-age*(n===4?3.2:6))*T_smoothstep((duration-time)/.22);
          const phase=2*Math.PI*frequency*age;
          value+=(Math.sin(phase)+.12*Math.sin(phase*2)*Math.exp(-age*4))*envelope*.2;
        });data[i]=value;
      }this.buffers.set(key,buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;gain.gain.value=.55;
    source.connect(gain);gain.connect(this.master!);
    // Follow the final adventure's chime without building a long reward queue.
    this.begin(source,gain,undefined,Math.max(ctx.currentTime,Math.min(this.rewardAfter,ctx.currentTime+.75)),true);
  }

  private async playPigeonEmote(kind:Emote){
    const ctx=this.context,token=++this.pigeonVoiceToken,started=performance.now();
    if(!ctx||!this.enabled||document.hidden||ctx.state!=='running')return;
    const buffer=(await this.pigeonVoices)?.get(kind);
    if(!buffer||token!==this.pigeonVoiceToken||performance.now()-started>500||!this.enabled||document.hidden||ctx.state!=='running')return;
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=.72;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain,undefined,undefined,true);this.voiceAfter=ctx.currentTime+buffer.duration;
  }

  /** Positional native coo for a nearby bird, once per reaction or emotion. */
  async playPigeonEmoteAt(kind:Emote,dx:number,dz:number,cameraAzimuth:number){
    const ctx=this.context,distance=Math.hypot(dx,dz),generation=this.pigeonSoundGeneration,started=performance.now();
    if(!ctx||!this.enabled||document.hidden||ctx.state!=='running'||!Number.isFinite(distance)||!Number.isFinite(cameraAzimuth)||distance>=24||this.active.size>=12)return;
    const key=`pigeon-emote-${kind}`;
    const buffer=this.buffers.get(key)??(await this.pigeonVoices)?.get(kind);
    if(!buffer||generation!==this.pigeonSoundGeneration||performance.now()-started>500||!this.enabled||document.hidden||ctx.state!=='running'||this.active.size>=12)return;
    this.buffers.set(key,buffer);
    const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner();
    source.buffer=buffer;gain.gain.value=.72*(1-distance/24)**2;
    pan.pan.value=Math.max(-.8,Math.min(.8,(-Math.cos(cameraAzimuth)*dx+Math.sin(cameraAzimuth)*dz)/12));
    source.connect(gain);gain.connect(pan);pan.connect(this.master!);
    this.begin(source,gain,()=>pan.disconnect(),undefined,true);
  }

  playEmote(kind:PlayerEmote,pigeon=false){
    if(kind==='Peck')return;
    if(pigeon){void this.playPigeonEmote(kind);return;}
    if(kind==='Hello'){this.sayHello();return;}
    const ctx=this.context;if(!ctx || !this.enabled || document.hidden || ctx.state!=='running')return;
    const key=`emote-${kind}`;
    if(!this.buffers.has(key)){
      const rate=22050,duration=kind==='Fear'?.65:kind==='Joy'?1.2:1.4;
      const buffer=ctx.createBuffer(1,Math.ceil(rate*duration),rate),data=buffer.getChannelData(0);let phase=0,noise=0;
      for(let i=0;i<data.length;i++){
        const t=i/rate,u=t/duration;
        const f=kind==='Joy'?620+150*Math.sin(t*15):kind==='Fear'?850-260*u:kind==='Anger'?380+18*Math.sin(t*23):530-230*u;
        phase+=2*Math.PI*f/rate;noise=noise*.8+(Math.random()*2-1)*.2;
        const edge=T_smoothstep(t/.06)*T_smoothstep((duration-t)/.2);
        const voice=Math.sin(phase)*.6+Math.sin(phase*2)*(kind==='Anger'?.08:.23)+Math.sin(phase*3)*(kind==='Sad'?.19:.045);
        const pulse=kind==='Joy'?.55+.45*Math.sin(t*15)**2:1;
        // Rounded "oo" for anger, falling "eh" with a breathy ending for sadness.
        const breath=kind==='Sad'?T_smoothstep((u-.55)/.4)*.7:kind==='Fear'?.17:0;
        data[i]=(voice*(1-breath)+noise*breath)*edge*pulse*.19;
      }
      this.buffers.set(key,buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;gain.gain.value=.8;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain,undefined,undefined,true);this.voiceAfter=ctx.currentTime+2;
  }

  sayHello(volume=1) {
    const ctx=this.context;
    if(!ctx || !this.enabled || document.hidden || ctx.state!=='running')return;
    const source=ctx.createBufferSource(),gain=ctx.createGain();
    source.buffer=this.buffers.get('hello')!;
    source.playbackRate.value=.97+Math.random()*.06;
    gain.gain.value=.65*volume;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain,undefined,undefined,true);
    this.voiceAfter=ctx.currentTime+1.5;
  }

  private sayNpcGreeting(volume:number,panValue:number){
    const ctx=this.context,buffer=this.buffers.get('npc-greeting');
    if(!ctx||!buffer)return;
    const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner();
    source.buffer=buffer;gain.gain.value=.65*volume;pan.pan.value=panValue;
    source.connect(gain);gain.connect(pan);pan.connect(this.master!);
    this.begin(source,gain,()=>pan.disconnect(),undefined,true);
    this.voiceAfter=Math.max(this.voiceAfter,ctx.currentTime+buffer.duration+.5);
  }

  playTreehouse(kind:'ladder'|'creak'|'leaves'|'cheer') {
    const ctx=this.context;
    if(!ctx || !this.enabled || document.hidden || ctx.state!=='running' || this.active.size>=8)return;
    const key=`tree-${kind}`;
    if(!this.buffers.has(key)){
      const duration=kind==='leaves'?1.1:kind==='creak'?.5:.15,rate=22050;
      if(kind==='cheer')this.buffers.set(key,this.buffers.get('cheer')!);
      else {
        const buffer=ctx.createBuffer(1,Math.ceil(duration*rate),rate),data=buffer.getChannelData(0);let noise=0,phase=0;
        for(let i=0;i<data.length;i++){
          const t=i/rate,u=t/duration;noise=noise*.7+(Math.random()*2-1)*.3;
          phase+=2*Math.PI*(kind==='creak'?190+50*Math.sin(u*Math.PI):125)/rate;
          const envelope=Math.sin(Math.PI*u)**.7*Math.exp(-u*(kind==='ladder'?5:1.5));
          data[i]=(kind==='leaves'?noise*(.6+.4*Math.sin(t*37)):kind==='creak'?Math.sin(phase)*.2+noise*.08:noise*.2+Math.sin(phase)*.22)*envelope;
        }
        this.buffers.set(key,buffer);
      }
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;
    gain.gain.value=kind==='leaves'?.65:kind==='cheer'?.45:.25;
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }

  playBalloon(kind:'burner'|'arrival'|'departure',volume:number) {
    const ctx=this.context;
    if(!ctx || !this.enabled || document.hidden || ctx.state!=='running' || this.active.size>=8)return;
    const key=`balloon-${kind}`;
    if(!this.buffers.has(key)){
      const rate=22050,duration=kind==='burner'?1.1:.65,buffer=ctx.createBuffer(1,Math.ceil(rate*duration),rate),data=buffer.getChannelData(0);
      let noise=0,phase=0;
      for(let i=0;i<data.length;i++){
        const t=i/rate,u=t/duration;noise=noise*.92+(Math.random()*2-1)*.08;
        phase+=2*Math.PI*(kind==='departure'?480+240*u:kind==='arrival'?440+220*Math.floor(u*3):75)/rate;
        const env=Math.sin(Math.PI*u)**1.2;
        data[i]=(kind==='burner'?noise*.8+Math.sin(phase)*.025:Math.sin(phase)*.12+Math.sin(phase*2)*.025)*env;
      }
      this.buffers.set(key,buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=this.buffers.get(key)!;gain.gain.value=volume*(kind==='burner'?.48:.45);
    source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
  }

  private rideBuffer(cheer:boolean) {
    const rate=22050,duration=cheer?.9:.16;
    const buffer=this.context!.createBuffer(1,Math.ceil(rate*duration),rate),data=buffer.getChannelData(0);
    let phase=0,noise=0,seed=279;
    for(let i=0;i<data.length;i++) {
      const t=i/rate,u=t/duration;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      noise=noise*.72+(seed/4294967296*2-1)*.28;
      phase+=2*Math.PI*(cheer?620+430*Math.sin(Math.PI*u)+25*Math.sin(t*48):180-70*u)/rate;
      const env=Math.sin(Math.PI*u)**(cheer?.7:1.2);
      data[i]=cheer ? (Math.sin(phase)+.22*Math.sin(2*phase)+.08*Math.sin(3*phase))*env*.16
        : (noise*.7+Math.sin(phase)*.3)*env*Math.exp(-u*9)*.5;
    }
    return buffer;
  }

  updateRide(riding:boolean,motion:{speed:number;slope:number;inverted:boolean;turn?:number}) {
    const ctx=this.context;
    if(!ctx || !this.enabled || document.hidden || ctx.state!=='running')return;
    if(!riding){this.wheelAfter=0;return;}
    const play=(name:string,volume:number,rate:number)=>{
      if(this.active.size>=6)return;
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=this.buffers.get(name)!;source.playbackRate.value=rate;gain.gain.value=volume;
      source.connect(gain);gain.connect(this.master!);this.begin(source,gain);
    };
    if(motion.speed>1 && ctx.currentTime>=this.wheelAfter) {
      play('wheel',.56,.92+Math.random()*.16);
      this.wheelAfter=ctx.currentTime+Math.max(.09,Math.min(.32,4.8/motion.speed));
    }
    if(motion.speed>8 && (motion.slope<-.38 || motion.inverted || (motion.turn??0)>.035) && ctx.currentTime>=this.cheerAfter) {
      play('cheer',.65,.95+Math.random()*.12);this.cheerAfter=ctx.currentTime+4.5;
    }
  }

  private synthesize(kind: Exclude<SoundKind,'eat'|'hello'|'thrust'>, variant: number) {
    const ctx = this.context!, rate = 22050;
    const duration = { jump: .32, attack: .22, death: .85, revive: .8, grow: .62, voice: .78, step: .15 }[kind];
    const buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate), data = buffer.getChannelData(0);
    let phase = 0, seed = 97 + variant * 113, lowNoise = 0, softNoise = 0, stepIn = 0, stepOut = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate, u = t / duration;
      const release = Math.min(1, (duration - t) / .05);
      const edge = (kind === 'step' ? T_smoothstep(t / .04) : Math.min(1, t / .012)) * release;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 4294967296 * 2 - 1;
      lowNoise = lowNoise * .8 + noise * .2;
      softNoise = softNoise * .86 + lowNoise * .14;
      let freq = 440, value = 0;
      if (kind === 'jump') freq = 230 + 740 * Math.sin(u * Math.PI / 2);
      if (kind === 'attack') freq = 380 * Math.exp(-u * 4) + 70;
      if (kind === 'death') freq = 420 * (1 - u) + 95 + 16 * Math.sin(t * 44);
      if (kind === 'grow' || kind === 'revive') {
        const notes = kind === 'grow' ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 739.99, 880, 1174.66];
        freq = notes[Math.min(3, Math.floor(u * 4))];
      }
      if (kind === 'voice') {
        const hello=variant===4;
        // Original two-syllable creature chirp with vowel-like harmonics.
        const syllable = u < .42 ? u / .42 : (u - .47) / .53;
        freq = (540 + (hello ? 1 : variant) * 55) * (1 + .3 * Math.sin(syllable * Math.PI)) + 15 * Math.sin(t * 65);
        if(hello)freq=595*(1+.22*Math.sin(Math.PI*u)) + 5*Math.sin(t*32);
        const vowel = u < .42 ? 0 : 1;
        phase += 2 * Math.PI * freq / rate;
        const env = u > .42 && u < .47 ? 0 : Math.sin(Math.PI * Math.max(0, Math.min(1, syllable))) ** .65;
        value = (.55 * Math.sin(phase) + (vowel ? .24 : .12) * Math.sin(phase * 2) + .10 * Math.sin(phase * (vowel ? 3 : 4))) * env * .22;
        if(hello) {
          // Join the vowels continuously instead of cutting the voice to silence.
          const blend=T_smoothstep((u-.32)/.26);
          const h=(1-T_smoothstep(t/.1))*.12;
          const voiced=.55*Math.sin(phase)+(.18-.04*blend)*Math.sin(phase*2)
            +(.10-.065*blend)*Math.sin(phase*3)+(.035-.02*blend)*Math.sin(phase*4);
          const envelope=T_smoothstep(t/.055)*T_smoothstep((duration-t)/.13)
            *(1-.32*Math.exp(-(((u-.44)/.09)**2)));
          value=(voiced*(1-h)+softNoise*h)*envelope*.22;
        }
      } else {
        phase += 2 * Math.PI * freq / rate;
        // Rounded, low-pass grass rustle: no pitched thump or sharp transient.
        if (kind === 'step') {
          const raw = softNoise * Math.sin(Math.PI * u) ** 2 * Math.exp(-u * 1.2);
          stepOut = raw - stepIn + .94 * stepOut; stepIn = raw; value = stepOut;
        }
        else if (kind === 'attack') value = (.65 * lowNoise + .25 * Math.sin(phase)) * Math.exp(-u * 5) * .6;
        else if (kind === 'jump') value = (Math.sin(phase) + .12 * Math.sin(phase * 2)) * Math.exp(-u * 2) * .3;
        else if (kind === 'death') value = (Math.sin(phase) + .16 * Math.sin(phase * 2)) * (1 - u) * .23;
        else if (kind === 'grow') {
          const bell=2*Math.PI*1046.5*t;
          value=(Math.sin(bell)+.32*Math.sin(bell*2.76)*Math.exp(-t*7)+.12*Math.sin(bell*4.07)*Math.exp(-t*12))*Math.exp(-t*6)*.3;
        }
        else { const pulse = (u * 4) % 1; value = (Math.sin(phase) + .2 * Math.sin(phase * 2)) * Math.sin(Math.PI * pulse) * .23; }
      }
      data[i] = value * edge;
    }
    return buffer;
  }

  update(dt: number, player: CharacterController, npcs: readonly KirbyNpc[], cameraAzimuth: number) {
    const ctx = this.context;
    const audioReady=!!ctx&&this.enabled&&!document.hidden&&ctx.state==='running';
    const actors: SoundActor[] = [
      { id: 'player', player: true, state: player.state, down: false, size: player.actor.scale.x, fruitsEaten: player.fruitsEaten, x: player.actor.position.x, z: player.actor.position.z },
      ...npcs.map(n => ({ id: n.actor.uuid, state: n.state, down: n.isDown, size: n.actor.scale.x, fruitsEaten:n.fruitsEaten, x: n.actor.position.x, z: n.actor.position.z })),
    ];
    // Only a still-active greeting waits for audio unlock; muted steps/growth
    // remain observed and are never replayed later.
    const events = this.events.update(dt, actors, player.actor.position,audioReady);
    if(!ctx||!audioReady)return;
    // Player and important life-cycle events take precedence over ambient chatter.
    events.sort((a, b) => Number(a.kind === 'step') - Number(b.kind === 'step') || Number(!!b.actor.player) - Number(!!a.actor.player));
    for (const event of events) {
      if(event.kind==='thrust'){if(player.isMetaKnight)this.playKnight('thrust');else this.playPlayerDash(player.isPigeon?'pigeon':'kirby');continue;}
      const dx = event.actor.x - player.actor.position.x, dz = event.actor.z - player.actor.position.z;
      const distance = Math.hypot(dx, dz);
      // Greetings accompany the visible wave, including the full 24m greeting
      // radius. They must not be dropped by ambient voice/footstep limits.
      if(event.kind==='hello'){if(distance<=32)this.sayNpcGreeting(Math.max(.35,1-distance/40),Math.max(-.8,Math.min(.8,(-Math.cos(cameraAzimuth)*dx+Math.sin(cameraAzimuth)*dz)/24)));continue;}
      if (!event.actor.player && distance > 18) continue;
      if (event.kind === 'voice' && ctx.currentTime < this.voiceAfter) continue;
      if (!event.actor.player && event.kind !== 'voice' && event.kind !== 'step' && ctx.currentTime < this.npcEffectAfter) continue;
      if (event.kind === 'step' && !event.actor.player && this.active.size >= 3) continue;
      if (this.active.size >= 4) { if (!event.actor.player) continue; const oldest = [...this.active].find(voice=>!voice.protected); if (oldest) this.silence(oldest);else continue; }
      const buffer=this.buffers.get(event.kind === 'voice' ? `voice${Math.floor(Math.random() * 4)}` : event.kind);
      if(!buffer)continue;
      const source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
      source.buffer = buffer;
      source.playbackRate.value = event.kind === 'eat' ? .96 + Math.random() * .08 : event.kind === 'voice' || event.kind === 'step' ? .94 + Math.random() * .12 : 1;
      gain.gain.value = event.actor.player ? .8 : .36 * (1 - distance / 18);
      let stepFilter: BiquadFilterNode | undefined;
      if (event.kind === 'step') {
        const profile=footstepProfile(event.actor.size);
        source.playbackRate.value=profile.rate*(.98+Math.random()*.04);
        gain.gain.value=profile.gain*(event.actor.player?1:.47*Math.max(0,1-distance/9));
        stepFilter=ctx.createBiquadFilter();stepFilter.type='lowpass';stepFilter.frequency.value=profile.cutoff;stepFilter.Q.value=.5;
      }
      pan.pan.value = event.actor.player ? 0 : Math.max(-.8, Math.min(.8, (-Math.cos(cameraAzimuth) * dx + Math.sin(cameraAzimuth) * dz) / 12));
      if(stepFilter){source.connect(stepFilter);stepFilter.connect(gain);}else source.connect(gain);
      gain.connect(pan); pan.connect(this.master!);
      this.begin(source, gain, () => { stepFilter?.disconnect(); pan.disconnect(); });
      if (event.kind === 'voice') this.voiceAfter = ctx.currentTime + 1.5;
      else if (!event.actor.player && event.kind !== 'step') this.npcEffectAfter = ctx.currentTime + .4;
    }
  }
}
