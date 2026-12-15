/** `host.dawRoom` for the standalone host (docs/HOST_CONTRACT.md, "Live DAW room"): the open project's `daw-sync`
 *  room as a browser member, with the same API Freestyle's own host gives an embedded view.
 *
 *  join(): POST /api/v1/realtime/daw-sync-sessions {project_id, origin} through the authenticated local bridge, take
 *  the single-use `socket_ticket` (bound to this page's origin; loopback is allowed), open
 *  `wss://<freestyle origin>/api/ws/daw-sync?ticket=...` directly from the page, send
 *  `{"type":"join","room":<code>,"peerId":"web-<device>","daw":"Freestyle Studio","dawConnected":false}` and resolve on
 *  `welcome`. A dropped socket reconnects with a fresh ticket (1 s doubling to 15 s). Lazy: nothing until join().
 *
 *  The room's picture: `welcome.state` is every key the room holds (`{"mx/1/vol": 0.8, "pl/2/<id>": {...}, ...}`),
 *  `{"type":"ops","from","seq","ops":[[key, value], ...]}` changes it (null removes a key) and `reset` replaces it.
 *  `state()` is that picture, `onOps(cb)` hears every change (this page's own included, as the server echoes it), and
 *  `sendOps(ops)` publishes changes as this member: the server relays them to every DAW in the room and records them
 *  in the project. A viewer may not send. */
export const BROWSER_DAW='Freestyle Studio';
const PING_MS=5000,RECONNECT_MIN_MS=1000,RECONNECT_MAX_MS=15_000;
const failure=(message,code,extra={})=>Object.assign(new Error(message),{code,...extra});

/** `web-<device>` with characters a room peer id accepts. */
export function browserPeerId(device){const clean=String(device||'').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,56);return `web-${clean||'page'}`;}
/** `wss://host` for an http(s) origin. */
export function socketOriginFor(origin){const url=new URL(String(origin||'https://freestyle.audio'));url.protocol=url.protocol==='http:'?'ws:':'wss:';return url.origin.replace(/^http/,'ws');}

