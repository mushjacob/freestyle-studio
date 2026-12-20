/** The "Time stretching" panel of an FL Studio Sampler or Audio Clip channel, on the project's live room (key:
 * fl-time-stretch.js), in the manner of the plug-in parameter panel (fl-plugin-panel.js).
 *
 * `createFlStretchSession(deps)` is the panel without a DOM. It reads `ct/<channel>` and writes the whole
 * `{m, ps, x, t}` in one op whenever a control changes. While a control moves the value goes out at most 30 times a
 * second for FL's realtime modes (`m` ≤ 0); the other modes rebuild the sample in FL on every write, so their value
 * goes out once, when the control is let go. The last value always goes out on release. While a control moves here,
 * and for 300 ms after its last send, the panel shows this page's value; after that the room's (last writer wins).
 *
 * The channel's Playlist clip lengths are the room's `pl/` values as they arrive: a desktop writes them after it has
 * stretched the audio. Nothing is computed from the stretch here.
 *
 * Nothing blocks: without an FL Studio in the session, when a member reports the key as not applied, or when no new
 * clip length comes back, the panel says so and keeps working on the room's value.
 *
 * `mountFlStretchPanel({host, session, esc})` draws a session into an element and keeps it painted. */
import {FlUnapplied,createFlLiveWriter,flDesktopPeer} from './fl-plugin-params.js';
import {FL_STRETCH_MODES,FL_STRETCH_MUL_MAX,FL_STRETCH_PITCH_MAX,FL_STRETCH_TIME_MAX,FL_STRETCH_TIME_PER_BEAT,flStretchBeats,flStretchBeatsText,flStretchChannelKind,flStretchClips,flStretchFits,flStretchKey,flStretchLive,flStretchMode,flStretchMulText,flStretchOps,flStretchPitchText,flStretchPlain,flStretchSame,flStretchSupported,flStretchTimeFromBeats,flStretchTimeText,flStretchValue,flStretchWith} from './fl-time-stretch.js';

/** How long after a write that changes the length (MUL or TIME) of a channel with Playlist clips the panel waits for
 * a desktop's new clip length before it says none came. A precomputed mode takes FL about 15 ms per second of
 * audio, and the desktop writes the lengths after that. */
export const FL_STRETCH_LENGTH_WAIT_MS=5000;
const TICK_MS=100;
const KIND_NAMES={plugin:'an instrument plug-in',automation:'an automation clip',layer:'a Layer'};

