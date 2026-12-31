/** The effects of the mixer strips: every change shows at once and is sent in the background, one after another, in the order
 * it was made. Nothing is locked or refused meanwhile, and a change that worked says nothing. Turning a control again before
 * its last value was sent replaces that value. Freestyle refusing a change takes it off the strip again and says why, once.
 *
 * What a strip shows is Freestyle's last answer about its chain (`states`) with the changes still on their way laid over it.
 */
const finite=value=>typeof value==='number'&&Number.isFinite(value);
/** The exact effect a row stands for: live lists name it instance_id, saved chains pluginKey. */
export const effectIdentity=plugin=>{const id=plugin?.instance_id??plugin?.instanceId??plugin?.pluginKey??plugin?.id;return typeof id==='string'&&id?id:null;};

/** `rows` with `changes` laid over it, in slots numbered like those of `rows`. `resolve` turns the name of an effect that was
 * still being added into the one Freestyle gave it. */
export function shownEffects(rows,changes=[],resolve=id=>id){
 let list=(rows||[]).filter(row=>Number.isInteger(row?.index)&&row.index>=0).map(row=>({...row})).sort((a,b)=>a.index-b.index);
 const slots=list.map(row=>row.index),find=id=>list.findIndex(row=>effectIdentity(row)===resolve(id));
 for(const change of changes){
  if(change.kind==='add'){
   if(find(change.id)>=0)continue;
   const row={instance_id:change.id,type_id:change.type,name:change.name,bypassed:false,mix:1,adding:true},old=change.replaces?find(change.replaces):-1;
   if(old>=0)list.splice(old,1,row);else list.splice(Number.isInteger(change.position)?Math.max(0,Math.min(change.position,list.length)):list.length,0,row);continue;
  }
  const at=find(change.id);if(at<0)continue;
  if(change.kind==='bypass')list[at].bypassed=change.value===true;
  else if(change.kind==='mix')list[at].mix=change.value;
  else if(change.kind==='remove')list.splice(at,1);
  else if(change.kind==='move')list.splice(Math.max(0,Math.min(change.to,list.length-1)),0,list.splice(at,1)[0]);
 }
 return list.map((row,at)=>({...row,index:slots[at]??(slots.at(-1)??-1)+at-slots.length+1,bypassKnown:true}));
}

/** Did `change` arrive, going by a chain read after it? For an answer that got lost on the way. */
export function effectChangeLanded(change,plugins,before,resolve=id=>id){
 const list=plugins||[],row=list.find(item=>effectIdentity(item)===resolve(change.id));
 if(change.kind==='bypass')return !!row&&row.bypassed===change.value;
 if(change.kind==='mix')return !!row&&finite(row.mix)&&Math.abs(row.mix-change.value)<.005;
 if(change.kind==='remove')return !row;
 if(change.kind==='move')return !!row&&list.indexOf(row)===change.to;
 if(change.kind==='add')return list.some(item=>!before.has(effectIdentity(item)));
 return false;
}

/**
 * states       Map: chain key → {plugins, savedOnly, knownBypass, …}, Freestyle's last answer per strip
 * keyOf(row)   the chain key of a mixer row (it contains the project)
 * savedRows(row)  the saved chain of the row in the open project, as rows with index and instance_id (or null: not read)
 * controller(row,options)  a MixerToolsController for the row whose calls do not need an idle workspace
 * stamp()      {readScope,acceptedProject,requestScope,requestProject} of now
 * ready()      settles when an edit of the project that is being sent has arrived
 * place(change)   settles when everything done before this change is saved; it notes the change's place in the Undo list there
 * clock()      counts everything that is done, so that Undo knows what came last
 * presses()    counts the presses of Undo and Redo: each waits for the changes made before it, never for later ones
 * paint(row)   repaint what shows effects
 * refresh()    re-read the project; called once after the last added, removed or moved effect
 */
