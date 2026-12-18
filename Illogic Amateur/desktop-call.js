/** Media-only counterpart of FreestyleCall's CallEnvelope. The mirror owns the
 * room membership. A call never claims it or enables capture on its own. */
export function desktopCall({room,eligible,display,remove,notify,createPeer=options=>new RTCPeerConnection(options),
 sessionId=()=>crypto.randomUUID(),stream=()=>new MediaStream(),capture=o=>navigator.mediaDevices.getUserMedia(o)}){
 const peers=new Map(),tracks=new Map(),requests=new Map();
 let session=null;
 function send(p,t,data={}){
  if(peers.get(p.id)!==p||!session)return;
  try{room.sendSignal(p.id,{call:{v:1,s:session,...(p.remote?{r:p.remote}:{}),t,...data}});}catch{ /* room closed during teardown */ }
 }
 function media(p){send(p,'media',{mic:tracks.has('audio'),camera:tracks.has('video')});}
 function drop(p){
  peers.delete(p.id);p.pc?.close();remove(p.id);
 }
 function enqueue(p,op){
  p.queue=p.queue.then(async()=>{if(peers.get(p.id)===p)await op();}).catch(()=>{
   if(peers.get(p.id)===p)notify('Call connection failed. Leave the call and rejoin.');
  });
 }
 function connect(p){
  const pc=p.pc=createPeer({iceServers:room.iceServers?.()||[]});
  const incoming=stream();
  pc.ontrack=({track})=>{
   if(peers.get(p.id)!==p)return;
   for(const old of incoming.getTracks())if(old.kind===track.kind)incoming.removeTrack(old);
   incoming.addTrack(track);display(p.id,p.name,incoming);
  };
  pc.onicecandidate=({candidate:c})=>{
   if(c)send(p,'ice',{candidate:c.candidate,mid:c.sdpMid,index:c.sdpMLineIndex});
  };
  pc.onconnectionstatechange=()=>{
   if(pc.connectionState==='failed'&&peers.get(p.id)===p)pc.restartIce();
  };
  pc.onnegotiationneeded=()=>enqueue(p,async()=>{
   if(pc.signalingState!=='stable')return;
   await pc.setLocalDescription();
   send(p,'sdp',{kind:pc.localDescription.type,sdp:pc.localDescription.sdp});
  });
  for(const track of tracks.values())pc.addTrack(track);
  media(p);
 }
 function add(peer){
  const p={id:peer.id,name:peer.name,queue:Promise.resolve(),ice:[],retired:new Set()};
  peers.set(p.id,p);return p;
 }
 function sync(){
  if(!session)return;
  const list=eligible();
  for(const p of peers.values())if(!list.some(q=>q.id===p.id))drop(p);
  for(const peer of list){
   const p=peers.get(peer.id)||add(peer);
   if(!p.remote)send(p,'hello');
  }
 }
 function receive(id,data){
  const m=data?.call;let p=peers.get(id);
  if(!session||!p||m?.v!==1||typeof m.s!=='string'||!m.s)return;
  if(m.t==='hello'){
   if(m.r&&m.r!==session){send(p,'hello');return;}
   if(p.retired.has(m.s))return;
   if(p.remote&&m.s!==p.remote){
    const old=p;drop(old);p=add(old);p.retired=old.retired;p.retired.add(old.remote);
   }
   p.remote=m.s;
   if(m.r!==session)send(p,'hello');
   if(!p.pc)connect(p);
   return;
  }
  if(!p.pc||m.r!==session||m.s!==p.remote)return;
  if(m.t==='bye'){drop(p);if(!peers.size)leave();return;}
  if(m.t==='media'){display(id,p.name,null,m);return;}
  const pc=p.pc;
  if(m.t==='ice'&&typeof m.candidate==='string')enqueue(p,async()=>{
   if(p.ignore)return;
   const ice={candidate:m.candidate,sdpMid:m.mid,sdpMLineIndex:m.index};
   if(pc.remoteDescription)await pc.addIceCandidate(ice);
   else if(p.ice.length<128)p.ice.push(ice);
  });
  if(m.t==='sdp'&&['offer','answer'].includes(m.kind)&&typeof m.sdp==='string')enqueue(p,async()=>{
   if(m.kind==='answer'&&pc.signalingState!=='have-local-offer')return;
   p.ignore=m.kind==='offer'&&pc.signalingState!=='stable'&&room.selfId()<id;
   if(p.ignore)return;
   await pc.setRemoteDescription({type:m.kind,sdp:m.sdp});
   if(m.kind==='offer'){
    await pc.setLocalDescription();
    send(p,'sdp',{kind:'answer',sdp:pc.localDescription.sdp});
   }
   for(const c of p.ice.splice(0))await pc.addIceCandidate(c);
  });
 }
 function disable(kind){
  const track=tracks.get(kind);requests.delete(kind);
  if(!track)return;
  tracks.delete(kind);track.stop();
  for(const p of peers.values())if(p.pc){
   const sender=p.pc.getSenders().find(s=>s.track===track);
   if(sender)p.pc.removeTrack(sender);
   media(p);
  }
  notify();
 }
 async function toggle(kind){
  if(!session||!['audio','video'].includes(kind))return;
  if(requests.has(kind)||tracks.has(kind)){disable(kind);notify();return;}
  const token={};requests.set(kind,token);notify();
  try{
   const result=await capture({[kind]:true});
   if(requests.get(kind)!==token){result.getTracks().forEach(t=>t.stop());return;}
   const [track]=result.getTracks();
   if(!track)throw Error('No track');
   tracks.set(kind,track);
   track.onended=()=>{if(tracks.get(kind)===track)disable(kind);};
   for(const p of peers.values())if(p.pc){p.pc.addTrack(track);media(p);}
  }catch{
   if(requests.get(kind)===token)notify(kind==='audio'?'Microphone unavailable. Check browser permissions.':'Camera unavailable. Check browser permissions.');
  }finally{if(requests.get(kind)===token)requests.delete(kind);notify();}
 }
 function leave(){
  for(const p of peers.values()){send(p,'bye');drop(p);}
  session=null;requests.clear();for(const kind of tracks.keys())disable(kind);notify();
 }
 return {join(){if(!session){session=sessionId();sync();notify();}},leave,sync,receive,toggle,
  get active(){return !!session;},enabled:k=>tracks.has(k),pending:k=>requests.has(k)};
}

