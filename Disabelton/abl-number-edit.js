// Focus survives Enter and switching apps. Protect only an unfinished edit.
const drafts=new WeakSet();
export function watchNumber(input,refresh){
 input.addEventListener('input',()=>drafts.add(input));
 input.addEventListener('change',()=>drafts.delete(input));
 input.addEventListener('blur',()=>{drafts.delete(input);refresh();});
}
export function reflectNumber(input,value){
 if(!drafts.has(input)&&input.valueAsNumber!==value)input.value=value;
}