export function createEffectEdits({states,keyOf,savedRows,controller,stamp,ready=async()=>{},paint=()=>{},refresh=async()=>{},fail=()=>{},log=()=>{},settled=()=>{},place=async()=>{},clock=()=>0,presses=()=>0,refreshAfterMs=600,freshMs=5000}={}){
 const changes=new Map(),aliases=new Map(),live=new Map();let queue=Promise.resolve(),waiting=0,serial=0,refreshTimer=null;
 const resolve=id=>{let now=id;for(let hop=0;hop<8&&aliases.has(now);hop++)now=aliases.get(now);return now;};
 const of=key=>changes.get(key)||[];
 const text=row=>{try{return JSON.stringify((savedRows(row)||[]).map(item=>[effectIdentity(item),item.bypassed===true]));}catch{return'';}};
 /** Freestyle's own chain of this row. The saved chain of the open project counts when it changed after the last answer
  * (somebody else added an effect, Undo brought one back); slot mixes are only in the live answer and are kept. */
 function confirmed(row,base=null){
  const state=states.get(keyOf(row)),saved=savedRows(row),known=Array.isArray(state?.plugins);
  if(known){const now=text(row);if(state.savedText===undefined){state.savedText=now;state.at=Date.now();}
   if(state.savedText===now||!Array.isArray(saved))return state.plugins;
   // A project that was read while the last changes were on their way still has the chain from before them: ask Freestyle instead.
   if(Date.now()-state.at<freshMs){verify(row,state);return state.plugins;}}
  const lives=known?state.plugins:(base?.plugins||[]).filter(plugin=>Number.isInteger(plugin?.index));
  if(!Array.isArray(saved)||!known&&!saved.length)return lives;
  const byId=new Map(lives.map(plugin=>[effectIdentity(plugin),plugin]));
  return saved.map(item=>{const old=byId.get(effectIdentity(item));return old?{...old,index:item.index,bypassed:item.bypassed===true}:item;});
 }
 function verify(row,state){
  if(state.verifying)return;state.verifying=true;
  setTimeout(()=>{queue=queue.then(async()=>{const key=keyOf(row);if(states.get(key)!==state||of(key).length)return;
   try{const tool=controller(row,{chain:null});await tool.refreshPlugins();adopt(row,tool);}catch(error){state.at=0;log('effect-verify-error',{message:String(error?.message||error).slice(0,160)});}paint(row);});},300)?.unref?.();
 }
 const shown=(row,base=null)=>row?shownEffects(confirmed(row,base),of(keyOf(row)).filter(change=>!change.hidden),resolve):[];
 function adopt(row,tool){
  const key=keyOf(row),prior=states.get(key)||{};
  states.set(key,{...prior,plugins:tool.plugins,savedOnly:tool.savedProject?tool.savedOnlyPlugins?.()||[]:prior.savedOnly||[],knownBypass:new Set((tool.plugins||[]).map(plugin=>plugin.index)),...stamp(),savedText:text(row),at:Date.now(),verifying:false,controller:null,busy:false,reading:false,preview:false,error:null,readError:null});
 }
 async function attempt(row,change,work,again=false){
  await ready();
  const chain=row.kind==='lane'&&!again?confirmed(row):null,tool=controller(row,{chain:chain?.length?chain:null,change});
  // An earlier answer that got lost: look what became of it instead of asking the person to.
  for(let waited=0;tool.pluginMutation?.inFlight&&waited<20000;waited+=40)await new Promise(done=>setTimeout(done,40));
  if(tool.pluginMutation?.requiresInspection)await tool.inspectPluginOperation();
  if(!tool.trusted){await tool.refreshPlugins();tool.trust(tool.plugins);}
  const find=()=>(tool.plugins||[]).find(item=>effectIdentity(item)===resolve(change.id)),before=new Set((tool.plugins||[]).map(effectIdentity));
  let plugin=change.id&&change.kind!=='add'?find():null;const gone=()=>!!change.id&&change.kind!=='add'&&!plugin;
  if(gone()&&chain){await tool.refreshPlugins();plugin=find();}
  if(gone()){adopt(row,tool);if(change.kind==='remove')return;throw Object.assign(new Error(`${change.name||'That effect'} is no longer on this track.`),{status:409});}
  let result;
  try{result=await work(tool,plugin);}
  catch(error){
   if(error?.pluginInstanceMismatch&&!again)return attempt(row,change,work,true);
   if(!tool.pluginMutation?.requiresInspection){await tool.refreshPlugins().then(()=>adopt(row,tool),()=>{});throw error;}
  }
  if(tool.pluginMutation?.requiresInspection){
   await tool.inspectPluginOperation();adopt(row,tool);
   if(!effectChangeLanded(change,tool.plugins,before,resolve))throw new Error(`Freestyle did not confirm the change${change.name?` to ${change.name}`:''}, and it is not there. Try it again.`);
  }
  if(change.kind==='add'){const added=(tool.plugins||[]).filter(item=>!before.has(effectIdentity(item)));if(added.length===1)aliases.set(change.id,effectIdentity(added[0]));change.added=added[0]||null;}
  adopt(row,tool);return result;
 }
 function soon(){clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{refreshTimer=null;if(waiting)return soon();Promise.resolve().then(refresh).catch(error=>log('effect-edits-refresh-error',{message:String(error?.message||error).slice(0,160)}));},refreshAfterMs);refreshTimer?.unref?.();}
 /** Show `change` now, send it when its turn comes. Resolves true once Freestyle has it, false when it was refused. */
 function send(row,change,work,{structural=false}={}){
  const key=keyOf(row),list=of(key),placed=Promise.resolve(place(change)).catch(()=>{});Object.assign(change,{row,order:++serial,at:clock(),after:presses()});changes.set(key,[...list,change]);waiting++;paint(row);
  const started=globalThis.performance?.now?.()??Date.now();
  const sent=queue.then(()=>placed).then(async()=>{
   change.sent=true;
   try{await attempt(row,change,work);log('effect-edit',{kind:change.kind,ms:Math.round((globalThis.performance?.now?.()??Date.now())-started)});return true;}
   catch(error){change.refused=true;if(error?.name!=='AbortError')fail(error);return false;}
   finally{const left=of(key).filter(item=>item!==change);left.length?changes.set(key,left):changes.delete(key);waiting--;if(structural)soon();paint(row);settled();}
  });
  queue=sent;change.done=sent;return sent;
 }
 /** The value of a control: a newer one replaces one that was not sent yet. */
 function value(row,kind,plugin,next,work){
  const id=effectIdentity(plugin),same=of(keyOf(row)).filter(change=>change.kind===kind&&resolve(change.id)===resolve(id)).at(-1);
  if(same&&!same.sent&&!same.hidden&&same.at===clock()){same.value=next;paint(row);return same.done;}
  const change={kind,id,value:next,name:plugin.name};return send(row,change,(tool,current)=>work(tool,current,change));
 }
 const edits={
  shown,confirmed,resolve,states,
  changing:row=>of(keyOf(row)).length>0,
  get busy(){return waiting>0;},
  /** Is a change on its way that was made before the Undo or Redo press number `press`? */
  busyBefore:press=>press?[...changes.values()].flat().some(change=>change.after<press):waiting>0,
  idle:()=>queue.then(()=>waiting?edits.idle():undefined),
  bypass:(row,plugin,on)=>value(row,'bypass',plugin,typeof on==='boolean'?on:!plugin.bypassed,async(tool,current,change)=>{if(current.bypassed!==change.value)await tool.bypass(current,{expectedBypassed:current.bypassed});}),
  mix:(row,plugin,next)=>value(row,'mix',plugin,next,async(tool,current,change)=>{
   // The last value heard while dragging must not arrive after the saved one.
   const stream=live.get(keyOf(row)+'|'+effectIdentity(plugin));if(stream){stream.next=null;await stream.running;}
   if(!finite(current.mix)||Math.abs(current.mix-change.value)>=1e-6||stream)await tool.slotMix(current,change.value);}),
  /** While the knob is held: heard at once, not saved; one request at a time, the newest value wins. */
  mixLive(row,plugin,next){
   const key=keyOf(row)+'|'+effectIdentity(plugin),stream=live.get(key)||{next:null,running:null};stream.next=next;live.set(key,stream);
   return stream.running||=(async()=>{while(stream.next!==null){
     const now=stream.next;stream.next=null;
     if(of(keyOf(row)).some(change=>change.kind!=='mix'))continue;// its slot may be moving: the release saves the value
     const current=confirmed(row).find(item=>effectIdentity(item)===resolve(effectIdentity(plugin)));if(!current)continue;
     try{await controller(row,{chain:null}).slotMixLive(current,now);}catch(error){log('effect-mix-live-error',{status:error?.status??null});}
    }stream.running=null;live.delete(key);})();
  },
  remove:(row,plugin)=>send(row,{kind:'remove',id:effectIdentity(plugin),name:plugin.name},(tool,current)=>tool.remove(current),{structural:true}),
  /** `to`: the place in the shown list, counted from 0. */
  move:(row,plugin,to)=>send(row,{kind:'move',id:effectIdentity(plugin),to,name:plugin.name},(tool,current)=>{const slot=tool.plugins[Math.max(0,Math.min(to,tool.plugins.length-1))];return slot&&slot!==current?tool.move(current,slot.index):undefined;},{structural:true}),
  moveBy(row,plugin,delta){const list=shown(row),at=list.findIndex(item=>effectIdentity(item)===resolve(effectIdentity(plugin)));return at<0||at+delta<0||at+delta>=list.length?Promise.resolve(false):edits.move(row,plugin,at+delta);},
  /** Resolves to the added effect, or null. `entry`: {id, name} from the catalog; `replaces`: the effect whose place it takes;
   * `catalog`: the plug-in list when the caller has it already; `work(tool)`: adds it in another way. */
  async add(row,entry,{position=null,replaces=null,catalog=null,work=null}={}){
   const change={kind:'add',id:`pending-${++serial}`,type:entry.type||entry.id,name:entry.name||entry.id,position,replaces:replaces?effectIdentity(replaces):null};
   const ok=await send(row,change,async tool=>{if(catalog){tool.catalog=catalog;tool.catalogLoaded=true;}if(!tool.catalogLoaded)await tool.readCatalog({checkHost:false,cached:true});
    if(work)return work(tool);
    if(replaces){const old=tool.plugins.find(item=>effectIdentity(item)===resolve(effectIdentity(replaces)));if(old)return tool.replacePlugin(old,entry.id);}
    return tool.loadPlugin(entry.id,Number.isInteger(position)?{position}:undefined);},{structural:true});
   return ok?change.added||(states.get(keyOf(row))?.plugins||[]).find(item=>effectIdentity(item)===resolve(change.id))||null:null;
  },
  /** Undo was pressed while the newest change is still on its way: the strip shows the chain without it right away. The Undo
   * itself follows as soon as the change has arrived (only tracks keep these changes as Undo steps). `at`: only when nothing was
   * done after it. Returns the change (`refused` once Freestyle did not take it). */
  hideLast(at=null){const last=[...changes.values()].flat().filter(change=>!change.hidden).sort((a,b)=>a.order-b.order).at(-1);if(last?.row.kind!=='lane'||last.kind==='other'||at!==null&&last.at!==at)return false;last.hidden=true;paint(last.row);return last;},
  /** Any other work on one chain, in its turn. */
  run:(row,name,work)=>send(row,{kind:'other',id:null,name},tool=>work(tool),{structural:true})
 };
 return edits;
}
