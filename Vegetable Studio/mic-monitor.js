// Local sidetone only. Never open an input or connect to the recording or room mix.
let enabled=false,active;
export function micMonitorEnabled(){return enabled;}
export function toggleMicMonitor(){
 enabled=!enabled;
 active?.update();
 return enabled;
}
export function monitorTake(context,stream,report){
 active?.close();
 let source,gain;
 function disconnect(){
  try{gain?.disconnect();}catch{}
  try{source?.disconnect();}catch{}
  source=gain=null;
 }
 function update(){
  disconnect();
  if(!enabled)return;
  try{
   source=context.createMediaStreamSource(stream);
   gain=context.createGain();
   gain.gain.value=.25;
   source.connect(gain);
   gain.connect(context.destination);
   if(context.state==='suspended'){
    const pending=gain;
    context.resume().catch(()=>{if(gain===pending)unavailable();});
   }
  }catch{unavailable();}
 }
 function unavailable(){
  disconnect();
  enabled=false;
  report('Headphone monitoring unavailable. Microphone recording continues.');
 }
 function close(){
  disconnect();
  if(active?.close===close)active=null;
 }
 active={update,close};
 update();
 return close;
}
