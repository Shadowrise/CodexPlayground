import {Color,LightProbe,ShaderChunk,type Material,type Scene} from 'three';
import {CELESTIAL_MAX_HEIGHT,type Daylight} from './day-cycle';
import type {StableCSM} from './stable-shadows';

const sun=new Color('#ffe6bf'),moon=new Color('#bdd1f1'),lowSun=new Color('#ffb783');
// Linear irradiance at the two poles of the probe. Cool skylight and a
// lavender bounce keep shaded leaves and undersides distinct from the grass.
const daySky=new Color(1.03,1.29,1.80),nightSky=new Color(.28,.36,.66),duskSky=new Color('#ffc494');
const dayGround=new Color(.73,.59,.79),nightGround=new Color(.11,.075,.22);

/** One celestial source, represented by the existing two shadow cascades.
 * The probe approximates its diffuse reflection off sky and ground;
 * it emits no light and needs no environment maps or render passes. */
export class CelestialLighting{
 readonly reflected=new LightProbe();
 source:'sun'|'moon'='sun';
 private sky=new Color();private ground=new Color();
 constructor(readonly shadows:StableCSM,scene:Scene){
  this.reflected.name='Reflected celestial sky and ground';scene.add(this.reflected);
  shadows.lights.forEach((light,i)=>light.name=`Celestial shadow cascade ${i+1}`);
 }
 setupMaterial(material:Material){
  const compile=material.onBeforeCompile;
  if(material.userData.leafLightTransmission){
   const cacheKey=material.customProgramCacheKey;
   material.customProgramCacheKey=function(){return cacheKey.call(this)+'|leaf-transmission-'+material.userData.leafLightTransmission;};
  }
  material.onBeforeCompile=function(shader,renderer){
   compile.call(this,shader,renderer);
   // This probe only uses the constant and vertical coefficients. Avoid the
   // full nine-coefficient SH evaluation on every grass/leaf fragment.
   shader.fragmentShader=shader.fragmentShader.replace('#include <lights_pars_begin>',ShaderChunk.lights_pars_begin.replace(
    'vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );',
    'vec3 irradiance = lightProbe[0] * 0.886227 + lightProbe[1] * (1.023328 * dot(normal, viewMatrix[1].xyz));'));
   if(material.userData.leafLightTransmission){
    // Thin leaves transmit a little sunlight to the underside. This stays
    // opaque, uses the existing light, and keeps tall crowns from looking black.
    const transmission=Number(material.userData.leafLightTransmission).toFixed(3);
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_lambert_pars_fragment>',ShaderChunk.lights_lambert_pars_fragment.replace(
     'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
     `float leafDot = dot( geometryNormal, directLight.direction );\n float dotNL = saturate(leafDot) + ${transmission} * saturate(-leafDot);`));
   }
  };
 }
 update(time:Daylight){
  this.source=time.elevation>=0?'sun':'moon';
  const height=Math.abs(time.sunDirection[1])/CELESTIAL_MAX_HEIGHT;
  const intensity=(this.source==='sun'?4.6*.87:2.2)*(.72+.28*height)*time.shadowStrength;
  for(const light of this.shadows.lights){
   light.color.copy(this.source==='sun'?sun:moon);
   if(this.source==='sun')light.color.lerp(lowSun,time.twilight);
   light.intensity=intensity;
  }
  this.shadows.lightDirection.fromArray(time.shadowDirection);
  this.sky.copy(daySky).lerp(nightSky,time.night).lerp(duskSky,time.twilight*.65);
  this.ground.copy(dayGround).lerp(nightGround,time.night);
  // With the stronger probe, a small lift covers the handoff without a
  // brightness peak followed by a dip as the sun clears the horizon.
  const horizonReflection=1+.15*(1-time.shadowStrength);
  this.sky.multiplyScalar(horizonReflection);this.ground.multiplyScalar(horizonReflection);
  // Degree-one SH: irradiance varies smoothly from sky to ground by surface
  // normal. No per-frame captures, textures or extra shadow maps are needed.
  const [constant,vertical]=this.reflected.sh.coefficients;
  constant.set(this.sky.r+this.ground.r,this.sky.g+this.ground.g,this.sky.b+this.ground.b).multiplyScalar(.5/.886227);
  vertical.set(this.sky.r-this.ground.r,this.sky.g-this.ground.g,this.sky.b-this.ground.b).multiplyScalar(.5/1.023328);
 }
}
