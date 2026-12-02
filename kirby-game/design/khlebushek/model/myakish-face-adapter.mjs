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

// Bind after SkeletonUtils.clone. Update after the AnimationMixer has sampled a pose.
export function bindMyakishFace(root, layout) {
  const mouth = root.getObjectByName(layout.mouthBone);
  const brow = root.getObjectByName(layout.browBone);
  const eyelid = root.getObjectByName(layout.eyelidBone);
  if (!mouth || !brow || !eyelid) throw new Error('Missing Myakish face bones');

  const mouthValues = new Float32Array(4);
  const browValues = new Float32Array(3);
  const uniforms = {
    myakishMouth: {value: mouthValues},
    myakishBrows: {value: browValues},
    myakishLayout: {value: [layout.columns, layout.rows, layout.tileSize - 2 * layout.padding, layout.padding]},
  };
  const owners = [];
  root.traverse(object => {
    if (!object.isMesh) return;
    const source = Array.isArray(object.material) ? object.material : [object.material];
    const slots = source.map((original, index) => {
      if (original.name !== layout.material || !original.map) return original;
      const material = original.clone();
      material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>' + faceFragment)
          .replace('#include <map_fragment>', 'diffuseColor.rgb *= myakishFaceColor(vMapUv);');
      };
      material.customProgramCacheKey = () => 'myakish-painted-face';
      owners.push({object,index,original,material});
      return material;
    });
    if (slots.some((slot, index) => slot !== source[index])) {
      object.material = Array.isArray(object.material) ? slots : slots[0];
    }
  });
  if (!owners.length) throw new Error('Missing Myakish face atlas material');

  function update() {
    mouthValues[0] = 0.124 * mouth.scale.x;
    mouthValues[1] = 0.026 * mouth.scale.y;
    mouthValues[2] = 0.046 + (mouth.scale.z - 1) * 0.125;
    mouthValues[3] = eyelid.scale.y;
    browValues[0] = (brow.scale.x - 1) * 0.1;
    browValues[1] = (brow.scale.y - 1) * 0.5;
    browValues[2] = Math.max(0, Math.min(1, brow.scale.z - 1));
  }

  update();
  return {
    update,
    dispose() {
      for (const {object,index,original,material} of owners) {
        if (Array.isArray(object.material)) object.material[index] = original;
        else object.material = original;
        material.dispose();
      }
    },
  };
}
