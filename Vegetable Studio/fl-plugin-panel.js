/** The parameter panel of an FL Studio plug-in (a mixer effect slot or a channel's plug-in) and of a mixer track's
 * three-band EQ, on the project's live room (keys: fl-plugin-params.js).
 *
 * `createFlPluginSession(deps)` is the panel without a DOM: it asks for the parameter list while it is open
 * (`px/pw/<ref>`, rewritten every 30 s, null on close), reads the list and the display texts a desktop publishes
 * (`px/pp/<ref>`, `px/pd/<ref>/<id>`), and writes a moved control straight to the room as its own key, at most 30
 * times a second with the last value on release. While a control moves here, and for 300 ms after its last send, it
 * shows this page's value; after that the room's (last writer wins). `model()` is what to draw.
 *
 * Nothing blocks: without an FL Studio in the session, without a parameter list, or when a member reports a key as
 * not applied, the panel says so and keeps working on the room's values.
 *
 * `mountFlPluginPanel({host, session, esc})` draws a session into an element and keeps it painted. */
import {FL_EQ_FIELDS,FL_WANT_REFRESH_MS,FlUnapplied,createFlLiveWriter,flCatalogue,flChoiceIndex,flChoiceValue,flDesktopPeer,flEqBandOps,flEqBands,flEqKey,flParamDisplay,flParamOps,flParamValue,flPluginName,flPluginPrefix,flPluginRef,flPluginTarget,flWantCloseOps,flWantOps} from './fl-plugin-params.js';
import {flEffectSlots} from './fl-room.js';

/** How long the panel waits for a desktop's parameter list (or EQ bands) before it says none came. FL Studio's
 * script looks for a new or swapped plug-in every 3 s, so the list can take that long. */
export const FL_CATALOGUE_WAIT_MS=5000;
/** How long after a write without any answer from FL Studio (a display text or a value) the control says so. */
export const FL_ANSWER_WAIT_MS=3000;
const TICK_MS=100;

