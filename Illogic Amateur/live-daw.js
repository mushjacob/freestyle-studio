import {installDawCursors} from './live-daw-cursors.js';
/** Common Live/Logic binding. MirrorController owns transport, ICE negotiation,
 * clock smoothing, stream fallback, note releases and output mute handover. */
import {installDesktopCall} from './desktop-call.js';
import {desktopDawKind} from './daw-mirror.js';
import {MirrorController,mirrorChipText,mirrorChipTitle} from './mirror-controller.js';

export function installLiveDaw({host,monitor,viewId,roomDaw,getProjectId,onPosition=()=>{},onNotice=()=>{},
 onOps=()=>{},onChange=()=>{},onMixer=()=>{},anchor,document:doc=globalThis.document,
 createController=options=>new MirrorController(options),log=(...args)=>console.warn('[live-daw]',...args)}={}){
 const room=host?.dawRoom,off=[];
 let shown=true,controller=null,project='',disposed=false,offOps=null;
 const label=roomDaw==='logic'?'Logic Pro':'Ableton Live';
 const hostAudio=host?.capabilities?.hostAudioMute===true&&host.audio?.setMuted?host.audio:null;
 const visible=()=>{try{return !host?.getActiveView||host.getActiveView()===viewId;}catch{return false;}};
 shown=visible();
 const chip=room&&anchor?.parentNode&&doc?.createElement?.('button');
 if(chip){
  chip.type='button';chip.hidden=true;chip.className='mirror-chip';
  chip.setAttribute('aria-live','polite');chip.onclick=()=>prime();
  anchor.parentNode.insertBefore(chip,anchor);
 }
 const call=room&&installDesktopCall({activeProject:()=>shown&&project,room,anchor,doc,desktop:desktopDawKind,toast:onNotice});
 const cursors=installDawCursors({doc,room,roomDaw,active:current});
 off.push(()=>cursors?.dispose());
 function current(){
  if(!controller||disposed||!project||!shown)return false;
  const id=host?.getProjectId?.();
  return (!host?.getProjectId||String(id||'')===project)&&String(getProjectId()||'')===project;
 }
 function paint(){
  const status=controller?.status()||{state:'none'};
  if(chip){
   chip.hidden=!shown||!status.streamer;
   chip.textContent=status.blocked?'Enable audio':mirrorChipText(status);
   chip.title=mirrorChipTitle(status);chip.dataset.state=status.state;
  }
  onChange(current()?status:{state:'none'});
 }
 function followMixer(layout){
  if(roomDaw==='logic'&&current()&&layout?.daw==='logic'&&typeof layout.mixerOpen==='boolean')onMixer(layout.mixerOpen);
 }
 function reset(){
  cursors?.clear();
  call?.leave();
  const previous=controller;controller=null;project='';
  offOps?.();offOps=null;previous?.stop();paint();
 }
 function syncProject(){
  const id=String(getProjectId()||''),owner=host?.getProjectId?.();
  if(disposed||!room?.join||!room.available||!id||host?.getProjectId&&String(owner||'')!==id){if(controller)reset();return null;}
  if(controller&&project===id)return controller;
  if(controller)reset();
  if(!shown)return null;
  project=id;
  let next,logicTarget=null;next=createController({room,roomDaw,monitor,hostAudio,shown,log,
   onChange:()=>{if(next&&next===controller)paint();},
   onLayout:layout=>{if(next===controller)followMixer(layout);},
   // Logic reuses channel zero across instruments. Retire the old packet
   // history before its redundant note events can reach a different track.
   onNoteChannel:channel=>{
    if(roomDaw==='logic'&&next&&next===controller&&channel?.name!==logicTarget){
     logicTarget=channel?.name;next.notes?.reset();
    }
   },
   onNotice:text=>{if(next===controller&&current())onNotice(String(text).replaceAll('FL Studio',label));},
   onPosition:pos=>{if(next===controller&&current())onPosition(pos);}});
  controller=next;
  if(Number.isFinite(monitor?.volume))next.setVolume(monitor.volume);
  offOps=room.onOps?.((ops,meta)=>{if(next===controller&&current())onOps(ops,meta);});
  Promise.resolve(next.start()).catch(error=>{if(next&&next===controller)log('connection failed',error);});
  call?.refresh();paint();return next;
 }
 function prime(){
  if(disposed||!shown)return;
  if(!current())syncProject();
  if(current())Promise.resolve(controller.resume()).catch(error=>log('audio prime failed',error));
 }
 function listen(target,type,fn){
  target?.addEventListener?.(type,fn,true);
  off.push(()=>target?.removeEventListener?.(type,fn,true));
 }
 function subscribe(event,cb){
  if(host?.on)try{off.push(host.on(event,cb));}catch{}
 }
 subscribe('view',id=>{
  shown=id===viewId;if(!shown)cursors?.clear();if(!shown)call?.leave();else call?.refresh();controller?.setShown(shown);
  if(shown){syncProject();if(current()){onOps([],{reset:true});followMixer(controller.layout);}}paint();
 });
 subscribe('audio:muted',event=>{
  if(!controller)return;
  controller.hostAudioChanged(!!event?.muted);
  if(shown&&!event?.muted&&current())controller.refreshMute();
 });
 subscribe('project',()=>syncProject());
 listen(doc,'pointerdown',prime);listen(doc,'keydown',prime);
 listen(monitor,'volume',event=>controller?.setVolume(event.detail?.volume));
 listen(globalThis,'pagehide',reset);listen(globalThis,'pageshow',syncProject);
 syncProject();
 return {
  syncProject,prime,
  get controller(){return controller;},
  get connected(){return current()&&!!controller.connected;},
  get canEdit(){return this.connected&&!controller.viewer;},
  positionAt(at){return this.connected?controller.positionAt(at):null;},
  transport(action,beat){return this.connected&&controller.transport(action,beat);},
  mixer(open){
   return this.canEdit&&roomDaw==='logic'&&controller.layout?.daw==='logic'&&typeof open==='boolean'&&
    controller.mirror.sendMessage({t:'logic-mixer',open});
  },
  noteVoice(trackIndex,pitch,velocity,name){
   return this.canEdit&&controller.hello?.caps?.notes===true&&Number.isSafeInteger(trackIndex)&&trackIndex>=0?
    controller.noteVoice(trackIndex,pitch,velocity,name):null;
  },
  state(){return current()?room.state?.()||{}:{};},
  sendOps(ops){return this.canEdit&&!!ops?.length&&room.sendOps?.(ops)===true;},
  dispose(){if(disposed)return;disposed=true;for(const remove of off.splice(0))remove?.();reset();chip?.remove();}
 };
}