export function createDawRoom({apiFetch,getProjectId,deviceId,pageOrigin=()=>globalThis.location?.origin,freestyleOrigin=()=>'https://freestyle.audio',
 WebSocket:Socket=globalThis.WebSocket,setTimeout:set=(fn,ms)=>globalThis.setTimeout(fn,ms),clearTimeout:clear=id=>globalThis.clearTimeout(id),
 setInterval:every=(fn,ms)=>globalThis.setInterval(fn,ms),clearInterval:stopEvery=id=>globalThis.clearInterval(id),now=()=>Date.now(),log=()=>{}}={}){
 const presenceListeners=new Set(),signalListeners=new Set(),stateListeners=new Set(),opsListeners=new Set();
 let picture=new Map(),pictureCopy=null;
 const setPicture=value=>{picture=new Map(value&&typeof value==='object'&&!Array.isArray(value)?Object.entries(value):[]);pictureCopy=null;};
 const validOps=ops=>Array.isArray(ops)?ops.filter(op=>Array.isArray(op)&&op.length===2&&typeof op[0]==='string'&&op[0].length>0&&op[0].length<=512&&op[1]!==undefined):[];
 const applyOps=ops=>{for(const [key,value]of ops){if(value===null)picture.delete(key);else picture.set(key,value);}if(ops.length)pictureCopy=null;};
 const state={joined:false,peerId:null,role:null,peers:[],iceServers:[],iceExpiresAt:null,code:null,projectId:null,error:null};
 let socket=null,holds=0,pending=null,reconnectTimer=null,pingTimer=null,iceTimer=null,backoff=RECONNECT_MIN_MS,generation=0;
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
  if(!response.ok)throw failure(data?.error?.message||data?.message||`Freestyle refused the room (${response.status}).`,data?.error?.code||data?.code||`http_${response.status}`,{status:response.status,fatal:response.status===403||response.status===404||response.status===401});
  const socketTicket=data?.socket_ticket??data?.socketTicket,code=data?.code??data?.room??data?.session?.code??data?.roomCode;
  if(!socketTicket)throw failure('Freestyle did not issue a room ticket.','ticket_unavailable');
  if(!code)throw failure('Freestyle did not name the room.','room_code_missing');
  // The answer names the socket (`websocket_url`, without the ticket); else the Freestyle origin is used.
  let socketUrl=null;try{const named=new URL(String(data?.websocket_url??data?.websocketUrl??''));if(named.protocol==='wss:'||named.protocol==='ws:'){named.search='';named.hash='';socketUrl=named.href;}}catch{}
  return {socketTicket:String(socketTicket),code:String(code),socketUrl};
 }

 /** One connection attempt; resolves on welcome, rejects on a refusal or a close before welcome. */
 async function connect(){
  const projectId=String(getProjectId()||'');if(!projectId)throw failure('Open a project first.','no_project',{fatal:true});
  const mine=++generation;
  const {socketTicket,code,socketUrl}=await ticket(projectId);
  if(mine!==generation)throw failure('The room request was replaced.','superseded');
  const url=`${socketUrl||`${socketOriginFor(await freestyleOrigin())}/api/ws/daw-sync`}?ticket=${encodeURIComponent(socketTicket)}`;
  return new Promise((resolve,reject)=>{
   let welcomed=false,lastError=null;
   const ws=socket=new Socket(url);
   ws.onopen=()=>{if(socket!==ws)return;send({type:'join',room:code,peerId:browserPeerId(deviceId()),daw:BROWSER_DAW,dawConnected:false});};
   ws.onmessage=event=>{
    if(socket!==ws)return;let m;try{m=JSON.parse(typeof event.data==='string'?event.data:'');}catch{return;}
    switch(m?.type){
     case 'welcome':{
      welcomed=true;backoff=RECONNECT_MIN_MS;
      Object.assign(state,{joined:true,peerId:m.peerId||browserPeerId(deviceId()),role:m.role||null,code,projectId,error:null});
      if(Array.isArray(m.iceServers))state.iceServers=m.iceServers;state.iceExpiresAt=m.iceExpiresAt??null;scheduleIce(m.iceExpiresAt);
      if(pingTimer!==null)stopEvery(pingTimer);pingTimer=every(()=>send({type:'ping',t0:now()/1000}),PING_MS);
      setPicture(m.state);setPeers(m.peers);emit(stateListeners,snapshot());emit(opsListeners,[],{from:null,seq:m.seq??null,reset:true});
      resolve({peerId:state.peerId,role:state.role,peers:state.peers.slice(),iceServers:state.iceServers,iceExpiresAt:state.iceExpiresAt,code});
      return;
     }
     case 'presence':setPeers(m.peers);return;
     case 'ops':{const ops=validOps(m.ops);if(!ops.length)return;applyOps(ops);emit(opsListeners,ops,{from:typeof m.from==='string'?m.from:null,seq:m.seq??null,own:m.from===state.peerId});return;}
     case 'reset':setPicture(m.state);emit(opsListeners,[],{from:typeof m.from==='string'?m.from:null,seq:m.seq??null,reset:true});return;
     case 'signal':if(typeof m.from==='string')emit(signalListeners,m.from,m.data);return;
     case 'ice':if(Array.isArray(m.iceServers))state.iceServers=m.iceServers;state.iceExpiresAt=m.iceExpiresAt??state.iceExpiresAt;scheduleIce(m.iceExpiresAt);return;
     case 'error':{
      const error=failure(m.message||m.code||'The room refused this page.',m.code||'error');
      if(!welcomed){error.fatal=true;lastError=error;reject(error);try{ws.close();}catch{}}else{state.error=error.code;emit(stateListeners,{...snapshot(),lastError:error.code});}
      return;
     }
     default:return;
    }
   };
   ws.onerror=()=>{};
   ws.onclose=event=>{
    if(socket!==ws)return;socket=null;stopTimers();
    const wasJoined=state.joined;state.joined=false;
    if(!welcomed){reject(lastError||failure('The room connection closed before it was joined.',event?.reason||'socket_closed',{closeCode:event?.code}));return;}
    if(wasJoined){setPeers([]);emit(stateListeners,{...snapshot(),closeCode:event?.code});}
    if(holds>0)scheduleReconnect();
   };
  });
 }
 function scheduleReconnect(){
  if(reconnectTimer!==null||holds<=0)return;
  const wait=backoff;backoff=Math.min(RECONNECT_MAX_MS,backoff*2);
  reconnectTimer=set(()=>{reconnectTimer=null;if(holds<=0||socket)return;connect().catch(error=>{log('dawRoom reconnect failed',error?.code||error);if(!error?.fatal)scheduleReconnect();else{state.error=error.code;emit(stateListeners,snapshot());}});},wait);
 }
 function close(){
  generation++;stopTimers();const ws=socket;socket=null;pending=null;
  if(ws){ws.onclose=null;ws.onmessage=null;try{ws.close(1000,'leave');}catch{}}
  const was=state.joined;Object.assign(state,{joined:false,role:null,code:null,projectId:null});if(picture.size){setPicture(null);emit(opsListeners,[],{from:null,seq:null,reset:true});}
  if(was||state.peers.length)setPeers([]);emit(stateListeners,snapshot());
 }

 return Object.freeze({
  get available(){return !!String(getProjectId()||'')&&typeof Socket==='function';},
  join(){
   holds++;
   const projectId=String(getProjectId()||'');
   if(state.joined&&state.projectId===projectId)return Promise.resolve({peerId:state.peerId,role:state.role,peers:state.peers.slice(),iceServers:state.iceServers,iceExpiresAt:state.iceExpiresAt,code:state.code});
   if(state.projectId&&state.projectId!==projectId)close();
   // A socket that closes before welcome (a used ticket after a browser-side retry, a network blip) is tried again
   // with a fresh ticket twice (1 s, 2 s); anything else (a refused POST, a missing ticket, an error frame) rejects at once.
   const attempt=n=>connect().catch(error=>{
    if(error?.fatal||!error||!('closeCode' in error)||n>=2||holds<=0)throw error;
    return new Promise(resolve=>{set(resolve,RECONNECT_MIN_MS*2**n);}).then(()=>attempt(n+1));
   });
   pending??=attempt(0).catch(error=>{pending=null;holds=Math.max(0,holds-1);throw error;});
   return pending.then(result=>{pending=null;return result;});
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
  sendOps(ops){const valid=validOps(ops);if(!state.joined||state.role==='viewer'||!valid.length||valid.length!==(Array.isArray(ops)?ops.length:0))return false;if(!send({type:'ops',ops:valid}))return false;applyOps(valid);emit(opsListeners,valid,{from:state.peerId,seq:null,own:true,local:true});return true;},
  iceServers:()=>state.iceServers,
  peers:()=>state.peers.slice(),
  /** This page's peer id in the room (the welcome's `peerId`); null before the first join. */
  selfId:()=>state.peerId,
  onState(cb){stateListeners.add(cb);return()=>stateListeners.delete(cb);},
 });
}
