/** "Add FL Studio generator": one of FL Studio's own instruments as a new Channel Rack channel, asked for through the
 * project's live room (docs/HOST_CONTRACT.md, "Live DAW room").
 *
 * `cg/<channel>` = `{g: <the instrument as FL names it>, fm: "native"}` on the next free channel index (`ch/count`)
 * makes a desktop member add it. FL then reports the longer rack: `ch/count`, `ch/<channel>/kind`, and `cg/<channel>`
 * with the instrument's state (`st`).
 *
 * That the room took the key says nothing about FL. A name this FL does not have gets no answer and the key stays,
 * and since `flRoomChannelCount` counts every `cg/` key, the next channel the page adds (an audio file dropped on
 * the Playlist too) would get a number FL never reaches. So a request is followed until FL's rack has the channel,
 * and withdrawn when that has not happened in `waitMs`. Only FL's own report is told as "added". */
import {flRoomChannelCount,FL_ROOM_VIEWER_MESSAGE} from './fl-room.js';
import {roomHasFlMember} from './room-transport.js';

export const FL_GENERATOR_WAIT_MS=20_000;
/** From "a plug-in is there" to "it is this one": a desktop sends a channel's kind before its `cg/`. */
export const FL_GENERATOR_SETTLE_MS=5_000;
const CHANNEL_MAX=1000;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=(message,code='fl_generator_invalid')=>Object.assign(new Error(message),{code});
/** `ch/<c>/kind` of the FL generators that are not plug-ins. */
const KINDS={sampler:'sampler','audio clip':'audio','automation clip':'automation',layer:'layer'};
/** Kinds of channel that never have a `cg/` of their own. */
const WITHOUT_GENERATOR=new Set(['sampler','audio','automation']);

/** Why no channel can be asked for now, or null. `room`: `host.dawRoom`, for its roster. */
export function flGeneratorBlockReason({connected=false,viewer=false,room=null}={}){
 if(viewer)return FL_ROOM_VIEWER_MESSAGE;
 if(!connected)return 'The live session is not connected, so FL Studio cannot be asked for a channel now.';
 if(!roomHasFlMember(room))return 'FL Studio is not connected to this session. Open the project in FL Studio first.';
 return null;
}
/** The request for one new channel: `{name, channel, key, value, ops}`. */
export function flGeneratorRequest(state,text){
 const name=typeof text==='string'?text.trim():'';
 if(!name||name.length>128||/[\u0000-\u001f\u007f/\\]/.test(name))throw fail('Use the instrument’s name as FL Studio’s own list shows it.');
 const channel=flRoomChannelCount(state);
 // Another count than FL's own: FL has not taken up a channel somebody just added, so the next index is not known.
 if(state?.['ch/count']!==channel||channel>=CHANNEL_MAX)throw fail('FL Studio is still updating its Channel Rack. Try again in a moment.','fl_generator_rack_busy');
 const key=`cg/${channel}`,value={g:name,fm:'native'};
 return{name,channel,key,value,ops:[[key,value]]};
}
/** What became of a request: 'waiting', 'added' (FL reports the channel), 'listed' (FL reports a plug-in there, and
 * its `cg/` that says which one can still follow), 'taken' (another channel is there) or 'gone' (the room does not
 * have the request). */
export function flGeneratorOutcome(state,made){
 const now=state?.[made.key];
 if(now==null)return'gone';
 if(String(now.g??'').toLowerCase()!==made.name.toLowerCase())return'taken';
 if(typeof now.st==='string')return'added';
 const count=state['ch/count'],kind=state[`ch/${made.channel}/kind`];
 if(!Number.isSafeInteger(count)||count<=made.channel||typeof kind!=='string')return'waiting';
 const wanted=KINDS[made.name.toLowerCase()]??'plugin';
 return kind!==wanted?'taken':kind==='plugin'?'listed':'added';
}
/** Follows one request at a time. `send(ops)` is true only when the connected room took the frame (nothing is queued
 * for later: the index holds only now); `tell(text, ok)` is what the person reads (`ok` false: it was
 * not added, or nobody knows). */
export function createFlGeneratorAdder({getState,getProjectId=()=>null,joined=()=>true,send,tell,later=(fn,ms)=>globalThis.setTimeout(fn,ms),cancel=id=>globalThis.clearTimeout(id),waitMs=FL_GENERATOR_WAIT_MS}={}){
 let made=null,timer=null;
 const done=()=>{const was=made;made=null;if(timer!==null)cancel(timer);timer=null;return was;};
 /** Takes this page's own unanswered key out of the room. 'kept': the room has a channel at that index by now, and
  * the key can be that channel's (an instrument added in Studio gets the same index and the same value): without it
  * no FL would get the instrument. 'stuck': the key is still there as far as this page knows. */
 const withdraw=({key,value,channel})=>{
  const state=getState()??{},now=state[key];if(now==null||!same(now,value))return'withdrawn';
  if(state['ch/count']>channel&&!WITHOUT_GENERATOR.has(state[`ch/${channel}/kind`]))return'kept';
  return send([[key,null]])===true?'withdrawn':'stuck';
 };
 const LEFT={withdrawn:'',kept:' The session has a channel in its place by now, so nothing was taken back.',
  stuck:' The request could not be withdrawn, so FL Studio may still add it.'};
 const told=was=>tell(`FL Studio added ${was.name} as channel ${was.channel+1}.`,true);
 function expire(){
  timer=null;const was=done();if(!was||was.projectId!==getProjectId())return;
  if(joined()&&flGeneratorOutcome(getState(),was)==='listed')return told(was);
  const left=joined()?withdraw(was):'stuck';
  tell(`FL Studio has not confirmed ${was.name} after ${Math.round(waitMs/1000)} seconds. Check the name and FL Studio’s Channel Rack before you try again.${LEFT[left]}`,false);
 }
 return{
  get waiting(){return made!==null;},
  add(text){
   if(made)throw fail(`FL Studio has not answered yet whether it added ${made.name}.`,'fl_generator_waiting');
   const next=flGeneratorRequest(getState(),text);
   if(send(next.ops)!==true)throw fail(`${next.name} was not added: the live session did not take the request. Try again when it is connected.`,'fl_generator_not_sent');
   made={...next,projectId:getProjectId()};timer=later(expire,waitMs);
   tell(`Waiting for FL Studio to add ${next.name}…`,true);
  },
  /** The room changed. `refused`: it put a write of this page back, which the room's own notice tells. */
  room({refused=false}={}){
   if(!made)return;
   if(made.projectId!==getProjectId()){done();return;}
   if(!joined())return;
   const outcome=flGeneratorOutcome(getState(),made);if(outcome==='waiting')return;
   if(outcome==='listed'){if(!made.listed){made.listed=true;cancel(timer);timer=later(expire,FL_GENERATOR_SETTLE_MS);}return;}
   const was=done();
   if(outcome==='added')return told(was);
   if(outcome==='taken'){withdraw(was);return tell(`${was.name} was not added: another channel was added to FL Studio at the same moment. Try again.`,false);}
   if(!refused)tell(`${was.name} was not added: the live session does not have the request any more. Try again.`,false);
  },
 };
}
