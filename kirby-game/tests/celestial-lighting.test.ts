import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AmbientLight,Color,HemisphereLight,InstancedMesh,LightProbe,MeshStandardMaterial,MeshLambertMaterial,PerspectiveCamera,Scene,ShaderChunk,Vector3,type Mesh,type ShaderMaterial,type WebGLRenderer,type WebGLProgramParametersWithUniforms} from 'three';
import {CelestialLighting} from '../src/celestial-lighting';
import {CELESTIAL_ORBIT_NORMAL,daylight} from '../src/day-cycle';
import {StableCSM} from '../src/stable-shadows';
import {createSky} from '../src/sky';

test('thin tree leaves transmit the existing light without affecting other surfaces or shader cache entries',()=>{
 const scene=new Scene(),shadows=new StableCSM({camera:new PerspectiveCamera(),parent:scene,cascades:2}),lighting=new CelestialLighting(shadows,scene),leaf=new MeshLambertMaterial(),wood=new MeshLambertMaterial();
 try{
  leaf.userData.leafLightTransmission=.32;lighting.setupMaterial(leaf);lighting.setupMaterial(wood);
  const make=()=>({uniforms:{},vertexShader:'',fragmentShader:'#include <lights_lambert_pars_fragment>'} as WebGLProgramParametersWithUniforms),a=make(),b=make();
  leaf.onBeforeCompile(a,{} as WebGLRenderer);wood.onBeforeCompile(b,{} as WebGLRenderer);
  assert(a.fragmentShader.includes('0.320 * saturate(-leafDot)'));assert.equal(b.fragmentShader,'#include <lights_lambert_pars_fragment>');
  assert.notEqual(leaf.customProgramCacheKey(),wood.customProgramCacheKey());assert(!leaf.transparent);assert.equal(shadows.lights.length,2);
  assert(!ShaderChunk.lights_lambert_pars_fragment.includes('leafDot'),'do not modify global Three shaders');
 }finally{leaf.dispose();wood.dispose();shadows.dispose();shadows.remove();}
});

test('one celestial source lights both shadow cascades from the visible sun or moon',()=>{
 const scene=new Scene(),camera=new PerspectiveCamera(48,1.6,.75,1200);
 camera.position.set(80,8,-20);camera.lookAt(0,0,0);
 const shadows=new StableCSM({camera,parent:scene,cascades:2,shadowMapSize:1024}),lighting=new CelestialLighting(shadows,scene),sky=createSky(scene);
 try{
  for(const phase of [.02,.125,.25,.4,.48,.52,.625,.75,.9,.98]){
   const time=daylight(phase);lighting.update(time);shadows.update();sky(0,camera,time);scene.updateMatrixWorld(true);
   const body=scene.getObjectByName(time.elevation>=0?'Sun disc':'Moon')!;
   assert(body.visible);
   const source=body.position.clone().sub(camera.position).normalize();
   for(const light of shadows.lights){
    assert(light.target.position.clone().sub(light.position).normalize().dot(source)<-.999999,'light must point from the visible celestial body');
    assert.equal(light.intensity,shadows.lights[0].intensity);assert(light.color.equals(shadows.lights[0].color));
   }
   assert.equal(lighting.source,time.elevation>=0?'sun':'moon');
   assert(source.y>0);assert(source.y<.6,'the celestial path must not put the body directly overhead');
   assert(Math.abs(source.dot(new Vector3().fromArray(CELESTIAL_ORBIT_NORMAL)))<1e-9,'shadow orientation stays perpendicular to the whole orbit');
  }
  assert(!scene.children.some(o=>o instanceof HemisphereLight||o instanceof AmbientLight),'remove the strong omnidirectional fill');
  assert.equal(shadows.lights.length,2,'reuse the existing shadow maps');
 }finally{shadows.dispose();shadows.remove();}
});

