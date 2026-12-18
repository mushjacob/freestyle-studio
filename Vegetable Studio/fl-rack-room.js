// FL's Channel Rack controls are global across patterns. Only use verified
// channel numbers and native values. Mixer strip gain and source gain differ.
export function bindRoomRack({row,channel,name,read,send,editable,interaction,report,options}){
 const key='ch/'+channel+'/',initial=read();
 if(!initial||!Number.isSafeInteger(channel)||channel<0)return null;
 const control=field=>key+field;
 const value=field=>read()?.[control(field)];
 const bound=()=>{
  const state=read();
  return state&&state[key+'name']===initial[key+'name']&&state[key+'kind']===initial[key+'kind']&&row.isConnected;
 };
 const led=row.querySelector('.channel-enable');
 let gesture=null,lastAt=0,destroyed=false;
 const knobs=['pan','vol'].map(field=>{
  const button=row.querySelector(field==='pan'?'.pan':'.volume'),min=field==='pan'?-1:0;
  const label=name+(field==='pan'?' pan':' volume');
  button.style.touchAction='none';button.setAttribute('role','slider');
  button.setAttribute('aria-label',label);button.setAttribute('aria-valuemin',String(min));
  button.setAttribute('aria-valuemax','1');button.setAttribute('aria-orientation','vertical');
  function paint(n){
   button.style.setProperty('--rotation',((n-min)/(1-min)*260-130)+'deg');
   button.setAttribute('aria-valuenow',String(n));
   button.setAttribute('aria-valuetext',Math.round(n*100)+'%');
   button.title=label+' · '+Math.round(n*100)+'%';
  }
  const knob={button,min,field,paint,label,reset:field==='pan'?0:.78125};
  button.onpointerdown=e=>{
   if(button.disabled||gesture||![0,1].includes(e.button))return;
   e.preventDefault();e.stopPropagation();
   if(e.altKey||e.button===1){write(field,knob.reset);return;}
   button.setPointerCapture(e.pointerId);
   gesture={knob,pointerId:e.pointerId,y:e.clientY,before:value(field),at:value(field)};
   lastAt=0;interaction(widget,true);
  };
  button.onpointermove=e=>{
   if(!gesture||gesture.pointerId!==e.pointerId||gesture.knob!==knob)return;
   const delta=(gesture.y-e.clientY)*(1-min)/(e.shiftKey?1200:160);
   const n=Math.round(Math.max(min,Math.min(1,gesture.before+delta))*10000)/10000;
   gesture.at=n;paint(n);
   if(performance.now()-lastAt>=32){lastAt=performance.now();write(field,n);}
  };
  button.onpointerup=e=>{if(gesture?.pointerId===e.pointerId)finish(true);};
  button.onlostpointercapture=button.onpointercancel=e=>{if(gesture?.pointerId===e.pointerId)finish(false);};
  button.ondblclick=()=>write(field,knob.reset);
  button.onkeydown=e=>{
   const step=e.shiftKey ? .001 : .01;
   const delta={ArrowDown:-step,ArrowLeft:-step,ArrowRight:step,ArrowUp:step}[e.key];
   if(delta==null&&e.key!=='Home'&&e.key!=='End')return;
   e.preventDefault();e.stopPropagation();
   write(field,delta==null?(e.key==='Home'?min:1):Math.max(min,Math.min(1,value(field)+delta)));
  };
  button.oncontextmenu=e=>{e.preventDefault();if(!button.disabled)options(e,knob,()=>value(field),n=>write(field,n));};
  return knob;
 });
 function finish(commit){
  if(!gesture)return;
  const {knob,at,pointerId}=gesture;gesture=null;
  if(knob.button.hasPointerCapture?.(pointerId))knob.button.releasePointerCapture(pointerId);
  interaction(widget,false);
  if(commit)write(knob.field,at);
  sync();
 }
 const mutable=()=>!destroyed&&bound()&&editable(widget);
 function write(field,n){
  if(!mutable()||!Number.isFinite(n)||n<(field==='pan'?-1:0)||n>1||value(field)==null)return;
  try{if(value(field)!==n)send([[control(field),n]]);}
  catch(error){finish(false);report(error);}
  sync();
 }
 function sync(){
  if(destroyed)return;
  const ready=mutable(),mute=value('mute');
  led.disabled=!ready||![true,false,0,1].includes(mute);
  led.classList.toggle('off',!!mute);
  led.setAttribute('aria-pressed',String(!!mute));
  led.setAttribute('aria-disabled',String(led.disabled));
  for(const knob of knobs){
   const n=value(knob.field);
   knob.button.disabled=!ready||!Number.isFinite(n);
   if(gesture?.knob!==knob&&Number.isFinite(n))knob.paint(n);
  }
 }
 led.title='Mute '+name+' · right-click to solo';
 led.setAttribute('aria-label','Mute '+name);
 led.onclick=()=>{if(!led.disabled)write('mute',value('mute')?0:1);};
 const widget={get gesture(){return gesture;},sync,cancel:()=>finish(false),destroy(){finish(false);destroyed=true;}};
 sync();return widget;
}
