/** FL Studio's recording workflow around Freestyle's recorder (host-recording.js):
 *  - Record asks "What would you like to record?" (Shift+click brings it back after "Don't show this in the future").
 *  - A mixer track's input picker chooses the microphone and arms the track; its disk arms it alone.
 *  - With the popup off, Record only arms: Play starts the take. Over a playing song it starts at once.
 *  Audio lands in the Playlist as an audio clip on the armed track's lane. */
const POPUP_KEY='vegetable:record-popup-off';
export const FL_RECORD_CHOICES=Object.freeze([
 {id:'audio',label:'Audio, into the playlist as an audio clip',filter:{audio:true,notes:false,automation:false}},
 {id:'score',label:'Notes and automation',filter:{audio:false,notes:true,automation:true}},
 {id:'everything',label:'Everything',filter:{audio:true,notes:true,automation:true}},
]);
/** What a Record press does before anything is recorded. */
export function flRecordPress({popup,playing,waiting,go=false,force=false}){
 if(go)return'start';
 if(popup||force)return'ask';
 if(playing)return'start';
 return waiting?'disarm':'arm';
}
export class FlRecord{
 constructor({storage=globalThis.localStorage,dialog,listInputs=async()=>[],setInput=()=>{},choice=null,onChange=()=>{}}={}){
  Object.assign(this,{storage,dialog,listInputs,setInput,onChange});this.waiting=false;this.armed=null;this.projectId=null;this.inputs=[];this.deviceId=choice?.deviceId||'';this.choice=choice;
  choice?.addEventListener('change',()=>{this.deviceId=choice.deviceId;if(choice.known.length)this.inputs=choice.known;this.onChange();});
 }
 get popup(){try{return this.storage?.getItem(POPUP_KEY)!=='1';}catch{return true;}}
 set popup(on){try{this.storage?.setItem(POPUP_KEY,on?'0':'1');}catch{}}
 /** Another project has other tracks. */
 scope(projectId){if(this.projectId===projectId)return;this.projectId=projectId;this.armed=null;this.waiting=false;}
 arm(laneId){this.armed=laneId||null;this.onChange();}
 toggleArm(laneId){this.arm(this.armed===laneId?null:laneId);return this.armed===laneId;}
 wait(on){if(this.waiting===!!on)return;this.waiting=!!on;this.onChange();}
 async refreshInputs(){if(this.choice)return this.inputs=await this.choice.inputs({permission:false});const inputs=await this.listInputs().catch(()=>[]);this.inputs=inputs.filter(item=>item.deviceId&&item.deviceId!=='default');if(this.deviceId&&!this.inputs.some(item=>item.deviceId===this.deviceId))this.choose('');return this.inputs;}
 choose(deviceId){if(this.choice&&deviceId){this.choice.choose(this.inputs.find(item=>item.deviceId===deviceId)||{deviceId});return;}this.deviceId=deviceId||'';this.setInput({deviceId:this.deviceId});}
 inputName(laneId){if(this.armed!==laneId)return'(none)';return this.inputs.find(item=>item.deviceId===this.deviceId)?.label||this.choice?.label||'Default microphone';}
 /** FL's input picker: choosing an input arms the track, (none) disarms it. */
 inputItems(laneId){
  const armed=this.armed===laneId,pick=deviceId=>()=>{this.choose(deviceId);this.arm(laneId);};
  return[['(none)',armed?'':'●',()=>this.arm(null)],null,...this.choice&&this.inputs.length?[]:[['Default microphone',armed&&!this.deviceId?'●':'',pick('')]],...this.inputs.map(item=>[item.label||'Microphone',armed&&item.deviceId===this.deviceId?'●':'',pick(item.deviceId)])];
 }
 /** Resolves with the chosen filter, or null when closed. */
 ask(){
  return new Promise(resolve=>{
   const box=this.dialog('What would you like to record?',`<div class="fl-record-choices">${FL_RECORD_CHOICES.map(item=>`<button type="button" data-record-choice="${item.id}">${item.label}</button>`).join('')}</div><label class="fl-record-hide"><input type="checkbox"> Don't show this in the future</label>`);
   const hide=box.querySelector('input');let filter=null;hide.checked=!this.popup;
   for(const button of box.querySelectorAll('[data-record-choice]'))button.onclick=()=>{filter=FL_RECORD_CHOICES.find(item=>item.id===button.dataset.recordChoice).filter;this.popup=!hide.checked;box.close();resolve(filter);};
   box.addEventListener('close',()=>resolve(filter));box.querySelector('[data-record-choice]').focus?.();
  });
 }
 /** The arm disk on a mixer strip that is a Freestyle track. */
 decorateStrip(strip,row,{enabled=()=>true}={}){
  if(row?.kind!=='lane'||!['audio','vocal','guitar'].includes(row.laneKind))return null;
  const on=this.armed===row.id,button=strip.ownerDocument.createElement('button');button.type='button';button.className='strip-arm';button.classList.toggle('on',on);
  button.setAttribute('aria-pressed',String(on));button.title=on?'Armed for recording · click to disarm':'Arm for recording';button.setAttribute('aria-label',`Arm ${row.name||'track'} for recording`);button.disabled=!enabled();
  button.addEventListener('click',event=>{event.stopPropagation();this.toggleArm(row.id);});strip.append(button);return button;
 }
}
