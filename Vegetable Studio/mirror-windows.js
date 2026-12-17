/** DAW mirror plug-in windows (PROTOCOL_DAW_MIRROR.md section 6, `windows` / `input` / `open` / `close`).
 *  Each streamed FL plug-in window is a WebRTC video track (matched by transceiver mid) shown in Vegetable's plug-in
 *  window chrome; pointer, wheel and key input go back in the video's intrinsic pixels. */

/** Client point -> window pixels of a video drawn with `object-fit: contain` in `rect`. Null outside the picture. */
export function videoPoint({clientX,clientY},rect,videoWidth,videoHeight,clamp=false){
 if(!rect||!(rect.width>0)||!(rect.height>0)||!(videoWidth>0)||!(videoHeight>0))return null;
 const scale=Math.min(rect.width/videoWidth,rect.height/videoHeight),w=videoWidth*scale,h=videoHeight*scale;
 const left=rect.left+(rect.width-w)/2,top=rect.top+(rect.height-h)/2,x=(clientX-left)/scale,y=(clientY-top)/scale;
 if(!Number.isFinite(x)||!Number.isFinite(y))return null;
 if(!clamp&&!(x>=0&&y>=0&&x<videoWidth&&y<videoHeight))return null;
 return {x:Math.min(videoWidth-1,Math.max(0,Math.round(x))),y:Math.min(videoHeight-1,Math.max(0,Math.round(y)))};
}
export const mods=event=>({shift:!!event.shiftKey,ctrl:!!event.ctrlKey,alt:!!event.altKey,meta:!!event.metaKey});
/** The `input` message for a DOM event (null when it should not be sent). */
export function inputMessage(windowId,event,point){
 const base={window:windowId,mods:mods(event)};
 switch(event.type){
  case 'pointerdown':return point&&{...base,kind:'down',x:point.x,y:point.y,button:event.button|0};
  case 'pointerup':return point&&{...base,kind:'up',x:point.x,y:point.y,button:event.button|0};
  case 'pointermove':return point&&{...base,kind:'move',x:point.x,y:point.y,button:event.buttons&1?0:event.buttons&2?2:event.buttons&4?1:-1};
  case 'wheel':return point&&{...base,kind:'wheel',x:point.x,y:point.y,dx:Number(event.deltaX)||0,dy:Number(event.deltaY)||0};
  case 'keydown':return {...base,kind:'key',key:String(event.key||''),code:String(event.code||'')};
  default:return null;
 }
}

/** What the browser says in place of a plug-in window it must not show. */
export const WINDOW_UNAVAILABLE="This plug-in's window isn't available in the browser";
/** Whether a `windows` entry is the plug-in's own picture: `scope: "window"` (its own detached window) or
 *  `scope: "crop"` (cut out of FL's window). An entry without `scope` comes from a desktop that streams FL's whole
 *  window, so its video is never shown. */
export const ownPicture=info=>info?.scope==='window'||info?.scope==='crop';

/** Keeps streamed windows in step with `windows` lists and video tracks.
 *  Only an entry that is the plug-in's own picture (`ownPicture`) gets a video; any other gets a window that says
 *  it isn't available in the browser and sends no input.
 *  `openWindow({id, title, w, h, track, interactive, onInput, onClose})` builds a window and returns
 *  `{setTrack(track), setTitle(title), close()}`; `send(message)` sends JSON on `mirror`. */