test('the sky and ground provide cool fill by day and moonlight with a smooth horizon handoff',()=>{
 const scene=new Scene(),camera=new PerspectiveCamera(),shadows=new StableCSM({camera,parent:scene,cascades:2,shadowMapSize:1024}),lighting=new CelestialLighting(shadows,scene);
 const irradiance=(n:Vector3)=>lighting.reflected.sh.getIrradianceAt(n,new Vector3());
 try{
  for(const [phase,sky,ground] of [[.25,new Vector3(1.03,1.29,1.8),new Vector3(.73,.59,.79)],[.75,new Vector3(.28,.36,.66),new Vector3(.11,.075,.22)]] as const){
   lighting.update(daylight(phase));const direct=shadows.lights[0].intensity;
   assert.equal(shadows.lights[0].color.getHexString(),phase===.25?'ffe6bf':'bdd1f1');
   assert(irradiance(new Vector3(0,1,0)).distanceTo(sky)<1e-6);
   assert(irradiance(new Vector3(0,-1,0)).distanceTo(ground)<1e-6);
   for(const normal of [new Vector3(0,1,0),new Vector3(1,0,0),new Vector3(0,-1,0)]){
    const reflected=irradiance(normal);
    assert(reflected.toArray().every(v=>v>0&&v<direct*.5),'reflection must stay positive and subordinate to the celestial source');
   }
  }
  for(const phase of [0,.5,1]){
   lighting.update(daylight(phase));assert.equal(shadows.lights[0].intensity,0);
   lighting.update(daylight(phase-1e-6));const before=irradiance(new Vector3(0,1,0)),a=shadows.lights[0].intensity;
   lighting.update(daylight(phase+1e-6));const after=irradiance(new Vector3(0,1,0));
   assert(before.distanceTo(after)<.0001);assert(Math.abs(a-shadows.lights[0].intensity)<.0001);
  }
 }finally{shadows.dispose();shadows.remove();}
});

test('instanced clouds keep a level base and an uneven crown as they drift',()=>{
 const scene=new Scene(),camera=new PerspectiveCamera(),update=createSky(scene);
 update(0,camera,daylight(.25));
 const clouds=scene.getObjectByName('Drifting clouds');
 assert(clouds instanceof InstancedMesh);assert.equal(clouds.count,28*7);
 const before=clouds.instanceMatrix.array.slice();
 update(1,camera,daylight(.75));
 const after=clouds.instanceMatrix.array;
 for(let i=0;i<clouds.count;i+=7){
  const base=before[i*16+13]-before[i*16+5],dx=after[i*16+12]-before[i*16+12];
  assert(dx>1&&dx<1.5);
  let low=Infinity,high=0;
  for(let j=i;j<i+7;j++){
   const k=j*16,r=after[k+5];low=Math.min(low,r);high=Math.max(high,r);
   assert(Math.abs(after[k+13]-r-base)<.0001);
   assert(Math.abs(after[k+12]-before[k+12]-dx)<.0001);
   for(let c=0;c<16;c++)if(c!==12)assert.equal(after[k+c],before[k+c]);
  }
  assert(high>low*2);
 }
});

test('twilight reflection brightens the horizon handoff without changing established day or night',()=>{
 const scene=new Scene(),shadows=new StableCSM({camera:new PerspectiveCamera(),parent:scene,cascades:2}),lighting=new CelestialLighting(shadows,scene);
 const normal=new Vector3(0,1,0),read=()=>lighting.reflected.sh.getIrradianceAt(normal,new Vector3());
 try{
  for(let step=0;step<=200;step++){
   const time=daylight(step/200);
   lighting.update({...time,shadowStrength:1});const ordinary=read();
   lighting.update(time);const actual=read();
   if(Math.abs(time.elevation)>=.16)assert(actual.equals(ordinary),'day and moonlight reflection must be unchanged outside the handoff');
   else{
    assert(actual.toArray().every((value,i)=>value>=ordinary.getComponent(i)),'twilight must never dim shaded surfaces');
    if(Math.abs(time.elevation)<=.02)assert(actual.length()>ordinary.length()*1.1,'retain extra diffuse light when direct illumination vanishes');
   }
   if(time.shadowStrength===0)assert.equal(shadows.lights[0].intensity,0,'do not revive a shadow at the sun/moon switch');
  }
  assert.equal(scene.children.filter(o=>o instanceof LightProbe).length,1,'reuse the existing probe');
  assert.equal(shadows.lights.length,2,'no additional shadow passes');
 }finally{shadows.dispose();shadows.remove();}
});

