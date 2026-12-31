// Which microphone a take uses. The browser's own default is often not a microphone at all (BlackHole, a call app's
// virtual device), so the person is asked at the first take of a tab. Same file in every view.
const TAB='freestyle:record-input',LAST='freestyle:record-input-last';
const VIRTUAL=/blackhole|loopback|soundflower|vb-?(audio|cable)|voicemeeter|\bvirtual\b|aggregate|multi-output|stereo mix|\b(zoom|teams|discord|obs)\w*audio/i;
const read=(store,key)=>{try{const value=JSON.parse(store?.getItem(key)||'null');return value&&typeof value.deviceId==='string'?value:null;}catch{return null;}};
const write=(store,key,value)=>{try{store?.setItem(key,JSON.stringify(value));}catch{}};
/** A browser that does not answer must not keep Record waiting. The question for permission may stay open as long as the person
 * likes; Record pressed again after this time asks anew. */
export const LIST_MS=3000,ASK_AGAIN_MS=5000;
const within=(promise,ms)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>resolve(null),ms);Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});
const storage=name=>{try{return globalThis[name];}catch{return null;}};
export class MicChoice extends EventTarget{
 /** recording: the host's recorder (`inputs()`). use({deviceId,label}): the input for the next takes. */
 constructor({recording,use=()=>{},media=globalThis.navigator?.mediaDevices,tab=storage('sessionStorage'),store=storage('localStorage')}={}){
  super();Object.assign(this,{recording,use,media,tab,store,known:[]});this.input=read(tab,TAB);if(this.input)use(this.input);
 }
 get deviceId(){return this.input?.deviceId||'';}
 get label(){return this.input?.label||'';}
 choose({deviceId='',label=''}={}){
  this.input={deviceId,label};write(this.tab,TAB,this.input);if(deviceId)write(this.store,LAST,this.input);
  this.use(this.input);this.dispatchEvent(new Event('change'));return this.input;
 }
 async list(){
  let rows=[];try{rows=await within(this.recording?.inputs?.(),LIST_MS)||[];}catch{}
  if(!rows.length)try{rows=(await within(this.media?.enumerateDevices?.(),LIST_MS)||[]).filter(row=>row.kind==='audioinput');}catch{}
  return rows;
 }
 /** The real inputs, virtual devices last. "Default" is only another name for one of them. Asks for the microphone when the
  * browser does not name its inputs yet. */
 async inputs({permission=true}={}){
  let rows=await this.list();
  if(permission&&!rows.some(row=>row.label))try{const stream=await this.media.getUserMedia({audio:true});for(const track of stream.getTracks())track.stop();rows=await this.list();}catch{}
  const seen=new Set(),found=rows.filter(row=>row.deviceId&&row.label&&row.deviceId!=='default'&&row.deviceId!=='communications'&&!seen.has(row.deviceId)&&seen.add(row.deviceId)).map(({deviceId,label})=>({deviceId,label,virtual:VIRTUAL.test(label)}));
  return this.known=[...found.filter(row=>!row.virtual),...found.filter(row=>row.virtual)];
 }
 /** Null: record now. Otherwise the inputs to choose from; `last` is the one used before (or null). */
 async question(){
  const rows=await this.inputs();if(!rows.length)return null;
  if(this.deviceId&&rows.some(row=>row.deviceId===this.deviceId))return null;
  if(rows.length===1){this.choose(rows[0]);return null;}
  const before=read(this.store,LAST),last=before&&(rows.find(row=>row.deviceId===before.deviceId)||rows.find(row=>row.label===before.label))||null;
  return{inputs:rows,last};
 }
 /** Rows for a view's own menu: [label, mark, action]. */
 rows(inputs=this.known,{last=null,then=()=>{}}={}){
  return inputs.map(row=>[row.label,row.deviceId===this.deviceId||!this.deviceId&&row.deviceId===last?.deviceId?'✓':'',()=>{this.choose(row);then(row);}]);
 }
}
const under=button=>{const box=button.getBoundingClientRect();return{clientX:box.left,clientY:box.bottom+6,target:button,preventDefault(){},stopPropagation(){}};};
/** Record was pressed. True: record now. False: the question is open in the view's own `menu`; its answer calls `start`. */
export async function microphoneReady(choice,{menu,button,start,now=()=>Date.now()}){
 if(!choice)return true;if(choice.asking&&now()-choice.asking.at<ASK_AGAIN_MS)return false;
 const asking=choice.asking={at:now()};try{
  const question=await choice.question();if(choice.asking!==asking)return false;if(!question)return true;
  menu(under(button),[{label:'Record with which microphone?',disabled:true},...choice.rows(question.inputs,{last:question.last,then:start})]);return false;
 }finally{if(choice.asking===asking)choice.asking=null;}
}
/** The inputs at any time, below `button`. */
export async function microphoneMenu(choice,{menu,button}){
 const inputs=await choice.inputs();
 menu(under(button),[{label:'Microphone',disabled:true},...inputs.length?choice.rows(inputs):[{label:'No microphone found',disabled:true}]]);
}
