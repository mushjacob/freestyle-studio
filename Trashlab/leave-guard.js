/** Closing the page while something is not saved yet asks first, so that no edit is lost without a word. Whatever else shuts the view
 * down on `beforeunload` waits for the answer: someone who stays goes on in a view that still works. */
export function askBeforeLeaving(unsaved,{target=globalThis}={}){
 const ask=event=>{let open=false;try{open=!!unsaved();}catch{}if(!open)return;event.preventDefault();event.stopImmediatePropagation();try{event.returnValue='unsaved';}catch{}};
 target.addEventListener('beforeunload',ask,{capture:true});return()=>target.removeEventListener('beforeunload',ask,{capture:true});
}
/** Work that belongs to no list of its own and is lost with the page: a take that is being saved. `during(promise)` returns the promise. */
export function createSaving(){let open=0;return{get any(){return open>0;},during(work){open++;const end=()=>{open--;};Promise.resolve(work).then(end,end);return work;}};}
