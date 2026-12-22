import test from 'node:test';
import assert from 'node:assert/strict';
import {FL_PARAM_HOLD_MS,FL_PARAM_SEND_MS,FlUnapplied} from './fl-plugin-params.js';
import {FL_STRETCH_MODES,flStretchBeatsText,flStretchClips,flStretchFits,flStretchKey,flStretchLive,flStretchMulFromRatio,flStretchMulText,flStretchOps,flStretchPitchText,flStretchRatio,flStretchRead,flStretchSupported,flStretchTimeFromBeats,flStretchTimeText,flStretchValue,flStretchWith} from './fl-time-stretch.js';
import {FL_STRETCH_LENGTH_WAIT_MS,createFlStretchSession,mountFlStretchPanel} from './fl-time-stretch-panel.js';
import {installFlLive} from './fl-live-ui.js';
import {flRowChannel} from './fl-channel-ref.js';
import {projectRackView} from './project-rack-view.js';

/** A clock with timers that run only when the test moves time. */
function clock(start=1_700_000_000_000){
 let t=start,next=0;const timers=[];
 return{now:()=>t,later:(fn,ms)=>{timers.push({id:++next,fn,at:t+ms});return next;},cancel:id=>{const index=timers.findIndex(timer=>timer.id===id);if(index>=0)timers.splice(index,1);},
  advance(ms){const end=t+ms;for(;;){timers.sort((a,b)=>a.at-b.at||a.id-b.id);const due=timers[0];if(!due||due.at>end)break;timers.shift();t=due.at;due.fn();}t=end;}};
}
const DESKTOP={id:'mac-1',name:'Synthetic Sam',daw:'FL Studio',dawConnected:true};
const CLIP={a:3,s:0,l:768,ss:0,se:768};
/** A session on a picture the test owns: `sent` is every batch, `remote(ops)` is another member's write. */
function rig({state={'ch/3/kind':'audio','ch/3/name':'Loop','ct/3':{m:-1,ps:0,x:0,t:0},'pl/2/fa1':{...CLIP}},channel=3,peers=[DESKTOP],canSend=true,...extra}={}){
 const time=clock(),sent=[],errors=[],unapplied=new FlUnapplied();let paints=0;
 const session=createFlStretchSession({channel,getState:()=>state,send:ops=>{sent.push(ops);for(const [key,value]of ops){if(value===null)delete state[key];else state[key]=value;}return true;},peers:()=>peers,canSend:()=>canSend,unapplied,
  getBpm:()=>120,getBeatsPerBar:()=>4,now:time.now,later:time.later,cancel:time.cancel,onPaint:()=>{paints++;},onError:error=>errors.push(error),...extra});
 const remote=(ops,from='mac-1')=>{for(const [key,value]of ops){if(value===null)delete state[key];else state[key]=value;}session.room({ops,own:false,from});};
 return{session,state,sent,errors,time,unapplied,remote,get paints(){return paints;}};
}