export function createFlPluginSession({target,getState=()=>({}),send,selfId=()=>null,peers=()=>[],joined=()=>true,canSend=()=>true,unapplied=new FlUnapplied(),setEnabled=null,label=null,
 now=()=>Date.now(),later=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),onPaint=()=>{},onError=()=>{},log=()=>{}}={}){
 const t=flPluginTarget(target),ref=flPluginRef(t),eq=t.kind==='eq',prefix=eq?null:flPluginPrefix(t);
 const local=new Map(),answers=new Map();
 let open=false,openedAt=null,wantAt=null,wantTimer=null,tickTimer=null,reported=false,listed=false;
 const state=()=>{try{return getState()||{};}catch{return{};}};
 const paint=()=>{try{onPaint();}catch(error){log('fl plugin panel paint failed',error);}};
 const report=error=>{if(reported)return;reported=true;try{onError(error);}catch{}};
 const writer=createFlLiveWriter({send,now,setTimer:later,clearTimer:cancel,
  onSent:(key,ops,at)=>{unapplied.wrote(key,at);answers.set(key,{sentAt:at,answered:false});wake();},
  onError:(error,key)=>{local.delete(key);report(error);paint();}});
 const controlKey=id=>eq?flEqKey(t.mixerTrack,Number(id)):`${prefix}/p/${id}`;
 const displayPrefix=`px/pd/${ref}/`;
 const desktops=()=>{try{return(peers()||[]).filter(flDesktopPeer);}catch{return[];}};
 const memberName=id=>{try{const peer=(peers()||[]).find(item=>item?.id===id);return typeof peer?.name==='string'&&peer.name.trim()?peer.name.trim():'another member';}catch{return'another member';}};
 const slot=picture=>t.kind==='fx'?flEffectSlots(picture,t.mixerTrack)[t.slot-1]:null;
 const catalogueOf=picture=>eq?null:flCatalogue(picture,ref,{name:slot(picture)?.name??null});
 // Whether the room has what the panel draws. The wait for a desktop starts again when it goes away (the plug-in in
 // the slot was swapped, or the list was withdrawn).
 const has=picture=>{if(eq)return flEqBands(picture,t.mixerTrack).some(band=>band.known);const catalogue=catalogueOf(picture);return !!catalogue&&!catalogue.stale;};
 // A key waits for something until then: its hold to end, FL's answer, or the 2 s of a reported key.
 function pending(){
  const at=now();
  if(openedAt!==null&&at-openedAt<FL_CATALOGUE_WAIT_MS)return true;
  for(const [key,answer]of answers){if(writer.held(key))return true;if(!answer.answered&&at-answer.sentAt<FL_ANSWER_WAIT_MS)return true;}
  return unapplied.due(at)!==null;
 }
 function wake(){
  if(!open||tickTimer!==null)return;
  tickTimer=later(()=>{tickTimer=null;if(!open)return;paint();if(pending())wake();},TICK_MS);
 }
 function want(){
  if(!open)return;
  const by=selfId();
  if(by&&joined()&&canSend()){try{send(flWantOps(ref,{by,now:now()}));wantAt=now();log('fl-plugin-want',{ref});}catch(error){log('fl plugin want failed',error);}}
  if(wantTimer!==null)cancel(wantTimer);
  wantTimer=later(()=>{wantTimer=null;want();},FL_WANT_REFRESH_MS);
 }
 function note(key,answer,at,noDesktop){
  const refused=unapplied.status(key,at);if(refused)return{kind:'unapplied',text:`Not applied in ${memberName(refused.from)}’s DAW`};
  if(!noDesktop&&answer&&!answer.answered&&!writer.held(key)&&at-answer.sentAt>=FL_ANSWER_WAIT_MS)return{kind:'silent',text:'No answer from FL Studio yet'};
  return null;
 }
 function shown(key,room){
  if(writer.held(key)&&local.has(key))return local.get(key);
  local.delete(key);return room;
 }
 function model(){
  const picture=state(),at=now(),isJoined=!!joined(),present=desktops(),noDesktop=!present.length,waiting=openedAt!==null&&at-openedAt<FL_CATALOGUE_WAIT_MS,writable=isJoined&&!!canSend();
  const out={ref,kind:t.kind,title:label||'',canWrite:writable,status:null,plugin:null,params:[],more:0,bands:[]};
  let missing=null,flagged=null;
  if(eq){
   out.title=label||`${t.mixerTrack===0?'Master':`Insert ${t.mixerTrack}`} · Equalizer`;
   out.bands=flEqBands(picture,t.mixerTrack).map(band=>{
    const value=shown(band.key,band.known?[band.gain,band.frequency,band.bandwidth]:null),held=writer.held(band.key),flag=note(band.key,answers.get(band.key),at,noDesktop);if(flag&&!flagged)flagged=flag;
    return{...band,known:!!value,gain:value?value[0]:null,frequency:value?value[1]:null,bandwidth:value?value[2]:null,held,note:flag};
   });
   if(!out.bands.some(band=>band.known))missing=waiting?'Asking FL Studio for this track’s EQ…':'FL Studio has not reported this track’s EQ. Its Freestyle app may need an update.';
  }else{
   const entry=slot(picture),catalogue=catalogueOf(picture),name=flPluginName(picture,t,catalogue);
   out.plugin={name,empty:t.kind==='fx'&&!entry?.name,enabled:t.kind==='fx'?!!entry?.enabled:null,canToggle:t.kind==='fx'&&!!entry?.name&&writable&&typeof setEnabled==='function'};
   if(t.kind==='fx'&&out.plugin.canToggle){const key=`${prefix}/enabled`,refused=unapplied.status(key,at);if(refused){out.plugin.note={kind:'unapplied',text:`Not applied in ${memberName(refused.from)}’s DAW`};flagged=out.plugin.note;}}
   out.title=label||(t.kind==='fx'?`${name||'Empty slot'} · ${t.mixerTrack===0?'Master':`Insert ${t.mixerTrack}`} slot ${t.slot}`:`${name||'Plug-in'} · Channel ${t.channel+1}`);
   if(out.plugin.empty)missing=`Slot ${t.slot} is empty.`;
   else if(!catalogue||catalogue.stale)missing=waiting?'Asking FL Studio for this plug-in’s parameters…':t.kind==='gen'?'FL Studio has not listed parameters for this channel. It may have no plug-in, or the Freestyle app there may need an update.':'FL Studio has not listed this plug-in’s parameters. Its Freestyle app may need an update.';
   else{
    out.more=catalogue.more;out.canWrite=writable&&!!name;
    out.params=catalogue.params.map(param=>{
     const key=controlKey(param.id),value=shown(key,flParamValue(picture,prefix,param.id)),flag=note(key,answers.get(key),at,noDesktop);if(flag&&!flagged)flagged=flag;
     return{...param,key,value,known:value!==null,held:writer.held(key),display:flParamDisplay(picture,ref,param,value),note:flag};
    });
    if(!name)missing='FL Studio has not named this plug-in yet, so its parameters cannot be changed from here.';
   }
  }
  const over=unapplied.over();
  if(!isJoined)out.status={tone:'warn',text:'FL Studio’s live room is not connected.'};
  else if(out.plugin?.empty)out.status={tone:'info',text:missing};
  else if(noDesktop)out.status={tone:'warn',text:'No FL Studio is connected to this session. Changes are kept in the room; nothing applies them now.'};
  else if(missing)out.status={tone:waiting?'info':'warn',text:missing};
  else if(!canSend())out.status={tone:'info',text:'View only: an editor can change these.'};
  else if(flagged?.kind==='unapplied')out.status={tone:'warn',text:`${flagged.text}. The room keeps the value.`};
  else if(over.length)out.status={tone:'warn',text:`${memberName(over[0])}’s FL Studio could not apply some changes.`};
  else if(flagged)out.status={tone:'warn',text:'FL Studio has not answered the last change. Its Freestyle app may need an update.'};
  return out;
 }
 function write(key,value,build){
  if(!open||!canSend()||!joined())return false;
  let ops;try{ops=build();}catch(error){report(error);return false;}
  local.set(key,value);writer.write(key,ops);return true;
 }
 return Object.freeze({
  ref,target:t,model,
  get open(){return open;},
  start(){if(open)return;open=true;openedAt=now();reported=false;listed=has(state());want();wake();paint();},
  /** A control was pressed: the room's values of its key wait until it is let go. */
  begin(id){if(!open)return;reported=false;writer.begin(controlKey(id));wake();},
  /** A parameter moved to `value` (0..1). */
  input(id,value){
   if(eq||!Number.isFinite(value))return false;
   const picture=state(),name=flPluginName(picture,t,catalogueOf(picture)),next=Math.min(1,Math.max(0,value));
   return write(controlKey(id),next,()=>flParamOps(prefix,name,id,next));
  },
  /** One value of an EQ band moved (`field`: gain, frequency or bandwidth). */
  inputBand(band,field,value){
   if(!eq||!FL_EQ_FIELDS.includes(field)||!Number.isFinite(value))return false;
   const key=flEqKey(t.mixerTrack,band),room=flEqBands(state(),t.mixerTrack)[band],current=shown(key,room.known?[room.gain,room.frequency,room.bandwidth]:null);
   let ops;try{ops=flEqBandOps(t.mixerTrack,band,current,{[field]:value});}catch(error){report(error);return false;}
   return write(key,ops[0][1],()=>ops);
  },
  /** The control was let go: what waits goes out now. */
  end(id){if(!open)return;writer.end(controlKey(id));wake();paint();},
  /** A switch or a choice: one write. */
  set(id,value){this.begin(id);const done=this.input(id,value);this.end(id);return done;},
  /** Bypass or enable the effect in this slot (the shipped `fx/<track>/<slot-1>/enabled` write of the effect rack). */
  toggle(){const entry=slot(state());if(t.kind!=='fx'||!entry?.name||typeof setEnabled!=='function')return false;setEnabled(t.mixerTrack,t.slot,entry,!entry.enabled);wake();return true;},
  /** The room changed (`createFlRoom` detail). */
  room(detail={}){
   if(!open)return;
   if(detail.reset){answers.clear();if(wantAt!==null||selfId())want();}
   else if(!detail.own)for(const [key]of detail.ops||[]){
    // FL Studio's answer to a write: the parameter's display text, or the value itself as FL has it.
    let control=key;if(key.startsWith(displayPrefix)){try{control=controlKey(key.slice(displayPrefix.length));}catch{continue;}}
    const answer=answers.get(control);if(answer)answer.answered=true;
   }
   const present=has(state());if(listed&&!present)openedAt=now();listed=present;
   if(pending())wake();
   paint();
  },
  /** A member's report or the roster changed. */
  notice(){if(!open)return;if(pending())wake();paint();},
  close(){
   if(!open)return;
   writer.release();open=false;
   if(wantTimer!==null)cancel(wantTimer);if(tickTimer!==null)cancel(tickTimer);wantTimer=tickTimer=null;
   try{const by=selfId(),ops=by&&joined()&&canSend()?flWantCloseOps(state(),ref,by):[];if(ops.length)send(ops);}catch(error){log('fl plugin want close failed',error);}
   local.clear();answers.clear();openedAt=wantAt=null;
  },
 });
}