export class MirrorWindows{
 constructor({openWindow,send,isViewer=()=>false}={}){
  if(typeof openWindow!=='function'||typeof send!=='function')throw new TypeError('Mirror windows need openWindow and send.');
  Object.assign(this,{openWindow,send,isViewer});this.tracks=new Map();this.windows=new Map();this.list=[];this.fronted=null;this.raising=null;
 }
 track({mid,track}){
  if(mid==null||!track||track.readyState==='ended')return;
  const key=String(mid);
  this.tracks.set(key,track);
  const display=next=>{
   for(const entry of this.windows.values())if(entry.own&&String(entry.info.mid)===key)entry.view.setTrack?.(next);
  };
  display(track);
  track.addEventListener?.('ended',()=>{
   if(this.tracks.get(key)!==track)return;
   this.tracks.delete(key);display(null);
  },{once:true});
 }
 update(list){
  this.list=Array.isArray(list)?list.filter(w=>w&&w.id!=null):[];
  const seen=new Set();
  for(const info of this.list){
   const id=String(info.id);seen.add(id);const existing=this.windows.get(id),track=this.tracks.get(String(info.mid))||null;
   const own=ownPicture(info);
   // The same window changing between its own picture and not: build it again, never reuse the video.
   if(existing&&existing.own!==own){this.windows.delete(id);existing.replaced=true;try{existing.view.close?.();}catch{}}
   else if(existing){existing.info=info;existing.view.setTitle?.(info.title||'Plug-in');if(own)existing.view.setTrack?.(track);continue;}
   if(!own){const entry={info,own:false,view:null};entry.view=this.openWindow({id,title:info.title||'Plug-in',w:info.w,h:info.h,track:null,interactive:false,unavailable:WINDOW_UNAVAILABLE,onInput:()=>{},onClose:()=>{if(!entry.replaced&&this.windows.get(id)===entry)this.windows.delete(id);}});if(entry.view)this.windows.set(id,entry);continue;}
   const view=this.openWindow({id,title:info.title||'Plug-in',w:info.w,h:info.h,track,interactive:!this.isViewer(),
    onInput:message=>this.input(id,message),
    onClose:()=>{if(this.windows.get(id)?.view!==view)return;this.windows.delete(id);if(!this.isViewer())this.send({t:'close',window:info.id});}});
   if(view)this.windows.set(id,{info,view,own:true});
  }
  for(const [id,entry] of [...this.windows])if(!seen.has(id)){this.windows.delete(id);try{entry.view.close?.();}catch{}}
  if(this.fronted!=null&&!this.windows.get(this.fronted)?.own){this.fronted=null;this.raising=null;}
 }
 /** Input from a streamed window. FL shows its plug-ins inside one window, where another FL window can cover the
  *  plug-in: a press there would land on whatever is in front. So the first press on a window that is not the one
  *  last brought forward only asks FL to bring it forward (`open` on its target); that press and its release are
  *  not passed on. Everything after goes through. */
 input(id,message){
  const entry=this.windows.get(id);if(this.isViewer()||!entry?.own)return false;
  const target=entry.info.target&&typeof entry.info.target==='object'?entry.info.target:null;
  if(target&&this.fronted!==id){if(message.kind!=='down')return false;this.fronted=id;this.raising=id;return this.send({t:'open',target});}
  if(this.raising===id){if(message.kind==='up')this.raising=null;if(message.kind!=='key')return false;}
  return this.send({t:'input',...message,window:entry.info.id});
 }
 /** Ask FL to open a plug-in window: a channel's (`open(3)` or `{channel}`) or a mixer effect's (`{mixer_track, slot}`). */
 open(target){
  if(this.isViewer())return false;
  const whole=value=>Number.isSafeInteger(value)&&value>=0;
  if(whole(target))return this.send({t:'open',target:{channel:target}});
  if(target&&typeof target==='object'){
   if(whole(target.mixer_track)&&whole(target.slot))return this.send({t:'open',target:{mixer_track:target.mixer_track,slot:target.slot}});
   if(whole(target.channel))return this.send({t:'open',target:{channel:target.channel}});
  }
  return false;
 }
 clear(){for(const entry of this.windows.values())try{entry.view.close?.();}catch{}this.windows.clear();this.tracks.clear();this.list=[];this.fronted=null;this.raising=null;}
}

