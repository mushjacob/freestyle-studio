/** DAW mirror plug-in windows (PROTOCOL_DAW_MIRROR.md section 6, `windows` / `input` / `open` / `close`).
 *  Each streamed FL plug-in window is a WebRTC video track (matched by transceiver mid) shown in Vegetable's plug-in
 *  window chrome; pointer, wheel and key input go back in the video's intrinsic pixels. */

/** Client point -> window pixels of a video drawn with `object-fit: contain` in `rect`. Null outside the picture. */
export function videoPoint({clientX,clientY},rect,videoWidth,videoHeight){
 if(!rect||!(rect.width>0)||!(rect.height>0)||!(videoWidth>0)||!(videoHeight>0))return null;
 const scale=Math.min(rect.width/videoWidth,rect.height/videoHeight),w=videoWidth*scale,h=videoHeight*scale;
 const left=rect.left+(rect.width-w)/2,top=rect.top+(rect.height-h)/2,x=(clientX-left)/scale,y=(clientY-top)/scale;
 if(!(x>=0&&y>=0&&x<videoWidth&&y<videoHeight))return null;
 return {x:Math.round(x),y:Math.round(y)};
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

/** Keeps streamed windows in step with `windows` lists and video tracks.
 *  `openWindow({id, title, w, h, track, interactive, onInput, onClose})` builds a window and returns
 *  `{setTrack(track), setTitle(title), close()}`; `send(message)` sends JSON on `mirror`. */
export class MirrorWindows{
 constructor({openWindow,send,isViewer=()=>false}={}){
  if(typeof openWindow!=='function'||typeof send!=='function')throw new TypeError('Mirror windows need openWindow and send.');
  Object.assign(this,{openWindow,send,isViewer});this.tracks=new Map();this.windows=new Map();this.list=[];
 }
 track({mid,track}){if(mid==null||!track)return;this.tracks.set(String(mid),track);for(const [id,entry] of this.windows)if(String(entry.info.mid)===String(mid))entry.view.setTrack?.(track);track.addEventListener?.('ended',()=>{if(this.tracks.get(String(mid))===track)this.tracks.delete(String(mid));});}
 update(list){
  this.list=Array.isArray(list)?list.filter(w=>w&&w.id!=null):[];
  const seen=new Set();
  for(const info of this.list){
   const id=String(info.id);seen.add(id);const existing=this.windows.get(id),track=this.tracks.get(String(info.mid))||null;
   if(existing){existing.info=info;existing.view.setTitle?.(info.title||'Plug-in');if(track)existing.view.setTrack?.(track);continue;}
   const view=this.openWindow({id,title:info.title||'Plug-in',w:info.w,h:info.h,track,interactive:!this.isViewer(),
    onInput:message=>{if(!this.isViewer())this.send({t:'input',...message,window:info.id});},
    onClose:()=>{this.windows.delete(id);if(!this.isViewer())this.send({t:'close',window:info.id});}});
   if(view)this.windows.set(id,{info,view});
  }
  for(const [id,entry] of [...this.windows])if(!seen.has(id)){this.windows.delete(id);try{entry.view.close?.();}catch{}}
 }
 /** Ask FL to open a channel's plug-in window. */
 open(channel){if(this.isViewer()||!Number.isSafeInteger(channel))return false;return this.send({t:'open',target:{channel}});}
 clear(){for(const entry of this.windows.values())try{entry.view.close?.();}catch{}this.windows.clear();this.tracks.clear();this.list=[];}
}

/** Builds one streamed plug-in window as a modeless dialog with Vegetable's FL wrapper chrome. */
export function createVideoWindow({id,title,w,h,track,interactive,onInput,onClose},{dialog,decorate,document:doc=globalThis.document,requestAnimationFrame:raf=fn=>globalThis.requestAnimationFrame(fn)}){
 const d=dialog(title,'<div class="mirror-plugin-video"><video autoplay playsinline muted></video><p class="mirror-plugin-wait">Waiting for the window picture…</p></div>',{modeless:true,className:'mirror-plugin-window'});
 d.dataset.mirrorWindow=String(id);
 try{decorate?.(d,{name:title});}catch{}
 const video=d.querySelector('video'),wait=d.querySelector('.mirror-plugin-wait');
 if(w>0&&h>0){d.style.width=`${Math.min((globalThis.innerWidth||1280)-24,Math.max(360,w+34))}px`;video.style.aspectRatio=`${w} / ${h}`;}
 video.style.width='100%';video.style.display='block';video.style.objectFit='contain';video.tabIndex=0;
 const setTrack=next=>{if(!next)return;const MS=globalThis.MediaStream;if(!MS)return;video.srcObject=new MS([next]);video.play?.().catch(()=>{});wait.hidden=true;};
 setTrack(track);
 let moveQueued=null,closed=false;
 const point=event=>videoPoint(event,video.getBoundingClientRect(),video.videoWidth||w,video.videoHeight||h);
 const send=event=>{const message=inputMessage(id,event,event.type==='keydown'?null:point(event));if(message)onInput(message);};
 if(interactive){
  video.addEventListener('pointerdown',event=>{video.focus({preventScroll:true});try{video.setPointerCapture(event.pointerId);}catch{}event.preventDefault();send(event);});
  video.addEventListener('pointerup',event=>{try{video.releasePointerCapture(event.pointerId);}catch{}send(event);});
  video.addEventListener('pointermove',event=>{if(moveQueued){moveQueued=event;return;}moveQueued=event;raf(()=>{const last=moveQueued;moveQueued=null;if(last)send(last);});});
  video.addEventListener('wheel',event=>{event.preventDefault();send(event);},{passive:false});
  video.addEventListener('keydown',event=>{event.preventDefault();event.stopPropagation();send(event);});
  video.addEventListener('contextmenu',event=>event.preventDefault());
 }
 const finish=()=>{if(closed)return;closed=true;try{video.srcObject=null;}catch{}};
 d.addEventListener('close',()=>{if(!closed){finish();onClose();}d.remove();});
 if(!d.open)try{d.show();}catch{}
 return {
  element:d,video,
  setTrack,
  setTitle:text=>{const node=d.querySelector('.plugin-wrapper-title')||d.querySelector('header');if(node&&node.firstChild?.nodeType===3)node.firstChild.textContent=text;},
  close:()=>{if(closed)return;finish();try{d.close();}catch{}d.remove();},
 };
}
