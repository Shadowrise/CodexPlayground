// Real solo meadow, native controller input, bird mixers and instanced crumb draw.
// GAME_URL and CHROME_PATH override the dev server and Chrome; SHOT and SLEEP_SHOT save the volley and nap.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH??'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--force_high_performance_gpu']});
let page;
try{
 page=await browser.newPage({viewport:{width:1280,height:800}});const errors=[];
 page.setDefaultTimeout(75000);page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'&&/THREE|shader|WebGL/i.test(m.text()))errors.push(m.text());});
 await page.routeWebSocket(/.*/,socket=>socket.onMessage(()=>{}));
 await page.addInitScript(()=>{localStorage.setItem('kirby-language-v1','ru');localStorage.setItem('kirby-tutorial-completed-v1','1');});
 for(const api of ['room','players','history/solo'])await page.route('**/'+api,r=>r.fulfill({json:{ok:true,players:0,occupiedVariants:[],capacity:14}}));
 await page.route('**/src/main.ts*',async route=>{
  const response=await route.fetch();
  const body=(await response.text()).replace(/renderer\.render\(scene,\s*camera\);/,'if(window.crumbCamera){camera.position.copy(window.crumbCamera.p);camera.lookAt(window.crumbCamera.target);}renderer.render(scene,camera);');
  await route.fulfill({response,body:body+'\nwindow.qa={get player(){return character},birds:wildBirds,crumbs:pigeonCrumbs,sounds,followCamera,log:localLog,ground:pidgieSafeGround,walk:pidgieSafeWalk,renderer,scene,camera,treehouse,home,balloons,coaster,noon(){dayStartPhase=phaseAtHour(13);dayStart=Date.now();}};'});
 });
 await page.goto(process.env.GAME_URL??'http://127.0.0.1:5184/');await page.locator('#startup-loader').waitFor({state:'hidden',timeout:240000});
 await page.click('#new-game');await page.fill('#player-name-input','Булочка');await page.getByRole('button',{name:'Хлебушек',exact:true}).click();
 await page.click('#start-game');await page.waitForFunction(()=>window.qa?.player?.isKhlebushek&&[...qa.birds.values()].every(b=>b.ready));
 await page.evaluate(async()=>{
  const q=window.qa,c=q.player;
  q.landSeconds=(await import('/src/pidgie-state.ts')).PIDGIE_CRUMB_LAND_SECONDS;
  for(let x=-221;x<=221&&!q.center;x+=3)for(let z=-221;z<=221&&!q.center;z+=3){
   let safe=q.ground(x,z);for(let i=-8;i<=8&&safe;i+=2)for(let j=-8;j<=8&&safe;j+=2)safe=q.walk(x+i,z+j);
   for(let j=8;j<=22&&safe;j+=2)safe=q.walk(x,z+j);
   if(safe)q.center=[x,z];
  }
  if(!q.center)throw Error('No safe clearing for the encounter');
  q.move=(x,z)=>{c.actor.position.set(x,0,z);c.yaw=0;c.actor.rotation.y=0;};
  q.move(...q.center);q.followCamera.reset(0);
  q.npc=id=>q.birds.get(id).npc;
  q.place=(id,x,z)=>{
   const npc=q.npc(id),s=npc.networkState();
   for(const key of ['hunt','crumbs','followId','followSpeed','friend'])delete s[key];
   Object.assign(s,{phase:'wander',clip:'Idle',clipTime:0,p:[x,0,z],yaw:Math.PI,elapsed:0,cooldown:0,refuge:[x,z],target:[x,z],origin:[x,z],destination:[x,z],walkTimer:0,pause:1});
   if(!npc.applyNetworkState(s,true))throw Error('Could not position '+id);
  };
  q.mode=id=>q.npc(id).networkState().hunt?.mode;
  const {pigeonChaseLog}=await import('/src/world-log.ts');
  q.escapeText=id=>pigeonChaseLog(id,'escape').text;
  q.lids=['Left_eyelid','Right_eyelid'].map(name=>{const lid=q.npc('ryzhik').model.getObjectByName(name);if(!lid)throw Error('Missing '+name);return lid;});
  q.napSamples=[];q.stage=new Map();q.soundsHeard=0;
  const chime=q.sounds.playCrumbPickup.bind(q.sounds);q.sounds.playCrumbPickup=()=>{q.soundsHeard++;chime();};
  const watch=()=>{
   for(const [id,{npc}] of q.birds){
    const state=npc.networkState(),clip=state.hunt?.mode+':'+state.clip;
    if(q.stage.get(id)?.at(-1)!==clip){if(!q.stage.has(id))q.stage.set(id,[]);q.stage.get(id).push(clip);}
    if(id==='ryzhik'&&state.hunt?.mode==='nap')q.napSamples.push([state.elapsed,...q.lids.map(lid=>lid.scale.y)]);
    if(id==='pidgie'&&q.airTrace){
     const trace=q.airTrace;trace.states.add(c.state);trace.phases.add(state.phase);
     trace.height=Math.max(c.flight.height,trace.height);trace.forward=Math.max(trace.forward,c.actor.position.z-q.center[1]);
    }
   }
   requestAnimationFrame(watch);
  };watch();q.place('pidgie',q.center[0],q.center[1]+4.2);
 });
 console.log('Selected Хлебушек and set up clearing');
 if(!process.argv.includes('--shelters')){
 // Jump, trigger the normal forward dash, then stay airborne until its hover expires.
 await page.evaluate(()=>{const [x,z]=qa.center;qa.place('pidgie',x,z-8);});
 await page.waitForFunction(()=>qa.mode('pidgie')==='run');
 await page.evaluate(()=>{qa.airTrace={states:new Set(),phases:new Set(),height:0,forward:0};});
 await page.keyboard.press('Space');await page.waitForFunction(()=>qa.player.flight.active&&qa.player.state==='Jump');
 await page.keyboard.press('ShiftLeft');await page.waitForFunction(()=>qa.airTrace.states.has('Dash'));
 await page.waitForFunction(()=>qa.player.state==='Fly'&&qa.player.flight.levitating);
 await page.waitForFunction(()=>!qa.player.flight.active);
 const air=await page.evaluate(()=>{const q=window.qa,t=q.airTrace;delete q.airTrace;
  return {states:[...t.states],phases:[...t.phases],height:t.height,forward:t.forward,escape:q.log.some(e=>e.text===q.escapeText('pidgie'))};});
 assert.deepEqual(air.phases,['chase']);assert(!air.escape&&air.height>1&&air.forward>8);console.log('Keyboard jump, dash and hover through landing',air);
 await page.evaluate(()=>{const [x,z]=qa.center;qa.move(x,z);qa.place('pidgie',x,z+4.2);});
 await page.waitForFunction(()=>qa.mode('pidgie')==='run');
 // Step towards a running bird and press the normal push button.
 await page.evaluate(()=>{const p=qa.npc('pidgie').actor.position;qa.move(p.x,p.z-3.1);});
 await page.keyboard.press('v');await page.waitForFunction(()=>qa.stage.get('pidgie').includes('stagger:Roll'));
 await page.waitForFunction(()=>qa.npc('pidgie').crumbBatch?.points.length===5&&qa.player.roll.active);
 await page.waitForFunction(()=>!qa.player.roll.active&&qa.npc('pidgie').crumbBatch?.age>=qa.landSeconds);
 const draw=await page.evaluate(()=>{
  const q=window.qa,b=q.npc('pidgie').crumbBatch,g=q.crumbs.group,m=g.children[0],mat=q.player.actor.matrix.clone();
  for(let i=0;i<5;i++){m.getMatrixAt(i,mat);if(Math.hypot(mat.elements[12]-b.points[i][0],mat.elements[14]-b.points[i][1])>.03)throw Error('A visible crumb missed its game position');}
  const old=q.renderer.shadowMap.autoUpdate;q.renderer.shadowMap.autoUpdate=false;
  const calls=()=>{q.renderer.render(q.scene,q.camera);return q.renderer.info.render.calls;};
  const active=calls();g.visible=false;const idle=calls();g.visible=true;const back=calls();q.renderer.shadowMap.autoUpdate=old;
  return {crumbs:m.count,addedDraws:Math.min(active,back)-idle,radii:b.points.map(([x,z])=>Math.hypot(x-b.origin[0],z-b.origin[2]))};
 });
 assert.equal(draw.crumbs,5);assert.equal(draw.addedDraws,1);console.log('Push, roll and five landed crumbs',draw);
 if(process.env.SHOT){
  await page.evaluate(()=>{qa.noon();document.querySelector('#tasks-toggle[aria-expanded="true"]')?.click();});
  await page.waitForFunction(()=>qa.mode('pidgie')==='peck'&&qa.npc('pidgie').networkState().elapsed>.28);
  await page.evaluate(()=>{
   const q=window.qa,a=q.player.actor.position,b=q.npc('pidgie').actor.position,dx=b.x-a.x,dz=b.z-a.z,d=Math.max(.1,Math.hypot(dx,dz));
   q.player.yaw=Math.atan2(dx,dz);q.player.actor.rotation.y=q.player.yaw;
   const target=a.clone().lerp(b,.45);target.y=.85;
   const p=target.clone().add(target.clone().set((dx*.57+dz*.82)/d*10.4,4.8,(dz*.57-dx*.82)/d*10.4));
   window.crumbCamera={target,p};
  });
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const png=await page.evaluate(()=>{const q=window.qa;q.renderer.render(q.scene,q.camera);return q.renderer.domElement.toDataURL('image/png').split(',')[1];});
  await writeFile(process.env.SHOT,Buffer.from(png,'base64'));await page.evaluate(()=>{delete window.crumbCamera;});
  if(process.argv.includes('--photo')){await browser.close();process.exit(0);}
 }
 async function collect(id){
  const before=await page.evaluate(id=>{const b=qa.npc(id).crumbBatch,i=b.points.findIndex((_,i)=>!((b.taken|b.eaten)&(1<<i)));
   if(i<0)throw Error('No collectible crumb');const prev=qa.soundsHeard;qa.move(...b.points[i]);return prev;},id);
  await page.waitForFunction(before=>qa.soundsHeard>before,before);
 }
 await collect('pidgie');await collect('pidgie');
 assert.equal(await page.evaluate(()=>qa.player.starRemaining),0);
 await page.evaluate(()=>{const [x,z]=qa.center;qa.move(x+2,z);qa.place('snowball',x+2,z+3.1);});
 await page.waitForFunction(()=>qa.npc('snowball').crumbBatch?.age>=qa.landSeconds&&!qa.player.roll.active);
 await collect('snowball');
 assert(await page.evaluate(()=>qa.player.starRemaining>27&&!qa.player.starBlessed));console.log('Three pickups across two birds awarded the boost');
 // Let the third bird forage without any competing pickups in this clearing.
 await page.evaluate(()=>{const [x,z]=qa.center;qa.place('pidgie',x+80,z+80);qa.place('snowball',x+85,z+80);qa.move(x,z);qa.place('ryzhik',x,z+1.9);});
 await page.waitForFunction(()=>qa.npc('ryzhik').crumbBatch);
 await page.waitForFunction(()=>!qa.player.roll.active);await page.evaluate(()=>{const p=qa.npc('ryzhik').crumbBatch.origin;qa.move(p[0]+12,p[2]);});
 await page.waitForFunction(()=>qa.mode('ryzhik')==='nap',null,{timeout:150000});
 assert.equal(await page.evaluate(()=>qa.npc('ryzhik').networkState().clip),'Sitting');
 const celebrationCount=await page.evaluate(()=>qa.stage.get('ryzhik').filter(s=>s==='celebrate:Joy').length);assert.equal(celebrationCount,5);console.log('Observed five ground pecks and five Joy clips');
 await page.waitForFunction(()=>qa.lids.every(lid=>lid.scale.y>.99));
 if(process.env.SLEEP_SHOT){
  await page.evaluate(()=>{const q=window.qa,n=q.npc('ryzhik'),yaw=n.actor.rotation.y+.64;
   q.noon();const target=n.actor.position.clone();target.y+=.76;
   const p=target.clone();p.x+=4.5*Math.sin(yaw);p.y+=1.05;p.z+=4.5*Math.cos(yaw);window.crumbCamera={target,p};
  });
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const png=await page.evaluate(()=>{const q=window.qa;q.renderer.render(q.scene,q.camera);return q.renderer.domElement.toDataURL('image/png').split(',')[1];});
  await writeFile(process.env.SLEEP_SHOT,Buffer.from(png,'base64'));await page.evaluate(()=>{delete window.crumbCamera;});
 }
 await page.evaluate(()=>{const p=qa.npc('ryzhik').actor.position;qa.move(p.x,p.z-4);});
 await page.waitForFunction(()=>{const s=qa.npc('ryzhik').networkState();return s.hunt?.mode==='nap'&&s.elapsed>=19;},null,{timeout:100000});
 await page.waitForFunction(()=>qa.mode('ryzhik')==='run');
 await page.waitForFunction(()=>qa.lids.every(lid=>lid.scale.y<.03));
 const nap=await page.evaluate(()=>{const a=qa.napSamples,held=a.filter(s=>s[0]>.7&&s[0]<19.5);
  return {closedSeconds:held.length?[held[0][0],held.at(-1)[0]]:[],minClosure:Math.min(...held.flatMap(s=>s.slice(1))),transition:a.some(([t,l,r])=>t<.7&&l>.05&&l<.95&&r>.05&&r<.95),openAfterWaking:qa.lids.map(lid=>lid.scale.y)};});
 assert(nap.closedSeconds[0]<1&&nap.closedSeconds[1]>19&&nap.minClosure>.99&&nap.transition);console.log('Both eyelids throughout the nap and after waking',nap);
 const logs=await page.evaluate(()=>qa.log.map(e=>e.text));assert(logs.some(s=>s.includes('Рыжик')&&s.includes('прикорнуть')));assert(logs.filter(s=>s.includes('Рыжик')&&s.includes('вкусняшку')).length>=2);
 console.log(JSON.stringify({draw,celebrationCount,logs},null,2));
 }
 // Use each prop's own input handler while the pursuer is still within sensing distance.
 await page.evaluate(()=>{qa.move(131,56);qa.place('ugolyok',131,60.7);});
 await page.waitForFunction(()=>qa.mode('ugolyok')==='run'&&qa.treehouse.prompt(qa.player.actor.position).includes('подняться'));
 await page.keyboard.press('e');
 await page.waitForFunction(()=>qa.treehouse.active&&['takeoff','fly'].includes(qa.npc('ugolyok').networkState().phase));
 await page.waitForFunction(()=>qa.treehouse.active&&qa.npc('ugolyok').networkState().phase==='fly'&&qa.npc('ugolyok').networkState().elapsed>.3);
 const escape=await page.evaluate(()=>{const message=qa.escapeText('ugolyok');return {message,entries:qa.log.filter(e=>e.text===message).length,rows:[...document.querySelectorAll('.chat-event')].filter(e=>e.textContent===message).length};});
 assert.equal(escape.entries,1);assert.equal(escape.rows,1);console.log('Escaping into the treehouse generated one visible chat line',escape);
 for(const name of ['home','balloons','coaster']){
  await page.evaluate(name=>{
   const q=window.qa;q.treehouse.cancel();q.home.cancel();q.balloons.reset();q.coaster.disembark();q.player.setActivity('Idle');
   let p=q.home.entrance;
   if(name==='balloons')p=q.balloons.balloons[0].group.position;
   if(name==='coaster'){
    const poses=q.coaster.networkState();poses[q.coaster.carts.findIndex(cart=>!cart.occupied)]=[0,30,0,1];q.coaster.networkApply(poses);p={x:0,z:214};
   }
   q.move(p.x,p.z);q.place('ugolyok',p.x,p.z+5.1);
  },name);
  await page.waitForFunction(()=>qa.mode('ugolyok')==='run');
  await page.keyboard.press('e');
  await page.waitForFunction(name=>{const occupied=name==='home'?qa.home.active:qa[name].riding;return occupied&&['takeoff','fly'].includes(qa.npc('ugolyok').networkState().phase);},name);
  console.log('Escaped via',name);
 }
 await page.evaluate(async()=>{
  const q=window.qa;q.coaster.disembark();const {PONDS,inWater}=await import('/src/pond-layout.ts');const lake=PONDS[0];
  for(let r=3;r<58&&!q.shore;r+=.7)for(let i=0;i<32&&!q.shore;i++){
   const x=lake.x+r*Math.sin(i*Math.PI/16),z=lake.z+r*Math.cos(i*Math.PI/16);
   if(q.walk(x,z)&&!inWater(x,z))q.shore=[x,z];
  }
  q.move(...q.shore);q.place('ugolyok',q.shore[0],q.shore[1]+4.9);q.water=[lake.x,lake.z];
 });
 await page.waitForFunction(()=>qa.mode('ugolyok')==='run');await page.evaluate(()=>qa.move(...qa.water));
 await page.waitForFunction(()=>qa.player.swimming&&['takeoff','fly'].includes(qa.npc('ugolyok').networkState().phase));
 assert.deepEqual(errors,[]);console.log(JSON.stringify({escapes:['treehouse','home','balloons','coaster','water'],errors},null,2));
}catch(error){
 console.error(await page?.evaluate(()=>window.qa?.mode&&({center:qa.center,pos:qa.player?.actor.position.toArray(),activity:qa.player?.state,stages:[...qa.stage],birds:[...qa.birds].map(([id,{npc}])=>[id,npc.networkState()]),messages:qa.log.map(e=>e.text)})).catch(()=>undefined));throw error;
}finally{await browser.close();}