test('the key is ct/<channel> and FL’s twelve modes keep FL’s own numbers',()=>{
 assert.equal(flStretchKey(3),'ct/3');for(const bad of [-1,1.5,'3',null])assert.throws(()=>flStretchKey(bad));
 assert.deepEqual(FL_STRETCH_MODES.map(mode=>[mode.code,mode.id]),[[-2,'stretch_pro'],[-1,'stretch'],[0,'resample'],[1,'e3_generic'],[2,'e3_mono'],[3,'slice_stretch'],[4,'slice_map'],[5,'auto'],[6,'e2_generic'],[7,'e2_transient'],[8,'e2_mono'],[9,'e2_speech']]);
 assert.deepEqual(FL_STRETCH_MODES.filter(mode=>mode.live).map(mode=>mode.code),[-2,-1,0]);
 assert.equal(flStretchLive(0),true);assert.equal(flStretchLive(1),false);assert.equal(flStretchLive(null),false);
});
test('a write is all four fields as whole numbers in one op; anything a desktop would refuse is not sent',()=>{
 assert.deepEqual(flStretchOps(3,{m:1,ps:300,x:0,t:768}),[['ct/3',{m:1,ps:300,x:0,t:768}]]);
 assert.deepEqual(flStretchOps(0,{m:-2,ps:-1200,x:-20000,t:0,extra:1}),[['ct/0',{m:-2,ps:-1200,x:-20000,t:0}]]);
 assert.deepEqual(Object.keys(flStretchOps(3,{t:1,x:2,ps:3,m:4})[0][1]),['m','ps','x','t']);
 for(const bad of [{m:1,ps:0,x:0},{m:'auto',ps:0,x:0,t:0},{m:10,ps:0,x:0,t:0},{m:-3,ps:0,x:0,t:0},{m:1,ps:.5,x:0,t:0},{m:1,ps:1201,x:0,t:0},{m:1,ps:0,x:20001,t:0},{m:1,ps:0,x:0,t:-1},{m:1,ps:0,x:0,t:16777217},{m:true,ps:0,x:0,t:0},{m:1,ps:NaN,x:0,t:0},null])assert.throws(()=>flStretchOps(3,bad));
});
test('no key means plain with the mode unknown; a value that is not four whole numbers in range is no value',()=>{
 assert.deepEqual(flStretchValue({},3),{known:false,m:null,ps:0,x:0,t:0});
 assert.deepEqual(flStretchValue({'ct/3':{m:1,ps:300.0,x:0,t:768}},3),{known:true,m:1,ps:300,x:0,t:768});
 for(const bad of [null,{m:1,ps:0,x:0},{m:'auto',x:1,ps:0},{m:1,ps:0,x:0,t:1.5},{m:12,ps:0,x:0,t:0},[1,0,0,0]])assert.equal(flStretchRead(bad),null);
});
test('a change is laid over the shown value; an unknown mode becomes Auto and every field stays a whole number in range',()=>{
 assert.deepEqual(flStretchWith({known:false,m:null,ps:0,x:0,t:0},{ps:120.4}),{m:5,ps:120,x:0,t:0});
 assert.deepEqual(flStretchWith({m:-1,ps:10,x:20,t:30},{x:99999,t:-5}),{m:-1,ps:10,x:20000,t:0});
 assert.deepEqual(flStretchWith({m:2,ps:0,x:0,t:0},{m:9}),{m:9,ps:0,x:0,t:0});
 assert.throws(()=>flStretchWith({m:2,ps:0,x:0,t:0},{ps:NaN}));
});
test('MUL is FL’s integer: the ratio is 2 ** (x / 10000)',()=>{
 assert.equal(flStretchRatio(0),1);assert.equal(flStretchRatio(10000),2);assert.equal(flStretchRatio(-10000),.5);assert.equal(flStretchRatio(20000),4);
 assert.equal(flStretchMulFromRatio(2),10000);assert.equal(flStretchMulFromRatio(.25),-20000);assert.equal(flStretchMulFromRatio(1.5),5850);assert.equal(flStretchMulFromRatio(100),20000);
 assert.throws(()=>flStretchMulFromRatio(0));
 assert.equal(flStretchMulText(0),'100% · ×1');assert.equal(flStretchMulText(5000),'141.4% · ×1.414');assert.equal(flStretchMulText(-10000),'50% · ×0.5');
 assert.equal(flStretchPitchText(300),'+300 cents');assert.equal(flStretchPitchText(-1),'-1 cent');assert.equal(flStretchPitchText(0),'0 cents');
});
test('TIME counts 1/192 of a beat; the text says the beats, the bars and the seconds at the project tempo',()=>{
 assert.equal(flStretchTimeFromBeats(4),768);assert.equal(flStretchTimeFromBeats(.25),48);assert.equal(flStretchTimeFromBeats(1e9),16777216);assert.throws(()=>flStretchTimeFromBeats(-1));
 assert.equal(flStretchTimeText(0,{bpm:120}),'Off');
 assert.equal(flStretchTimeText(768,{bpm:120,beatsPerBar:4}),'4 beats (1 bar) · 2 s');
 assert.equal(flStretchTimeText(1536,{bpm:140,beatsPerBar:4}),'8 beats (2 bars) · 3.43 s');
 assert.equal(flStretchTimeText(288,{beatsPerBar:4}),'1.5 beats');
 assert.equal(flStretchBeatsText(6,3),'6 beats (2 bars)');assert.equal(flStretchBeatsText(1,4),'1 beat');
});
test('the fit choices come from the time signature and tempo, and first the lengths nearest the room’s clip',()=>{
 const fits=flStretchFits({beatsPerBar:4,bpm:120,clipBeats:7.6});
 assert.deepEqual(fits.map(fit=>[fit.label,fit.t]),[['≈ 8 beats',1536],['1 beat',192],['2 beats',384],['1 bar',768],['4 bars',3072],['8 bars',6144]]);
 assert.equal(fits[0].nearest,true);assert.match(fits[0].title,/8 beats \(2 bars\) = 4 s at 120 BPM/);
 assert.deepEqual(flStretchFits({beatsPerBar:3}).map(fit=>fit.t),[192,384,576,1152,2304,4608]);
 assert.deepEqual(flStretchFits({beatsPerBar:4,clipBeats:5.2}).slice(0,2).map(fit=>fit.label),['≈ 5 beats','≈ 1 bar']);
});
test('only Sampler and Audio Clip channels have a stretch; the channel’s clip lengths are the room’s',()=>{
 assert.equal(flStretchSupported({'ch/3/kind':'sampler'},3),true);assert.equal(flStretchSupported({'ch/3/kind':'audio'},3),true);
 assert.equal(flStretchSupported({'ch/3/kind':'plugin','cs/3':{f:'m:x.wav'}},3),false);assert.equal(flStretchSupported({'ch/3/kind':'automation'},3),false);
 assert.equal(flStretchSupported({'cs/3':{f:'m:x.wav',k:'sampler'}},3),true);assert.equal(flStretchSupported({'pl/1/a':{a:3,s:0,l:96}},3),true);assert.equal(flStretchSupported({},3),null);
 const state={ppq:96,'pl/2/fa1':{a:3,s:384,l:768},'pl/1/fa2':{a:3,s:0,l:144,m:1},'pl/1/fa3':{a:4,s:0,l:96},'pl/1/p1':{p:1,s:0,l:96}};
 assert.deepEqual(flStretchClips(state,3),[{key:'pl/1/fa2',track:1,startBeats:0,lengthBeats:1.5,muted:true},{key:'pl/2/fa1',track:2,startBeats:4,lengthBeats:8,muted:false}]);
});