export function createFlStretchSession({channel,getState=()=>({}),send,peers=()=>[],joined=()=>true,canSend=()=>true,unapplied=new FlUnapplied(),label=null,getBpm=()=>null,getBeatsPerBar=()=>4,
 now=()=>Date.now(),later=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),onPaint=()=>{},onError=()=>{},log=()=>{}}={}){
 const key=flStretchKey(channel);
 // `local`: what this page shows while it holds the key. `waiting`: a value of a precomputed mode that goes out on
 // release. `answer`: the last send that should bring a new clip length, and whether one came.
 let open=false,local=null,waiting=null,lengthChanged=false,answer=null,tickTimer=null,reported=false;
 const state=()=>{try{return getState()||{};}catch{return{};}};
 const paint=()=>{try{onPaint();}catch(error){log('fl stretch panel paint failed',error);}};
 const report=error=>{if(reported)return;reported=true;try{onError(error);}catch{}};
 const writer=createFlLiveWriter({send,now,setTimer:later,clearTimer:cancel,
  onSent:(sentKey,ops,at)=>{unapplied.wrote(key,at);if(lengthChanged){answer=flStretchClips(state(),channel).length?{sentAt:at,answered:false}:null;lengthChanged=false;}log('fl-stretch-sent',{key,value:ops[0]?.[1]});wake();},
  onError:error=>{local=null;waiting=null;lengthChanged=false;report(error);paint();}});
 const desktops=()=>{try{return(peers()||[]).filter(flDesktopPeer);}catch{return[];}};
 const memberName=id=>{try{const peer=(peers()||[]).find(item=>item?.id===id);return typeof peer?.name==='string'&&peer.name.trim()?peer.name.trim():'another member';}catch{return'another member';}};
 const number=(read,fallback)=>{try{const value=Number(read());return Number.isFinite(value)&&value>0?value:fallback;}catch{return fallback;}};
 /** The stretch the panel shows: this page's while it holds the key, else the room's. */
 function shown(picture){
  if(writer.held(key)&&local)return{known:true,...local};
  local=null;return flStretchValue(picture,channel);
 }
 function pending(){
  const at=now();
  if(writer.held(key))return true;
  if(answer&&!answer.answered&&at-answer.sentAt<FL_STRETCH_LENGTH_WAIT_MS)return true;
  return unapplied.due(at)!==null;
 }
 function wake(){
  if(!open||tickTimer!==null)return;
  tickTimer=later(()=>{tickTimer=null;if(!open)return;paint();if(pending())wake();},TICK_MS);
 }
 function model(){
  const picture=state(),at=now(),isJoined=!!joined(),noDesktop=!desktops().length,editor=!!canSend(),kind=flStretchChannelKind(picture,channel),supported=flStretchSupported(picture,channel)!==false;
  const value=shown(picture),held=writer.held(key),mode=flStretchMode(value.m),bpm=number(getBpm,null),beatsPerBar=number(getBeatsPerBar,4),clips=flStretchClips(picture,channel);
  const named=picture[`ch/${channel}/name`],name=typeof named==='string'&&named.trim()?named.trim():`Channel ${channel+1}`;
  const refused=unapplied.status(key,at),silent=!noDesktop&&answer&&!answer.answered&&!held&&at-answer.sentAt>=FL_STRETCH_LENGTH_WAIT_MS;
  const note=refused?{kind:'unapplied',text:`Not applied in ${memberName(refused.from)}’s DAW`}:silent?{kind:'silent',text:'No new clip length from FL Studio yet'}:null;
  const longest=clips.reduce((most,clip)=>Math.max(most,clip.lengthBeats),0);
  const out={key,channel,title:label||`${name} · Time stretching`,kind,supported,canWrite:isJoined&&editor&&supported,known:value.known,held,plain:flStretchPlain(value),
   value:{m:value.m,ps:value.ps,x:value.x,t:value.t},mode,live:mode?mode.live:false,
   modeHint:!mode?'FL Studio has not said which mode this channel uses. A change here sets Auto unless you pick one.':mode.live?'Realtime: FL Studio follows a control while it moves.':'FL Studio rebuilds the sample for this mode: a change is sent when you let go.',
   pitchText:flStretchPitchText(value.ps),mulText:flStretchMulText(value.x),timeText:flStretchTimeText(value.t,{bpm,beatsPerBar}),timeBeats:flStretchBeats(value.t),
   bpm,beatsPerBar,note,status:null,
   clips:clips.map(clip=>({...clip,text:`Track ${clip.track} · bar ${Math.floor(clip.startBeats/beatsPerBar)+1} · ${flStretchBeatsText(Math.round(clip.lengthBeats*1000)/1000,beatsPerBar)}${clip.muted?' · muted':''}`})),
   fits:flStretchFits({beatsPerBar,bpm,clipBeats:longest||null})};
  const over=unapplied.over();
  if(!isJoined)out.status={tone:'warn',text:'FL Studio’s live room is not connected.'};
  else if(!supported)out.status={tone:'info',text:`${name} is ${KIND_NAMES[kind]||`a “${kind}” channel`} in FL Studio. Only Sampler and Audio Clip channels have time stretching.`};
  else if(noDesktop)out.status={tone:'warn',text:'No FL Studio is connected to this session. Changes are kept in the room; nothing applies them now.'};
  else if(!editor)out.status={tone:'info',text:'View only: an editor can change these.'};
  else if(refused)out.status={tone:'warn',text:`${note.text}. The room keeps the value; that FL Studio plays the channel as it was.`};
  else if(over.length)out.status={tone:'warn',text:`${memberName(over[0])}’s FL Studio could not apply some changes.`};
  else if(silent)out.status={tone:'warn',text:'FL Studio has not sent a new clip length for this change. Its Freestyle app or FL Studio SDK may need an update.'};
  else if(!value.known)out.status={tone:'info',text:'FL Studio reports no stretch for this channel: it plays at its natural length and pitch.'};
  return out;
 }
 /** Lay `change` over what the panel shows and send it: now, throttled, for a realtime mode or a single change
  * (`hold` false); on release for the other modes while a control moves. */
 function apply(change,hold){
  if(!open||!canSend()||!joined()||flStretchSupported(state(),channel)===false)return false;
  let next,ops;const before=shown(state());
  try{next=flStretchWith(before,change);ops=flStretchOps(channel,next);}catch(error){report(error);return false;}
  if(before.known&&flStretchSame(before,next)&&!waiting)return true;
  if(next.x!==before.x||next.t!==before.t)lengthChanged=true;
  local=next;
  if(hold&&!flStretchLive(next.m)){waiting=ops;writer.begin(key);}
  else{waiting=null;writer.write(key,ops);}
  wake();paint();return true;
 }
 function end(){
  if(!open)return;
  if(waiting){const ops=waiting;waiting=null;writer.write(key,ops);}
  writer.end(key);wake();paint();
 }
 function set(change){reported=false;const done=apply(change,false);end();return done;}
 return Object.freeze({
  key,channel,model,
  get open(){return open;},
  start(){if(open)return;open=true;reported=false;wake();paint();},
  /** A control was pressed: the room's value waits until it is let go. */
  begin(){if(!open)return;reported=false;writer.begin(key);wake();},
  /** A control moved: `field` is `ps` (cents), `x` (FL's MUL integer) or `t` (1/192 beat). */
  input(field,value){if(!['ps','x','t'].includes(field)||!Number.isFinite(value))return false;return apply({[field]:value},true);},
  /** The control was let go: what waits goes out now. */
  end,
  /** One change, sent at once: `{m?, ps?, x?, t?}`. */
  set,
  /** Pitch, multiplier and time back to plain, the mode kept. Nothing is written for a channel without a key. */
  reset(){const value=shown(state());if(!value.known)return false;return set({ps:0,x:0,t:0});},
  /** The room changed (`createFlRoom` detail). */
  room(detail={}){
   if(!open)return;
   if(detail.reset)answer=null;
   else if(answer&&!detail.own&&!detail.local){
    // A desktop's answer to a length change: the channel's clip as FL made it, or the key itself as FL has it.
    const picture=state();
    for(const [changed]of detail.ops||[]){if(changed===key||(/^pl\/\d+\/[^/]+$/.test(changed)&&picture[changed]?.a===channel)){answer.answered=true;break;}}
   }
   if(pending())wake();
   paint();
  },
  /** A member's report or the roster changed. */
  notice(){if(!open)return;if(pending())wake();paint();},
  close(){
   if(!open)return;
   if(waiting){const ops=waiting;waiting=null;writer.write(key,ops);}
   writer.release();open=false;
   if(tickTimer!==null)cancel(tickTimer);tickTimer=null;
   local=null;answer=null;lengthChanged=false;
  },
 });
}

