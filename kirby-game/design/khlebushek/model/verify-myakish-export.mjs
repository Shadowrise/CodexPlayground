import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {dirname, extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../../node_modules/playwright/index.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here,'../../..');
const three = resolve(root,'node_modules/three');
const cache = resolve(root,'.cache');
const gameModel=resolve(root,'public/models/khlebushek-animated.glb');
const map = JSON.parse(await fs.readFile(resolve(here,'../animations/animation-map.json'),'utf8'));
const expected = map.sheets.flatMap(sheet => sheet.rows.map(row => row.id)).sort();
const mime = {'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.glb':'model/gltf-binary'};
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script>
<script type="module">
import * as T from 'three';
import {GLTFLoader} from '/three/examples/jsm/loaders/GLTFLoader.js';
import {clone} from '/three/examples/jsm/utils/SkeletonUtils.js';
import {bindMyakishFace} from '/myakish-face-adapter.mjs';

try {
  const renderer = new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(520,480);
  renderer.setPixelRatio(1);
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.3;
  document.body.append(renderer.domElement);
  const scene = new T.Scene();
  scene.background=new T.Color('#d6c6ab');
  const camera = new T.OrthographicCamera(-1.88,1.88,1.73,-1.73,.1,100);
  camera.position.set(4.5,2.9,8);
  camera.lookAt(0,1.36,0);
  scene.add(new T.HemisphereLight('#fff5e0','#947961',2));
  const key=new T.DirectionalLight('#fff4e3',2.4);key.position.set(4,6,6);scene.add(key);
  const fill=new T.DirectionalLight('#ffdfac',1.8);fill.position.set(-5,5,-4);scene.add(fill);
  const ground=new T.Mesh(new T.PlaneGeometry(200,200),new T.MeshStandardMaterial({color:'#e4d3b6',roughness:1}));
  ground.rotation.x=-Math.PI/2;ground.position.y=-.018;scene.add(ground);
  const [gltf, manifest] = await Promise.all([
    new GLTFLoader().loadAsync('/khlebushek-animated.glb'),
    fetch('/clip-library.json').then(r=>r.json()),
  ]);
  const actor = clone(gltf.scene); scene.add(actor);
  const second=clone(gltf.scene);
  const secondDriver=bindMyakishFace(second,manifest.faceAtlas);
  const face=bindMyakishFace(actor,manifest.faceAtlas);
  const mixer=new T.AnimationMixer(actor);
  const infos={};
  const {mouthBone,browBone,eyelidBone}=manifest.faceAtlas;
  const mouth=actor.getObjectByName(mouthBone).scale;
  const brows=actor.getObjectByName(browBone).scale;
  const eye=actor.getObjectByName(eyelidBone).scale;
  const faceState=()=>[.124*mouth.x,.026*mouth.y,.125*(mouth.z-1),.1*(brows.x-1),
    .1*(brows.y-1),.1*(brows.z-1),.12*eye.y];
  const faceDelta=(before,after)=>Math.max(...before.map((value,i)=>Math.abs(value-after[i])));
  let active;
  function show(name,seconds) {
    mixer.stopAllAction();
    const clip=gltf.animations.find(item=>item.name===name);
    const action=mixer.clipAction(clip).reset().setEffectiveWeight(1).setLoop(T.LoopOnce,1);
    action.clampWhenFinished=true;action.play();
    action.time=Math.min(clip.duration,seconds);mixer.update(0);active=action;
    face.update();actor.updateMatrixWorld(true);
    renderer.render(scene,camera);
    return faceState();
  }

  for (const clip of gltf.animations) {
    const expected=manifest.clips[clip.name];
    if(!expected)throw Error('Missing metadata '+clip.name);
    let first=Infinity, last=0;
    for(const track of clip.tracks){first=Math.min(first,track.times[0]);last=Math.max(last,track.times.at(-1));}
    if (Math.abs(clip.duration-expected.duration)>1e-5 || first!==0 || !Number.isFinite(last))
      throw Error('Bad duration '+clip.name+' '+clip.duration+' '+expected.duration);
    show(clip.name,clip.duration*.5);
    for(const node of ['Body_motion','Left_foot_pivot','Right_foot_pivot','Myakish_face']){
      const bone=actor.getObjectByName(node);
      if(!bone || !bone.matrixWorld.elements.every(Number.isFinite))throw Error('Missing or invalid bone '+node);
    }
    active.time=0;mixer.update(0);
    let before=faceState(), maxFaceStep=0;
    for(let i=1;i<=Math.ceil(clip.duration*240);i++){
      active.time=Math.min(clip.duration,i/240);
      mixer.update(0);
      const after=faceState();
      if(!after.every(Number.isFinite))throw Error('Nonfinite face in '+clip.name);
      maxFaceStep=Math.max(maxFaceStep,faceDelta(before,after));
      before=after;
    }
    if(maxFaceStep>.018)throw Error('Abrupt face in '+clip.name+' '+maxFaceStep);
    infos[clip.name]={duration:clip.duration,tracks:clip.tracks.length,maxFaceStep};
  }

  const rootTrack=gltf.animations.find(item=>item.name==='RotateLeft').tracks.find(track=>{
    const binding=T.PropertyBinding.parseTrackName(track.name);
    const node=T.PropertyBinding.findNode(actor,binding.nodeName);
    return binding.propertyName==='quaternion' && node.parent===actor;
  });
  const neutral=show('Idle',0), blink=show('Idle',1.2), inhale=show('Eat',.465);
  const drawn={
    blink:blink[6]<neutral[6]-.06,
    inhale:inhale[1]>.10 && inhale[0]<neutral[0] && inhale[2]<neutral[2],
    swallow:show('Eat',1.11)[1]<inhale[1]*.45,
    yawn:show('Wake',.95)[1]>.09,
    dazed:show('DuelDazed',.8)[5]>.095,
    anger:show('Anger',.9)[4]>.03,
    sad:show('Sad',1.2)[4]<-.03,
  };
  if(Object.values(drawn).includes(false))throw Error('Missing face articulation '+JSON.stringify(drawn));
  let activeMaterial,otherMaterial;
  actor.traverse(object=>{if(object.material?.name===manifest.faceAtlas.material)activeMaterial=object.material;});
  second.traverse(object=>{if(object.material?.name===manifest.faceAtlas.material)otherMaterial=object.material;});
  if (!activeMaterial?.map || activeMaterial===otherMaterial || activeMaterial.map!==otherMaterial?.map)
    throw Error('Actors should have separate controls and share the face texture');
  const originalUniforms={uniforms:{},fragmentShader:'#include <map_pars_fragment> #include <map_fragment>'};
  const otherUniforms={uniforms:{},fragmentShader:originalUniforms.fragmentShader};
  activeMaterial.onBeforeCompile(originalUniforms);
  otherMaterial.onBeforeCompile(otherUniforms);
  const firstControls=Array.from(originalUniforms.uniforms.myakishMouth.value);
  second.getObjectByName(mouthBone).scale.y=7;
  secondDriver.update();
  if (firstControls.some((value,i)=>value!==originalUniforms.uniforms.myakishMouth.value[i]) ||
      otherUniforms.uniforms.myakishMouth.value[1]<.18)throw Error('Face controls shared between actors');

  show('Fear',.68);
  const previous=active;
  const next=mixer.clipAction(gltf.animations.find(c=>c.name==='DuelDazed')).reset().play();
  next.crossFadeFrom(previous,.12,false);
  let prior=faceState(), largestFadeStep=0;
  for(let i=0;i<30;i++){
    mixer.update(1/240);face.update();
    const state=faceState();
    largestFadeStep=Math.max(largestFadeStep,faceDelta(prior,state));
    prior=state;
  }
  if(largestFadeStep>.018 || prior[5]<.095)throw Error('Abrupt face crossfade '+largestFadeStep);
  show('Idle',0);
  window.showMyakish=show;
  window.myakishResult={infos, rootTrack:rootTrack?.name, faces:drawn, largestFadeStep,
    attachments:Object.values(manifest.attachments).every(name=>!!actor.getObjectByName(name)),
    drawCalls:renderer.info.render.calls-1, triangles:renderer.info.render.triangles-2};
} catch (error) {
  window.myakishResult={error:error.stack||String(error)};
}
</script>`;

let browser;
try {
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:520,height:480}});
  const errors=[];
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('pageerror',error=>errors.push(String(error)));
  await page.route('http://myakish-preview.invalid/**',async route=>{
    const url=new URL(route.request().url()).pathname;
    if(url==='/'){await route.fulfill({contentType:'text/html',body:html});return;}
    if(url==='/khlebushek-animated.glb'){await route.fulfill({contentType:mime['.glb'],body:await fs.readFile(gameModel)});return;}
    const file=url.startsWith('/three/') ? resolve(three,url.slice(7)) : resolve(here,url.slice(1));
    if((!file.startsWith(three+sep)&&!file.startsWith(here+sep))||!mime[extname(file)]) {
      await route.fulfill({status:404});return;
    }
    await route.fulfill({status:200,contentType:mime[extname(file)],body:await fs.readFile(file)});
  });
  await page.goto('http://myakish-preview.invalid/');
  const result=await page.waitForFunction(()=>window.myakishResult, null, {timeout:30000}).then(handle=>handle.jsonValue());
  assert.equal(result.error,undefined);
  assert.deepEqual(Object.keys(result.infos).sort(),expected);
  assert.ok(result.rootTrack);
  assert.equal(result.attachments,true);
  assert.equal(result.drawCalls,3);
  assert.ok(result.triangles<17000);
  for (const [clip,time,label] of [['Idle',0,'open'],['Idle',1.2,'blink'],['Fear',.68,'surprised'],
      ['DuelDazed',.8,'dazed'],['Fly',.33,'fly'],['Eat',.08,'eat-anticipation'],
      ['Eat',.24,'eat-opening'],['Eat',.465,'eat-open'],['Eat',.67,'eat-swallow'],['Eat',1.14,'eat-closed']]){
    await page.evaluate(([clip,time])=>window.showMyakish(clip,time),[clip,time]);
    await page.screenshot({path:resolve(cache,'myakish-export-'+label+'.png')});
  }
  assert.deepEqual(errors.filter(error=>!error.includes('favicon.ico')),[]);
  await fs.writeFile(resolve(cache,'myakish-export-validation.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({clips:expected.length,rootTrack:result.rootTrack,faces:result.faces,
    maxFaceStep:Math.max(...Object.values(result.infos).map(clip=>clip.maxFaceStep)),crossfade:result.largestFadeStep,
    triangles:result.triangles,drawCalls:result.drawCalls,attachments:result.attachments}));
} finally {
  await browser?.close();
}
