import {daylight,type Daylight} from './day-cycle';
import * as THREE from 'three';
import {createForestBackdrop} from './forest-backdrop';

const cloudCount=28,puffs=7;
function prepareClouds(clouds:THREE.InstancedMesh){
  const offsetX=new Float32Array(clouds.count),matrix=new THREE.Matrix4();
  clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for(let i=0;i<cloudCount;i++){
    const size=7+(i%4)*2,y=85+(i%5)*13,z=(i*229.7)%820-410+Math.sin(3*2.3)*size*.45;
    const slope=.42*Math.sin(i*1.7),depth=.74+.11*Math.cos(.43*i),shift=Math.sin(i*4.2);
    for(let j=0;j<puffs;j++){
      // Lifting each puff by its radius leaves a common base under the uneven crown.
      const k=i*puffs+j,offset=j-3,peak=.33+1.04*Math.exp(-.59*(offset+shift)**2)+.28*Math.cos(i+j*3)**2;
      offsetX[k]=offset*size*.87;
      matrix.makeScale(size*(.86+.25*Math.sin(i+j)**2),size*peak,size*depth);
      matrix.setPosition(offsetX[k],y+size*(peak-.58),z+offset*size*slope);
      clouds.setMatrixAt(k,matrix);
    }
  }
  // Only horizontal translation changes as the wind moves each cloud.
  return (elapsed:number)=>{
    const transforms=clouds.instanceMatrix.array;
    for(let i=0;i<cloudCount;i++){
      const x=(i*137.3+elapsed*(1.1+i%3*.18))%820-410;
      for(let j=0,k=i*puffs;j<puffs;j++,k++)transforms[k*16+12]=x+offsetX[k];
    }
    clouds.instanceMatrix.needsUpdate=true;
  };
}