/** The highest a plug-in window's top may be: the bottom of the page's toolbar (6 px on a page without one). */
export function windowMinTop(doc=globalThis.document){let bottom=NaN;try{bottom=doc?.querySelector?.('.toolbar')?.getBoundingClientRect?.().bottom;}catch{}return Number.isFinite(bottom)&&bottom>0?Math.ceil(bottom):6;}
/** Builds one streamed plug-in window as a modeless dialog with Vegetable's FL wrapper chrome. */
export function createVideoWindow({id,title,w,h,track,interactive,unavailable=null,onInput,onClose},{dialog,decorate,document:doc=globalThis.document,requestAnimationFrame:raf=fn=>globalThis.requestAnimationFrame(fn)}){
 if(unavailable){
  // No video element at all: nothing of FL's window can end up on screen.
  const d=dialog(title,'<p class="mirror-plugin-unavailable"></p>',{modeless:true,className:'mirror-plugin-window'});
  d.dataset.mirrorWindow=String(id);d.dataset.mirrorUnavailable='1';{const note=d.querySelector('.mirror-plugin-unavailable');note.textContent=`${unavailable}.`;note.style.cssText='margin:0;padding:18px 16px;max-width:340px';}
  try{decorate?.(d,{name:title});}catch{}
  let closed=false;d.addEventListener('close',()=>{if(!closed){closed=true;onClose?.();}d.remove();});
  if(!d.open)try{d.show();}catch{}
  return {element:d,video:null,setTrack(){},setTitle(){},close:()=>{if(closed)return;closed=true;try{d.close();}catch{}d.remove();}};
 }
 const d=dialog(title,'<div class="mirror-plugin-video"><video autoplay playsinline muted></video><p class="mirror-plugin-wait">Waiting for the window picture…</p></div>',{modeless:true,className:'mirror-plugin-window'});
 d.dataset.mirrorWindow=String(id);
 try{decorate?.(d,{name:title});}catch{}
 const video=d.querySelector('video'),wait=d.querySelector('.mirror-plugin-wait');
 if(w>0&&h>0){
  // `w`/`h` are the video's pixels (twice FL's points on a Retina host): the window never outgrows the page.
  // The window stays below the page's toolbar (which is drawn over a window): a tall plug-in is made narrower rather
  // than moved up under it, where its title bar could not be reached to drag it.
  const pageW=globalThis.innerWidth||1280,pageH=globalThis.innerHeight||800,minTop=windowMinTop(doc),width=Math.max(360,Math.min(w+34,pageW-24,Math.round((pageH-minTop-110)*w/h)+34));
  d.style.width=`${width}px`;video.style.aspectRatio=`${w} / ${h}`;
  const left=parseFloat(d.style.left),top=parseFloat(d.style.top);if(Number.isFinite(left)&&left+width>pageW-6)d.style.left=`${Math.max(6,pageW-width-6)}px`;if(Number.isFinite(top)&&top+Math.round((width-34)*h/w)+110>pageH)d.style.top=`${Math.max(minTop,pageH-Math.round((width-34)*h/w)-110)}px`;
 }
 video.style.width='100%';video.style.display='block';video.style.objectFit='contain';video.tabIndex=0;
 let current=null,moveQueued=null,drag=null,closed=false;
 const setTrack=next=>{
  // Layout messages repeat while the host moves a window. Replacing srcObject restarts the decoder.
  if(closed||current===next)return;
  if(!next){current=null;video.srcObject=null;wait.hidden=false;return;}
  const MS=globalThis.MediaStream;if(!MS)return;
  video.srcObject=new MS([next]);current=next;video.play?.().catch(()=>{});wait.hidden=true;
 };
 setTrack(track);
 const point=(event,clamp=false)=>videoPoint(event,video.getBoundingClientRect(),video.videoWidth||w,video.videoHeight||h,clamp);
 const send=event=>{const message=inputMessage(id,event,event.type==='keydown'?null:point(event));if(message)onInput(message);};
 const flushMove=()=>{
  const last=moveQueued;moveQueued=null;
  if(!last||closed)return;
  const position=point(last,!!drag);if(!position)return;
  if(drag)drag.position=position;
  onInput(inputMessage(id,last,position));
 };
 const release=event=>{
  if(!drag||event.pointerId!==drag.pointerId)return;
  // A quick gesture can end before the next animation frame. Send its last move before releasing.
  flushMove();
  const {button,position}=drag;drag=null;
  const end=event.type==='pointerup'?point(event,true):null;
  onInput({window:id,kind:'up',button,mods:mods(event),...(end||position)});
 };
 if(interactive){
  video.addEventListener('pointerdown',event=>{
   const position=point(event);if(!position||drag||closed)return;
   moveQueued=null;
   drag={position,pointerId:event.pointerId,button:event.button|0};
   video.focus({preventScroll:true});try{video.setPointerCapture(event.pointerId);}catch{}
   event.preventDefault();onInput(inputMessage(id,event,position));
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])video.addEventListener(type,release);
  video.addEventListener('pointermove',event=>{
   if(closed||(drag&&event.pointerId!==drag.pointerId))return;
   if(!moveQueued)raf(flushMove);
   moveQueued=event;
  });
  video.addEventListener('wheel',event=>{event.preventDefault();send(event);},{passive:false});
  video.addEventListener('keydown',event=>{event.preventDefault();event.stopPropagation();send(event);});
  video.addEventListener('contextmenu',event=>event.preventDefault());
 }
 const finish=()=>{if(closed)return;if(drag)release(drag);closed=true;current=null;try{video.srcObject=null;}catch{}};
 d.addEventListener('close',()=>{if(!closed){finish();onClose();}d.remove();});
 if(!d.open)try{d.show();}catch{}
 return {
  element:d,video,
  setTrack,
  setTitle:text=>{const node=d.querySelector('.plugin-wrapper-title')||d.querySelector('header');if(node&&node.firstChild?.nodeType===3)node.firstChild.textContent=text;},
  close:()=>{if(closed)return;finish();try{d.close();}catch{}d.remove();},
 };
}
