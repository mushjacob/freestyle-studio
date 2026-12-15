/** Where each member of an FL Studio session points: cursor dots shared through the project's live room.
 *
 * A position is never screen pixels: it names the FL Studio window and the place in it (the desktop's `PanelCursor`),
 *
 *   {"d":"fl","w":"playlist","x":0.41,"y":0.37,"tr":3,"t":7680}             Playlist: track (one-based), tick
 *   {"d":"fl","w":"piano","x":0.5,"y":0.2,"ch":4,"p":1,"k":60,"t":96}       Piano roll: channel (zero-based), FL
 *                                                                          pattern number, MIDI pitch, tick in it
 *   {"d":"fl","w":"rack","x":0.3,"y":0.6}  /  {"d":"fl","w":"mixer",…}     Channel Rack / Mixer: the place only
 *
 * `x`, `y` are 0…1 inside the window's rectangle (title bar included), four decimals; ticks are the room's `ppq`.
 * A reader places a position by its musical fields when they are complete (they survive another scroll and zoom) and
 * by `x`, `y` otherwise.
 *
 * It travels as a room signal to every other member: `host.dawRoom.sendSignal(peer, {"cursor":{"v":1,"c":<position>|null}})`
 * (`null`: stopped pointing), at most ten a second, repeated every second while still; a position not repeated for
 * 3 s is gone. Desktop members send theirs to browser members the same way. Nothing is stored.
 *
 * Pure parts first; `installFlCursors` is the page's sender and painter.
 */
export const CURSOR_VERSION=1,CURSOR_SEND_MS=100,CURSOR_REPEAT_MS=1000,CURSOR_EXPIRE_MS=3000;
const PANELS=new Set(['playlist','piano','rack','mixer']);
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const int=value=>Number.isSafeInteger(value);
const finite=value=>typeof value==='number'&&Number.isFinite(value);
/** 0…1 with four decimals, as members write `x` and `y`. */
export const cursorFraction=value=>Math.round(Math.min(1,Math.max(0,Number(value)||0))*10000)/10000;

/** The `data` of the room signal for a position (null: stopped pointing). */
export function cursorSignal(position){return{cursor:{v:CURSOR_VERSION,c:position??null}};}
/** The position in a room signal's `data`: undefined when it is not a cursor signal this version reads, null for
 * "stopped pointing", else the position (an FL position with a known window and something a reader can place). */
export function cursorFromSignal(data){
 const cursor=record(data)?data.cursor:null;if(!record(cursor)||cursor.v!==CURSOR_VERSION||!('c' in cursor))return undefined;
 const c=cursor.c;if(c===null)return null;
 if(!record(c)||c.d!=='fl'||!PANELS.has(c.w))return undefined;
 let size=0;try{size=JSON.stringify(c).length;}catch{return undefined;}if(size>512)return undefined;
 return cursorPlace(c)?c:undefined;
}
/** How a reader places a position: `{by:'grid', ...musical fields}` when they are complete, `{by:'window', x, y}`
 * when only the place in the window is known, null when it has neither. */
export function cursorPlace(c){
 if(!record(c))return null;
 if(c.w==='playlist'&&int(c.tr)&&c.tr>=1&&finite(c.t)&&c.t>=0)return{by:'grid',w:'playlist',track:c.tr,tick:c.t};
 if(c.w==='piano'&&int(c.ch)&&c.ch>=0&&int(c.k)&&c.k>=0&&c.k<=127&&finite(c.t)&&c.t>=0)return{by:'grid',w:'piano',channel:c.ch,pattern:int(c.p)?c.p:null,pitch:c.k,tick:c.t};
 if(finite(c.x)&&finite(c.y)&&c.x>=0&&c.x<=1&&c.y>=0&&c.y<=1)return{by:'window',w:c.w,x:c.x,y:c.y};
 return null;
}
/** A member's colour: the hue the desktop gives the same peer id (FNV-1a of its UTF-8 bytes, modulo 360). */
export function cursorHue(peerId){let hash=2166136261;for(const byte of new TextEncoder().encode(String(peerId??''))){hash^=byte;hash=Math.imul(hash,16777619)>>>0;}return hash%360;}

const place=(x,y)=>finite(x)&&finite(y)?{x:cursorFraction(x),y:cursorFraction(y)}:{};
/** A Playlist position. `track` is FL's one-based track, `tick` in the room's ppq; either may be missing (then the
 * position is the place in the window only). */
