/** `host.dawRoom` for the standalone host (docs/HOST_CONTRACT.md, "Live DAW room"): the open project's `daw-sync`
 *  room as a browser member, with the same API Freestyle's own host gives an embedded view.
 *
 *  join(): POST /api/v1/realtime/daw-sync-sessions {project_id, origin} through the authenticated local bridge, take
 *  the single-use `socket_ticket` (bound to this page's origin; loopback is allowed), open
 *  `wss://<freestyle origin>/api/ws/daw-sync?ticket=...` directly from the page, send
 *  `{"type":"join","room":<code>,"peerId":"web-<device>","daw":"Freestyle Studio","dawConnected":false}` and resolve on
 *  `welcome`. A dropped socket reconnects with a fresh ticket: at once when an established connection drops, then
 *  1 s doubling to 15 s; also at once when the page is shown again or the network is back. Lazy: nothing until join().
 *  An attempt has 8 s to get its ticket and 8 s from there to `welcome`: a server that answers neither is a failed
 *  attempt, not an endless one. leave() and reset() end an attempt under way (`superseded`).
 *
 *  Keeping it up: the page pings every 5 s. A hidden tab's timers are throttled (down to one a minute), so a ping
 *  is also sent when the page is shown again; once the server has answered a ping with `pong`, three unanswered
 *  pings in a row (12 s) count as a dead socket, which is closed and joined again without waiting for the browser.
 *
 *  The room's picture: `welcome.state` is every key the room holds (`{"mx/1/vol": 0.8, "pl/2/<id>": {...}, ...}`),
 *  `{"type":"ops","from","seq","ops":[[key, value], ...]}` changes it (null removes a key) and `reset` replaces it.
 *  `state()` is that picture, `onOps(cb)` hears every change (this page's own included, as the server echoes it), and
 *  `sendOps(ops)` publishes changes as this member: the server relays them to every DAW in the room and records them
 *  in the project. A viewer may not send.
 *
 *  A refused write: the server answers a frame it does not take with `{"type":"error","code","message","key"?}`
 *  (`invalid_op` / `invalid_value`: one malformed entry refuses the whole frame; `editor_required`). The write this
 *  page had already drawn is put back (`onOps(ops, {refused: true})`) and `onError(cb)` hears
 *  `{code, message, key, id, reverted}`.
 *
 *  Transport: the room relays each member's `{"type":"transport","from","kind","play","pos","ppq","loop"?,"t"}`
 *  (kind play | stop | seek | beacon; `server:studio` is Freestyle's own engine) to everyone but its sender and
 *  remembers the last one for `welcome.transport`. `onTransport(cb)` hears them (`cb(frame, {replay})`; `replay` for
 *  the remembered one), `transport()` is the last known. `sendTransport(frame)` sends this page's Play / Stop / Seek
 *  (`{kind, play, pos, ppq, loop?, mode?}`; the room does not relay it back). */
export const BROWSER_DAW='Freestyle Studio';
const PING_MS=5000,RECONNECT_MIN_MS=1000,RECONNECT_MAX_MS=15_000;
/** How long an attempt to join waits for its ticket (and the socket's address), and then for `welcome`. */
export const JOIN_STEP_MS=8000;
/** Silence after a ping that means the socket is dead (only once the server has shown that it answers pings). */
export const PONG_TIMEOUT_MS=12_000;
/** A connection that lived at least this long is joined again at once when it drops; a shorter one waits 1 s. */
export const QUICK_REJOIN_AFTER_MS=5000;
/** How long an own write waits for its echo before it counts as taken (nothing to put back after that). */
const OWN_WRITE_MS=15_000,OWN_WRITES_MAX=64;
const TRANSPORT_KINDS=new Set(['play','stop','seek','beacon']);
/** A relayed transport frame as the view gets it, or null when it says nothing usable. */
export function roomTransport(m,receivedAt){
 if(!m||typeof m!=='object'||![0,1,true,false].includes(m.play))return null;
 const number=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
 return Object.freeze({from:typeof m.from==='string'?m.from:null,kind:TRANSPORT_KINDS.has(m.kind)?m.kind:'beacon',play:m.play===1||m.play===true?1:0,pos:number(m.pos),
  ppq:number(m.ppq)>0?m.ppq:null,loop:m.loop??null,t:number(m.t),receivedAt});
}
/** Page events that mean "check the socket now": shown again, network back. Returns an unsubscribe function. */
function pageWake(cb){
 const doc=globalThis.document,win=globalThis;
 if(typeof win.addEventListener!=='function')return()=>{};
 const shown=()=>{if(!doc||doc.visibilityState!=='hidden')cb('visible');},online=()=>cb('online');
 try{doc?.addEventListener?.('visibilitychange',shown);win.addEventListener('online',online);win.addEventListener('pageshow',shown);}catch{}
 return()=>{try{doc?.removeEventListener?.('visibilitychange',shown);win.removeEventListener('online',online);win.removeEventListener('pageshow',shown);}catch{}};
}
const failure=(message,code,extra={})=>Object.assign(new Error(message),{code,...extra});

