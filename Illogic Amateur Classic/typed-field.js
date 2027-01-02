/** A number somebody is typing belongs to them: a read of the project, or what someone else changed, does not write over it halfway ("14" on the way
 * to 140 became 97, and the last 0 made 970 of it). It counts once it is committed: Enter, or leaving the field. Escape, leaving the field
 * empty, and leaving it as it was show the saved value (`saved()`) again. */
export function typedField(input,{saved}){
 const doc=input?.ownerDocument??globalThis.document,view=doc?.defaultView??globalThis.window;let typing=false;
 const show=value=>{const text=String(value);if(input.value!==text)input.value=text;};
 if(input){
  input.addEventListener('input',()=>{typing=true;});
  // Before every other listener of the field: an empty field is no tempo.
  view.addEventListener('change',event=>{if(event.target!==input)return;typing=false;if(String(input.value).trim()===''){event.stopImmediatePropagation();show(saved());}},true);
  // Another window in front is a blur too, but the field is still the active one: what was typed stays, and typing goes on.
  input.addEventListener('blur',()=>{if(typing&&doc.activeElement!==input){typing=false;show(saved());}});
  input.addEventListener('keydown',event=>{if(event.key!=='Escape'||!typing)return;typing=false;event.preventDefault();event.stopPropagation();show(saved());input.blur();},true);
 }
 return{
  get typing(){return typing&&doc.activeElement===input;},
  /** The value was taken without the field's own change event (a step, a tap). */
  done(){typing=false;},
  /** What the project says. False: somebody is typing, it is left alone. */
  show(value){if(!input||this.typing)return false;show(value);return true;}
 };
}
