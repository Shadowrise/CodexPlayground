import {Mesh,type Material,type MeshStandardMaterial,type Object3D} from 'three';

export type KhlebushekFaceLayout={
 material:string;columns:number;rows:number;tileSize:number;padding:number;
 mouthBone:string;browBone:string;eyelidBone:string;
};

const faceFragment = /* glsl */ `
uniform vec4 myakishMouth;
uniform vec3 myakishBrows;
uniform vec4 myakishLayout;

vec4 myakishPaintTile(vec2 faceUV, vec2 tile) {
  float edge = 0.5 / (myakishLayout.z + 2.0 * myakishLayout.w);
  vec2 texel = (faceUV * myakishLayout.z + myakishLayout.w) /
      (myakishLayout.z + 2.0 * myakishLayout.w);
  vec2 atlasUV = (tile + clamp(texel, edge, 1.0 - edge)) / myakishLayout.xy;
  return texture2D(map, vec2(atlasUV.x, 1.0 - atlasUV.y));
}

vec3 myakishFaceColor(vec2 atlasUV) {
  vec2 texel = vec2(atlasUV.x, 1.0 - atlasUV.y) * myakishLayout.xy;
  vec2 uv = (texel * (myakishLayout.z + 2.0 * myakishLayout.w) - myakishLayout.w) /
      myakishLayout.z;
  vec2 p = vec2(-0.84, 1.55) + uv * vec2(1.68, 1.09);
  vec3 skin = myakishPaintTile(uv, vec2(1.0, 0.0)).rgb;

  float eye = myakishMouth.w;
  float daze = myakishBrows.z;
  float opened = smoothstep(0.12, 0.44, eye);
  float eyeZ = 2.2 + (p.y - 2.2) / max(0.13, eye);
  vec4 openEyes = myakishPaintTile(vec2(uv.x, (eyeZ - 1.55) / 1.09), vec2(2.0, 0.0));
  vec4 shutEyes = myakishPaintTile(uv, vec2(3.0, 0.0));
  vec4 spirals = myakishPaintTile(uv, vec2(1.0, 1.0));
  skin = mix(skin, openEyes.rgb, openEyes.a * opened * (1.0 - daze));
  skin = mix(skin, shutEyes.rgb, shutEyes.a * (1.0 - opened) * (1.0 - daze));
  skin = mix(skin, spirals.rgb, spirals.a * daze);
  float browZ = p.y - myakishBrows.x - myakishBrows.y * (abs(p.x) - 0.315);
  vec4 brows = myakishPaintTile(vec2(uv.x, (browZ - 1.55) / 1.09), vec2(0.0, 1.0));
  skin = mix(skin, brows.rgb, brows.a);

  float width = myakishMouth.x;
  float height = myakishMouth.y;
  float mx = p.x / width;
  float center = 1.812 + myakishMouth.z * min(mx * mx, 1.0);
  float mz = (p.y - center) / height;
  float sd = (1.0 - length(vec2(mx, mz))) * min(width, height);
  float mouth = smoothstep(-0.004, 0.004, sd);
  float tongue = smoothstep(-0.12, 0.12, 1.0 - length(vec2(mx / 0.59, (mz + 0.55) / 0.26)));
  tongue *= smoothstep(0.094, 0.116, height);
  vec3 ink = mix(vec3(0.283, 0.047, 0.021), vec3(0.815, 0.258, 0.15), tongue);
  return mix(skin, ink, mouth);
}
`;

const paintedShaders=new WeakMap<Material,Material['onBeforeCompile']>();
function applyPaintShader(material:Material,compile:Material['onBeforeCompile']){
 material.onBeforeCompile=compile;
 material.customProgramCacheKey=()=> 'khlebushek-painted-face';
 paintedShaders.set(material,compile);
}
/** The arena replaces meadow lighting on cloned materials. Retain the face paint alone. */
export function copyKhlebushekPaint(source:Material,copy:Material){
 const compile=paintedShaders.get(source);
 if(compile)applyPaintShader(copy,compile);
}

/** Read the final pose at draw time, after rides and fruit overlays have updated it. */
export function bindKhlebushekFace(root:Object3D,layout:KhlebushekFaceLayout){
 const mouth=root.getObjectByName(layout.mouthBone)!.scale;
 const brow=root.getObjectByName(layout.browBone)!.scale;
 const eye=root.getObjectByName(layout.eyelidBone)!.scale;
 const mouthValues=new Float32Array(4),browValues=new Float32Array(3);
 const uniforms={
  myakishMouth:{value:mouthValues},myakishBrows:{value:browValues},
  myakishLayout:{value:[layout.columns,layout.rows,layout.tileSize-2*layout.padding,layout.padding]},
 };
 const update=()=>{
  mouthValues[0]=.124*mouth.x;
  mouthValues[1]=.026*mouth.y;
  mouthValues[2]=.046+(mouth.z-1)*.125;
  mouthValues[3]=eye.y;
  browValues[0]=(brow.x-1)*.1;
  browValues[1]=(brow.y-1)*.5;
  browValues[2]=Math.max(0,Math.min(1,brow.z-1));
 };
 root.traverse(object=>{
  if(!(object instanceof Mesh))return;
  const materials=(Array.isArray(object.material)?object.material:[object.material]) as MeshStandardMaterial[];
  for(const material of materials){
   if(material.name!==layout.material)continue;
   applyPaintShader(material,shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <map_pars_fragment>','#include <map_pars_fragment>'+faceFragment)
      .replace('#include <map_fragment>','diffuseColor.rgb *= myakishFaceColor(vMapUv);');
   });
   object.onBeforeRender=update;
  }
 });
 update();
}
