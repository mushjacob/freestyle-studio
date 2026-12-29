/** The Channel rack's step grid. As in FL Studio the steps fill the window however wide it is: the ones past the
 * pattern's length are dimmed, and switching one on lengthens the pattern to the end of that bar. Only the bars in
 * sight are drawn; the scroll range always reaches two bars further, up to the longest pattern Freestyle saves.
 * Pure: no DOM, no I/O. */
export const BAR=16,PITCH=16,GAP=4,SPARE=2*BAR,MAX_STEPS=64*BAR,LINKED_STEPS=64;
const bars=steps=>Math.ceil(steps/BAR-1e-9)*BAR,clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

/** Whole steps that fit in `width` pixels; never less than one bar. */
export function gridColumns(width){return clamp(Math.floor((Number(width)+GAP)/PITCH)||0,BAR,MAX_STEPS);}
/** What to draw: `first` is the leftmost step in sight, `from`..`to` whole bars around the window (the grey and red
 * groups repeat every 8 steps), `range` the scroll length. */
export function gridView({steps=BAR,columns=BAR,first=0}={}){
 const at=clamp(Math.trunc(first)||0,0,MAX_STEPS-columns),end=at+columns;
 return{steps,columns,first:at,from:Math.floor(at/BAR)*BAR,to:Math.min(MAX_STEPS,bars(end)),range:Math.min(MAX_STEPS,Math.max(bars(steps),end)+SPARE)};
}
/** A complete row of `length` cells; lit cells past it are kept. */
export function fitRow(steps,length){let last=0;(steps||[]).forEach((value,index)=>{if(value)last=index+1;});return Array.from({length:Math.max(BAR,length,last)},(_,index)=>steps?.[index]||false);}
/** The pattern length after a rack edit. `lit` is the last step it switched on (-1: none) and `removed` tells that it
 * switched one off. FL's automatic length ends with the last bar that has data; Freestyle saves a length, so only what
 * the rack itself added (`auto`: {base, grown: lengths}) is taken back, never a length the person chose. */
export function lengthAfter({length,lit=-1,removed=false,contentEnd=0,auto=null}){
 if(lit>=length)return Math.min(MAX_STEPS,bars(lit+1));
 return removed&&auto?.grown.includes(length)?Math.min(length,Math.max(bars(auto.base),bars(contentEnd))):length;
}
/** `steps` with everything from `limit` on as it was `before`. */
export function keepFarSteps(steps,before,limit){if(steps.length<=limit&&!(before?.length>limit))return steps;const next=steps.slice(0,limit);for(let index=limit;index<Math.max(steps.length,before?.length??0);index++)next[index]=before?.[index]||false;return next;}