/** `web-<device>` with characters a room peer id accepts. */
export function browserPeerId(device){const clean=String(device||'').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,56);return `web-${clean||'page'}`;}
/** `wss://host` for an http(s) origin. */
export function socketOriginFor(origin){const url=new URL(String(origin||'https://freestyle.audio'));url.protocol=url.protocol==='http:'?'ws:':'wss:';return url.origin.replace(/^http/,'ws');}

export function createDawRoom({apiFetch,getProjectId,deviceId,pageOrigin=()=>globalThis.location?.origin,freestyleOrigin=()=>'https://freestyle.audio',
 WebSocket:Socket=globalThis.WebSocket,setTimeout:set=(fn,ms)=>globalThis.setTimeout(fn,ms),clearTimeout:clear=id=>globalThis.clearTimeout(id),
 setInterval:every=(fn,ms)=>globalThis.setInterval(fn,ms),clearInterval:stopEvery=id=>globalThis.clearInterval(id),now=()=>Date.now(),onWake=pageWake,log=()=>{}}={}){
 const presenceListeners=new Set(),signalListeners=new Set(),stateListeners=new Set(),opsListeners=new Set(),transportListeners=new Set(),errorListeners=new Set();
 let picture=new Map(),pictureCopy=null;
 const setPicture=value=>{picture=new Map(value&&typeof value==='object'&&!Array.isArray(value)?Object.entries(value):[]);pictureCopy=null;};
 const validOps=ops=>Array.isArray(ops)?ops.filter(op=>Array.isArray(op)&&op.length===2&&typeof op[0]==='string'&&op[0].length>0&&op[0].length<=512&&op[1]!==undefined):[];
 const applyOps=ops=>{for(const [key,value]of ops){if(value===null)picture.delete(key);else picture.set(key,value);}if(ops.length)pictureCopy=null;};
 const state={joined:false,peerId:null,role:null,peers:[],iceServers:[],iceExpiresAt:null,code:null,projectId:null,error:null};
 let socket=null,holds=0,pending=null,reconnectTimer=null,pingTimer=null,iceTimer=null,backoff=RECONNECT_MIN_MS,generation=0;
 let lastTransport=null,ownWrites=[],pongSeen=false,pingUnanswered=null,stopWake=null,dropSocket=null,abandon=null;
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const emit=(set,...args)=>{for(const fn of [...set]){try{fn(...args);}catch(error){log('dawRoom listener failed',error);}}};
 const snapshot=()=>({joined:state.joined,peerId:state.peerId,role:state.role,code:state.code,projectId:state.projectId,error:state.error});
 const setPeers=peers=>{state.peers=Array.isArray(peers)?peers.filter(p=>p&&typeof p.id==='string'):[];emit(presenceListeners,state.peers.slice());};
 const stopTimers=()=>{clear(reconnectTimer);reconnectTimer=null;if(pingTimer!==null)stopEvery(pingTimer);pingTimer=null;clear(iceTimer);iceTimer=null;};
 const send=frame=>{if(!socket||socket.readyState!==1)return false;try{socket.send(JSON.stringify(frame));return true;}catch{return false;}};
 const scheduleIce=expiresAt=>{
  clear(iceTimer);iceTimer=null;const value=Number(expiresAt);if(!(value>0))return;
  const expiry=value>1e12?value:value*1000,wait=Math.max(20_000,expiry-now()-60_000);
  iceTimer=set(()=>{iceTimer=null;send({type:'ice'});},Math.min(wait,86_400_000));
 };

 async function ticket(projectId){
  const response=await apiFetch('/api/v1/realtime/daw-sync-sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project_id:projectId,origin:pageOrigin()})});
  const text=await response.text();let data=null;try{data=text?JSON.parse(text):null;}catch{data=null;}
  if(!response.ok)throw failure(data?.error?.message||data?.message||`Freestyle refused the room (${response.status}).`,data?.error?.code||data?.code||`http_${response.status}`,{status:response.status,fatal:response.status===403||response.status===401,unavailable:response.status===404});
  const socketTicket=data?.socket_ticket??data?.socketTicket,code=data?.code??data?.room??data?.session?.code??data?.roomCode;
  if(!socketTicket)throw failure('Freestyle did not issue a room ticket.','ticket_unavailable');
  if(!code)throw failure('Freestyle did not name the room.','room_code_missing');
  // The answer names the socket (`websocket_url`, without the ticket); else the Freestyle origin is used.
  let socketUrl=null;try{const named=new URL(String(data?.websocket_url??data?.websocketUrl??''));if(named.protocol==='wss:'||named.protocol==='ws:'){named.search='';named.hash='';socketUrl=named.href;}}catch{}
  return {socketTicket:String(socketTicket),code:String(code),socketUrl};
 }

 const replaced=()=>failure('The room request was replaced.','superseded');
 /** Where to connect: the ticket, and the Freestyle origin when the ticket's answer does not name the socket. */
 async function address(projectId){
  const {socketTicket,code,socketUrl}=await ticket(projectId);
  return{code,url:`${socketUrl||`${socketOriginFor(await freestyleOrigin())}/api/ws/daw-sync`}?ticket=${encodeURIComponent(socketTicket)}`};
 }
 /** One connection attempt; resolves on welcome, rejects on a refusal, a close before welcome or a step that takes
  *  longer than JOIN_STEP_MS. `abandon()` ends the one under way at once; whatever it still hears is ignored. */
 async function connect(){
  const projectId=String(getProjectId()||'');if(!projectId)throw failure('Open a project first.','no_project',{fatal:true});
  abandon?.();const mine=++generation;
  const {code,url}=await new Promise((resolve,reject)=>{
   const stop=()=>end(reject,replaced()),timer=set(()=>end(reject,failure('Freestyle did not answer the room request in time.','ticket_timeout')),JOIN_STEP_MS);
   const end=(settle,value)=>{clear(timer);if(abandon===stop)abandon=null;settle(value);};
   abandon=stop;address(projectId).then(value=>end(resolve,value),error=>end(reject,error));
  });
  if(mine!==generation)throw replaced();
  return new Promise((resolve,reject)=>{
   let welcomed=false,lastError=null,welcomedAt=0;
   const ws=socket=new Socket(url),deadline=set(()=>dropSocket?.('welcome_timeout'),JOIN_STEP_MS);
   const stop=()=>{answered();ws.onmessage=null;ws.onclose=null;if(socket===ws){socket=null;dropSocket=null;}try{ws.close(1000,'leave');}catch{}reject(replaced());};
   const answered=()=>{clear(deadline);if(abandon===stop)abandon=null;};
   abandon=stop;
   ws.onopen=()=>{if(socket!==ws)return;send({type:'join',room:code,peerId:browserPeerId(deviceId()),daw:BROWSER_DAW,dawConnected:false});};
   ws.onmessage=event=>{
    if(socket!==ws)return;pingUnanswered=null;let m;try{m=JSON.parse(typeof event.data==='string'?event.data:'');}catch{return;}
    switch(m?.type){
     case 'welcome':{
      answered();welcomed=true;backoff=RECONNECT_MIN_MS;
      Object.assign(state,{joined:true,peerId:m.peerId||browserPeerId(deviceId()),role:m.role||null,code,projectId,error:null});
      if(Array.isArray(m.iceServers))state.iceServers=m.iceServers;state.iceExpiresAt=m.iceExpiresAt??null;scheduleIce(m.iceExpiresAt);
      if(pingTimer!==null)stopEvery(pingTimer);pingUnanswered=null;pingTimer=every(ping,PING_MS);welcomedAt=now();quickTries=2;
      ownWrites=[];setPicture(m.state);setPeers(m.peers);emit(stateListeners,snapshot());emit(opsListeners,[],{from:null,seq:m.seq??null,reset:true});
      lastTransport=roomTransport(m.transport,now());if(lastTransport)emit(transportListeners,lastTransport,{replay:true});
      resolve({peerId:state.peerId,role:state.role,peers:state.peers.slice(),iceServers:state.iceServers,iceExpiresAt:state.iceExpiresAt,code});
      return;
     }
     case 'presence':setPeers(m.peers);return;
     case 'ops':{const ops=validOps(m.ops);if(!ops.length)return;const own=m.from===state.peerId;if(own)echoed(ops);applyOps(ops);emit(opsListeners,ops,{from:typeof m.from==='string'?m.from:null,seq:m.seq??null,own});return;}
     case 'pong':pongSeen=true;return;
     case 'transport':{const frame=roomTransport(m,now());if(!frame)return;lastTransport=frame;emit(transportListeners,frame,{replay:false});return;}
     case 'reset':ownWrites=[];setPicture(m.state);emit(opsListeners,[],{from:typeof m.from==='string'?m.from:null,seq:m.seq??null,reset:true});return;
     case 'signal':if(typeof m.from==='string')emit(signalListeners,m.from,m.data);return;
     case 'ice':if(Array.isArray(m.iceServers))state.iceServers=m.iceServers;state.iceExpiresAt=m.iceExpiresAt??state.iceExpiresAt;scheduleIce(m.iceExpiresAt);return;
     case 'error':{
      const error=failure(m.message||m.code||'The room refused this page.',m.code||'error');
      if(!welcomed){answered();error.fatal=true;lastError=error;reject(error);try{ws.close();}catch{}}else{refused(m,error);state.error=error.code;emit(stateListeners,{...snapshot(),lastError:error.code});}
      return;
     }
     default:return;
    }
   };
   ws.onerror=()=>{};
   ws.onclose=event=>{
    if(socket!==ws)return;answered();socket=null;dropSocket=null;stopTimers();
    const wasJoined=state.joined;state.joined=false;
    if(!welcomed){reject(lastError||failure('The room connection closed before it was joined.',event?.reason||'socket_closed',{closeCode:event?.code}));return;}
    if(wasJoined){setPeers([]);emit(stateListeners,{...snapshot(),closeCode:event?.code});}
    // An established connection that drops is joined again at once: the wait is for attempts that fail.
    if(holds>0)scheduleReconnect(now()-welcomedAt>=QUICK_REJOIN_AFTER_MS?0:RECONNECT_MIN_MS);
   };
   // A dead socket may never report its close: treat it as closed here and let the browser finish on its own.
   dropSocket=reason=>{if(socket!==ws)return;const closed=ws.onclose;ws.onmessage=null;ws.onclose=null;try{ws.close(4000,reason);}catch{}closed({code:4000,reason});};
  });
 }
 function ping(){
  if(pongSeen&&pingUnanswered!==null&&now()-pingUnanswered>=PONG_TIMEOUT_MS){log('dawRoom socket is silent: reconnecting');dropSocket?.('pong_timeout');return;}
  if(send({type:'ping',t0:now()/1000})&&pingUnanswered===null)pingUnanswered=now();
 }
 /** The page is shown again or the network is back: a hidden tab's ping may be a minute late. */
 function wake(){
  if(holds<=0)return;
  if(socket){if(state.joined)ping();return;}
  if(pending)return;
  clear(reconnectTimer);reconnectTimer=null;backoff=RECONNECT_MIN_MS;scheduleReconnect(0);
 }
 /** The server's echo of a write of this page: the write is taken, nothing to put back. */
 function echoed(ops){
  const keys=JSON.stringify(ops.map(op=>op[0])),index=ownWrites.findIndex(write=>write.keys===keys);
  if(index>=0)ownWrites.splice(0,index+1);
 }
 /** An `error` frame after welcome. A refused write is put back in the picture (where this page's value still
  *  stands) and reported; `editor_required` also makes this member a viewer here. */
 function refused(m,error){
  const key=typeof m.key==='string'?m.key:null;
  ownWrites=ownWrites.filter(write=>now()-write.at<OWN_WRITE_MS);
  const index=key?ownWrites.findIndex(write=>write.ops.some(op=>op[0]===key)):ownWrites.length===1?0:-1;
  let reverted=false;
  if(index>=0){
   const [write]=ownWrites.splice(index,1),undo=[];
   for(const [k,value]of write.ops){if(!picture.has(k)?value===null:same(picture.get(k),value)){const before=write.previous.get(k);undo.push([k,before===undefined?null:before]);}}
   if(undo.length){applyOps(undo);emit(opsListeners,undo,{from:null,seq:null,own:false,refused:true,code:error.code});}
   reverted=true;
  }
  if(error.code==='editor_required')state.role='viewer';
  emit(errorListeners,{code:error.code,message:error.message,key,id:m.id??null,reverted});
 }
 let quickTries=2,quickProject=null;
 function scheduleReconnect(first){
  if(reconnectTimer!==null||holds<=0)return;
  let wait=backoff;if(first!==undefined){wait=first;backoff=RECONNECT_MIN_MS;}else backoff=Math.min(RECONNECT_MAX_MS,backoff*2);
  reconnectTimer=set(()=>{reconnectTimer=null;if(holds<=0||socket)return;connect().catch(error=>{
   log('dawRoom reconnect failed',error?.code||error);if(error?.code==='superseded')return;
   // A refusal of this person (401, 403, an error frame) ends it. A room that is not there now (404: the session
   // ended when its DAW host left) or a network failure is tried again, 1 s doubling to 15 s, for as long as the
   // view holds the room; `onState` says why meanwhile (`error`, `retrying`).
   state.error=error?.code||'unreachable';
   if(error?.fatal)emit(stateListeners,snapshot());else{emit(stateListeners,{...snapshot(),retrying:true,unavailable:error?.unavailable===true});scheduleReconnect();}
  });},wait);
 }
 function close(){
  generation++;abandon?.();stopTimers();const ws=socket;socket=null;dropSocket=null;pending=null;ownWrites=[];lastTransport=null;
  if(ws){ws.onclose=null;ws.onmessage=null;try{ws.close(1000,'leave');}catch{}}
  const was=state.joined;Object.assign(state,{joined:false,role:null,code:null,projectId:null});if(picture.size){setPicture(null);emit(opsListeners,[],{from:null,seq:null,reset:true});}
  if(was||state.peers.length)setPeers([]);emit(stateListeners,snapshot());
 }

 return Object.freeze({
  get available(){return !!String(getProjectId()||'')&&typeof Socket==='function';},
  join(){
   holds++;stopWake??=onWake(wake);
   const projectId=String(getProjectId()||'');
   if(state.joined&&state.projectId===projectId)return Promise.resolve({peerId:state.peerId,role:state.role,peers:state.peers.slice(),iceServers:state.iceServers,iceExpiresAt:state.iceExpiresAt,code:state.code});
   if(state.projectId&&state.projectId!==projectId)close();
   if(quickProject!==projectId){quickProject=projectId;quickTries=2;}
   // A socket that closes before welcome (a used ticket after a browser-side retry, a network blip) is tried again
   // with a fresh ticket twice (1 s, 2 s), but only once per outage: a view that asks again and again gets one attempt each
   // time. Anything else (a refused POST, a missing ticket, an error frame) rejects at once.
   const attempt=n=>connect().catch(error=>{
    if(error&&'closeCode' in error&&n>=quickTries)quickTries=0;if(error?.fatal||!error||!('closeCode' in error)||n>=quickTries||holds<=0)throw error;
    const mine=generation;
    return new Promise(resolve=>{set(resolve,RECONNECT_MIN_MS*2**n);}).then(()=>{if(mine!==generation)throw replaced();return attempt(n+1);});
   });
   if(!pending){
    // This request takes over from a reconnect that is due, and hands back when it fails and another caller still
    // holds the room. After leave() or reset() it is nobody's: they dropped the holds, and a newer one may be `pending`.
    clear(reconnectTimer);reconnectTimer=null;
    const joining=pending=attempt(0).then(result=>{if(pending===joining)pending=null;return result;},error=>{
     if(pending===joining){pending=null;holds=Math.max(0,holds-1);if(state.projectId&&!error?.fatal)scheduleReconnect();}
     throw error;
    });
   }
   return pending;
  },
  leave(){holds=Math.max(0,holds-1);if(holds===0)close();},
  /** The project changed: drop the membership (listeners stay; the next join() opens the new project's room). */
  reset(){holds=0;close();},
  onPresence(cb){presenceListeners.add(cb);return()=>presenceListeners.delete(cb);},
  sendSignal(to,data){if(!state.joined||typeof to!=='string'||!to)return false;return send({type:'signal',to,data});},
  onSignal(cb){signalListeners.add(cb);return()=>signalListeners.delete(cb);},
  /** The room's keys as a plain object (a copy that stays the same object until the room changes). */
  state(){pictureCopy??=Object.freeze(Object.fromEntries(picture));return pictureCopy;},
  /** cb(ops, {from, seq, own, reset}) on every change of the room's picture; `reset` when the whole picture was replaced. */
  onOps(cb){opsListeners.add(cb);return()=>opsListeners.delete(cb);},
  /** Publish `[[key, value], ...]` (null removes). False when not joined, a viewer, or nothing valid to send. */
  sendOps(ops){
   const valid=validOps(ops);if(!state.joined||state.role==='viewer'||!valid.length||valid.length!==(Array.isArray(ops)?ops.length:0))return false;if(!send({type:'ops',ops:valid}))return false;
   ownWrites.push({keys:JSON.stringify(valid.map(op=>op[0])),ops:valid,previous:new Map(valid.map(op=>[op[0],picture.get(op[0])])),at:now()});if(ownWrites.length>OWN_WRITES_MAX)ownWrites.shift();
   applyOps(valid);emit(opsListeners,valid,{from:state.peerId,seq:null,own:true,local:true});return true;
  },
  /** This page's Play / Stop / Seek to the room. False when not joined, a viewer, or the frame is not valid. */
  sendTransport(frame){
   if(!state.joined||state.role==='viewer'||!frame||typeof frame!=='object')return false;
   const{kind}=frame;if(kind!=='play'&&kind!=='stop'&&kind!=='seek')return false;
   const play=frame.play===undefined?(kind==='stop'?0:1):frame.play;
   if(play!==0&&play!==1||(kind==='play'&&play!==1)||(kind==='stop'&&play!==0))return false;
   const ppq=frame.ppq??96,pos=Math.round(Number(frame.pos??0));
   if(!Number.isInteger(ppq)||ppq<1||ppq>96000||!Number.isFinite(pos)||pos<0)return false;
   const out={type:'transport',kind,play,pos,ppq};
   if(frame.mode==='song'||frame.mode==='pattern')out.loop=frame.mode==='song'?1:0;
   else if(frame.loop===0||frame.loop===1)out.loop=frame.loop;
   return send(out);
  },
  /** cb({code, message, key, id, reverted}) when the room refused something this page sent after it had joined
   *  (a refused write is put back first: `onOps` reports that with `meta.refused`). */
  onError(cb){errorListeners.add(cb);return()=>errorListeners.delete(cb);},
  /** cb(frame, {replay}) for every relayed transport frame: `{from, kind, play, pos, ppq, loop, t, receivedAt}`
   *  (`pos` in ticks, `t` the sender's session clock in seconds, `receivedAt` this page's clock in ms). A late
   *  subscriber and every welcome get the room's last one with `replay: true`. Listen only: nothing is sent. */
  onTransport(cb){
   transportListeners.add(cb);
   if(lastTransport){const frame=lastTransport;Promise.resolve().then(()=>{if(transportListeners.has(cb)&&lastTransport===frame){try{cb(frame,{replay:true});}catch(error){log('dawRoom listener failed',error);}}});}
   return()=>transportListeners.delete(cb);
  },
  /** The last transport frame the room relayed or remembered, or null. */
  transport:()=>lastTransport,
  iceServers:()=>state.iceServers,
  peers:()=>state.peers.slice(),
  /** This page's peer id in the room (the welcome's `peerId`); null before the first join. */
  selfId:()=>state.peerId,
  onState(cb){stateListeners.add(cb);return()=>stateListeners.delete(cb);},
 });
}