const percent=value=>value===null?'':String(Math.round(value*10000)/10000);
/** Draw a session into `host` (an element). Returns `{paint, destroy}`. The rows are built once per parameter list
 * and only their values change afterwards, so a control under the pointer is never replaced. */
export function mountFlPluginPanel({host,session,esc=String}){
 let signature=null,rows=new Map(),status=null,bypass=null,filter=null;
 const stop=event=>event.stopPropagation();
 function bindRange(input,begin,move,end){
  input.addEventListener('pointerdown',event=>{stop(event);begin();});
  input.addEventListener('input',()=>move(Number(input.value)));
  for(const type of ['change','pointerup','pointercancel','lostpointercapture','blur'])input.addEventListener(type,end);
 }
 function build(model){
  rows=new Map();
  const head=model.plugin&&model.kind==='fx'?`<button type="button" class="fl-param-bypass" data-fl-param-bypass aria-pressed="false"></button>`:'';
  const search=model.params.length>12?`<input type="search" class="fl-param-filter" placeholder="Filter parameters" aria-label="Filter parameters">`:'';
  const param=p=>{
   const label=`<span class="fl-param-name" title="${esc(p.name)}">${esc(p.name)}</span>`,text=`<output class="fl-param-display"></output><span class="fl-param-note" role="status"></span>`;
   let control;
   if(p.kind==='r')control='<span class="fl-param-readonly" aria-hidden="true"></span>';
   else if(p.kind==='b')control=`<input type="checkbox" class="fl-param-switch" data-fl-param="${p.id}" aria-label="${esc(p.name)}">`;
   else if(p.choices.length>1)control=`<select class="fl-param-choice" data-fl-param="${p.id}" aria-label="${esc(p.name)}">${p.choices.map((choice,index)=>`<option value="${index}">${esc(choice)}</option>`).join('')}</select>`;
   else control=`<input type="range" class="fl-param-range" data-fl-param="${p.id}" min="0" max="1" step="0.0001" aria-label="${esc(p.name)}">`;
   return`<div class="fl-param-row" data-fl-param-row="${p.id}" data-kind="${p.kind}">${label}${control}${text}</div>`;
  };
  const band=b=>`<fieldset class="fl-eq-band" data-fl-eq-band="${b.band}"><legend>${esc(b.label)}</legend><output class="fl-param-display"></output>${FL_EQ_FIELDS.map(field=>`<label class="fl-eq-field"><span>${field==='gain'?'Gain':field==='frequency'?'Freq':'Width'}</span><input type="range" class="fl-param-range" data-fl-eq-field="${field}" min="0" max="1" step="0.0001" aria-label="${esc(b.label)} ${field}"></label>`).join('')}<span class="fl-param-note" role="status"></span></fieldset>`;
  host.innerHTML=`<div class="fl-param-head">${head}<span class="fl-param-title"></span>${search}</div><p class="fl-param-status" role="status" hidden></p>${model.kind==='eq'?`<div class="fl-eq-bands">${model.bands.map(band).join('')}</div>`:`<div class="fl-param-list">${model.params.map(param).join('')}</div><p class="fl-param-more" hidden></p>`}`;
  status=host.querySelector('.fl-param-status');bypass=host.querySelector('[data-fl-param-bypass]');filter=host.querySelector('.fl-param-filter');
  if(bypass)bypass.onclick=event=>{stop(event);session.toggle();};
  if(filter)filter.oninput=()=>{const text=filter.value.trim().toLowerCase();for(const row of rows.values())row.element.hidden=!!text&&!row.name.includes(text);};
  for(const p of model.params){
   const element=host.querySelector(`[data-fl-param-row="${p.id}"]`),input=element.querySelector('[data-fl-param]');
   rows.set(String(p.id),{element,input,name:p.name.toLowerCase(),display:element.querySelector('.fl-param-display'),note:element.querySelector('.fl-param-note')});
   if(!input)continue;
   if(input.type==='range')bindRange(input,()=>session.begin(p.id),value=>session.input(p.id,value),()=>session.end(p.id));
   else if(input.type==='checkbox')input.onchange=()=>session.set(p.id,input.checked?1:0);
   else input.onchange=()=>session.set(p.id,flChoiceValue(p,Number(input.value)));
  }
  for(const b of model.bands){
   const element=host.querySelector(`[data-fl-eq-band="${b.band}"]`),inputs={};
   for(const field of FL_EQ_FIELDS){const input=inputs[field]=element.querySelector(`[data-fl-eq-field="${field}"]`);bindRange(input,()=>session.begin(b.band),value=>session.inputBand(b.band,field,value),()=>session.end(b.band));}
   rows.set(`eq${b.band}`,{element,inputs,display:element.querySelector('.fl-param-display'),note:element.querySelector('.fl-param-note')});
  }
 }
 const setText=(element,text)=>{if(element&&element.textContent!==text)element.textContent=text;};
 const setNote=(row,note)=>{setText(row.note,note?.text||'');if(note)row.element.dataset.flNote=note.kind;else delete row.element.dataset.flNote;};
 function paint(){
  if(!host.isConnected&&signature!==null)return;
  const model=session.model(),next=JSON.stringify([model.kind,model.plugin?.name??null,model.kind==='fx',model.params.map(p=>[p.id,p.name,p.kind,p.choices]),model.bands.length]);
  if(next!==signature){signature=next;build(model);}
  setText(host.querySelector('.fl-param-title'),model.title);
  if(status){status.hidden=!model.status;setText(status,model.status?.text||'');if(model.status)status.dataset.tone=model.status.tone;}
  if(bypass&&model.plugin){const on=!!model.plugin.enabled;bypass.disabled=!model.plugin.canToggle;bypass.setAttribute('aria-pressed',String(on));bypass.title=model.plugin.note?.text||(on?'On · click to bypass':'Bypassed · click to enable');bypass.setAttribute('aria-label',`${on?'Bypass':'Enable'} ${model.plugin.name||'effect'}`);if(model.plugin.note)bypass.dataset.flNote=model.plugin.note.kind;else delete bypass.dataset.flNote;}
  const more=host.querySelector('.fl-param-more');if(more){more.hidden=!model.more;setText(more,model.more?`${model.more} more parameter${model.more===1?'':'s'} in FL Studio.`:'');}
  for(const p of model.params){
   const row=rows.get(String(p.id));if(!row)continue;
   setText(row.display,p.display||(p.known?'':'—'));setNote(row,p.note);row.element.classList.toggle('unknown',!p.known);
   const input=row.input;if(!input)continue;
   input.disabled=!model.canWrite;
   if(p.held)continue;
   if(input.type==='checkbox'){const on=p.known&&p.value>=.5;if(input.checked!==on)input.checked=on;}
   else if(input.type==='range'){const text=percent(p.known?p.value:0);if(input.value!==text)input.value=text;}
   else{const index=String(p.known?flChoiceIndex(p,p.value):0);if(input.value!==index)input.value=index;}
  }
  for(const b of model.bands){
   const row=rows.get(`eq${b.band}`);if(!row)continue;
   setText(row.display,b.display||(b.known?'':'Not reported yet'));setNote(row,b.note);row.element.classList.toggle('unknown',!b.known);
   for(const field of FL_EQ_FIELDS){const input=row.inputs[field];input.disabled=!model.canWrite||!b.known;if(b.held)continue;const text=percent(b.known?b[field]:.5);if(input.value!==text)input.value=text;}
  }
 }
 return{paint,destroy(){host.innerHTML='';rows=new Map();signature=null;}};
}