test('the panel shows the room’s stretch, and a plain channel without a key as plain with its mode not reported',()=>{
 const {session}=rig();session.start();
 let model=session.model();
 assert.equal(model.title,'Loop · Time stretching');assert.equal(model.canWrite,true);assert.equal(model.known,true);assert.equal(model.mode.label,'Stretch');assert.equal(model.live,true);assert.equal(model.status,null);
 assert.deepEqual(model.value,{m:-1,ps:0,x:0,t:0});assert.equal(model.timeText,'Off');assert.equal(model.mulText,'100% · ×1');
 assert.deepEqual(model.clips.map(clip=>clip.text),['Track 2 · bar 1 · 8 beats (2 bars)']);
 assert.equal(model.fits[0].label,'≈ 8 beats');
 const plain=rig({state:{'ch/3/kind':'sampler'}});plain.session.start();model=plain.session.model();
 assert.equal(model.known,false);assert.equal(model.mode,null);assert.deepEqual(model.value,{m:null,ps:0,x:0,t:0});assert.equal(model.status.tone,'info');assert.match(model.status.text,/no stretch/);assert.match(model.modeHint,/sets Auto/);
 assert.equal(plain.session.reset(),false);assert.deepEqual(plain.sent,[]);
});
test('a realtime mode sends a moving control at most 30 times a second, the whole object each time, and the last value on release',()=>{
 const {session,sent,time}=rig();session.start();
 session.begin();session.input('ps',100);
 assert.deepEqual(sent,[[['ct/3',{m:-1,ps:100,x:0,t:0}]]]);
 for(let i=1;i<=20;i++){time.advance(5);session.input('ps',100+i);}
 assert.ok(sent.length<=1+Math.ceil(100/FL_PARAM_SEND_MS),`sent ${sent.length} in 100 ms`);
 session.input('ps',777.4);session.end();
 assert.deepEqual(sent.at(-1),[['ct/3',{m:-1,ps:777,x:0,t:0}]]);
 for(const batch of sent){assert.equal(batch.length,1);assert.deepEqual(Object.keys(batch[0][1]),['m','ps','x','t']);for(const n of Object.values(batch[0][1]))assert.ok(Number.isInteger(n));}
 const count=sent.length;time.advance(1000);assert.equal(sent.length,count,'nothing is sent after the release');
});
test('a precomputed mode sends nothing while the control moves and the final value once on release',()=>{
 const {session,sent,time}=rig({state:{'ch/3/kind':'sampler','ct/3':{m:1,ps:0,x:0,t:0}}});session.start();
 session.begin();
 for(let i=1;i<=10;i++){time.advance(40);session.input('x',i*1000);}
 assert.deepEqual(sent,[]);assert.equal(session.model().value.x,10000);assert.equal(session.model().held,true);assert.equal(session.model().mulText,'200% · ×2');
 session.end();
 assert.deepEqual(sent,[[['ct/3',{m:1,ps:0,x:10000,t:0}]]]);
 // Closing the panel in the middle of a drag sends what waits.
 session.begin();session.input('ps',50);session.close();
 assert.deepEqual(sent.at(-1),[['ct/3',{m:1,ps:50,x:10000,t:0}]]);assert.equal(sent.length,2);
});
test('a remote value does not pull a control that moves here; after the hold the room’s value shows again',()=>{
 const {session,remote,time,sent}=rig();session.start();
 session.begin();session.input('ps',200);
 remote([['ct/3',{m:-1,ps:-500,x:0,t:0}]]);
 assert.equal(session.model().value.ps,200);assert.equal(session.model().held,true);
 session.input('ps',250);session.end();
 assert.deepEqual(sent.at(-1),[['ct/3',{m:-1,ps:250,x:0,t:0}]]);
 remote([['ct/3',{m:0,ps:-500,x:100,t:0}]]);
 assert.equal(session.model().value.ps,250,'held for 300 ms after the last send');
 time.advance(FL_PARAM_HOLD_MS+1);
 assert.deepEqual(session.model().value,{m:0,ps:-500,x:100,t:0});assert.equal(session.model().held,false);
});
test('the mode, a fit, Time off and Reset are one write each; a channel without a key gets Auto',()=>{
 const {session,sent}=rig();session.start();
 session.set({m:7});assert.deepEqual(sent.at(-1),[['ct/3',{m:7,ps:0,x:0,t:0}]]);
 session.set({t:1536});assert.deepEqual(sent.at(-1),[['ct/3',{m:7,ps:0,x:0,t:1536}]]);
 session.set({t:1536});assert.equal(sent.length,2,'the same value is not sent again');
 session.set({ps:-200});session.reset();
 assert.deepEqual(sent.at(-1),[['ct/3',{m:7,ps:0,x:0,t:0}]]);assert.equal(sent.length,4);
 const plain=rig({state:{'ch/3/kind':'sampler'}});plain.session.start();
 plain.session.set({ps:300});
 assert.deepEqual(plain.sent,[[['ct/3',{m:5,ps:300,x:0,t:0}]]]);
});
test('a member’s report marks the key as not applied after 2 s, without blocking the controls',()=>{
 const {session,unapplied,time,sent}=rig();session.start();
 session.set({x:5000});
 unapplied.signal('mac-1',{freestyleLevel:1,unapplied:['ct/3','pl/2/fa1']});session.notice();
 assert.equal(session.model().note,null);
 time.advance(2100);
 const model=session.model();
 assert.deepEqual(model.note,{kind:'unapplied',text:'Not applied in Synthetic Sam’s DAW'});assert.equal(model.status.tone,'warn');assert.match(model.status.text,/Not applied in Synthetic Sam’s DAW/);assert.equal(model.canWrite,true);
 assert.deepEqual(model.value,{m:-1,ps:0,x:5000,t:0},'the room keeps the value');
 session.set({x:0});assert.deepEqual(sent.at(-1),[['ct/3',{m:-1,ps:0,x:0,t:0}]]);
 unapplied.signal('mac-1',{freestyleLevel:1,unapplied:[]});session.notice();time.advance(2100);
 assert.equal(session.model().note,null);
});
test('without an FL Studio in the session the panel says so and still writes to the room',()=>{
 const {session,sent,time}=rig({peers:[{id:'web-2',name:'Viewer'}]});session.start();
 assert.equal(session.model().status.tone,'warn');assert.match(session.model().status.text,/No FL Studio is connected/);
 assert.equal(session.set({t:768}),true);assert.equal(sent.length,1);
 time.advance(FL_STRETCH_LENGTH_WAIT_MS+500);
 assert.match(session.model().status.text,/No FL Studio is connected/);assert.equal(session.model().note,null);
});
test('a length change that brings no new clip length says so after the wait; the desktop’s pl/ value clears it',()=>{
 const {session,remote,time,state}=rig();session.start();
 session.set({t:1536});
 time.advance(FL_STRETCH_LENGTH_WAIT_MS-200);assert.equal(session.model().note,null);
 time.advance(400);
 assert.equal(session.model().note.kind,'silent');assert.equal(session.model().status.tone,'warn');assert.match(session.model().status.text,/has not sent a new clip length/);
 // The clip's length is whatever the desktop writes, here not what TIME alone would give.
 remote([['pl/2/fa1',{...CLIP,l:1530,se:1530}]]);
 const model=session.model();
 assert.equal(model.note,null);assert.equal(model.status,null);assert.deepEqual(model.clips.map(clip=>clip.text),['Track 2 · bar 1 · 15.938 beats']);
 assert.equal(state['pl/2/fa1'].l,1530,'the page wrote no pl/ key');
 // A pitch change of a stretch mode moves no clip edge: nothing is waited for.
 session.set({ps:100});time.advance(FL_STRETCH_LENGTH_WAIT_MS+500);assert.equal(session.model().note,null);
 // Another channel's clip is no answer.
 session.set({x:1000});remote([['pl/1/zz9',{a:4,s:0,l:96}]]);time.advance(FL_STRETCH_LENGTH_WAIT_MS+100);assert.equal(session.model().note.kind,'silent');
});
test('the page never writes a pl/ key: only ct/',()=>{
 const {session,sent}=rig();session.start();
 session.set({m:1});session.set({x:-10000});session.set({t:768});session.begin();session.input('ps',10);session.end();session.reset();
 assert.ok(sent.length>=4);
 for(const batch of sent)assert.deepEqual(batch.map(op=>op[0]),['ct/3']);
});
test('a viewer, a disconnected room and a channel FL cannot stretch change nothing',()=>{
 const viewer=rig({canSend:false});viewer.session.start();
 assert.equal(viewer.session.model().canWrite,false);assert.match(viewer.session.model().status.text,/View only/);assert.equal(viewer.session.set({ps:5}),false);assert.deepEqual(viewer.sent,[]);
 const away=rig({joined:()=>false});away.session.start();
 assert.match(away.session.model().status.text,/not connected/);assert.equal(away.session.set({ps:5}),false);
 const plugin=rig({state:{'ch/3/kind':'plugin','ch/3/name':'3x Osc'}});plugin.session.start();
 assert.equal(plugin.session.model().canWrite,false);assert.match(plugin.session.model().status.text,/3x Osc is an instrument plug-in in FL Studio\. Only Sampler and Audio Clip channels/);
 assert.equal(plugin.session.set({ps:5}),false);assert.deepEqual(plugin.sent,[]);
});
test('a send the room refuses is reported once and the control goes back to the room’s value',()=>{
 const {session,errors,sent}=rig({state:{'ch/3/kind':'audio','ct/3':{m:-1,ps:0,x:0,t:0}},send:()=>{throw Object.assign(new Error('The live room did not take the change (a viewer cannot edit).'),{code:'fl_room_refused'});}});session.start();
 session.begin();session.input('ps',40);session.input('ps',41);session.end();
 assert.equal(errors.length,1);assert.deepEqual(sent,[]);assert.equal(session.model().value.ps,0);assert.equal(session.model().held,false);
});

