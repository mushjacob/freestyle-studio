import {duplex,setCallMicrophone} from './microphone-session.js';
/** Media-only counterpart of FreestyleCall's CallEnvelope. The mirror owns the
 * room membership. A call never claims it or enables capture on its own. */
export function desktopCall({room,eligible,display,remove,notify,createPeer=options=>new RTCPeerConnection(options),
 sessionId=()=>crypto.randomUUID(),stream=()=>new MediaStream(),capture=o=>navigator.mediaDevices.getUserMedia(o)}){
 const peers=new Map(),tracks=new Map(),requests=new Map();
 let session=null,releaseMic;
 let outgoing;
 function attach(p,track){
  // Bind both devices to a single stream even when the camera starts first.
  if(!p.pc.getSenders().some(s=>s.track===track))p.pc.addTrack(track,outgoing);
 }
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
  // A device can be enabled while the other device's offer is pending.
  // Keep the request until the current exchange is complete.
  pc.onnegotiationneeded=()=>{p.needsOffer=true;offer(p);};
  for(const track of tracks.values())attach(p,track);
  media(p);
 }
 function offer(p){
  enqueue(p,async()=>{
   const pc=p.pc;
   if(!p.needsOffer||pc.signalingState!=='stable')return;
   p.needsOffer=false;
   await pc.setLocalDescription();
   send(p,'sdp',{kind:pc.localDescription.type,sdp:pc.localDescription.sdp});
  });
 }
 // On rollback, an answer can leave our first mic sender receive-only
 // even though getSenders still includes its track. Offer it once more, never
 // reacquire hardware or loop against a peer declining the media section.
 function reconcile(p){
  const pc=p.pc;
  if(pc.signalingState!=='stable'||!pc.getTransceivers)return;
  for(const [kind,track] of tracks){
   const tx=pc.getTransceivers().find(t=>t.sender.track===track);
   if(tx&&['sendonly','sendrecv'].includes(tx.currentDirection)){
    p.retried.delete(kind);continue;
   }
   if(p.retried.get(kind)===track)continue;
   p.retried.set(kind,track);
   if(!tx)attach(p,track);
   else if(tx.direction!=='sendrecv'&&tx.direction!=='sendonly')tx.direction='sendrecv';
   p.needsOffer=true;
  }
 }
 function add(peer){
  const p={id:peer.id,name:peer.name,queue:Promise.resolve(),ice:[],retired:new Set(),retried:new Map()};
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
   reconcile(p);
   if(p.needsOffer)offer(p);
   for(const c of p.ice.splice(0))await pc.addIceCandidate(c);
  });
 }
 function disable(kind){
  const track=tracks.get(kind);requests.delete(kind);
  if(!track)return;
  tracks.delete(kind);outgoing.removeTrack?.(track);track.stop();
  if(kind==='audio'){setCallMicrophone(null);releaseMic?.();releaseMic=null;}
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
  let release=kind==='audio'?duplex():null;
  try{
   const result=await capture({[kind]:true});
   if(requests.get(kind)!==token){result.getTracks().forEach(t=>t.stop());return;}
   const [track]=result.getTracks();
   if(!track)throw Error('No track');
   outgoing??=stream();tracks.set(kind,track);outgoing.addTrack?.(track);
   if(kind==='audio'){releaseMic=release;release=null;setCallMicrophone(track);}
   track.onended=()=>{if(tracks.get(kind)===track)disable(kind);};
   for(const p of peers.values())if(p.pc){attach(p,track);media(p);}
  }catch{
   if(requests.get(kind)!==token)return;
   if(tracks.has(kind))disable(kind);
   notify(kind==='audio'?'Microphone unavailable. Check browser permissions.':'Camera unavailable. Check browser permissions.');
  }finally{release?.();if(requests.get(kind)===token)requests.delete(kind);notify();}
 }
 function leave(){
  for(const p of peers.values()){send(p,'bye');drop(p);}
  session=null;requests.clear();for(const kind of tracks.keys())disable(kind);notify();
 }
 return {join(){if(!session){session=sessionId();sync();notify();}},leave,sync,receive,toggle,
  get active(){return !!session;},enabled:k=>tracks.has(k),pending:k=>requests.has(k)};
}

