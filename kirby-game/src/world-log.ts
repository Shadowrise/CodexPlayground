import {wildPigeonName,wildPigeonObjectName,type WildPigeonId} from './wild-pigeons';
export const EMOTE_MESSAGES={
 Hello:'приветствует всех вокруг и дружелюбно машет ручкой.',
 Joy:'радостно подпрыгивает и делится хорошим настроением со всеми!',
 Fear:'испуганно отскакивает назад и прячет личико за ручками.',
 Anger:'сердито топает ножками и недовольно ворчит на всю поляну.',
 Sad:'грустно опускает голову и тихонько вздыхает, ожидая поддержки.',
 Peck:'наклоняется и деловито клюёт землю.'
} as const;
export type LogEntry={id:string;name:string;variant:number;text:string;chat:boolean};
export const METAPIDGIE_FEEDING_PORTAL_MESSAGE='Все голуби на поляне накормлены! Жёлтый портал с перышком открыт — Мета Пиджи прилетел на арену!';
export function metapidgieFeedingPortalLog():LogEntry{return {id:crypto.randomUUID(),name:'',variant:-1,text:METAPIDGIE_FEEDING_PORTAL_MESSAGE,chat:false};}
export const META_KNIGHT_SEAL_MESSAGE='{0} подобрал значок Метакнайта. Собрано {1} из 3.';
export const META_KNIGHT_PORTAL_MESSAGE='Все 3 значка Метакнайта собраны. Портал на космическую арену открыт!';
/** Shared by solo and the authoritative room; one announcement per accepted claim. */
export function metaKnightSealLogs(playerName:string,count:number,announcePortal=true):LogEntry[]{
 const texts=[META_KNIGHT_SEAL_MESSAGE.replace(/\{([01])\}/g,(_,index)=>index==='0'?playerName:String(count))];
 if(count===3&&announcePortal)texts.push(META_KNIGHT_PORTAL_MESSAGE);
 return texts.map(text=>({id:crypto.randomUUID(),name:'',variant:-1,text,chat:false}));
}
export const META_KNIGHT_VICTORY_MESSAGE='Метакнайт с уважением смотрит на {0}.';
export function metaKnightVictoryLog(playerName:string,boss?:import('./knight-boss').KnightBoss):LogEntry{return {id:crypto.randomUUID(),name:'',variant:-1,text:(boss==='metapidgie'?'Мета Пиджи с уважением смотрит на {0}.':META_KNIGHT_VICTORY_MESSAGE).replace('{0}',()=>playerName),chat:false};}
export const PIDGIE_SCARE_MESSAGE='Дикий Пиджи окинул {0} голодным взглядом. Хлебушка не заметил, испугался и улетел на другую полянку.';
export const PIDGIE_INTEREST_MESSAGE='Дикий Пиджи внимательно смотрит на {0}. Что-то его очень заинтересовало.';
const pigeonChaseLines={start:'увидел вкусняшку. Самое время пообедать!',rest:'накушался, пора прикорнуть!',escape:'упустил обед. Кто приделал булочке ножки?!'};
export function pigeonChaseLog(bird:WildPigeonId,action:keyof typeof pigeonChaseLines):LogEntry{
 return {id:crypto.randomUUID(),name:'',variant:-1,text:wildPigeonName(bird)+' '+pigeonChaseLines[action],chat:false};
}
export function pidgieScareLog(playerName:string,bird:WildPigeonId='pidgie'):LogEntry{return {id:crypto.randomUUID(),name:'',variant:-1,text:PIDGIE_SCARE_MESSAGE.replace('Пиджи',wildPigeonName(bird)).replace('{0}',()=>playerName),chat:false};}
export function pidgieInterestLog(playerName:string,bird:WildPigeonId='pidgie'):LogEntry{return {id:crypto.randomUUID(),name:'',variant:-1,text:PIDGIE_INTEREST_MESSAGE.replace('Пиджи',wildPigeonName(bird)).replace('{0}',()=>playerName),chat:false};}
export const PIDGIE_FRIEND_MESSAGE='{0} угостил дикого Пиджи хлебушком, теперь Пиджи его лучший друг.';
export function pidgieFriendLog(playerName:string,bird:WildPigeonId='pidgie'):LogEntry{return {id:crypto.randomUUID(),name:'',variant:-1,text:PIDGIE_FRIEND_MESSAGE.replace('Пиджи',wildPigeonObjectName(bird)).replace('Пиджи',wildPigeonName(bird)).replace('{0}',()=>playerName),chat:false};}
export function chatText(value:unknown){return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,255):'';}
export function emoteMessage(value:unknown){return typeof value==='string'&&Object.hasOwn(EMOTE_MESSAGES,value)?EMOTE_MESSAGES[value as keyof typeof EMOTE_MESSAGES]:undefined;}