/** Draw a session into `host` (an element). Returns `{paint, destroy}`. The controls are built once and only their
 * values change afterwards, so a control under the pointer is never replaced. */
export function mountFlStretchPanel({host,session,esc=String}){
 let built=false,fitSignature=null,typing=false,el={};
 const stop=event=>event.stopPropagation();
 const setText=(element,text)=>{if(element&&element.textContent!==text)element.textContent=text;};
 function bindRange(input,field){
  input.addEventListener('pointerdown',event=>{stop(event);session.begin();});
  input.addEventListener('input',()=>session.input(field,Number(input.value)));
  for(const type of ['change','pointerup','pointercancel','lostpointercapture','blur'])input.addEventListener(type,()=>session.end());
 }
 function build(){
  built=true;
  host.innerHTML=`<div class="fl-param-head"><span class="fl-param-title"></span><button type="button" class="fl-stretch-reset" data-fl-stretch-reset title="Pitch 0, multiplier 100% and time off; the mode stays">Reset</button></div>`
   +`<p class="fl-param-status" role="status" hidden></p>`
   +`<div class="fl-param-list fl-stretch-list">`
   +`<div class="fl-param-row" data-fl-stretch-row="m"><span class="fl-param-name">Mode</span><select class="fl-param-choice" data-fl-stretch="m" aria-label="Stretch mode"><option value="" disabled hidden>Not reported</option>${FL_STRETCH_MODES.map(mode=>`<option value="${mode.code}">${esc(mode.label)}</option>`).join('')}</select><output class="fl-param-display"></output><span class="fl-param-note fl-stretch-hint"></span></div>`
   +`<div class="fl-param-row" data-fl-stretch-row="ps"><span class="fl-param-name">Pitch</span><input type="range" class="fl-param-range" data-fl-stretch="ps" min="${-FL_STRETCH_PITCH_MAX}" max="${FL_STRETCH_PITCH_MAX}" step="1" aria-label="Pitch in cents"><output class="fl-param-display"></output></div>`
   +`<div class="fl-param-row" data-fl-stretch-row="x"><span class="fl-param-name">Mul</span><input type="range" class="fl-param-range" data-fl-stretch="x" min="${-FL_STRETCH_MUL_MAX}" max="${FL_STRETCH_MUL_MAX}" step="50" aria-label="Length multiplier"><output class="fl-param-display"></output></div>`
   +`<div class="fl-param-row" data-fl-stretch-row="t"><span class="fl-param-name">Time</span><span class="fl-stretch-time"><input type="number" class="fl-stretch-beats" data-fl-stretch="t" min="0" max="${FL_STRETCH_TIME_MAX/FL_STRETCH_TIME_PER_BEAT}" step="0.25" inputmode="decimal" aria-label="Stretched length in beats"><span>beats</span><button type="button" data-fl-stretch-off title="Time off: the multiplier alone sets the length">Off</button></span><output class="fl-param-display fl-stretch-time-text"></output></div>`
   +`<div class="fl-stretch-fits" role="group" aria-label="Fit to"></div>`
   +`<span class="fl-param-note fl-stretch-note" role="status"></span>`
   +`</div><p class="fl-stretch-clips-title">Playlist clips in FL Studio</p><ul class="fl-stretch-clips"></ul>`;
  const q=selector=>host.querySelector(selector);
  el={title:q('.fl-param-title'),status:q('.fl-param-status'),reset:q('[data-fl-stretch-reset]'),mode:q('[data-fl-stretch="m"]'),pitch:q('[data-fl-stretch="ps"]'),mul:q('[data-fl-stretch="x"]'),time:q('[data-fl-stretch="t"]'),off:q('[data-fl-stretch-off]'),
   hint:q('.fl-stretch-hint'),note:q('.fl-stretch-note'),fits:q('.fl-stretch-fits'),clips:q('.fl-stretch-clips'),clipsTitle:q('.fl-stretch-clips-title'),list:q('.fl-stretch-list'),
   modeText:q('[data-fl-stretch-row="m"] .fl-param-display'),pitchText:q('[data-fl-stretch-row="ps"] .fl-param-display'),mulText:q('[data-fl-stretch-row="x"] .fl-param-display'),timeText:q('[data-fl-stretch-row="t"] .fl-param-display')};
  el.reset.onclick=event=>{stop(event);session.reset();};
  el.mode.onchange=()=>{if(el.mode.value!=='')session.set({m:Number(el.mode.value)});};
  bindRange(el.pitch,'ps');bindRange(el.mul,'x');
  for(const input of [el.pitch,el.mul])input.ondblclick=()=>session.set({[input.dataset.flStretch]:0});
  // The typed length is taken on Enter or when the field is left; until then the room does not overwrite it.
  el.time.oninput=()=>{typing=true;};
  el.time.onchange=()=>{typing=false;const beats=Number(el.time.value);if(el.time.value.trim()!==''&&Number.isFinite(beats)&&beats>=0){try{session.set({t:flStretchTimeFromBeats(beats)});}catch{}}paint();};
  el.time.addEventListener('blur',()=>{typing=false;});
  el.time.addEventListener('pointerdown',stop);
  el.off.onclick=event=>{stop(event);session.set({t:0});};
 }
 function paint(){
  if(!host.isConnected&&built)return;
  if(!built)build();
  const model=session.model();
  setText(el.title,model.title);
  el.status.hidden=!model.status;setText(el.status,model.status?.text||'');if(model.status)el.status.dataset.tone=model.status.tone;
  for(const control of [el.mode,el.pitch,el.mul,el.time,el.off])control.disabled=!model.canWrite;
  el.reset.disabled=!model.canWrite||!model.known||model.plain;
  el.off.disabled=!model.canWrite||!model.value.t;
  setText(el.modeText,model.mode?(model.live?'Realtime':'Precomputed'):'—');setText(el.hint,model.modeHint);
  setText(el.pitchText,model.pitchText);setText(el.mulText,model.mulText);setText(el.timeText,model.timeText);
  setText(el.note,model.note?.text||'');if(model.note)el.list.dataset.flNote=model.note.kind;else delete el.list.dataset.flNote;
  if(!model.held){
   {const text=model.value.m===null?'':String(model.value.m);if(el.mode.value!==text)el.mode.value=text;}
   for(const [input,value]of [[el.pitch,model.value.ps],[el.mul,model.value.x]]){const text=String(value);if(input.value!==text)input.value=text;}
  }
  if(!typing){const text=model.value.t?String(Math.round(model.timeBeats*10000)/10000):'';if(el.time.value!==text)el.time.value=text;el.time.placeholder='off';}
  const signature=JSON.stringify(model.fits.map(fit=>[fit.t,fit.label,fit.title]));
  if(signature!==fitSignature){
   fitSignature=signature;
   el.fits.innerHTML=`<span class="fl-stretch-fits-label">Fit to</span>${model.fits.map(fit=>`<button type="button" data-fl-stretch-fit="${fit.t}" title="${esc(fit.title)}">${esc(fit.label)}</button>`).join('')}`;
   for(const button of el.fits.querySelectorAll('[data-fl-stretch-fit]'))button.onclick=event=>{stop(event);session.set({t:Number(button.dataset.flStretchFit)});};
  }
  for(const button of el.fits.querySelectorAll('[data-fl-stretch-fit]')){button.disabled=!model.canWrite;button.setAttribute('aria-pressed',String(Number(button.dataset.flStretchFit)===model.value.t));}
  const lines=model.clips.map(clip=>clip.text);
  el.clipsTitle.hidden=el.clips.hidden=!lines.length;
  if(el.clips.dataset.lines!==JSON.stringify(lines)){el.clips.dataset.lines=JSON.stringify(lines);el.clips.innerHTML=lines.map(line=>`<li>${esc(line)}</li>`).join('');}
 }
 return{paint,destroy(){host.innerHTML='';built=false;fitSignature=null;el={};}};
}

