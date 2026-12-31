/** A write that Freestyle could not answer (a server is restarting, the connection broke) is sent again with the same
 * Idempotency-Key, so a short outage neither loses an edit nor blocks Undo. The API keeps the answer of a finished write for its key:
 * a repeat gets that answer and nothing runs twice. After a 500 a repeat really runs again, so only writes that set a value are
 * repeated then. Playing, recording, previews and live input belong to their moment and are never repeated.
 * Too many requests (429): nothing was done, so the same request goes out again after the pause Freestyle asks for. That holds for reads of
 * the saved project, too: an edit or an Undo that cannot read what it has saved would count as uncertain. */
export const REPEAT_DELAYS_MS=[2000,5000,15000,30000,30000,30000,30000,30000];
/** Pauses while the engine still loads the clips an edit is about: right after an Undo has brought one back. */
export const LOADING_CLIPS_MS=[400,800,1500,2500,4000,6000];
/** Refused only because of that. Nothing was written, so the same edit goes out again, with a key of its own. */
export const clipsLoading=(operationId,status,data)=>{const lanes=data?.error?.details?.skipped_lanes;return operationId==='editTimeRange'&&status===400&&Array.isArray(lanes)&&lanes.length>0&&lanes.every(lane=>lane?.reason==='clips_not_loaded');};
/** Pauses after a 429; a longer `Retry-After` counts. A little random time keeps several requests from coming back together. */
export const BUSY_DELAYS_MS=[1000,3000,8000],BUSY_SPREAD_MS=400;
const SAVED=/^(?:getProject|getPattern|getPatternPlacement|list(?:Lanes|Clips|Patterns|PatternPlacements|Buses))$/;
let repeating=0;
/** True from the first failure of a write that is sent again until it has its answer. */
export const writesRepeating=()=>repeating>0;
const MOMENT=/^(?:engine_)?(?:play|pause|seek|start|stop|launch|preview|audition|listen|send(?:_|Midi|Bus|Plugin|Engine|Live|Monitor)|open|close|release|all_notes|transport|live|render|mix_check|audit|song_brief|detect|compose|refine|reload|resync|unload|mozart|setAudioMonitor|set_speaker|set_metronome)/;
const VALUE=new Set(['PATCH','PUT']);
/** Which failures of this operation may be repeated: null (none) or a list of statuses. `operation` comes from the API specification. */
export function repeatable(operation,id=operation?.operationId){
 if(operation?.method==='GET')return SAVED.test(id||'')?[429]:null;
 if(!operation||['HEAD','OPTIONS'].includes(operation.method)||MOMENT.test(id||''))return null;
 const keyed=(operation.parameters||[]).some(item=>item.in==='header'&&String(item.name||'').toLowerCase()==='idempotency-key');
 if(!keyed&&id!=='setFlInsertMix')return null;
 return VALUE.has(operation.method)?[429,500,502,503,504]:[429,502,503,504];
}
/** Milliseconds until the next try, or null when the answer counts. `refused`: Freestyle named a reason of its own, which has its own handling. */
export function repeatDelay({statuses,status,code=null,attempt,retryAfterSec=null,refused=false}){
 if(!statuses||attempt>=REPEAT_DELAYS_MS.length||refused)return null;
 if(status===429&&statuses.includes(429))return attempt<BUSY_DELAYS_MS.length?Math.min(60000,Math.max(BUSY_DELAYS_MS[attempt],Number(retryAfterSec)*1000||0))+Math.round(Math.random()*BUSY_SPREAD_MS):null;
 // A repeat can meet the first try still running.
 if(status===409&&code==='idempotency_in_progress'&&attempt>0)return Math.min(30000,Math.max(1000,Number(retryAfterSec)*1000||REPEAT_DELAYS_MS[attempt]));
 return statuses.includes(status)?REPEAT_DELAYS_MS[attempt]:null;
}
/** `send(payload,options)` with repeats. It resolves with {status,data,headers} or throws an error with `status` and `data`. */
export function withRepeats(send,{operationOf,createKey,refused=()=>false,log=()=>{},sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 return async(payload,options={})=>{
  const statuses=repeatable(operationOf(payload?.operationId),payload?.operationId);if(!statuses)return send(payload,options);
  const reads=operationOf(payload.operationId).method==='GET',kept=reads?payload:{...payload,idempotencyKey:payload.idempotencyKey??createKey()},deletes=operationOf(payload.operationId).method==='DELETE',loading=[...LOADING_CLIPS_MS];let again=false;
  try{for(let attempt=0;;attempt++){
   let result=null,failure=null;try{result=await send(kept,options);}catch(error){failure=error;}
   const status=failure?failure.status:result.status,code=(failure||result).data?.error?.code??null;
   if(loading.length&&!options?.signal?.aborted&&clipsLoading(kept.operationId,status,(failure||result).data)){const wait=loading.shift();log({operationId:kept.operationId,status,code:'clips_not_loaded',attempt:attempt+1,waitMs:wait});if(!again&&!reads){again=true;repeating++;}await sleep(wait);kept.idempotencyKey=createKey();attempt--;continue;}
   // The first try deleted it, only its answer was lost.
   if(deletes&&attempt>0&&status===404&&!failure)return{...result,status:200,data:{ok:true,applied:true}};
   const wait=failure&&!['studio_unreachable','invalid_studio_response'].includes(code)?null:repeatDelay({statuses,status,code,attempt,retryAfterSec:result?.headers?.['Retry-After'],refused:!!result&&refused(result)});
   if(wait===null||options?.signal?.aborted){if(failure)throw failure;return result;}
   log({operationId:kept.operationId,status,code,attempt:attempt+1,waitMs:wait});if(!again&&!reads){again=true;repeating++;}await sleep(wait);
   if(options?.signal?.aborted){if(failure)throw failure;return result;}
  }}finally{if(again)repeating--;}
 };
}