export function installDesktopCall({room,anchor,doc,desktop,toast,activeProject=()=>null}){
 if(!anchor?.parentNode||!room.onSignal||!room.onPresence||!doc?.body)return null;
 const eligible=()=>(room.peers?.()||[]).filter(p=>p.id&&p.id!==room.selfId?.()&&desktop(p.daw));
 const make=(tag,parent,css='')=>{const node=doc.createElement(tag);node.style.cssText=css;parent.appendChild(node);return node;};
 const button=(parent,label,click)=>{
  const b=make('button',parent,'font:600 12px system-ui;color:#fff;background:#424a50;border:1px solid #ffffff36;border-radius:6px;padding:4px 8px;cursor:pointer;white-space:nowrap');
  b.type='button';b.textContent=label;b.onclick=click;return b;
 };
 const join=button(anchor.parentNode,'Join call',()=>call.active?leave():call.join());
 join.style.cssText+=';order:5;flex:none;width:auto;min-width:78px;justify-content:center;align-items:center;align-self:center;margin:0 6px;padding:2px 8px;min-height:22px;height:22px;';
 anchor.parentNode.insertBefore(join,anchor);
 const panel=make('section',doc.body,'position:fixed;bottom:20px;right:16px;z-index:10000;background:#15191ff5;box-shadow:0 8px 32px #0006;color:white;border-radius:12px;padding:10px;font:13px system-ui;max-width:calc(100vw - 48px)');
 panel.setAttribute('aria-label','Desktop call');
 const tiles=make('div',panel,'display:flex;overflow:auto;gap:6px;max-width:min(540px,80vw)');
 const status=make('div',panel,'padding:5px 0');status.setAttribute('role','status');
 const controls=make('div',panel,'display:flex;gap:6px');
 const buttons={};
 for(const kind of ['audio','video'])buttons[kind]=button(controls,'',()=>call.toggle(kind));
 button(controls,'Leave',()=>leave()).style.background='#ab3340';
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
 let preview;
 const capture=async options=>{
  // Never open competing permission prompts for the same device.
  if(preview)await preview.catch(()=>{});
  if(!call.active||!call.pending(Object.keys(options)[0]))throw Error('Cancelled');
  return doc.defaultView.navigator.mediaDevices.getUserMedia(options);
 };
 const call=desktopCall({room,eligible,display,remove,notify:paint,capture});
 let prompted=null,stopped=false;
 function leave(){prompted=activeProject();call.leave();}
 // Request browser permissions once per visible group project. No microphone
 // or camera data leaves the browser until the corresponding control is on.
 async function permissions(project){
  const nav=doc.defaultView?.navigator;
  if(!nav?.mediaDevices?.getUserMedia)return;
  async function needs(name){
   try{return (await nav.permissions.query({name})).state==='prompt';}catch{return true;}
  }
  const [audio,video]=await Promise.all([needs('microphone'),needs('camera')]);
  if(stopped||activeProject()!==project||!call.active||!eligible().length||doc.hidden)return;
  if(!audio&&!video||['audio','video'].some(k=>call.pending(k)||call.enabled(k)))return;
  const release=audio?duplex():null;
  try{
   preview=nav.mediaDevices.getUserMedia({audio,video});
   for(const t of (await preview).getTracks())t.stop();
  }catch{
   if(!stopped&&activeProject()===project&&call.active)toast('Use Mic or Camera to allow each device separately.');
  }finally{preview=null;release?.();}
 }
 const refresh=()=>{
  const project=activeProject();
  if(!eligible().length)call.leave();
  else if(project&&project!==prompted&&!doc.hidden){
   prompted=project;call.join();void permissions(project);
  }else call.sync();
  paint();
 };
 const off=[room.onSignal(call.receive),room.onPresence(refresh),room.onState?.(s=>s?.joined===false?call.leave():refresh())];
 const close=()=>call.leave();
 doc.defaultView?.addEventListener('pagehide',close);
 doc.addEventListener?.('visibilitychange',refresh);
 paint();
 return {refresh,leave:close,stop(){stopped=true;doc.removeEventListener?.('visibilitychange',refresh);close();for(const f of off)f?.();doc.defaultView?.removeEventListener('pagehide',close);join.remove();panel.remove();}};
}
