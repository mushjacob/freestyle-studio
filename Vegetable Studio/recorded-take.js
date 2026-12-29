import {flNoteKeyId} from './fl-live-notes.js';

/** Recorded notes exist only on this page until an edit is accepted, and an edit can be refused at any moment (a knob is
 * held, a save or the clipboard is busy). The take waits and is added as soon as edits are possible. It is given up only
 * when its project is left (`gone('left')`) or when edits are possible and it is still refused again and again
 * (`gone('refused')`). `held()` false: this page no longer works on the take, so nothing more is done here. */
export function addTakeWhenPossible(add,{blocked,sameProject,held=()=>true,gone=()=>{},waiting=()=>{},later=setTimeout,gapMs=100,tries=50}){
 let refused=0,told=false;
 const look=()=>{
  if(!held())return;
  if(!sameProject()){gone('left');return;}
  if(!blocked()){
   if(add()!==false)return;
   if(++refused>=tries){gone('refused');return;}
  }
  if(!told){told=true;waiting();}
  later(look,gapMs);
 };
 look();
}

/** The notes of a take that a channel does not have yet: by id, by the id FL Studio gives it, or by key and place (half a
 * tick at 96 PPQ). Asked when the take may have been saved already. */
export function missingNotes(notes,have){
 return notes.filter(note=>!have.some(item=>note.id!=null&&flNoteKeyId(item.id)===flNoteKeyId(note.id)||item.pitch===note.pitch&&Math.abs(item.start-note.start)<.006));
}

/** The channel of a pattern that got its saved id meanwhile: rack channels carry the pattern id in their own. */
export function channelInPattern(channelId,from,to){
 const parts=/^pattern-source:([^:]+)(:\d+)?$/.exec(channelId);if(!parts||from===to)return channelId;
 try{const key=JSON.parse(decodeURIComponent(parts[1]));if(!Array.isArray(key)||String(key[0])!==String(from))return channelId;key[0]=String(to);return `pattern-source:${encodeURIComponent(JSON.stringify(key))}${parts[2]||''}`;}catch{return channelId;}
}

const DAY=86_400_000;
/** Takes are not added any more after this time: notes must not appear in a project long after they were played. */
export const TAKE_DAYS=7;
const FORGET_DAYS=30;

/** The takes that are not saved yet. Each is stored in this browser until its save is confirmed, with the person who played
 * it, so that a reload, a crash or a closed tab does not lose it. One page works on a take at a time: it holds a browser
 * lock, which ends with the page. Without a known person nothing is stored. */
export class RecordedTakes{
 constructor({storage=()=>globalThis.localStorage,locks=()=>globalThis.navigator?.locks,now=Date.now,prefix='vegetable:take:'}={}){Object.assign(this,{storage,locks,now,prefix});this.open=new Map();}
 key(id){return `${this.prefix}${id}`;}
 read(id){try{const item=JSON.parse(this.storage().getItem(this.key(id))||'null');return item?.id===id&&item.projectId&&item.person&&Array.isArray(item.taken?.notes)&&item.taken.notes.length?item:null;}catch{return null;}}
 write(item){if(!item.person)return;try{this.storage().setItem(this.key(item.id),JSON.stringify(item));}catch{/* no storage in this browser */}}
 forget(id){try{this.storage().removeItem(this.key(id));}catch{/* no storage in this browser */}}
 stored(){const items=[];try{const storage=this.storage();for(let i=0;i<storage.length;i++){const key=storage.key(i);if(key?.startsWith(this.prefix)){const item=this.read(key.slice(this.prefix.length));if(item)items.push(item);}}}catch{/* no storage in this browser */}return items;}
 /** Resolves the function that gives the lock back, or null while another page works on this take. */
 claim(id){
  let locks=null;try{locks=this.locks();}catch{/* not allowed here */}
  if(!locks?.request)return Promise.resolve(()=>{});
  return new Promise(resolve=>{locks.request(this.key(id),{ifAvailable:true},lock=>lock?new Promise(release=>resolve(release)):resolve(null)).catch(()=>resolve(null));});
 }
 /** A new take of this page. It is stored once the lock is held, so that no other page can take it in between. */
 begin(item){this.open.set(item.id,{item,release:null});void this.claim(item.id).then(release=>{const entry=this.open.get(item.id);if(!entry){release?.();return;}entry.release=release;this.write(entry.item);});return item;}
 has(id){return this.open.has(id);}
 /** Its notes are in the project of this page: after a reload they may be saved already. */
 sent(item){item.sent=true;if(this.open.has(item.id))this.write(item);}
 /** This page is done with it. `keep`: another page of the same project goes on. */
 end(item,{keep=false}={}){const entry=this.open.get(item.id);this.open.delete(item.id);if(keep)this.write(item);else this.forget(item.id);entry?.release?.();}
 /** The page goes away. From here on it adds nothing more; the locks end with it. */
 leave(){for(const {item}of this.open.values())this.write(item);this.open.clear();}
 /** The takes of this project that an earlier page left, for the person who played them: `add`, or `old` when too much time
  * has passed. Somebody else's takes stay untouched. Resolves how many of them another page still works on. */
 async resume({projectId,person},{add,old}){
  let busy=0;
  for(const found of this.stored()){
   const age=this.now()-(Number(found.at)||0);if(age>FORGET_DAYS*DAY){this.forget(found.id);continue;}
   if(!person||found.person!==person||found.projectId!==projectId||this.open.has(found.id))continue;
   const release=await this.claim(found.id);if(!release){busy++;continue;}
   // Another page may have finished it before its lock ended.
   const item=this.read(found.id);if(!item||this.open.has(item.id)){release();continue;}
   if(age>TAKE_DAYS*DAY){this.forget(item.id);release();old(item);continue;}
   this.open.set(item.id,{item,release});add(item);
  }
  return busy;
 }
}
