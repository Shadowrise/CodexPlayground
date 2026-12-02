import * as T from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {PIDGIE_CRUMB_LAND_SECONDS,type PidgieCrumbs} from './pidgie-state';
import {WILD_PIGEONS,type WildPigeonId} from './wild-pigeons';

const PER_BIRD=5,PICKUP=.22;
let crumbGeometry:T.BufferGeometry|undefined,crumbMaterial:T.MeshStandardMaterial|undefined;

/** Sculpt the pores into the same soft surface as the torn edges, so light rolls into them. */
function breadChunk(){
 if(crumbGeometry)return crumbGeometry;
 const shell=new T.IcosahedronGeometry(1,8);
 shell.deleteAttribute('uv');shell.deleteAttribute('normal');
 const geometry=mergeVertices(shell);shell.dispose();
 const positions=geometry.getAttribute('position'),colors=new Float32Array(positions.count*3);
 const flesh=new T.Color('#ffdfa1'),crust=new T.Color('#c58249'),inside=new T.Color('#bb894f'),color=new T.Color();
 const pores=[
  [-.35,.93,.12,.23],[.28,.94,.18,.15],[-.04,.71,.71,.22],[-.74,.44,.51,.18],
  [.64,.43,.65,.25],[-.52,.62,-.58,.21],[.26,.60,-.75,.18],[-.88,.06,-.44,.22],
  [-.35,-.18,.92,.19],[.24,.13,.96,.12],[-.06,.98,-.23,.12],
 ].map(([x,y,z,radius])=>({axis:new T.Vector3(x,y,z).normalize(),radius}));
 for(let i=0;i<positions.count;i++){
  const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
  let hollow=0;
  for(const {axis,radius} of pores){
   const distance=((x-axis.x)*.9)**2+((y-axis.y)*1.12)**2+(z-axis.z)**2;
   hollow=Math.max(hollow,1-T.MathUtils.smoothstep(distance,0,radius*radius));
  }
  const fold=Math.sin(4*x+2*z)*Math.cos(3*y-z),lobe=Math.sin(5*z-2*y+1)*Math.cos(2*x+y);
  const bulk=1+.09*fold+.065*lobe-.10*hollow;
  positions.setXYZ(i,1.12*x*(1.20-.20*x*x)*bulk+.11*y,.61*y*(1.22-.22*y*y)*bulk-.07*x,.83*z*(1.17-.17*z*z)*bulk+.07*x*y);
  const bakedEdge=T.MathUtils.smoothstep(.70*x-.78*y+.20*z+.09*fold,.17,.85);
  color.copy(flesh).lerp(crust,bakedEdge).lerp(inside,.69*hollow).multiplyScalar(1+.035*lobe);
  color.toArray(colors,3*i);
 }
 geometry.computeBoundingBox();geometry.translate(0,-geometry.boundingBox!.min.y,0);
 geometry.setAttribute('color',new T.BufferAttribute(colors,3));geometry.computeVertexNormals();
 geometry.name='Soft torn bread crumb';return crumbGeometry=geometry;
}

/** All five birds share a single draw and authoritative targets on the meadow floor. */
export class PigeonCrumbView{
 readonly group=new T.Group();
 private readonly mesh:T.InstancedMesh;
 private readonly batches:(PidgieCrumbs|undefined)[]=Array(WILD_PIGEONS.length);
 private readonly pose=new T.Object3D();
 private readonly previous=WILD_PIGEONS.map(()=>({id:-1,taken:0,eaten:0,age:-1}));
 private readonly pops=new Float32Array(WILD_PIGEONS.length*PER_BIRD);
 private dt=0;
 constructor(){
  crumbMaterial??=new T.MeshStandardMaterial({vertexColors:true,roughness:.92});crumbMaterial.name='Fresh bread crumb';
  this.mesh=new T.InstancedMesh(breadChunk(),crumbMaterial,this.pops.length);this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  this.mesh.name='Scattered bread crumbs';this.mesh.count=0;this.group.name='Bread crumbs on the meadow';this.group.visible=false;this.group.add(this.mesh);
 }
 beginFrame(){this.batches.fill(undefined);this.dt=0;}
 addBatch(bird:WildPigeonId,batch:PidgieCrumbs|undefined,dt:number){
  this.batches[WILD_PIGEONS.indexOf(bird)]=batch;this.dt=dt;
 }
 endFrame(){
  let dirty=false;
  for(let j=0;j<this.batches.length;j++){
   const batch=this.batches[j],last=this.previous[j];
   if(!batch){if(last.id!==-1){last.id=-1;this.pops.fill(0,j*PER_BIRD,(j+1)*PER_BIRD);dirty=true;}continue;}
   if(last.id!==batch.id){last.id=batch.id;last.taken=batch.taken;this.pops.fill(0,j*PER_BIRD,(j+1)*PER_BIRD);dirty=true;}
   else if(last.taken!==batch.taken){
    for(let i=0;i<PER_BIRD;i++)if((batch.taken&~last.taken)&(1<<i))this.pops[j*PER_BIRD+i]=PICKUP;
    dirty=true;
   }
   const age=Math.min(PIDGIE_CRUMB_LAND_SECONDS,batch.age);if(age!==last.age||last.eaten!==batch.eaten)dirty=true;
   last.age=age;last.taken=batch.taken;last.eaten=batch.eaten;
   for(let i=j*PER_BIRD;i<(j+1)*PER_BIRD;i++)if(this.pops[i]>0){this.pops[i]=Math.max(0,this.pops[i]-this.dt);dirty=true;}
  }
  if(!dirty)return;
  let draw=0;
  for(let j=0;j<this.batches.length;j++){
   const b=this.batches[j];if(!b)continue;
   for(let i=0;i<b.points.length;i++){
    const bit=1<<i,pop=this.pops[j*PER_BIRD+i];if((b.eaten&bit)||((b.taken&bit)&&!pop))continue;
    const [x,z]=b.points[i],u=T.MathUtils.clamp(b.age/PIDGIE_CRUMB_LAND_SECONDS,0,1),flight=Math.min(1,u/.76),bounce=Math.max(0,(u-.76)/.24);
    const travel=.87*flight+.13*bounce,twirl=flight+bounce*.12,style=(i+j*3)%5;
    const pickup=pop>0?1-pop/PICKUP:0,size=(.27+style*.023)*(1-pickup);
    const reach=Math.hypot(x-b.origin[0],z-b.origin[2]),lift=.67+.13*Math.min(reach,8)+.065*style;
    const height=(1-flight)*b.origin[1]+4*flight*(1-flight)*lift+4*bounce*(1-bounce)*(.15+.014*style);
    this.pose.position.set(T.MathUtils.lerp(b.origin[0],x,travel),.008+height+pickup*.72,T.MathUtils.lerp(b.origin[2],z,travel));
    this.pose.rotation.set(Math.sin(twirl*Math.PI/1.12)*2,style*1.41+twirl*(2.5+.2*style)+pickup*1.4,Math.sin(twirl*Math.PI/1.12)*(i%2?1:-1)*1.4);
    this.pose.scale.set(size*(.88+.08*(i%3)),size*(.86+.06*style),size);this.pose.updateMatrix();this.mesh.setMatrixAt(draw++,this.pose.matrix);
   }
  }
  this.group.visible=draw>0;this.mesh.count=draw;
  if(draw){this.mesh.instanceMatrix.needsUpdate=true;this.mesh.computeBoundingSphere();}
 }
}