// ---------------------------------------------------------------- the drawn panel and the view's menus
/** Just enough of an element for the panel: the nodes it asks for by selector, their listeners and values. */
function fakeHost(){
 const nodes=new Map();
 const node=selector=>{if(!nodes.has(selector)){const item={selector,dataset:{},style:{},value:'',textContent:'',hidden:false,disabled:false,attributes:{},listeners:{},innerHTML:'',
  addEventListener(type,fn){(item.listeners[type]||=[]).push(fn);},setAttribute(name,value){item.attributes[name]=value;},querySelector:()=>null,querySelectorAll:()=>[],fire(type,event={}){for(const fn of item.listeners[type]||[])fn({stopPropagation(){},...event});item[`on${type}`]?.({stopPropagation(){},...event});}};nodes.set(selector,item);}return nodes.get(selector);};
 const fits=[];
 const host={innerHTML:'',isConnected:true,ownerDocument:null,querySelector:node,nodes};
 node('.fl-stretch-fits').querySelectorAll=()=>{const html=node('.fl-stretch-fits').innerHTML,wanted=[...html.matchAll(/data-fl-stretch-fit="(\d+)"/g)].map(match=>match[1]);while(fits.length<wanted.length)fits.push({dataset:{},attributes:{},setAttribute(name,value){this.attributes[name]=value;}});fits.length=wanted.length;wanted.forEach((t,index)=>{fits[index].dataset.flStretchFit=t;});return fits;};
 return{host,node,fits};
}
test('the drawn panel has FL’s mode names, shows the values as text and sends what the controls do',()=>{
 const {host,node,fits}=fakeHost(),r=rig({onPaint:()=>view?.paint()});let view=null;
 view=mountFlStretchPanel({host,session:r.session,esc:String});r.session.start();view.paint();
 for(const name of ['Stretch pro','Stretch','Resample','E3 generic','E3 mono','Slice stretch','Slice map','Auto','E2 generic','E2 transient','E2 mono','E2 speech'])assert.ok(host.innerHTML.includes(`>${name}</option>`),name);
 assert.match(host.innerHTML,/<option value="-2">Stretch pro<\/option><option value="-1">Stretch<\/option><option value="0">Resample<\/option>/);
 const mode=node('[data-fl-stretch="m"]'),pitch=node('[data-fl-stretch="ps"]'),mul=node('[data-fl-stretch="x"]'),time=node('[data-fl-stretch="t"]');
 assert.equal(mode.value,'-1');assert.equal(pitch.value,'0');assert.equal(mul.value,'0');assert.equal(time.value,'');
 assert.equal(node('[data-fl-stretch-row="x"] .fl-param-display').textContent,'100% · ×1');assert.equal(node('[data-fl-stretch-row="t"] .fl-param-display').textContent,'Off');
 assert.equal(node('.fl-stretch-clips').innerHTML,'<li>Track 2 · bar 1 · 8 beats (2 bars)</li>');
 // A drag of Pitch: pointer down, input, release.
 pitch.fire('pointerdown');pitch.value='150';pitch.fire('input');pitch.fire('change');
 assert.deepEqual(r.sent.at(-1),[['ct/3',{m:-1,ps:150,x:0,t:0}]]);assert.equal(node('[data-fl-stretch-row="ps"] .fl-param-display').textContent,'+150 cents');
 // A remote value while Mul is dragged leaves the slider alone.
 r.time.advance(500);mul.fire('pointerdown');mul.value='5000';mul.fire('input');
 r.remote([['ct/3',{m:-1,ps:150,x:-300,t:0}]]);
 assert.equal(mul.value,'5000');mul.fire('pointerup');
 r.time.advance(FL_PARAM_HOLD_MS+150);
 assert.equal(mul.value,'-300');
 // Typed beats, a fit button, Time off and the mode.
 time.value='6';time.oninput();time.onchange();
 assert.deepEqual(r.sent.at(-1),[['ct/3',{m:-1,ps:150,x:-300,t:1152}]]);assert.equal(node('[data-fl-stretch-row="t"] .fl-param-display').textContent,'6 beats · 3 s');
 const bar=fits.find(fit=>fit.dataset.flStretchFit==='768');assert.ok(bar,'a 1 bar fit');bar.onclick({stopPropagation(){}});
 assert.equal(r.state['ct/3'].t,768);assert.equal(bar.attributes['aria-pressed'],'true');assert.equal(time.value,'4');
 node('[data-fl-stretch-off]').onclick({stopPropagation(){}});assert.equal(r.state['ct/3'].t,0);
 mode.value='9';mode.onchange();assert.deepEqual(r.sent.at(-1),[['ct/3',{m:9,ps:150,x:-300,t:0}]]);
 node('[data-fl-stretch-reset]').onclick({stopPropagation(){}});assert.deepEqual(r.state['ct/3'],{m:9,ps:0,x:0,t:0});assert.equal(node('[data-fl-stretch-reset]').disabled,true);
 // A member's report shows in the panel.
 r.session.set({ps:5});r.unapplied.signal('mac-1',{freestyleLevel:1,unapplied:['ct/3']});r.time.advance(2200);
 assert.equal(node('.fl-stretch-note').textContent,'Not applied in Synthetic Sam’s DAW');assert.equal(node('.fl-stretch-list').dataset.flNote,'unapplied');assert.equal(node('.fl-param-status').hidden,false);
 assert.equal(pitch.disabled,false,'nothing is blocked');
});
test('the FL view opens one panel per channel on the live room and closes it with the project',async()=>{
 const state={'ch/3/kind':'audio','ch/3/name':'Loop','ch/4/kind':'plugin','ct/3':{m:-1,ps:0,x:0,t:0},'pl/2/fa1':{...CLIP}},sent=[],dialogs=[],failures=[];let ops=null,signal=null,t=50_000;
 const room={state:()=>state,join:async()=>({}),selfId:()=>'web-test',peers:()=>[DESKTOP],onOps(cb){ops=cb;return()=>{};},onSignal(cb){signal=cb;return()=>{};},onPresence(){return()=>{};},
  sendOps:batch=>{sent.push(batch);for(const [key,value]of batch){if(value===null)delete state[key];else state[key]=value;}return true;}};
 const dialog=(title,content,options)=>{const made={title,options,fake:fakeHost(),listeners:{},querySelector:()=>made.fake.host,addEventListener(type,fn){made.listeners[type]=fn;},close(){made.listeners.close?.();}};dialogs.push(made);return made;};
 let fl=true;
 const ui=installFlLive({getRoom:()=>room,isFlProject:()=>fl,getBpm:()=>90,getBeatsPerBar:()=>3,$:()=>null,esc:String,toast(){},fail:error=>{failures.push(error);},menu(){},dialog,now:()=>t,later:()=>0});
 assert.equal(ui.canStretch(3,true),false,'not before the FL project is live');
 ui.sync();await Promise.resolve();await Promise.resolve();
 assert.equal(ui.canStretch(3),true);assert.equal(ui.canStretch(4,true),false);assert.equal(ui.canStretch(9),false);assert.equal(ui.canStretch(9,true),true);assert.equal(ui.canStretch(null,true),false);
 const session=ui.openStretch(3);
 assert.equal(dialogs.length,1);assert.equal(dialogs[0].title,'Time stretching · FL Studio');assert.equal(dialogs[0].options.modeless,true);
 assert.equal(ui.openStretch(3),session,'the same channel opens one panel');assert.equal(dialogs.length,1);
 assert.equal(session.model().timeText,'Off');assert.equal(session.model().beatsPerBar,3);
 session.set({t:576});
 assert.deepEqual(sent.at(-1),[['ct/3',{m:-1,ps:0,x:0,t:576}]]);assert.equal(session.model().timeText,'3 beats (1 bar) · 2 s');
 // FL's answer arrives on the room: the stretch as FL has it and the clip as FL made it.
 state['ct/3']={m:-1,ps:0,x:0,t:576};state['pl/2/fa1']={...CLIP,l:288};ops([['pl/2/fa1',state['pl/2/fa1']]],{from:'mac-1'});
 assert.equal(dialogs[0].fake.node('.fl-stretch-clips').innerHTML,'<li>Track 2 · bar 1 · 3 beats (1 bar)</li>');
 signal('mac-1',{freestyleLevel:1,unapplied:['ct/3']});t+=2100;ui.stretchPanels.notice();
 assert.equal(dialogs[0].fake.node('.fl-stretch-note').textContent,'Not applied in Synthetic Sam’s DAW');
 fl=false;ui.sync();
 assert.equal(ui.stretchPanels.size,0);assert.equal(ui.openStretch(3),null);assert.equal(failures.at(-1).code,'fl_room_unavailable');
});