/** Every open panel of the page: one per plug-in or EQ. `open(target, {label})` shows it (again), `room(detail)` and
 * `notice()` keep them current, `closeAll()` when the room is left. `dialog(title, html, options)` is the view's
 * modeless dialog. */
export function createFlPluginPanels({dialog,esc=String,sessionDeps=()=>({}),raise=()=>{},log=()=>{}}={}){
 const panels=new Map();
 function open(target,{label=null}={}){
  const ref=flPluginRef(target),existing=panels.get(ref);
  if(existing){try{raise(existing.element);}catch{}existing.view.paint();return existing.session;}
  if(typeof dialog!=='function')throw Object.assign(new Error('This view cannot show the plug-in’s parameters.'),{code:'fl_plugin_panel_unavailable'});
  let view=null;
  const session=createFlPluginSession({...sessionDeps(),target,label,log,onPaint:()=>view?.paint()});
  const element=dialog(target.kind==='eq'?'Mixer track EQ · FL Studio':'Plug-in parameters · FL Studio','<div class="fl-param-panel"></div>',{modeless:true,className:'plugin-parameter-dialog fl-param-dialog'});
  view=mountFlPluginPanel({host:element.querySelector('.fl-param-panel'),session,esc});
  panels.set(ref,{element,session,view});
  element.addEventListener('close',()=>{panels.delete(ref);session.close();view.destroy();});
  session.start();view.paint();
  return session;
 }
 const each=fn=>{for(const panel of [...panels.values()]){try{fn(panel);}catch(error){log('fl plugin panel failed',error);}}};
 return Object.freeze({
  open,
  get size(){return panels.size;},
  room(detail){each(panel=>panel.session.room(detail));},
  notice(){each(panel=>panel.session.notice());},
  closeAll(){each(panel=>{try{panel.element.close();}catch{panel.session.close();}});},
 });
}
