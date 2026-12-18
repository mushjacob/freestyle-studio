// PanelCursor v1. Positions are relative to the DAW window, never the desktop.
// MirrorController owns room membership. Cursor presence must not join or
// leave separately, take an audio lease, or modify the project's state.
export function installDawCursors({doc,room,roomDaw,active}){
 const win=doc?.defaultView;
 if(!win||!room?.onSignal||!room.sendSignal)return;
 const remotes=new Map(),off=[];
 let current=null,last=null,sentAt=0,timer=null;
 function listen(target,event,handler){
  target.addEventListener(event,handler,true);
  off.push(()=>target.removeEventListener(event,handler,true));
 }
 function remove(id){
  remotes.get(id)?.dot.remove();remotes.delete(id);
 }
 const peers=()=>room.peers?.()||[];
 function ready(){return !doc.hidden&&active();}
 function send(position){
  const self=room.selfId?.();
  for(const peer of peers()){
   if(!peer?.id||peer.id===self||peer.unsynced)continue;
   try{room.sendSignal(peer.id,{cursor:{v:1,c:position}})?.catch?.(()=>{});}catch{}
  }
  last=position;sentAt=Date.now();
 }
 function leave(){
  current=null;if(last)send(null);
 }
 function clear(){
  leave();for(const id of remotes.keys())remove(id);
  if(timer!==null)win.clearInterval(timer);timer=null;
 }
 function tick(){
  if(!ready()){clear();return;}
  const now=Date.now();
  if(current&&(current!==last||now-sentAt>=1000))send(current);
  for(const [id,{at}] of remotes)if(now-at>=3000)remove(id);
  if(!current&&!remotes.size){win.clearInterval(timer);timer=null;}
 }
 function wake(){
  if(timer===null)timer=win.setInterval(tick,50);
 }
 function move({clientX:x,clientY:y}){
  if(!ready())return;
  const {innerWidth:w,innerHeight:h}=win;
  if(!(w>0&&h>0&&x>=0&&y>=0&&x<=w&&y<=h)){leave();return;}
  current={d:roomDaw,w:'window',x:Math.round(x/w*10000)/10000,y:Math.round(y/h*10000)/10000};
  wake();if(!last)send(current);
 }
 function receive(id,data){
  const packet=data?.cursor;
  if(!ready()||packet?.v!==1||!id||id===room.selfId?.())return;
  const c=packet.c;
  if(c===null){remove(id);return;}
  if(c?.d!==roomDaw||c.w!=='window'||![c.x,c.y].every(v=>Number.isFinite(v)&&v>=0&&v<=1))return;
  const peer=peers().find(p=>p.id===id);
  if(!peer||peer.unsynced||!doc.body)return;
  let dot=remotes.get(id)?.dot;
  if(!dot){
   let hash=2166136261;
   for(const byte of new TextEncoder().encode(id))hash=Math.imul(hash^byte,16777619)>>>0;
   dot=doc.createElement('div');dot.className='daw-cursor';
   dot.setAttribute('aria-hidden','true');
   dot.style.cssText='position:fixed;z-index:2147483646;pointer-events:none;width:10px;height:10px;border-radius:50%;border:2px solid white;box-shadow:0 1px 4px #0008;transform:translate(-50%,-50%);background:hsl('+(hash%360)+' 86% 55%)';
   const label=doc.createElement('span');
   label.style.cssText='position:absolute;top:10px;left:9px;white-space:nowrap;max-width:135px;text-overflow:ellipsis;overflow:hidden;background:#16161be6;border-radius:10px;padding:2px 6px;font:bold 11px system-ui;color:white;pointer-events:none';
   label.textContent=peer.name||'Collaborator';dot.append(label);doc.body.append(dot);
  }
  dot.style.left=c.x*100+'%';dot.style.top=c.y*100+'%';
  dot.firstChild.style.transform='translate('+(c.x>.85?'-120%':'0')+','+(c.y>.92?'-190%':'0')+')';
  remotes.set(id,{dot,at:Date.now()});wake();
 }
 off.push(room.onSignal(receive));
 listen(doc,'pointermove',move);
 listen(doc,'pointerout',event=>{if(!event.relatedTarget)leave();});
 listen(doc,'pointercancel',leave);listen(win,'blur',leave);
 listen(doc,'visibilitychange',()=>{if(doc.hidden)clear();});
 return {clear,dispose(){clear();for(const fn of off)fn?.();}};
}