export function playlistCursor({x,y,track,tick}={}){const c={d:'fl',w:'playlist',...place(x,y)};if(int(track)&&track>=1&&finite(tick)&&tick>=0){c.tr=track;c.t=Math.round(tick);}return cursorPlace(c)?c:null;}
/** A Piano roll position: FL's channel index, FL's pattern number, MIDI pitch and the tick in the pattern. */
export function pianoCursor({x,y,channel,pattern,pitch,tick}={}){
 const c={d:'fl',w:'piano',...place(x,y)};if(int(channel)&&channel>=0)c.ch=channel;if(int(pattern)&&pattern>=1)c.p=pattern;
 if(int(channel)&&channel>=0&&int(pitch)&&pitch>=0&&pitch<=127&&finite(tick)&&tick>=0){c.k=pitch;c.t=Math.round(tick);}
 return cursorPlace(c)?c:null;
}
/** A Channel Rack or Mixer position: the place in the window. */
export function panelCursor(w,{x,y}={}){if(w!=='rack'&&w!=='mixer')return null;const c={d:'fl',w,...place(x,y)};return cursorPlace(c)?c:null;}

/** When to send: a changed position at most every `CURSOR_SEND_MS`, a still one again every `CURSOR_REPEAT_MS`, and
 * "stopped pointing" once. `point(position|null)` notes where the pointer is; `due(now)` returns what to send now:
 * `{position}` or null. */
export class CursorSender{
 constructor(){this.latest=null;this.sent=undefined;this.sentAt=-Infinity;}
 point(position){this.latest=position??null;}
 due(now){
  const key=this.latest===null?null:JSON.stringify(this.latest),changed=key!==this.sent;
  if(this.sent===undefined&&key===null)return null; // never pointed: nothing to withdraw
  if(changed?now-this.sentAt<CURSOR_SEND_MS:key===null||now-this.sentAt<CURSOR_REPEAT_MS)return null;
  this.sent=key;this.sentAt=now;return{position:this.latest};
 }
 /** The next send starts over (the room or its members changed). */
 reset(){this.sent=this.latest===null?undefined:'';this.sentAt=-Infinity;}
}
/** The others' positions: `receive(peer, position|null, now)`, `list(now)` = `[{id, position, place}]` of those heard
 * within `CURSOR_EXPIRE_MS`, by id. */
export class RemoteCursors{
 constructor(){this.byPeer=new Map();}
 receive(peer,position,now){if(typeof peer!=='string'||!peer)return;if(position===null){this.byPeer.delete(peer);return;}const placed=cursorPlace(position);if(placed)this.byPeer.set(peer,{position,place:placed,at:now});}
 drop(peer){this.byPeer.delete(peer);}
 clear(){this.byPeer.clear();}
 list(now){for(const [peer,entry]of this.byPeer)if(now-entry.at>=CURSOR_EXPIRE_MS)this.byPeer.delete(peer);return[...this.byPeer].map(([id,entry])=>({id,position:entry.position,place:entry.place})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);}
 get size(){return this.byPeer.size;}
}

/** Where a pointer at (clientX, clientY) is inside `rect`: `{x, y}` 0…1, or null outside it. */
export function fractionInRect(clientX,clientY,rect){
 if(!rect||!(rect.width>0)||!(rect.height>0))return null;const x=(clientX-rect.left)/rect.width,y=(clientY-rect.top)/rect.height;
 return x>=0&&x<=1&&y>=0&&y<=1?{x,y}:null;
}

/**
 * The page's cursors. `deps`:
 *  - `getRoom()` -> `host.dawRoom` (needs `join`, `leave`, `sendSignal`, `onSignal`, `peers`; its own id comes from
 *    `selfId()` when the host has it, else from the `peerId` that `join()` answers);
 *  - `isActive()` -> an FL-shaped project is open and its live room is joined;
 *  - `getPpq()` -> the room's ticks per beat;
 *  - `panels` -> `{playlist, piano, rack, mixer}`: each `() => element|null` (the window, title bar included);
 *  - `playlist` -> `{grids: () => [.lane-grid elements with dataset.track], origin: grid => client x of beat 0,
 *                    barWidth: () => px per bar, viewport: () => scrolling element}`;
 *  - `piano` -> `{grid: () => note grid element, viewport: () => scrolling element, barWidth, rowHeight,
 *                 channel: () => FL channel index|null, pattern: () => FL pattern number|null, pitches}`.
 * Returns `{sync(), stop(), remotes}`; call `sync()` when the project or the room changes.
 */
