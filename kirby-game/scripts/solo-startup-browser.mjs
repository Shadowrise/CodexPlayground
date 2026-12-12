import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base=process.env.KIRBY_URL??'http://127.0.0.1:5184/';
const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE??'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--force_high_performance_gpu']});
try{
 for(const mode of process.argv.includes('--assets')?['stalled','failed']:['silent','offline']){
  const page=await browser.newPage({viewport:{width:960,height:720}}),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('Failed to load resource'))console.log(message.text());});
  await page.addInitScript(()=>{
   localStorage.setItem('kirby-language-v1','ru');localStorage.setItem('kirby-tutorial-completed-v1','1');
   new PerformanceObserver(list=>{for(const entry of list.getEntries())console.info(entry.name,Math.round(entry.startTime));}).observe({entryTypes:['mark','measure']});
  });
  page.on('console',message=>{if(message.text().startsWith('kirby-'))console.log(mode,message.text());});
  await page.route(/\/(players|room|history\/solo)(\?|$)/,route=>{
   const path=new URL(route.request().url()).pathname;requests.push(path);
   if(mode==='offline')return route.abort('failed');
   // Leave the request unanswered until the client aborts it.
  });
  page.on('websocket',socket=>{if(new URL(socket.url()).pathname==='/ws')errors.push(socket.url());});
  let attempts=0;
  if(mode==='stalled'||mode==='failed'){
   await page.route('**/world/environment.manifest.json',route=>{errors.push('unexpected manifest request');return route.abort();});
   if(mode==='stalled')await page.route('**/world/environment.bin.gz*',route=>{if(++attempts>1)return route.continue();});
   else await page.route('**/models/shiba.glb',route=>{attempts++;return route.abort('failed');});
  }
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:60000});
  await page.locator('#new-game').click({timeout:60000});
  await page.locator('#player-name-input').fill('Тест');
  await page.locator('#start-game').click();
  if(mode==='stalled'){
   await page.locator('#loading-detail').filter({hasText:'13 из 14'}).waitFor();
   await page.locator('#loading-detail').filter({hasText:'Повторяем загрузку файла environment.bin.gz'}).waitFor({timeout:45000});
  }
  await page.waitForFunction(()=>performance.getEntriesByName('kirby-first-frame').length||!document.querySelector('#loading-retry').hidden,null,{timeout:180000});
  const report=await page.evaluate(()=>{
   const files=performance.getEntriesByType('resource').filter(e=>/\/(models\/.*\.glb|world\/environment.bin.gz)/.test(e.name));
   return {detail:document.querySelector('#loading-detail').textContent,files:files.length,bytes:files.reduce((sum,e)=>sum+e.decodedBodySize,0),last:files.sort((a,b)=>b.responseEnd-a.responseEnd)[0]?.name};
  });
  console.log(mode,report,requests,errors);
  if(mode==='stalled'||mode==='failed')assert.equal(attempts,2);
  assert.deepEqual(errors,[]);
  if(mode==='failed'){
   assert.match(report.detail,/shiba\.glb/);
   assert(await page.locator('#loading-retry').isVisible());
   assert(!requests.includes('/history/solo'));
   await page.close();continue;
  }
  assert(await page.locator('#game canvas').isVisible());
  assert(requests.includes('/players')&&requests.includes('/history/solo')&&!requests.includes('/room'));
  await page.close();
 }
}finally{await browser.close();}
