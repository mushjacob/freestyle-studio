/** A click counts even when the view draws the button again between press and release (a change was saved, an Undo step was shown):
 * the browser sends no click then, because the pressed element is gone. The same button in the same place gets it instead. */
const BUTTON='button,[role=button],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option],[role=tab],summary,a[href]';
const key=element=>JSON.stringify([element.tagName,element.id,element.getAttribute('aria-label'),{...element.dataset},String(element.textContent||'').replace(/\s+/g,' ').trim()]);
export const CLICK_SLOP_PX=6;
/** The click the browser would have sent. `detail:1`: a mouse click; 0 is a key, which some buttons that act on the press take for a second one. */
function send(element,{clientX,clientY,altKey=false,ctrlKey=false,metaKey=false,shiftKey=false}){
 const Click=element.ownerDocument?.defaultView?.MouseEvent||globalThis.MouseEvent;
 element.dispatchEvent(new Click('click',{bubbles:true,cancelable:true,composed:true,detail:1,clientX,clientY,altKey,ctrlKey,metaKey,shiftKey}));
}

export function keepClicks(doc,{later=run=>setTimeout(run,0)}={}){
 let press=null,clicks=0;
 const down=event=>{const element=event.button===0&&event.isPrimary!==false?event.target?.closest?.(BUTTON):null;press=element?{element,key:key(element),x:event.clientX,y:event.clientY}:null;};
 const up=event=>{
  const was=press;press=null;if(!was||was.element.isConnected||Math.hypot(event.clientX-was.x,event.clientY-was.y)>CLICK_SLOP_PX)return;const seen=clicks;
  later(()=>{if(clicks!==seen)return;const element=doc.elementFromPoint(event.clientX,event.clientY)?.closest?.(BUTTON);if(element&&!element.disabled&&key(element)===was.key)send(element,event);});
 };
 const click=()=>{clicks++;},cancel=()=>{press=null;};
 doc.addEventListener('pointerdown',down,true);doc.addEventListener('pointerup',up,true);doc.addEventListener('click',click,true);doc.addEventListener('pointercancel',cancel,true);
 return()=>{doc.removeEventListener('pointerdown',down,true);doc.removeEventListener('pointerup',up,true);doc.removeEventListener('click',click,true);doc.removeEventListener('pointercancel',cancel,true);};
}