export function createSky(scene: THREE.Scene) {
  const sun = new THREE.Mesh(new THREE.SphereGeometry(19,32,20),new THREE.MeshBasicMaterial({color:'#fff3ba',fog:false,toneMapped:false,transparent:true,depthWrite:false}));
  sun.name='Sun disc';sun.renderOrder=-12; scene.add(sun);
  const moon=new THREE.Group();moon.name='Moon';scene.add(moon);
  moon.add(new THREE.Mesh(new THREE.SphereGeometry(13,32,20),new THREE.MeshBasicMaterial({color:'#dbe8ff',fog:false,toneMapped:false,transparent:true,depthWrite:false})));
  for(let i=0;i<12;i++){const a=i*2.399,r=2+Math.sqrt(i/12)*8,x=Math.cos(a)*r,y=Math.sin(a)*r;const crater=new THREE.Mesh(new THREE.SphereGeometry(1,12,8),new THREE.MeshBasicMaterial({color:i%2?'#adbdd4':'#c0cfe3',fog:false,transparent:true,depthWrite:false}));crater.position.set(x,y,Math.sqrt(169-r*r));crater.scale.set(1+i%3*.5,1+i%3*.4,.18);moon.add(crater);}
  moon.traverse(o=>{if(o instanceof THREE.Mesh)o.renderOrder=-12;});
  let starSeed=177;
  const randomStar=()=>((starSeed=Math.imul(starSeed,1664525)+1013904223|0)>>>0)/4294967296;
  const starPositions:number[]=[],starColors:number[]=[],starTint=new THREE.Color();
  for(let i=0;i<2200;i++){
    const y=.015+randomStar()*.98,a=randomStar()*Math.PI*2,r=Math.sqrt(1-y*y);
    starPositions.push(Math.cos(a)*r*900,y*900,Math.sin(a)*r*900);
    starTint.setHSL(.56+randomStar()*.18,.12+randomStar()*.25,.58+randomStar()*.34);starColors.push(...starTint.toArray());
  }
  const starsGeometry=new THREE.BufferGeometry();starsGeometry.setAttribute('position',new THREE.Float32BufferAttribute(starPositions,3));starsGeometry.setAttribute('color',new THREE.Float32BufferAttribute(starColors,3));
  const stars=new THREE.Points(starsGeometry,new THREE.PointsMaterial({size:1.4,sizeAttenuation:false,vertexColors:true,fog:false,toneMapped:false,transparent:true,depthWrite:false}));stars.name='Night stars';stars.renderOrder=-13;stars.frustumCulled=false;scene.add(stars);
  const updateForest=createForestBackdrop(scene);
  const glowMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{tint:{value:new THREE.Color('#ffc259')},strength:{value:1}},
    vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:'varying vec2 vUv; uniform vec3 tint; uniform float strength; void main(){float r=length(vUv-.5)*2.;float a=pow(max(0.,1.-r),3.)*.38;gl_FragColor=vec4(tint,a*strength);}',
  });
  const halo=new THREE.Mesh(new THREE.PlaneGeometry(110,110),glowMaterial);halo.name='Soft sunlight halo';halo.renderOrder=-11;scene.add(halo);
  // One depth-tested billboard: foreground scenery hides the rays without a postprocess pass.
  const rayMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false,
    uniforms:{strength:{value:0},tint:{value:new THREE.Color('#ffe1a3')}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`
      varying vec2 vUv;
      uniform float strength;
      uniform vec3 tint;
      void main(){
        vec2 p=(vUv-.5)*2.;
        float r=length(p),a=atan(p.y,p.x);
        float broad=pow(.5+.5*sin(a*9.+.7*sin(a*3.)),10.);
        float fine=pow(.5+.5*cos(a*17.+.9),24.);
        float reach=.72+.18*sin(a*5.+.6);
        float taper=pow(1.-smoothstep(.08,reach,r),1.5);
        float core=smoothstep(.045,.13,r);
        float alpha=(broad*.17+fine*.065)*taper*core*strength;
        gl_FragColor=vec4(tint,alpha);
      }`,
  });
  const rays=new THREE.Mesh(new THREE.PlaneGeometry(460,460),rayMaterial);
  rays.name='Soft sun rays';rays.renderOrder=-11;scene.add(rays);
  const cloudMaterial=new THREE.MeshStandardMaterial({color:'#fffaf0',roughness:1,fog:true});
  const geometry=new THREE.SphereGeometry(1,12,8);
  const clouds=new THREE.InstancedMesh(geometry,cloudMaterial,cloudCount*puffs);
  clouds.name='Drifting clouds';clouds.frustumCulled=false;scene.add(clouds);
  const driftClouds=prepareClouds(clouds);
  const horizonMaterial=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{top:{value:new THREE.Color()},horizon:{value:new THREE.Color()}},vertexShader:'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec3 dir;uniform vec3 top;uniform vec3 horizon;void main(){float h=smoothstep(0.,.65,normalize(dir).y);gl_FragColor=vec4(mix(horizon,top,h),1.);}'});
  const dome=new THREE.Mesh(new THREE.SphereGeometry(950,24,12),horizonMaterial);dome.name='Daylight sky gradient';dome.renderOrder=-10;scene.add(dome);
  const dayColor=new THREE.Color('#fffaf0'),nightColor=new THREE.Color('#8394b5'),sunsetColor=new THREE.Color('#ffc19d');
  // The dome writes its gradient directly to the screen, bypassing tone mapping.
  const topDay=new THREE.Color(.13,.59,.95),topNight=new THREE.Color('#091127'),topDusk=new THREE.Color('#82669a'),horizonDay=new THREE.Color(.96,.91,.81),horizonNight=new THREE.Color('#26365a').convertLinearToSRGB(),horizonDusk=new THREE.Color('#ffc392');
  const orbit=new THREE.Vector3();
  let elapsed=0;
  return (dt:number,camera:THREE.Camera,lighting:boolean|Daylight=false) => {
    elapsed+=dt;const light=typeof lighting==='boolean'?daylight(lighting?.75:.25):lighting;
    const {night,twilight,elevation}=light;
    orbit.fromArray(light.sunDirection);
    sun.position.copy(camera.position).addScaledVector(orbit,850);moon.position.copy(camera.position).addScaledVector(orbit,-850);moon.quaternion.copy(camera.quaternion);
    sun.visible=elevation>-.06;moon.visible=elevation<.06;stars.visible=night>.001;
    sun.material.opacity=THREE.MathUtils.smoothstep(elevation,-.06,.1);sun.material.color.set('#fff3ba').lerp(sunsetColor,twilight);
    moon.traverse(o=>{if(o instanceof THREE.Mesh)(o.material as THREE.MeshBasicMaterial).opacity=THREE.MathUtils.smoothstep(-elevation,-.06,.1);});
    stars.material.opacity=night*.85;
    stars.position.copy(camera.position);updateForest(camera,light);
    glowMaterial.uniforms.tint.value.copy(dayColor).lerp(nightColor,night).lerp(sunsetColor,twilight);glowMaterial.uniforms.strength.value=Math.max(sun.material.opacity,THREE.MathUtils.smoothstep(-elevation,-.06,.1))*(1-twilight*.65);
    rayMaterial.uniforms.strength.value=THREE.MathUtils.smoothstep(elevation,-.015,.18)*(1-night);
    rayMaterial.uniforms.tint.value.set('#ffe1a3').lerp(sunsetColor,twilight*.65);
    rays.visible=rayMaterial.uniforms.strength.value>.001;
    rays.position.copy(camera.position).addScaledVector(orbit,825);
    rays.quaternion.copy(camera.quaternion);
    cloudMaterial.color.copy(dayColor).lerp(nightColor,night).lerp(sunsetColor,twilight*.65);
    // Approximate light scattered through cloud volume; no emitting lights.
    cloudMaterial.emissive.copy(cloudMaterial.color);cloudMaterial.emissiveIntensity=.1+.16*(1-night);
    dome.position.copy(camera.position);horizonMaterial.uniforms.top.value.copy(topDay).lerp(topNight,night).lerp(topDusk,twilight*.65);horizonMaterial.uniforms.horizon.value.copy(horizonDay).lerp(horizonNight,night).lerp(horizonDusk,twilight*.55);
    halo.position.copy(camera.position).addScaledVector(orbit,elevation>=0?830:-830);halo.quaternion.copy(camera.quaternion);
    driftClouds(elapsed);
  };
}