test('an Audio Clip channel has a stretch under either name the session gives its kind',()=>{
 for(const kind of ['audio','audio_clip'])assert.equal(flStretchSupported({'ch/1/kind':kind},1),true,kind);
 assert.equal(flStretchSupported({'ch/1/kind':'layer'},1),false);
});
test('a rack row offers an edit only on the FL channel Freestyle named, never on a number guessed for the order',()=>{
 const source=(id,channel)=>({id,kind:'sample',audioFileId:`asset-${id}`,name:id,order:0,volume:.78125,muted:false,solo:false,busId:'master',rootPitch:60,samplePlaybackMode:'one-shot',dawRef:{daw:'fl',channel,name:id}});
 const rows=audioLane=>projectRackView({id:'project',selectedPattern:'p1',lanes:[audioLane],
  patterns:[{id:'p1',name:'Pattern 1',ppq:96,bars:1,lengthTicks:384,pattern:{version:1,events:[],sources:[source('kick',0),source('hat',2)]}}]}).rows;
 const audio=lane=>rows(lane).find(row=>row.kind==='audio');
 const named=audio({id:'loop',kind:'audio',name:'Loop',dawRef:{daw:'fl',channel:5,name:'Loop'}});
 assert.equal(flRowChannel(named),5);
 const guessed=audio({id:'loop',kind:'audio',name:'Loop'});
 assert.equal(guessed.fl.channel,1);assert.equal(guessed.fl.inferred,true);
 assert.equal(flRowChannel(guessed),null);
 for(const model of [null,undefined,{},{fl:{channel:null}},{fl:{channel:-1}},{fl:{channel:'3'}}])assert.equal(flRowChannel(model),null);
});
