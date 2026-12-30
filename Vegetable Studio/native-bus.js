/** Does this project's engine run Freestyle's own effects on a bus, Master included?
 * listBusPlugins answers `nativeEffectsSupported:true` when it does. Missing or false: those effects stay closed there. */
const answers=new Map(),ASK_AGAIN_MS=30000;
const keyOf=(projectId,busId)=>JSON.stringify([projectId,busId]);
export const nativeBusEffects=(projectId,busId)=>answers.get(keyOf(projectId,busId))?.yes===true;
/** `read` resolves to the listBusPlugins reply. A yes is kept, a no is asked again after 30 s. Never throws: no answer changes nothing. */
export function askNativeBusEffects(projectId,busId,read,now=Date.now){
 const key=keyOf(projectId,busId),known=answers.get(key);
 if(known?.yes)return Promise.resolve(true);
 if(known?.asking)return known.asking;
 if(known&&now()-known.at<ASK_AGAIN_MS)return Promise.resolve(false);
 const asking=(async()=>{let yes=false;try{yes=(await read())?.nativeEffectsSupported===true;}catch{}answers.set(key,{yes,at:now()});return yes;})();
 answers.set(key,{yes:false,at:now(),asking});return asking;
}
/** These two rewrite the clips of a track. A bus has none, so Freestyle refuses them there. */
const CLIP_EFFECTS=new Set(['native-reverse','native-normalize']);
export const clipOnlyEffect=id=>CLIP_EFFECTS.has(id);
