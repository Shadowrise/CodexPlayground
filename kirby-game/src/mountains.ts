import { createMountainTexture } from './mountain-texture';
import * as THREE from 'three';
import { MEADOW_HALF_SIZE as H, MOUNTAIN_WIDTH as W } from './world-bounds';
import {BIOME_TERRAIN} from './biome-style';
import {mountainElevation as height,MOUNTAIN_ALONG,MOUNTAIN_ACROSS,MOUNTAIN_PEAK_SITE} from './mountain-surface';
import {createMountainWoodland} from './mountain-woodland';

/** Continuous square heightfield: adjoining sides share their corner vertices. */
export function createMountains() {
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [], normals:number[]=[];
  const along = MOUNTAIN_ALONG, across = MOUNTAIN_ACROSS;
  const forest=new THREE.Color('#498d88'),rock=new THREE.Color('#7f83bb'),snow=new THREE.Color('#ffe8de'),summitStone=new THREE.Color('#a9b2b1');
  // Same smooth boundaries as the meadow: spruce, birch, autumn and orchard.
  const order=['spruce','birch','autumn','orchard'] as const;
  const greens=order.map(b=>new THREE.Color(BIOME_TERRAIN[b].foothill));
  const southColor=new THREE.Color(),green=new THREE.Color(),c=new THREE.Color(),normal=new THREE.Vector3();
  // Keep the vertex format, but drop insignificant mantissa bits so the baked gradients compress well.
  const channel=(v:number)=>Math.round(v*1024)/1024;
  for (let side = 0; side < 4; side++) {
    const base = positions.length / 3;
    for (let j = 0; j <= across; j++) for (let i = 0; i <= along; i++) {
      const r = H + W * j / across, tangent = (i / along * 2 - 1) * r;
      const x = side === 0 ? tangent : side === 1 ? r : side === 2 ? -tangent : -r;
      const z = side === 0 ? -r : side === 1 ? tangent : side === 2 ? r : -tangent;
      const y = height(x, z);
      positions.push(x, y - .025, z);
      // Continuous UVs at corners; 64 repeats close the ring without a seam.
      uvs.push((side+i/along)*16,(r-H)/16+y/24);
      const dx=(height(x+.35,z)-height(x-.35,z))/.7,dz=(height(x,z+.35)-height(x,z-.35))/.7;
      normal.set(-dx,1,-dz).normalize();normals.push(normal.x,normal.y,normal.z);
      // World coordinates keep the painted ridges continuous at all four corners.
      const shoulder=y-.025+3*Math.sin(.11*x+.08*z)+3*Math.cos(.14*z+.1*x)+2*Math.sin(.23*z+.37*x);
      c.copy(forest).lerp(rock,THREE.MathUtils.smoothstep(shoulder,21,54)).lerp(snow,THREE.MathUtils.smoothstep(shoulder-5*(1-normal.y),54,60));
      if(y<9){
        const east=.5+.5*Math.tanh((x+12*Math.sin(z*.025))/18),south=.5+.5*Math.tanh((z+10*Math.sin(x*.032))/18);
        green.copy(greens[0]).lerp(greens[1],east).lerp(southColor.copy(greens[2]).lerp(greens[3],east),south);
        c.lerp(green,.1*(1-THREE.MathUtils.smoothstep(y,1,9)));
      }
      c.multiplyScalar((.89+.08*Math.sin(.17*x+.3*z)+.045*Math.sin(.45*z-.06*x))*(.75+.25*normal.y));
      if(y>83.5){
        // Keep the level landing readable against the surrounding snow.
        const distance=Math.hypot(x-MOUNTAIN_PEAK_SITE.x,z-MOUNTAIN_PEAK_SITE.z);
        const cleared=(1-THREE.MathUtils.smoothstep(distance,MOUNTAIN_PEAK_SITE.radius-.6,MOUNTAIN_PEAK_SITE.radius+1.2))*THREE.MathUtils.smoothstep(y,83.5,84.6);
        c.lerp(summitStone,cleared*.92);
      }
      colors.push(channel(c.r),channel(c.g),channel(c.b));
      if (j < across && i < along) { const a = base + j * (along + 1) + i, b = a + along + 1; indices.push(a, a + 1, b, a + 1, b + 1, b); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));geometry.setIndex(indices);
  const texture=createMountainTexture();
  const mountains = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, map:texture,bumpMap:texture,bumpScale:.32,roughness: 1 }));
  mountains.name = 'Continuous square mountain range'; mountains.receiveShadow = true;
  mountains.add(createMountainWoodland());
  return mountains;
}
