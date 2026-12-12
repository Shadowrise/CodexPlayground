import {initializeLocale,localizeDOM,onLocaleChange,t} from './i18n';
import {AssetDownloadError,preloadGameAssets} from './game-assets';
import {createMenuBackdrop} from './menu-backdrop';
import {watchClientUpdates} from './client-update-banner';
let languageStorage:Storage|undefined;try{languageStorage=localStorage;}catch{}
initializeLocale(languageStorage,navigator.languages?.length?navigator.languages:[navigator.language]);
const updateTitle=()=>{document.title=t('Кирби: Полянка друзей');};
updateTitle();onLocaleChange(updateTitle);
localizeDOM();
if(import.meta.env.PROD)watchClientUpdates(import.meta.env.KIRBY_CLIENT_VERSION,import.meta.env.BASE_URL);
/** Paint the lightweight loading screen before importing the procedural scene. */
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
const blocked=[...document.body.children].filter((el):el is HTMLElement=>el instanceof HTMLElement&&el.id!=='startup-loader'&&!el.inert);
blocked.forEach(el=>el.inert=true);
const retry=document.querySelector<HTMLButtonElement>('#loading-retry')!;
const detail=document.querySelector<HTMLElement>('#loading-detail')!;
let progressTimer:number|undefined;
retry.addEventListener('click',()=>location.reload());
const setLoading=(loading:boolean)=>{
 document.body.classList.toggle('loading',loading);document.body.setAttribute('aria-busy',String(loading));
 document.querySelector<HTMLElement>('#startup-loader')!.hidden=!loading;
 document.querySelector<HTMLElement>('#character-select')!.inert=loading;
};
document.addEventListener('kirby-entry-loading',()=>setLoading(true));
document.addEventListener('kirby-entry-settled',()=>{
 setLoading(false);
 document.querySelector<HTMLElement>(document.body.classList.contains('choosing')?'#start-game':'#game canvas')?.focus();
});
let menuShown=false;
const showMenu=()=>{
 menuShown=true;localizeDOM();setLoading(false);
 document.querySelector<HTMLButtonElement>('#new-game')?.focus();
 performance.mark('kirby-menu-ready');
};
document.addEventListener('kirby-menu-ready',showMenu,{once:true});
try {
 await frame();await frame();
 try{
  createMenuBackdrop(document.querySelector<HTMLElement>('#menu-backdrop')!);
 }catch(error){console.warn('Menu backdrop unavailable',error);}
 await frame();
 // Give the small backdrop the first paint and network priority over world assets.
 const assets=preloadGameAssets(import.meta.env.BASE_URL);
 const showProgress=()=>{
  const total=assets.models.length+1,retryFile=assets.retrying.values().next().value;
  const mb=([...assets.progress.values()].reduce((sum,n)=>sum+n,0)/1e6).toFixed(1);
  const message=retryFile?t('Повторяем загрузку файла {0}…',[retryFile])
   :assets.completed<total?t('Загружено файлов {0} из {1} · {2} МБ',[assets.completed,total,mb])
   :t('Готовим поляну и персонажей…');
  if(detail.textContent!==message)detail.textContent=message;
 };
 progressTimer=window.setInterval(showProgress,500);
 const game=await import('./main');
 await game.ready;
 blocked.forEach(el=>el.inert=false);
 if(!menuShown)showMenu();
 performance.mark('kirby-game-ready');
} catch(error) {
 document.dispatchEvent(new Event('kirby-startup-failed'));
 console.error('Game startup failed',error);
 setLoading(true);
 document.querySelector('#loading-title')!.textContent=t('Не удалось загрузить игру');
 detail.textContent=error instanceof AssetDownloadError?t('Не удалось скачать {0}. Проверь подключение и попробуй ещё раз.',[error.file]):t('Проверь подключение и попробуй ещё раз.');
 document.querySelector<HTMLElement>('.loading-orbit')!.hidden=true;
 retry.hidden=false;retry.focus();
}finally{clearInterval(progressTimer);}
export {};
