/** What stands between this person and the session's DAW, said where it cannot be missed: a banner under the
 *  toolbar that stays for as long as the state does (the toolbar chip, mirror-ui.js, is the short form).
 *
 *  - the desktop member has not allowed sharing yet (`busy` / `awaiting-approval`), or declined;
 *  - this member's room role is `viewer`;
 *  - the live room is away: reconnecting with edits kept, offline, waiting for the DAW host, or refused;
 *  - an edit the room did not take or that could not be sent (an alert: it stays until dismissed).
 *
 *  `sessionNotices()` is pure (what to say); `installSessionBanner()` draws it. Nothing here sends anything. */
import {mirrorConsent} from './mirror-controller.js';
import {flRoomKeysLabel,FL_ROOM_VIEWER_MESSAGE} from './fl-room.js';

const MEANWHILE=daw=>`Meanwhile: your edits still sync through the session. Play here starts the Freestyle engine, and ${daw} follows it only through the Freestyle server. You do not hear their ${daw} yet.`;

/** The notices for the state now, most important first: `[{key, tone: 'wait'|'warn'|'info', title, text}]`.
 *  `mirror`: the mirror controller's `status()`; `room`: `{active, role, reconnecting, queued, waiting}` of the FL
 *  room membership (fl-room.js); `hostName`: the desktop DAW member in the roster, when one is known. */
export function sessionNotices({mirror=null,room=null,hostName=null}={}){
 const out=[],name=mirror?.streamer?.name||hostName||'The DAW host',daw=mirror?.streamer?.daw||'FL Studio';
 const viewer=room?.role==='viewer'||mirror?.viewer===true||mirror?.role==='viewer';
 if(viewer)out.push({key:'viewer',tone:'warn',title:FL_ROOM_VIEWER_MESSAGE,text:'Your edits and Play are not sent to the session. What the others do still shows here.'});
 const consent=mirrorConsent(mirror);
 if(consent==='waiting')out.push({key:`consent-waiting:${mirror.streamer?.id||''}`,tone:'wait',title:`Waiting for ${name} to allow sharing their ${daw} with you`,
  text:`${name} is being asked in Freestyle Lite on their Mac: they press “Allow” in the bar over their ${daw}, or in the session panel of Freestyle Lite. ${MEANWHILE(daw)}`});
 else if(consent==='declined')out.push({key:`consent-declined:${mirror.streamer?.id||''}`,tone:'warn',title:`${name} chose not to share their ${daw} audio and plug-in windows with you`,
  text:`They can change that in the session panel of Freestyle Lite on their Mac (“Allow”). ${MEANWHILE(daw)}`});
 if(room?.active){
  const queued=Number(room.queued)||0;
  if(room.reconnecting)out.push({key:'room-reconnecting',tone:'wait',title:'Reconnecting to the live session…',
   text:queued?`${queued} ${queued===1?'edit is':'edits are'} kept and will be sent as soon as it is back.`:'Edits you make now are kept and sent as soon as it is back.'});
  else if(room.waiting==='lost'||room.waiting==='retrying')out.push({key:'room-offline',tone:'warn',title:'The live session is offline',
   text:`This page keeps trying to join it again. Until then your edits are saved to the project, but ${daw} does not get them live, and edits made in ${daw} do not show here.`});
  else if(room.waiting==='unavailable')out.push({key:'room-unavailable',tone:'wait',title:'Waiting for the DAW host',
   text:`The project’s live session is not open right now (it ends when the DAW host leaves). This page asks again every 15 seconds and joins as soon as it is back. Your edits are saved to the project meanwhile.`});
  else if(room.waiting==='refused')out.push({key:'room-refused',tone:'warn',title:'This page could not join the live session',
   text:`Freestyle refused it (sign in again, or ask the owner for access), so ${daw} does not get your edits live. Reload the page to try again.`});
 }
 return out;
}

