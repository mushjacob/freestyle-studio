/** A pattern clip that shows its whole pattern keeps doing so when the pattern gets longer or shorter. Its length is saved in
 * milliseconds, and the tempo can change between the pattern's save and this one: Freestyle sets a new project to the tempo it
 * hears in the first microphone take. So lengths are kept in beats and turned into milliseconds at the tempo of the moment. */
export const clipMs=(beats,bpm)=>Math.round(beats*60000/bpm);
/** The saved clip still shows `beats`: nobody else has changed it. */
export function clipShows(row,beats,bpm){return !!row&&Math.abs(Number(row.durationMs)-beats*60000/bpm)<1.5&&row.windowMs==null&&!Number(row.offsetMs)&&Math.round(Number(row.repeatCount??1))===1;}
/** Waits while another Undo step is being saved or taken back, and while `unsaved()`: the longer pattern itself has to be saved first, or
 * the two saves would refuse each other. False: the project was left, or it takes too long. */
export async function historyFree(history,here,{unsaved=()=>false,limitMs=120000,gapMs=50,now=()=>Date.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 for(const until=now()+limitMs;history?.busy||history?.externalPending||history?.reserved?.length||unsaved();){if(!here()||now()>until)return false;await sleep(gapMs);}
 return here();
}
/** The tempo to save before a microphone take, or null. Freestyle hears the tempo of a project's first take as long as none was
 * chosen. That is wanted for a voice alone; where notes are, or come with this take, it would move them against the audio. */
export function tempoToKeep(raw,project,{notes=false}={}){
 if(raw?.bpmSource!=='default')return null;
 const written=(project?.patterns||[]).some(pattern=>Object.values(pattern.notes||{}).some(list=>list?.length)||Object.values(pattern.steps||{}).some(steps=>Object.values(steps||{}).some(Boolean))),bpm=Number(project?.bpm);
 return(notes||written)&&bpm>0?bpm:null;
}
/** Pauses before a read or write goes out again that Freestyle refused for the moment. */
export const AGAIN_MS=[300,1000,2500,5000,10000,15000];
const statusOf=error=>Number(error?.status??error?.result?.status),busy=error=>statusOf(error)===429||error?.code==='rate_limited',movedOn=error=>statusOf(error)===412;
const pause=(error,ms)=>{const wait=Number(error?.retryAfterSec??error?.retryAfter)*1000;return wait>0?Math.min(30000,Math.max(ms,wait)):ms;};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/** `task` once more while Freestyle has too many requests (429), and as long as `also(error)` says so. */
async function again(task,{also=()=>false,sleep=wait}={}){for(let tries=0;;tries++)try{return await task();}catch(error){if(tries>=AGAIN_MS.length||!busy(error)&&!also(error))throw error;await sleep(pause(error,AGAIN_MS[tries]));}}
/** Saves the length `side` ('from' or 'to', in beats) of the clips `rows`. `read()`: the saved project; `write({row,ms,raw})`: one clip.
 * 429 (too many requests) and 412 (something else was saved in between) change nothing: it is read and sent again. What Freestyle has
 * acknowledged is saved, also when the read after it fails. The error of a clip that somebody else changed says whether anything was sent. */
export async function saveClipLengths(rows,side,{read,write,bpm:shown=120,sleep=wait}){
 const other=side==='to'?'from':'to';let sent=0,trying=false,bpm=shown;const readAgain=()=>again(read,{sleep});
 try{
  for(const item of rows)await again(async()=>{
   const raw=await readAgain(),row=raw.placements.find(entry=>entry.id===item.placementId);bpm=Number(raw.bpm)||shown;
   if(!clipShows(row,item[other],bpm))throw Object.assign(new Error('The pattern clip changed after its length followed the pattern; it will not be overwritten.'),{historyNotApplied:sent===0});
   trying=true;try{await write({row,raw,ms:clipMs(item[side],bpm)});sent++;trying=false;}catch(error){if(busy(error)||movedOn(error)||error.explicitRejection===true)trying=false;throw error;}
  },{also:movedOn,sleep});
 }catch(error){error.operationUncertain=sent>0||trying;if(!error.operationUncertain)error.dispatched=false;throw error;}
 let saved=null;try{saved=(await readAgain()).placements;}catch{return{clips:rows.length,side};}
 if(rows.some(item=>Math.abs(Number(saved.find(entry=>entry.id===item.placementId)?.durationMs)-clipMs(item[side],bpm))>1))throw Object.assign(new Error('Freestyle has not confirmed the pattern clip length.'),{operationUncertain:true});
 return{clips:rows.length,side};
}
