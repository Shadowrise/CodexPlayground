import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {PigeonCrumbView} from '../src/pigeon-crumb-view';
import {PIDGIE_CRUMB_LAND_SECONDS,type PidgieCrumbs} from '../src/pidgie-state';
import type {WildPigeonId} from '../src/wild-pigeons';

const batch=(id:number,offset=0):PidgieCrumbs=>({id,age:0,origin:[offset,1.2,0],points:[[offset+3,1],[offset-2,1],[offset+1,-1],[offset-1,-3],[offset+2,2]],taken:0,eaten:0});
const frame=(v:PigeonCrumbView,batches:[WildPigeonId,PidgieCrumbs][],dt=1/60)=>{v.beginFrame();for(const [id,b] of batches)v.addBatch(id,b,dt);v.endFrame();};
const mesh=(v:PigeonCrumbView)=>v.group.children[0] as T.InstancedMesh;
function position(v:PigeonCrumbView,i:number){const m=new T.Matrix4();mesh(v).getMatrixAt(i,m);return new T.Vector3().setFromMatrixPosition(m);}

test('one draw for simultaneous volleys, crumbs land at each bird’s actual peck coordinates',()=>{
 const v=new PigeonCrumbView(),a=batch(7),b=batch(7,15);assert.equal(v.group.visible,false);
 const volleys:[WildPigeonId,PidgieCrumbs][]=[['pidgie',a],['ryzhik',b]];
 frame(v,volleys);assert.equal(v.group.children.length,1);assert.equal(mesh(v).count,10);assert.ok(position(v,0).distanceTo(new T.Vector3(...a.origin))<.025);
 a.age=b.age=.22;frame(v,volleys);assert.ok(position(v,0).y>1.3);
 a.age=b.age=PIDGIE_CRUMB_LAND_SECONDS;frame(v,volleys);
 for(const [i,p] of [...a.points,...b.points].entries()){const at=position(v,i);assert.ok(Math.hypot(at.x-p[0],at.z-p[1])<.001);assert.ok(at.y>=0&&at.y<.03);}
 const version=mesh(v).instanceMatrix.version;a.age=b.age=6;frame(v,volleys);assert.equal(mesh(v).instanceMatrix.version,version);
});
test('a grabbed crumb pops up before vanishing, eaten crumbs disappear and late joins skip old pickups',()=>{
 const v=new PigeonCrumbView(),a=batch(8),volleys:[WildPigeonId,PidgieCrumbs][]=[['pidgie',a]];a.age=2;a.taken=1;frame(v,volleys);assert.equal(mesh(v).count,4);
 a.taken|=2;a.eaten|=4;frame(v,volleys,.09);assert.equal(mesh(v).count,3);assert.ok(position(v,0).y>.2);
 frame(v,volleys,.2);assert.equal(mesh(v).count,2);frame(v,[]);assert.equal(v.group.visible,false);assert.equal(mesh(v).count,0);
 const b=batch(9);b.taken=31;b.age=12;frame(v,[['pidgie',b]]);assert.equal(v.group.visible,false);
});
