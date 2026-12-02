import * as T from 'three';
import {KHLEBUSHEK_BED_ORIGIN,KHLEBUSHEK_QUILT_HEIGHT} from './khlebushek-bed-profile';

export const BED_REST={y:1.58,z:.4,pitch:-Math.PI*.38};
export const BED_MATTRESS_Y=1.1;
/** Native Sleep already turns the bird onto its flank; the bed supplies heading. */
export const BED_PIGEON_REST={y:1.03,z:-.65,pitch:0,yaw:Math.PI};
/** Sleep reclines around the knight's own torso pivot; its support plane is Y=.33. */
export const BED_META_KNIGHT_REST={y:BED_MATTRESS_Y-.33,z:-.65,pitch:0};
export const BED_KHLEBUSHEK_REST=KHLEBUSHEK_BED_ORIGIN;
// Beyond the bottom lip, so even the breathing pose keeps the mouth uncovered.
export const BED_COVER_FOLD=(1.15+.065)/2.05;
// The exposed pillow end leaves the folded head, eyes and beak visible.
export const BED_PIGEON_COVER_FOLD=(1.15-.75)/2.05;
// Keep his visor, gauntlets and held sword beyond the edge of the blanket.
export const BED_META_KNIGHT_COVER_FOLD=BED_COVER_FOLD;
export const BED_KHLEBUSHEK_COVER_FOLD=(1.15-.44)/2.05;
export type BedQuiltProfile='kirby'|'pigeon'|'meta-knight'|'khlebushek';
const PROFILE_ROWS=64,PROFILE_STEP=2.65/PROFILE_ROWS;

/** Upper surface of a reclining ellipsoid in bed coordinates. */
function bodyHeight(x:number,z:number,cx:number,cy:number,cz:number,rx:number,ry:number,rz:number){
  const cos=Math.cos(BED_REST.pitch),sin=Math.sin(BED_REST.pitch);
  const dz=z-(BED_REST.z+sin*cy+cos*cz),dx=x-cx;
  const a=cos*cos/(ry*ry)+sin*sin/(rz*rz);
  const b=2*cos*sin*(1/(ry*ry)-1/(rz*rz))*dz;
  const c=(sin*sin/(ry*ry)+cos*cos/(rz*rz))*dz*dz+dx*dx/(rx*rx)-1;
  const discriminant=b*b-4*a*c;
  return discriminant<0?0:BED_REST.y+cos*cy-sin*cz+(-b+Math.sqrt(discriminant))/(2*a);
}

/** Upper surface in the native bird's mattress pose (already lying on its side). */
function pigeonHeight(x:number,z:number,cx:number,cy:number,cz:number,rx:number,ry:number,rz:number){
 const radius=1-((x-cx)/rx)**2-((z-cz)/rz)**2;
 return radius>0?cy+ry*Math.sqrt(radius):0;
}

