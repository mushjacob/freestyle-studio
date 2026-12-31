/** A history step that Freestyle refused because the project has moved on (412): nothing was written. Freestyle goes on writing for a
 * moment after a take, an import or a new track, and other people save too: the step reads the project again and is sent again, a
 * little later each time. When that does not help, the step was not applied and the Undo list stays as it is. */
export const MOVED_ON_WAITS_MS=[0,250,700,1500,3000];
export const movedOn=error=>Number(error?.status)===412&&error.operationUncertain!==true&&error.operationCommitted!==true;
/** `send()` once, and again after `again(error)`, which reads the project and checks that the step still fits. */
export async function onMovingRevision(send,again,{waits=MOVED_ON_WAITS_MS,stale=movedOn,pause=ms=>new Promise(done=>setTimeout(done,ms))}={}){
 for(let tries=0;;tries++)try{return await send();}
 catch(error){
  if(!stale(error,tries))throw error;if(tries>=waits.length)throw Object.assign(error,movedOn(error)?{historyTransient:true,explicitRejection:true}:{});
  if(waits[tries])await pause(waits[tries]);await again(error);
 }
}
/** The places where two saved projects differ, without their values: for the log. */
export function changedPaths(before,after,{limit=12}={}){
 const found=[],object=value=>!!value&&typeof value==='object',walk=(a,b,path)=>{
  if(found.length>=limit||JSON.stringify(a)===JSON.stringify(b))return;if(!object(a)||!object(b)){found.push(path||'/');return;}
  for(const key of new Set([...Object.keys(a),...Object.keys(b)]))walk(a[key],b[key],path+'/'+key);
 };walk(before,after,'');return found;
}