export function installFlCursors({getRoom,isActive,getPpq=()=>96,panels={},playlist,piano,document:doc=globalThis.document,now=()=>Date.now(),setInterval:every=(fn,ms)=>globalThis.setInterval(fn,ms),clearInterval:stopEvery=id=>globalThis.clearInterval(id),log=()=>{}}={}){
 const sender=new CursorSender(),remotes=new RemoteCursors(),dots=new Map();
 let room=null,holding=false,me=null,stopSignal=null,timer=null,layer=null;
 const active=()=>{try{return !!isActive();}catch{return false;}};
 const element=get=>{try{return get?.()||null;}catch{return null;}};
 const shown=node=>!!node&&node.isConnected!==false&&!node.classList?.contains?.('hidden');
 const rectOf=node=>{try{return node?.getBoundingClientRect?.()||null;}catch{return null;}};
 const beatsPerBar=4;
 /** This page's peer id: the host's `dawRoom.selfId()`, else what `join()` answered. */
 const self=()=>{try{const id=room?.selfId?.();if(typeof id==='string'&&id)return id;}catch{}return me;};

 /** The position of a pointer event, or null when it is over none of the four windows. */
 function positionAt(event){
  const target=event?.target;if(!target?.closest)return null;
  for(const w of ['piano','playlist','rack','mixer']){
   const panel=element(panels[w]);if(!shown(panel)||!panel.contains?.(target))continue;
   const at=fractionInRect(event.clientX,event.clientY,rectOf(panel));if(!at)return null;
   if(w==='playlist'){
    const grid=target.closest('.lane-grid')||target.closest('.track-lane')?.querySelector?.('.lane-grid'),row=grid?Number(grid.dataset?.track):NaN,origin=grid?playlist?.origin?.(grid):null,bar=Number(playlist?.barWidth?.());
    const tick=Number.isInteger(row)&&finite(origin)&&bar>0&&event.clientX>=origin?(event.clientX-origin)/bar*beatsPerBar*getPpq():NaN;
    return playlistCursor({...at,track:Number.isInteger(row)?row+1:undefined,tick});
   }
   if(w==='piano'){
    const grid=element(piano?.grid),rect=grid&&grid.contains?.(target)?rectOf(grid):null,bar=Number(piano?.barWidth?.()),rowHeight=Number(piano?.rowHeight?.()),pitches=piano?.pitches??128;
    const inside=rect&&bar>0&&rowHeight>0&&event.clientX>=rect.left&&event.clientY>=rect.top;
    return pianoCursor({...at,channel:piano?.channel?.()??undefined,pattern:piano?.pattern?.()??undefined,pitch:inside?pitches-1-Math.floor((event.clientY-rect.top)/rowHeight):undefined,tick:inside?(event.clientX-rect.left)/bar*beatsPerBar*getPpq():undefined});
   }
   return panelCursor(w,at);
  }
  return null;
 }
 /** Client point of a remote position in this page, or null when it is not on screen here. */
 function pointOf(placed){
  const within=(x,y,rect)=>rect&&x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom?{x,y}:null;
  const panel=element(panels[placed.w]);if(!shown(panel))return null;
  if(placed.by==='window'){const rect=rectOf(panel);return rect?{x:rect.left+placed.x*rect.width,y:rect.top+placed.y*rect.height}:null;}
  if(placed.w==='playlist'){
   const grid=(element(playlist?.grids)||[]).find?.(node=>Number(node.dataset?.track)===placed.track-1),rect=rectOf(grid),origin=grid?playlist?.origin?.(grid):null,bar=Number(playlist?.barWidth?.());if(!rect||!finite(origin)||!(bar>0))return null;
   return within(origin+placed.tick/getPpq()/beatsPerBar*bar,rect.top+rect.height/2,rectOf(element(playlist?.viewport))||rectOf(panel));
  }
  // The piano roll shows one channel of one pattern: another one's position is not here.
  const channel=piano?.channel?.(),pattern=piano?.pattern?.();if(channel!==placed.channel||placed.pattern!==null&&pattern!=null&&pattern!==placed.pattern)return null;
  const rect=rectOf(element(piano?.grid)),bar=Number(piano?.barWidth?.()),rowHeight=Number(piano?.rowHeight?.()),pitches=piano?.pitches??128;if(!rect||!(bar>0)||!(rowHeight>0))return null;
  return within(rect.left+placed.tick/getPpq()/beatsPerBar*bar,rect.top+(pitches-1-placed.pitch+.5)*rowHeight,rectOf(element(piano?.viewport))||rectOf(panel));
 }
 function paint(){
  const list=active()?remotes.list(now()):[],seen=new Set(),names=new Map();
  try{for(const peer of room?.peers?.()||[])if(peer?.id)names.set(peer.id,peer.name);}catch{}
  for(const {id,place:placed}of list){
   const point=pointOf(placed);if(!point)continue;seen.add(id);
   let dot=dots.get(id);
   if(!dot){
    if(!layer){layer=doc.createElement('div');layer.className='fl-cursors';layer.setAttribute('aria-hidden','true');layer.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147482000;overflow:hidden';doc.body.append(layer);}
    const hue=cursorHue(id);dot=doc.createElement('div');dot.className='fl-cursor';dot.dataset.peer=id;
    dot.style.cssText=`position:absolute;left:0;top:0;will-change:transform;transition:transform .1s linear;font:11px/1.2 Arial,Helvetica,sans-serif;color:#10171b;white-space:nowrap`;
    const mark=doc.createElement('span');mark.style.cssText=`position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;background:hsl(${hue} 72% 60%);box-shadow:0 0 0 1.5px #fff,0 1px 4px #0008`;
    const label=doc.createElement('span');label.className='fl-cursor-name';label.style.cssText=`position:absolute;left:8px;top:6px;padding:1px 5px;border-radius:3px;background:hsl(${hue} 72% 70%)`;
    dot.append(mark,label);layer.append(dot);dots.set(id,dot);
   }
   const name=String(names.get(id)||'Someone').slice(0,40),label=dot.lastChild;if(label.textContent!==name)label.textContent=name;
   dot.style.transform=`translate(${Math.round(point.x)}px,${Math.round(point.y)}px)`;
  }
  for(const [id,dot]of dots)if(!seen.has(id)){dot.remove();dots.delete(id);}
 }
 function tick(){
  if(!active()||!room){paint();return;}
  const due=sender.due(now());
  if(due){let peers=[];try{peers=room.peers?.()||[];}catch{}for(const peer of peers)if(peer?.id&&peer.id!==self())try{room.sendSignal(peer.id,cursorSignal(due.position));}catch(error){log('fl cursor send failed',error);}}
  paint();
 }
 const onMove=event=>{if(holding)sender.point(positionAt(event));};
 // The pointer left the page (no element it went to) or the window lost focus: stopped pointing.
 const onLeave=event=>{if(event?.type!=='pointerout'||event.relatedTarget==null)sender.point(null);};
 function sync(){
  const want=active(),target=want?element(getRoom):null,capable=!!target&&typeof target.sendSignal==='function'&&typeof target.onSignal==='function'&&typeof target.join==='function';
  if(want&&capable&&!holding){
   room=target;holding=true;sender.reset();
   stopSignal=room.onSignal((from,data)=>{const position=cursorFromSignal(data);if(position===undefined||from===self())return;remotes.receive(from,position,now());});
   Promise.resolve().then(()=>room.join()).then(welcome=>{me=welcome?.peerId??me;},error=>{log('fl cursor join failed',error?.code||error);});
   doc.addEventListener('pointermove',onMove,{capture:true,passive:true});doc.addEventListener('pointerout',onLeave,true);doc.defaultView?.addEventListener?.('blur',onLeave);
   timer=every(tick,CURSOR_SEND_MS);
  }else if((!want||!capable)&&holding)stop();
 }
 function stop(){
  if(!holding)return;holding=false;
  // Tell the others the pointer is gone before leaving.
  try{const own=self();for(const peer of room?.peers?.()||[])if(peer?.id&&peer.id!==own)room.sendSignal(peer.id,cursorSignal(null));}catch{}
  try{stopSignal?.();}catch{}stopSignal=null;try{room?.leave?.();}catch{}room=null;me=null;
  doc.removeEventListener('pointermove',onMove,{capture:true});doc.removeEventListener('pointerout',onLeave,true);doc.defaultView?.removeEventListener?.('blur',onLeave);
  if(timer!=null)stopEvery(timer);timer=null;remotes.clear();sender.point(null);paint();layer?.remove();layer=null;
 }
 return Object.freeze({sync,stop,remotes,positionAt,pointOf,tick});
}