/** One small deformable surface. Stitches are painted, so there are no coplanar strips. */
export class BedQuilt extends T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>{
  private readonly resting=new Float32Array(25*(PROFILE_ROWS+1));
  private readonly pigeonResting=new Float32Array(25*(PROFILE_ROWS+1));
  private readonly metaKnightResting=new Float32Array(25*(PROFILE_ROWS+1));
  private readonly khlebushekResting=new Float32Array(KHLEBUSHEK_QUILT_HEIGHT);
  private lift=-1;
  private fold=-1;
  private profile:BedQuiltProfile='kirby';
  private size=1;
  private tug=0;
  private aside=0;
  constructor(){
    const geometry=new T.PlaneGeometry(1,1,24,24);
    geometry.rotateX(-Math.PI/2);
    let map:T.CanvasTexture|undefined;
    if(typeof document!=='undefined'){
      const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
      const ctx=canvas.getContext('2d');
      if(ctx){
        ctx.fillStyle='#829ecb';ctx.fillRect(0,0,256,256);
        for(let y=0;y<8;y++)for(let x=0;x<8;x++){
          ctx.fillStyle=(x+y)%2?'#8ca8d1':'#809bc6';ctx.fillRect(x*32,y*32,32,32);
        }
        ctx.strokeStyle='#bdd0e8';ctx.lineWidth=1;ctx.setLineDash([3,3]);
        for(let i=1;i<8;i++){ctx.beginPath();ctx.moveTo(i*32,0);ctx.lineTo(i*32,256);ctx.moveTo(0,i*32);ctx.lineTo(256,i*32);ctx.stroke();}
        ctx.setLineDash([]);ctx.strokeStyle='#d8e4f1';ctx.lineWidth=6;ctx.strokeRect(4,4,248,248);
        map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
      }
    }
    super(geometry,new T.MeshStandardMaterial({color:map?'#ffffff':'#869dc4',map:map??null,roughness:1,side:T.DoubleSide}));
    this.name='Soft blue bed quilt';this.receiveShadow=true;
    // Bake the fitted model's torso/boot envelope once. A small allowance covers
    // the Idle breathing motion; outside the body the cloth falls onto the bed.
    for(let row=0;row<=PROFILE_ROWS;row++)for(let col=0;col<25;col++){
      const x=(col/24-.5)*3.9,z=-1.15+row*PROFILE_STEP;
      this.resting[row*25+col]=Math.max(1.16,
        bodyHeight(x,z,0,1.17,0,1.035,.99,.87)+.035,
        bodyHeight(x,z,-.49,.245,.18,.56,.33,.71)+.035,
        bodyHeight(x,z,.49,.245,.18,.56,.33,.71)+.035);
      // One asymmetric torso mound follows a flank-sleeping pigeon; the low
      // tail tapers towards the bed foot instead of Kirby's separate boot peaks.
      this.pigeonResting[row*25+col]=Math.max(1.16,
        pigeonHeight(x,z,-.16,1.87,-.38,1.35,.99,1.01)+.095,
        pigeonHeight(x,z,-.24,1.73,.46,.46,.43,.61)+.045);
      // Native supine torso and upturned boots, with the visor above the fold.
      this.metaKnightResting[row*25+col]=Math.max(1.16,
        pigeonHeight(x,z,0,1.89,-.70,.93,.81,.93)+.045,
        pigeonHeight(x,z,-.48,2.10,.225,.50,.64,.36)+.045,
        pigeonHeight(x,z,.48,2.10,.225,.50,.64,.36)+.045,
        pigeonHeight(x,z,0,1.30,.30,.85,.15,1.10)+.045);
    }
    // Steep, continuous skirts bridge the silhouette to the mattress instead of
    // leaving a tent-shaped air gap. This is initialization work, not cloth physics.
    const dx=3.9/24,slope=2.8,diagonal=Math.hypot(dx,PROFILE_STEP)*slope;
    for(const profile of [this.resting,this.pigeonResting,this.metaKnightResting,this.khlebushekResting])for(const reverse of [false,true])for(let j=0;j<profile.length;j++){
      const index=reverse?profile.length-1-j:j,row=Math.floor(index/25),col=index%25,sign=reverse?1:-1;
      let height=profile[index];
      if(col+sign>=0&&col+sign<25)height=Math.max(height,profile[index+sign]-dx*slope);
      if(row+sign>=0&&row+sign<=PROFILE_ROWS){
        height=Math.max(height,profile[index+sign*25]-PROFILE_STEP*slope);
        for(const side of [-1,1])if(col+side>=0&&col+side<25)height=Math.max(height,profile[index+sign*25+side]-diagonal);
      }
      profile[index]=height;
    }
    this.setPose(0,0);
    geometry.boundingSphere=new T.Sphere(new T.Vector3(0,1.9,0),4);
  }
  setPose(lift:number,fold:number,profile:BedQuiltProfile='kirby',size=1,tug=0,aside=0){
    if(this.lift===lift&&this.fold===fold&&this.profile===profile&&this.size===size&&this.tug===tug&&this.aside===aside)return;
    this.lift=lift;this.fold=fold;this.profile=profile;this.size=size;this.tug=tug;this.aside=aside;
    const envelope=profile==='khlebushek'?this.khlebushekResting:profile==='meta-knight'?this.metaKnightResting:profile==='pigeon'?this.pigeonResting:this.resting;
    const rest=profile==='khlebushek'?BED_KHLEBUSHEK_REST:profile==='meta-knight'?BED_META_KNIGHT_REST:profile==='pigeon'?BED_PIGEON_REST:BED_REST,scale=T.MathUtils.lerp(1,size,lift);
    const positions=this.geometry.getAttribute('position'),uv=this.geometry.getAttribute('uv');
    const top=T.MathUtils.lerp(-1.15,.9,fold);
    const gathering=profile==='khlebushek'?T.MathUtils.smoothstep(fold,.55,1):0;
    for(let i=0;i<positions.count;i++){
      const u=uv.getX(i),v=1-uv.getY(i),x=(u-.5)*3.9;
      const grip=tug?(1-T.MathUtils.smoothstep(Math.abs(Math.abs(x)-1),0,.41))*(1-v)**3*tug:0;
      const z=T.MathUtils.lerp(top,1.5,v)-.11*grip;
      // Keep the skirts on the full mattress, concentrating the inner grid on
      // the smaller body so its curved silhouette still has enough vertices.
      const spreadX=x*T.MathUtils.lerp(scale,1,T.MathUtils.smoothstep(Math.abs(x),1.625,1.95));
      const clothX=T.MathUtils.lerp(spreadX,1.19+.24*x,aside);
      const clothZ=T.MathUtils.lerp(rest.z+(z-rest.z)*scale,z,T.MathUtils.smoothstep(v,.9,1));
      const sides=T.MathUtils.smoothstep(Math.abs(clothX),1.76,1.95);
      const row=T.MathUtils.clamp((z+1.15)/PROFILE_STEP,0,PROFILE_ROWS),lo=Math.min(PROFILE_ROWS-1,Math.floor(row)),col=i%25;
      const resting=T.MathUtils.lerp(envelope[lo*25+col],envelope[(lo+1)*25+col],row-lo);
      const wrinkles=.008*Math.sin(u*Math.PI*12)*Math.sin(v*Math.PI)*lift*size;
      const ridge=gathering?.13*gathering*Math.sin(Math.PI*T.MathUtils.clamp(v/.49,0,1))*(1-.5*sides):0;
      positions.setXYZ(i,clothX,1.16-.37*sides+lift*(resting-1.16)*size+wrinkles+ridge+.09*grip,clothZ);
    }
    positions.needsUpdate=true;this.geometry.computeVertexNormals();
  }
}
