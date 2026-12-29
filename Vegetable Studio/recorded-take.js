/** Recorded notes exist only on this page until an edit is accepted, and an edit can be refused at any moment (a knob is
 * held, a save or the clipboard is busy). The take waits and is added as soon as edits are possible. It is given up only
 * when its project is left (`gone('left')`) or when edits are possible and it is still refused again and again
 * (`gone('refused')`). `held()` false: somebody else keeps the waiting take now, so nothing more is done here. */
export function addTakeWhenPossible(add,{blocked,sameProject,held=()=>true,gone=()=>{},waiting=()=>{},done=()=>{},later=setTimeout,gapMs=100,tries=50}){
 let refused=0,told=false;
 const look=()=>{
  if(told&&!held())return;
  if(!sameProject()){done();gone('left');return;}
  if(!blocked()){
   if(add()!==false){done();return;}
   if(++refused>=tries){done();gone('refused');return;}
  }
  if(!told){told=true;waiting();}
  later(look,gapMs);
 };
 look();
}

/** The takes that wait on this page. When the page goes away (reload, another Studio view, closed tab) they are stored in
 * this browser, and the next page that opens their project adds them. Not earlier: another tab must not add them too. */
export class WaitingTakes{
 constructor({storage=()=>globalThis.localStorage,key='vegetable:waiting-takes'}={}){Object.assign(this,{storage,key});this.open=new Map();}
 read(){try{const list=JSON.parse(this.storage()?.getItem(this.key)||'[]');return Array.isArray(list)?list.filter(item=>item?.projectId&&Array.isArray(item.taken?.notes)&&item.taken.notes.length):[];}catch{return[];}}
 write(list){try{if(list.length)this.storage()?.setItem(this.key,JSON.stringify(list));else this.storage()?.removeItem(this.key);}catch{/* no storage in this browser */}}
 keep(id,projectId,taken){this.open.set(id,{projectId,taken});}
 has(id){return this.open.has(id);}
 drop(id){this.open.delete(id);}
 /** The page goes away. From here on this page adds none of them. */
 leave(){if(!this.open.size)return;const items=[...this.open.values()];this.open.clear();this.write([...this.read(),...items]);}
 /** Its project was left first: it waits for that project to be opened again. */
 keepFor(projectId,taken){this.write([...this.read(),{projectId,taken}]);}
 /** The stored takes of this project. Each is handed out once. */
 left(projectId){const all=this.read(),mine=all.filter(item=>item.projectId===projectId);if(mine.length)this.write(all.filter(item=>item.projectId!==projectId));return mine.map(item=>item.taken);}
}
