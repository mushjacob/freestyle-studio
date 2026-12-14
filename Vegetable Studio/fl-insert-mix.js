/** FL mixer inserts of an FL-shaped project: the saved write and the project patch that follows it.
 *
 * `PATCH /api/v1/projects/{id}/daw/inserts/{n}` (operation `setFlInsertMix`, n 0..125) takes
 * `{volume?: 0..4, pan?: -1..1, muted?: boolean}`, publishes `mx/<n>/vol|pan|mute` to the project's live room (so FL
 * Studio moves its fader) and answers `{insert, volume, pan, muted}`. Insert 0 is FL's Master strip: its pan and mute
 * go here; its volume is the project's master gain, which the master strip writes with `PUT /master/gain`.
 *
 * The request goes through `host.apiFetch` (docs/HOST_CONTRACT.md): the operation is in the published OpenAPI but
 * not in this view's generated client yet.
 */
export const FL_INSERT_FIELDS=Object.freeze({gain:'volume',pan:'pan',mute:'muted'});
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const fail=(message,code,extra={})=>Object.assign(new Error(message),{code},extra);

/** The request body for one control, or a thrown `studio_mixer_invalid_input`. */
export function flInsertBody(control,value){
 const field=FL_INSERT_FIELDS[control];
 if(!field)throw fail('FL Studio inserts take volume, pan and mute from the browser.','studio_mixer_invalid_input');
 if(control==='mute'){if(typeof value!=='boolean')throw fail('Mute is on or off.','studio_mixer_invalid_input');return{[field]:value};}
 const [min,max]=control==='gain'?[0,4]:[-1,1];
 if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw fail('The mixer value is outside FL Studio’s range.','studio_mixer_invalid_input');
 return{[field]:value};
}
export function flInsertNumber(target){
 const insert=typeof target?.id==='string'&&/^(0|[1-9]\d{0,2})$/.test(target.id)?Number(target.id):target?.insert;
 if(target?.kind!=='flInsert'||!Number.isSafeInteger(insert)||insert<0||insert>125)throw fail('Choose an FL Studio insert (Master or 1 to 125).','studio_mixer_invalid_input');
 return insert;
}
/** One saved insert write. Resolves `{insert, volume, pan, muted, status}` (the server's answer). */
export async function setFlInsertMix({apiFetch,projectId,target,control,value,signal}={}){
 if(typeof apiFetch!=='function')throw fail('This Freestyle host cannot reach the FL Studio mixer.','fl_insert_unavailable');
 if(typeof projectId!=='string'||!projectId)throw fail('Open a project first.','no_project');
 const insert=flInsertNumber(target),body=flInsertBody(control,value);
 let response;
 try{response=await apiFetch(`/api/v1/projects/${encodeURIComponent(projectId)}/daw/inserts/${insert}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),...(signal?{signal}:{})});}
 catch(error){throw fail(error?.message||'The FL Studio mixer request did not complete.','fl_insert_request_failed',{cause:error,operationUncertain:true});}
 let data=null;try{data=await response.json();}catch{data=null;}
 if(!response.ok){const detail=record(data?.error)?data.error:{};throw fail(detail.message||`Freestyle refused the FL Studio mixer change (${response.status}).`,detail.code||`http_${response.status}`,{status:response.status});}
 const answer=record(data?.response)?data.response:data;
 if(!record(answer)||answer.insert!==insert)throw fail('Freestyle answered for another insert.','fl_insert_invalid_result',{operationUncertain:true});
 return{insert,volume:answer.volume??null,pan:answer.pan??null,muted:answer.muted??null,status:response.status};
}
/** Write the server's answer into the project's `dawView.inserts` (a new array; the entry is added when FL had not
 * listed the insert). Returns true when something changed. Null fields of the answer leave the saved value alone. */
export function applyFlInsertAnswer(rawProject,answer){
 const view=rawProject?.dawView;if(!record(view)||view.daw!=='fl'||!Array.isArray(view.inserts)||!record(answer)||!Number.isSafeInteger(answer.insert))return false;
 const index=view.inserts.findIndex(entry=>entry?.insert===answer.insert),before=index>=0?view.inserts[index]:{insert:answer.insert,name:`Insert ${answer.insert}`,laneId:null,laneIds:[],volume:null,pan:null,muted:null},after={...before};
 for(const field of ['volume','pan','muted'])if(answer[field]!==null&&answer[field]!==undefined)after[field]=answer[field];
 if(JSON.stringify(after)===JSON.stringify(before)&&index>=0)return false;
 const inserts=view.inserts.slice();if(index>=0)inserts[index]=after;else{inserts.push(after);inserts.sort((a,b)=>a.insert-b.insert);}
 view.inserts=inserts;return true;
}
