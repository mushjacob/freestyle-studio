import {duplex,takeMicrophone} from './microphone-session.js';
// Capture a finite, mono PCM take for the same verified media path as a WAV drop.
// No native input routing or recording plug-in required.
let current;
// Browser WAV takes use the reliable mirror channel. Native FL recording
// has its own permission and transport protocol. Only a received hello
// without the capability identifies a legacy host.
function requestTake(controller,connection,badge,signal){
 const mirror=controller.mirror;
 return new Promise((resolve,reject)=>{
  let timer,take,settled=false;
  function finish(reason,cancel=false){
   if(settled)return;
   settled=true;
   clearTimeout(timer);off();signal.removeEventListener('abort',abort);
   if(cancel&&take&&mirror.session===connection)mirror.sendMessage({t:'browser-take',take,action:'cancel'});
   if(reason)reject(Error(reason));else resolve();
  }
  function abort(){finish('Recording cancelled.',true);}
  function hello(message){
   if(message.caps?.browserTake!==true)return finish();
   if(!globalThis.crypto?.randomUUID)return finish('Recording requires a secure browser connection.');
   clearTimeout(timer);
   take=crypto.randomUUID();
   badge.textContent='Waiting for host approval · Cancel';
   timer=setTimeout(()=>finish('Recording approval timed out.',true),35000);
   if(!mirror.sendMessage({t:'browser-take',take,action:'request'}))finish('Unable to request recording approval.');
  }
  const off=mirror.on('message',message=>{
   if(mirror.session!==connection)return finish('The recording session changed.');
   if(!take&&message.t==='hello')return hello(message);
   if(!take||message.t!=='browser-take'||message.take!==take)return;
   if(message.action==='approved')finish();
   if(message.action==='declined')finish('The host declined recording.');
  });
  signal.addEventListener('abort',abort,{once:true});
  if(controller.hello)hello(controller.hello);
  else{
   badge.textContent='Connecting to host · Cancel';
   timer=setTimeout(()=>finish('The host has not finished connecting. Try recording again.'),5000);
  }
 });
}
export function stopBrowserTake(){
 if(!current)return false;
 current.stop();return true;
}
export async function startBrowserTake({controller,prepare,notice}){
 if(current)return;
 const badge=document.createElement('button');
 badge.type='button';
 badge.style.cssText='position:fixed;z-index:2147483647;top:62px;left:50%;transform:translateX(-50%);background:#991e36;color:white;padding:10px 20px;border-radius:8px;font:600 14px system-ui';
 let stream,recorder,timer,cancelled=false,done=false,ctx;
 const monitor=document.createElement('button');
 monitor.type='button';monitor.textContent='Monitor · Off';
 monitor.setAttribute('aria-pressed','false');
 monitor.title='Hear the microphone while recording. Use headphones to avoid feedback.';
 monitor.style.cssText=badge.style.cssText+';top:108px;background:#27303d';
 let input,volume,frame;
 let releaseAudio;
 const release=()=>{releaseAudio?.();
  cancelAnimationFrame(frame);monitor.remove();volume?.disconnect();input?.disconnect();
  clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());};
 const approval=new AbortController();
 const finish=()=>{
  approval.abort();
  release();ctx?.close().catch(()=>{});badge.remove();
  window.removeEventListener('pagehide',abort);
  if(controller?.interruptBrowserTake===abort)controller.interruptBrowserTake=null;
  if(current===session)current=null;
 };
 // A controller can reconnect to another streamer without being replaced.
 const connection=controller?.mirror?.session;
 const assertSession=()=>{
  if(captureFailed||cancelled||!connection||controller.mirror.session!==connection||
     !controller.connected||!controller.shown||controller.viewer)throw Error('The recording session changed.');
 };
 const abort=()=>{
  captureFailed=true;
  if(done)return;
  if(!recorder){cancelled=true;finish();return;}
  // Stop the input now, retaining pending dataavailable/stop for recovery.
  if(recorder.state==='recording')recorder.stop();
  release();
 };
 let stopRequested=false,captureFailed=false;
 const session={stop(){
  if(done)return;
  if(!recorder){cancelled=true;finish();return;}
  if(recorder.state==='recording'){stopRequested=true;recorder.stop();}
 }};
 current=session;
 badge.textContent='Connecting microphone · Cancel';badge.onclick=session.stop;
 document.body.append(badge);window.addEventListener('pagehide',abort);
 try{
  assertSession();
  controller.interruptBrowserTake=abort;
  const destination=prepare(assertSession);
  ctx=new AudioContext({latencyHint:'interactive'});
  releaseAudio=duplex();
  ctx.resume().catch(()=>{});
  if(!controller.hello||controller.hello.caps?.browserTake===true){
   await requestTake(controller,connection,badge,approval.signal);
   assertSession();
   badge.textContent='Connecting microphone · Cancel';
  }
  stream=await takeMicrophone({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
  if(cancelled){finish();return;}
  assertSession();
  const save=destination();
  const parts=[];
  recorder=new MediaRecorder(stream);
  recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
  // A recorder error is followed by the final dataavailable and stop.
  // Keep earlier chunks and offer the partial take locally, never send it.
  recorder.onerror=()=>{captureFailed=true;};
  recorder.onstop=async()=>{
   done=true;release();
   if(cancelled){finish();return;}
   badge.textContent='Saving microphone take…';badge.disabled=true;
   let file=new Blob(parts,{type:recorder.mimeType});
   try{
    if(!file.size)throw Error('Microphone capture ended without audio.');
    if(captureFailed||!stopRequested)throw Error('Microphone capture was interrupted. Download the partial take.');
    const decoded=await ctx.decodeAudioData(await file.arrayBuffer());
    if(decoded.duration<.05)throw Error('Take too short.');
    file=monoWav(decoded);
    assertSession();
    await save(file);
   }catch(error){
    notice(error.message||'Take could not be sent.');
    if(!file.size)return;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);link.download=file.name||('Take.'+(file.type.includes('mp4')?'m4a':'webm'));
    link.style.cssText=badge.style.cssText;link.style.top='auto';link.style.bottom='32px';
    link.textContent='Download unsent take';link.onclick=()=>setTimeout(()=>{URL.revokeObjectURL(link.href);link.remove();},1000);
    document.body.append(link);
   }finally{finish();}
  };
  // Monitor the dry input locally. Never route speaker output back into the take.
  input=ctx.createMediaStreamSource(stream);
  const meter=ctx.createAnalyser();meter.fftSize=1024;
  volume=ctx.createGain();volume.gain.value=.25;
  input.connect(meter);meter.connect(volume);
  monitor.onclick=async()=>{
   if(monitor.getAttribute('aria-pressed')==='true'){
    volume.disconnect();monitor.setAttribute('aria-pressed','false');monitor.textContent='Monitor · Off';return;
   }
   try{
    await ctx.resume();
    if(!monitor.isConnected||ctx.state!=='running')return;
    volume.connect(ctx.destination);
    monitor.setAttribute('aria-pressed','true');monitor.textContent='Monitor · On';
   }catch{notice('Headphone monitoring unavailable.');}
  };
  const samples=new Float32Array(meter.fftSize);
  function paint(){
   meter.getFloatTimeDomainData(samples);
   let peak=0;for(const x of samples)peak=Math.max(peak,Math.abs(x));
   const level=Math.max(0,Math.min(100,100+25*Math.log10(peak||1e-6)));
   monitor.style.background='linear-gradient(to right,#13664e '+level+'%,#27303d '+level+'%)';
   frame=requestAnimationFrame(paint);
  }
  recorder.start(1000);
  document.body.append(monitor);paint();
  badge.textContent='● Recording microphone · Stop and send';
  timer=setTimeout(session.stop,180000);
 }catch(error){finish();if(!cancelled)notice(error.message||'Microphone unavailable.');}
}
function monoWav(buffer){
 const samples=buffer.getChannelData(0),size=samples.length*2;
 const data=new DataView(new ArrayBuffer(44+size));
 const put=(at,s)=>[...s].forEach((c,i)=>data.setUint8(at+i,c.charCodeAt(0)));
 const word=(i,n)=>data.setUint16(i,n,true),long=(i,n)=>data.setUint32(i,n,true);
 put(0,'RIFF');long(4,36+size);put(8,'WAVEfmt ');long(16,16);word(20,1);word(22,1);
 long(24,buffer.sampleRate);long(28,buffer.sampleRate*2);word(32,2);word(34,16);put(36,'data');long(40,size);
 for(let i=0;i<samples.length;i++)data.setInt16(44+2*i,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
 return new File([data],'Mic-'+Date.now()+'.wav',{type:'audio/wav'});
}