export function installDesktopCall({room,anchor,doc,desktop,toast}){
 if(!anchor?.parentNode||!room.onSignal||!room.onPresence||!doc?.body)return null;
 const eligible=()=>(room.peers?.()||[]).filter(p=>p.id&&p.id!==room.selfId?.()&&desktop(p.daw));
 const make=(tag,parent,css='')=>{const node=doc.createElement(tag);node.style.cssText=css;parent.appendChild(node);return node;};
 const button=(parent,label,click)=>{
  const b=make('button',parent,'font:600 12px system-ui;color:#fff;background:#424a50;border:1px solid #ffffff36;border-radius:6px;padding:4px 8px;cursor:pointer;white-space:nowrap');
  b.type='button';b.textContent=label;b.onclick=click;return b;
 };
 const join=button(anchor.parentNode,'Join call',()=>call.active?call.leave():call.join());
 join.style.cssText+=';order:5;flex:none;width:auto;min-width:78px;justify-content:center;align-items:center;align-self:center;margin:0 6px;padding:2px 8px;min-height:22px;height:22px;';
 anchor.parentNode.insertBefore(join,anchor);
 const panel=make('section',doc.body,'position:fixed;bottom:20px;right:16px;z-index:10000;background:#15191ff5;box-shadow:0 8px 32px #0006;color:white;border-radius:12px;padding:10px;font:13px system-ui;max-width:calc(100vw - 48px)');
 panel.setAttribute('aria-label','Desktop call');
 const tiles=make('div',panel,'display:flex;overflow:auto;gap:6px;max-width:min(540px,80vw)');
 const status=make('div',panel,'padding:5px 0');status.setAttribute('role','status');
 const controls=make('div',panel,'display:flex;gap:6px');
 const buttons={};
 for(const kind of ['audio','video'])buttons[kind]=button(controls,'',()=>call.toggle(kind));
 button(controls,'Leave',()=>call.leave()).style.background='#ab3340';
 const cards=new Map();
 function display(id,name,stream,media){
  if(!cards.has(id)){
   const tile=make('div',tiles,'flex:none;max-width:240px');
   const video=make('video',tile,'width:230px;max-height:162px;display:block;border-radius:8px');
   video.autoplay=true;video.playsInline=true;
   const label=make('div',tile,'overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:5px 0');
   const play=button(tile,'Play call audio',()=>video.play().then(()=>play.hidden=true).catch(()=>toast('Allow playback for this site.')));
   play.hidden=true;video.onplaying=()=>play.hidden=true;
   cards.set(id,{tile,video,label,play});
  }
  const card=cards.get(id);
  if(media)card.media=media;
  card.label.textContent=(name||'Desktop')+(card.media?.mic===false?' · muted':'');
  card.video.style.display=card.media?.camera===false?'none':'block';
  if(stream&&card.video.srcObject!==stream){
   card.video.srcObject=stream;card.video.play().catch(()=>card.play.hidden=false);
  }
  paint();
 }
 function remove(id){
  const card=cards.get(id);if(!card)return;
  card.video.srcObject=null;card.tile.remove();cards.delete(id);paint();
 }
 function paint(message){
  if(message)toast(message);
  join.style.display=call.active||eligible().length?'inline-flex':'none';
  join.textContent=call.active?'Leave call':'Join call';
  panel.style.display=call.active?'block':'none';
  status.textContent=cards.size?'':'Connecting to desktop…';
  for(const [kind,b] of Object.entries(buttons)){
   const label=kind==='audio'?'Mic':'Camera';
   b.textContent=label+(call.pending(kind)?'…':call.enabled(kind)?' on':' off');
   b.setAttribute('aria-pressed',String(call.enabled(kind)));
   b.style.background=call.enabled(kind)?'#116553':'#424a50';
  }
 }
 const call=desktopCall({room,eligible,display,remove,notify:paint});
 const refresh=()=>{if(call.active&&!eligible().length)call.leave();else call.sync();paint();};
 const off=[room.onSignal(call.receive),room.onPresence(refresh),room.onState?.(s=>s?.joined===false?call.leave():refresh())];
 const close=()=>call.leave();
 doc.defaultView?.addEventListener('pagehide',close);
 paint();
 return {leave:close,stop(){close();for(const f of off)f?.();doc.defaultView?.removeEventListener('pagehide',close);join.remove();panel.remove();}};
}