test('the sky and meadow brighten smoothly at sunrise and darken smoothly at sunset',()=>{
 const scene=new Scene(),camera=new PerspectiveCamera(),shadows=new StableCSM({camera,parent:scene,cascades:2}),lighting=new CelestialLighting(shadows,scene),update=createSky(scene);
 const dome=scene.getObjectByName('Daylight sky gradient') as Mesh,sky=(dome.material as ShaderMaterial).uniforms;
 const weights=new Vector3(.2126,.7152,.0722),up=new Vector3(0,1,0),down=new Vector3(0,-1,0);
 const luminance=(c:Color)=>weights.dot(new Vector3(c.r,c.g,c.b));
 const bounce=(n:Vector3)=>weights.dot(lighting.reflected.sh.getIrradianceAt(n,new Vector3()));
 try{
  for(const sunrise of [true,false]){
   let previous:number[]|undefined;
   // Sample both handoffs from dark to light. One cascade represents the direct source.
   for(let i=-160;i<=160;i++){
    const phase=Math.asin(i/1000)/(2*Math.PI),time=daylight(sunrise?phase:.5-phase);
    lighting.update(time);update(0,camera,time);
    const light=shadows.lights[0],direct=light.intensity*Math.abs(time.sunDirection[1])*luminance(light.color);
    const values=[bounce(up),bounce(down),bounce(up)+direct,luminance(sky.horizon.value.clone().convertSRGBToLinear()),luminance(sky.top.value.clone().convertSRGBToLinear())];
    if(previous)for(let k=0;k<values.length;k++){
     const change=values[k]-previous[k];
     assert(change>=-1e-8&&change<.01,`unexpected luminance change ${change} at elevation ${time.elevation}, channel ${k}`);
    }
    previous=values;
   }
  }
 }finally{shadows.dispose();shadows.remove();}
});

test('cheap reflection evaluates only its two active coefficients and preserves surface and shadow shaders',()=>{
 const scene=new Scene(),shadows=new StableCSM({camera:new PerspectiveCamera(),parent:scene,cascades:2}),lighting=new CelestialLighting(shadows,scene),material=new MeshStandardMaterial();
 let surfaceCompiled=false;
 try{
  shadows.setupMaterial(material);const shadowShader=material.onBeforeCompile;
  material.onBeforeCompile=(shader,renderer)=>{shadowShader.call(material,shader,renderer);surfaceCompiled=true;};lighting.setupMaterial(material);
  const shader={uniforms:{},vertexShader:'',fragmentShader:'#include <lights_pars_begin>\n#include <shadowmap_pars_fragment>\n#include <lights_fragment_begin>'} as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader,{} as WebGLRenderer);
  assert(surfaceCompiled);assert(shader.uniforms.stableShadowDepth);
  assert(shader.fragmentShader.includes('lightProbe[1] * (1.023328 * dot(normal, viewMatrix[1].xyz))'));
  assert(!shader.fragmentShader.includes('shGetIrradianceAt( worldNormal, lightProbe )'));
  assert(ShaderChunk.lights_pars_begin.includes('shGetIrradianceAt( worldNormal, lightProbe )'),'do not globally change Three shaders');
  const camera=shadows.camera;
  for(const eye of [new Vector3(3,8,12),new Vector3(-9,2,-5)]){
   camera.position.copy(eye);camera.lookAt(0,0,0);camera.updateMatrixWorld();
   const skyAxis=new Vector3().setFromMatrixColumn(camera.matrixWorldInverse,1);
   for(const normal of [new Vector3(0,1,0),new Vector3(1,2,-3).normalize(),new Vector3(-1,-2,4).normalize()]){
    assert(Math.abs(normal.clone().transformDirection(camera.matrixWorldInverse).dot(skyAxis)-normal.y)<1e-9,'cheap vertical irradiance must not change when orbiting the camera');
   }
  }
 }finally{shadows.dispose();shadows.remove();material.dispose();}
});
