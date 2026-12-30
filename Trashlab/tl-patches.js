/** The patch switcher of the Instrument tab: a list of patches per instrument and category, kept for the next visit, and
 * previous / next through it. The name changes at once; quick clicks load only the patch they end on. */
import {samePatch} from './logic-patch-library.js';
const STORE='trashlab-patches-1:',CHOICE='trashlab-patch-list-1:',FRESH=30*864e5,SETTLE=180;
export const FIRST_LIST='piano';

export class PatchDeck{
 /** search(laneId, query) → rows [{name, familyKey, patchKey, pack}]; load(laneId, row) → resolves when it plays. */
 constructor({search,load,storage=null,onChange=()=>{},onError=()=>{},later=(run,ms)=>setTimeout(run,ms),cancel=id=>clearTimeout(id),now=Date.now}){
  Object.assign(this,{search,load,storage,onChange,onError,later,cancel,now});this.track=null;this.lists=new Map();this.reading=new Map();this.failed=new Map();this.chosen=new Map();this.wanted=new Map();this.loading=null;this.timer=null;
 }
 read(key){try{return JSON.parse(this.storage?.getItem(key)||'null');}catch{return null;}}
 write(key,value){try{this.storage?.setItem(key,JSON.stringify(value));}catch{}}
 /** The selected track: {laneId, family, preset}, or null when its instrument has no patches to choose from. */
 show(track){
  if(track&&this.chosen.has(track.laneId)){const chosen=this.chosen.get(track.laneId);if(chosen.family===track.family&&samePatch(track.preset,chosen.row.name))chosen.seen=true;/* until the project shows it, the old name is only late */else if(chosen.seen||chosen.family!==track.family||track.preset!==chosen.before)this.chosen.delete(track.laneId);}
  this.track=track;
 }
 get list(){return this.track?this.read(CHOICE+this.track.family)||FIRST_LIST:null;}
 key(query=this.list){return`${this.track.family}|${query}`;}
 rows(query=this.list){
  if(!this.track)return[];const key=this.key(query);if(!this.lists.has(key)){const kept=this.read(STORE+key);if(Array.isArray(kept?.rows)&&kept.rows.length)this.lists.set(key,kept);}
  return this.lists.get(key)?.rows||[];
 }
 busy(query=this.list){return!!this.track&&this.reading.has(this.key(query));}
 error(query=this.list){return this.track?this.failed.get(this.key(query))||'':'';}
 /** Make sure a list is here: at once when it was read before (and read again behind it when that was long ago). */
 async ensure(query=this.list){
  if(!this.track)return[];const {laneId}=this.track,key=this.key(query),have=this.rows(query);if(have.length&&this.now()-this.lists.get(key).at<FRESH)return have;
  if(!this.reading.has(key)){
   this.failed.delete(key);const read=this.search(laneId,query).then(rows=>{const entry={at:this.now(),rows:rows.map(({name,family,familyKey,patchKey,pack})=>({name,family,familyKey,patchKey,pack}))};this.lists.set(key,entry);if(entry.rows.length)this.write(STORE+key,entry);return entry.rows;})
    .catch(error=>{this.failed.set(key,error?.message||'Freestyle could not list the patches.');return[];}).finally(()=>{this.reading.delete(key);this.onChange();});
   this.reading.set(key,read);this.onChange();
  }
  return have.length?have:this.reading.get(key);
 }
 /** Use another list (a category, or words to look for) for this instrument. */
 choose(query){if(!this.track)return Promise.resolve([]);this.write(CHOICE+this.track.family,query);this.onChange();return this.ensure(query);}
 /** The patch shown for the track: the one just picked, else the saved one. */
 get current(){if(!this.track)return'';return(this.wanted.get(this.track.laneId)||this.chosen.get(this.track.laneId)?.row)?.name||this.track.preset||'';}
 isCurrent(row){const laneId=this.track?.laneId,picked=this.wanted.get(laneId)||this.chosen.get(laneId)?.row;return picked?picked.patchKey===row.patchKey:samePatch(this.track?.preset,row.name);}
 async step(direction){
  const laneId=this.track?.laneId,rows=await this.ensure();if(!laneId||this.track?.laneId!==laneId||!rows.length)return null;
  const at=rows.findIndex(row=>this.isCurrent(row));return this.pick(rows[at<0?direction>0?0:rows.length-1:(at+direction+rows.length)%rows.length]);
 }
 pick(row){
  const laneId=this.track?.laneId;if(!laneId||this.isCurrent(row))return row??null;this.wanted.set(laneId,row);this.onChange();
  this.cancel(this.timer);this.timer=this.later(()=>this.run(),SETTLE);return row;
 }
 async run(){
  if(this.loading)return;
  for(let next;(next=this.wanted.entries().next().value);){
   const [laneId,row]=next,before=this.track?.laneId===laneId?this.track.preset:null;this.loading=laneId;this.onChange();
   try{await this.load(laneId,row);this.chosen.set(laneId,{row,before,family:row.familyKey});if(this.wanted.get(laneId)===row)this.wanted.delete(laneId);}
   catch(error){this.wanted.delete(laneId);this.onError(error);}
   finally{this.loading=null;this.onChange();}
  }
 }
}
