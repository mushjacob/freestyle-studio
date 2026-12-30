/** Freestyle saves a new project's first sounds for some seconds after it opens: tracks first, then the pattern on the playlist.
 * Resolves true once that is over: something is on the playlist, or a project with a track has not changed for `quietMs`.
 * False: the project was left, or it still has no track. `read` returns the saved project. */
export async function newProjectSaved(read,{current=()=>true,wait=ms=>new Promise(done=>setTimeout(done,ms)),now=()=>performance.now(),quietMs=2500,timeoutMs=15000}={}){
 const end=now()+timeoutMs;let mark=null,since=now();
 for(;;){
  const project=await read();if(!current())return false;const count=key=>Array.isArray(project?.[key])?project[key].length:0;
  if(count('lanes')&&(count('placements')||count('clips')))return true;
  const next=['lanes','patterns','placements','clips'].map(count).join();if(next!==mark){mark=next;since=now();}else if(now()-since>=quietMs)return count('lanes')>0;
  if(now()>=end)return false;await wait(350);if(!current())return false;
 }
}