/** Every open "Time stretching" panel of the page: one per channel. `open(channel, {label})` shows it (again),
 * `room(detail)` and `notice()` keep them current, `closeAll()` when the room is left. `dialog(title, html,
 * options)` is the view's modeless dialog. */
export function createFlStretchPanels({dialog,esc=String,sessionDeps=()=>({}),raise=()=>{},log=()=>{}}={}){
 const panels=new Map();
 function open(channel,{label=null}={}){
  const key=flStretchKey(channel),existing=panels.get(key);
  if(existing){try{raise(existing.element);}catch{}existing.view.paint();return existing.session;}
  if(typeof dialog!=='function')throw Object.assign(new Error('This view cannot show FL Studio’s time stretching.'),{code:'fl_stretch_panel_unavailable'});
  let view=null;
  const session=createFlStretchSession({...sessionDeps(),channel,label,log,onPaint:()=>view?.paint()});
  const element=dialog('Time stretching · FL Studio','<div class="fl-param-panel fl-stretch-panel"></div>',{modeless:true,className:'plugin-parameter-dialog fl-param-dialog fl-stretch-dialog'});
  view=mountFlStretchPanel({host:element.querySelector('.fl-stretch-panel'),session,esc});
  panels.set(key,{element,session,view});
  element.addEventListener('close',()=>{panels.delete(key);session.close();view.destroy();});
  session.start();view.paint();
  return session;
 }
 const each=fn=>{for(const panel of [...panels.values()]){try{fn(panel);}catch(error){log('fl stretch panel failed',error);}}};
 return Object.freeze({
  open,
  get size(){return panels.size;},
  room(detail){each(panel=>panel.session.room(detail));},
  notice(){each(panel=>panel.session.notice());},
  closeAll(){each(panel=>{try{panel.element.close();}catch{panel.session.close();}});},
 });
}