/** The words for a room notice of fl-room.js (`onNotice`) that the person must read, or null for the others. */
export function roomNoticeText(notice){
 if(notice?.kind==='dropped'){
  const what=flRoomKeysLabel(notice.keys),n=new Set(notice.keys||[]).size,verb=n===1&&!/ and /.test(what)?'was':'were';
  if(notice.reason==='viewer')return `Not sent: ${what} ${verb} not applied, because you can view this project but not edit it.`;
  if(notice.reason==='overflow')return `Not sent: too many edits were waiting for the live session, so ${what} ${verb} dropped. Make ${n===1?'it':'them'} again when it is back.`;
  if(notice.reason==='left')return `Not sent: the project was closed before the live session was back, so ${what} ${verb} not applied.`;
  return `Not sent: the live session did not come back in time, so ${what} ${verb} not applied in the DAW. Make ${n===1?'it':'them'} again when it is back.`;
 }
 if(notice?.kind==='refused'){
  // Every edit of the report is named (up to eight): the person may have to make them again.
  const what=notice.keys?.length?flRoomKeysLabel(notice.keys,8):'your last edit',one=!/ and /.test(what);
  if(notice.code==='editor_required')return `Not applied: ${what}. ${FL_ROOM_VIEWER_MESSAGE}`;
  const why=notice.code==='invalid_op'||notice.code==='invalid_value'?`the live session did not accept ${one?'its value':'their values'}`
   :notice.code==='connection_lost'?`the connection dropped before the live session had ${one?'it':'them'}`:`the live session refused ${one?'it':'them'}${notice.code?` (${notice.code})`:''}`;
  return `Not applied: ${what}, because ${why}.${notice.reverted?one?' It was put back here.':' They were put back here.':''}${notice.keys?.length?'':' Edits sent together with it were not applied either.'}`;
 }
 return null;
}

const TONES={wait:'#f6c44b',warn:'#f08a7a',info:'#c9d3cf'};
/** Draws the notices. `update(items)` replaces the standing ones; `alert(text)` adds one that stays until it is
 *  dismissed (at most three). A standing notice can be hidden by the person; it returns when its state does. */
export function installSessionBanner({document:doc=globalThis.document,mount=doc?.body,below=null,maxAlerts=3}={}){
 if(!doc?.createElement||!mount)return{update(){},alert(){},clearAlerts(){},get items(){return[];},stop(){}};
 const box=doc.createElement('div');
 box.className='session-banner';box.setAttribute('role','status');box.setAttribute('aria-live','polite');
 box.style.cssText='position:fixed;left:50%;transform:translateX(-50%);z-index:900;display:none;flex-direction:column;gap:4px;width:min(760px,calc(100vw - 24px));pointer-events:none';box.style.display='none';
 mount.appendChild(box);
 let standing=[],alerts=[],hidden=new Set(),serial=0;
 function row(item,onDismiss){
  const el=doc.createElement('div'),body=doc.createElement('div'),title=doc.createElement('strong'),text=doc.createElement('span'),close=doc.createElement('button');
  el.className='session-banner-item';el.dataset.key=item.key;el.dataset.tone=item.tone;
  el.style.cssText=`display:flex;align-items:flex-start;gap:10px;padding:8px 10px 8px 12px;border:1px solid #1b262d;border-left:4px solid ${TONES[item.tone]||TONES.info};border-radius:3px;background:#27343cf5;color:#dbe3e6;font:12px/17px inherit;box-shadow:0 6px 18px #0008;pointer-events:auto`;
  body.style.cssText='flex:1 1 auto;min-width:0';
  title.textContent=item.title;title.style.cssText=`display:block;color:${TONES[item.tone]||TONES.info};font-weight:700`;
  body.appendChild(title);if(item.text){text.textContent=item.text;body.appendChild(text);}
  close.type='button';close.textContent='×';close.title=item.alert?'Dismiss':'Hide this notice';close.setAttribute('aria-label',close.title);
  close.style.cssText='flex:0 0 auto;width:20px;height:20px;padding:0;border:0;border-radius:2px;background:transparent;color:#9fb0b8;font:16px/18px inherit;cursor:pointer';
  close.onclick=onDismiss;
  el.appendChild(body);el.appendChild(close);return el;
 }
 function paint(){
  const shown=[...alerts,...standing.filter(item=>!hidden.has(item.key))];
  while(box.firstChild)box.removeChild(box.firstChild);
  for(const item of shown)box.appendChild(row(item,()=>{if(item.alert)alerts=alerts.filter(entry=>entry!==item);else hidden.add(item.key);paint();}));
  box.style.display=shown.length?'flex':'none';
  let top=58;try{const edge=below?.getBoundingClientRect?.().bottom;if(Number.isFinite(edge)&&edge>0)top=Math.round(edge)+6;}catch{}
  box.style.top=`${top}px`;
 }
 return{
  update(items){
   const next=Array.isArray(items)?items:[];
   if(JSON.stringify(next)===JSON.stringify(standing))return;
   standing=next;const keys=new Set(next.map(item=>item.key));for(const key of [...hidden])if(!keys.has(key))hidden.delete(key);
   paint();
  },
  alert(text,{tone='warn',title='Not applied'}={}){
   const message=String(text||'').trim();if(!message)return;
   if(alerts.some(item=>item.text===message))return;
   alerts=[{key:`alert-${++serial}`,tone,title,text:message,alert:true},...alerts].slice(0,maxAlerts);paint();
  },
  clearAlerts(){if(alerts.length){alerts=[];paint();}},
  get items(){return[...alerts,...standing.filter(item=>!hidden.has(item.key))];},
  stop(){box.remove();},
 };
}
