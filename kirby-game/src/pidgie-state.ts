/** Complete host-owned NPC checkpoint; shared by the browser and Worker. */
import {validBreadOffering,type BreadOffering} from './bread-state';
export const PIDGIE_FOLLOW_DISTANCE=8;
export const PIDGIE_FOLLOW_REACTION_SECONDS=.6;
/** Measured forward beak contact in the native ground-peck animation. */
export const PIDGIE_PECK_REACH=1.4;
/** Includes the small bounce before crumbs settle and can be collected or pecked. */
export const PIDGIE_CRUMB_LAND_SECONDS=.84;
export const PIDGIE_FOLLOW_MAX_SPEED=18;
export const PIDGIE_PHASES = ['hidden','wander','fear','takeoff','fly','landing','follow','greet','joy','toBread','feast','chase'] as const;
export const PIDGIE_CLIPS = ['Idle','Walk','Fear','Jump','Fly','Peck','Run','Joy','Hello'] as const;
export const PIDGIE_CHASE_CLIPS=['Push','Roll','Sitting'] as const;
export const WILD_PIDGIE_CLIPS=[...PIDGIE_CLIPS,...PIDGIE_CHASE_CLIPS] as const;
export type PidgiePhase = typeof PIDGIE_PHASES[number];
export type PidgieClip = typeof PIDGIE_CLIPS[number]|typeof PIDGIE_CHASE_CLIPS[number];
export type PidgiePoint = [number,number];
export type PidgieCrumbs={id:number;origin:[number,number,number];age:number;points:PidgiePoint[];taken:number;eaten:number};
const huntModes=['run','glee','strike','forage','peck','celebrate','stagger','nap'] as const;
export type PidgieHunt={player:string;mode:typeof huntModes[number];joyIn:number;index:number;shove?:PidgiePoint;stuck:number};
export type PidgieState = {
 phase:PidgiePhase;
 p:[number,number,number];
 yaw:number;
 elapsed:number;
 refuge:PidgiePoint;
 target:PidgiePoint;
 origin:PidgiePoint;
 destination:PidgiePoint;
 walkTimer:number;
 pause:number;
 cooldown:number;
 height:number;
 flightDuration:number;
 /** Starting altitude of a summoned bird's retry takeoff. */
 flightFloor?:number;
 turnStart:number;
 turnTarget:number;
 clip:PidgieClip;
 clipTime:number;
 seed:number;
 /** Monotonic scare sequence, so late joins and handoffs never replay a coo. */
 fearCount:number;
 /** Stable player identity and current ground speed survive host handoff. */
 followId?:string;
 followSpeed?:number;
 friend?:BreadOffering;
 hunt?:PidgieHunt;
 burstSerial?:number;
 crumbs?:PidgieCrumbs;
};

const finite=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const point=(v:unknown):v is PidgiePoint=>Array.isArray(v)&&v.length===2&&finite(v[0],-512,512)&&finite(v[1],-512,512);
const uint32=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=0xffffffff;
const mask=(v:unknown):v is number=>uint32(v)&&v<=31;
export const pidgieChasePushable=(s:PidgieState)=>s.phase==='chase'&&!!s.hunt&&s.hunt.mode!=='nap'&&s.hunt.mode!=='stagger'&&s.crumbs?.eaten!==31;
function validCrumbs(c:PidgieCrumbs){
 return !!c&&uint32(c.id)&&c.id>0&&finite(c.age,0,3600)&&Array.isArray(c.origin)&&c.origin.length===3&&finite(c.origin[0],-512,512)&&finite(c.origin[1],-20,256)&&finite(c.origin[2],-512,512)&&Array.isArray(c.points)&&c.points.length===5&&c.points.every(point)&&mask(c.taken)&&mask(c.eaten)&&!(c.taken&c.eaten);
}

/** Bounded primitives only: this module deliberately has no rendering imports. */
export function validPidgieState(value:unknown):value is PidgieState {
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const s=value as Partial<PidgieState>;
 const followId=typeof s.followId==='string'&&s.followId.length>0&&s.followId.length<=64&&!/[\u0000-\u001f\u007f]/.test(s.followId);
 if((s.followId!==undefined&&!followId)||(s.followSpeed!==undefined&&!finite(s.followSpeed,0,PIDGIE_FOLLOW_MAX_SPEED)))return false;
 if((s.phase==='follow'||s.phase==='greet')&&(!followId||s.followSpeed===undefined))return false;
 if(s.friend!==undefined&&!validBreadOffering(s.friend))return false;
 if(s.burstSerial!==undefined&&!uint32(s.burstSerial)||s.crumbs!==undefined&&(!validCrumbs(s.crumbs)||s.crumbs.id!==s.burstSerial))return false;
 if(s.hunt!==undefined){
  const h=s.hunt;
  if(!h||s.phase!=='chase'||typeof h.player!=='string'||!h.player.length||h.player.length>64||/[\u0000-\u001f\u007f]/.test(h.player)||!huntModes.includes(h.mode)||!finite(h.joyIn,0,60)||!Number.isInteger(h.index)||h.index< -1||h.index>4||!finite(h.stuck,0,60)||h.shove!==undefined&&!point(h.shove))return false;
  if(h.mode==='stagger'&&!h.shove||h.mode==='peck'&&(h.index<0||!s.crumbs)||['forage','celebrate'].includes(h.mode)&&!s.crumbs)return false;
 }else if(s.phase==='chase')return false;
 if(s.flightFloor!==undefined&&!finite(s.flightFloor,0,256))return false;
 if(['joy','toBread','feast'].includes(s.phase as string)&&!s.friend)return false;
 return PIDGIE_PHASES.includes(s.phase as PidgiePhase)
  &&WILD_PIDGIE_CLIPS.includes(s.clip as PidgieClip)
  &&Array.isArray(s.p)&&s.p.length===3&&finite(s.p[0],-512,512)&&finite(s.p[1],-20,256)&&finite(s.p[2],-512,512)
  &&point(s.refuge)&&point(s.target)&&point(s.origin)&&point(s.destination)
  &&finite(s.yaw,-1e4,1e4)&&finite(s.turnStart,-1e4,1e4)&&finite(s.turnTarget,-1e4,1e4)
  &&finite(s.elapsed,0,3600)&&finite(s.walkTimer,0,3600)&&finite(s.pause,0,3600)&&finite(s.cooldown,0,3600)
  &&finite(s.height,0,256)&&finite(s.flightDuration,0,120)&&finite(s.clipTime,0,3600)
  &&uint32(s.seed)&&uint32(s.fearCount);
}

export function beginPidgieFeeding(state:PidgieState,offering:BreadOffering):PidgieState{
 if(state.friend?.at===offering.at&&state.friend.by===offering.by)return state;
 return {...state,phase:'joy',hunt:undefined,p:[...offering.bird],elapsed:0,clip:'Joy',clipTime:0,pause:0,walkTimer:0,cooldown:0,followId:undefined,followSpeed:undefined,friend:structuredClone(offering),target:[offering.bread[0],offering.bread[2]]};
}
