import test from 'node:test';
import assert from 'node:assert/strict';
import {FL_PARAM_SEND_MS,FlUnapplied,createFlLiveWriter,flCatalogue,flChoiceIndex,flChoiceValue,flDesktopPeer,flEqBandOps,flEqBands,flParamDisplay,flParamOps,flParamValue,flPluginName,flPluginPrefix,flPluginRef,flWantCloseOps,flWantOps} from './fl-plugin-params.js';
import {FL_ANSWER_WAIT_MS,FL_CATALOGUE_WAIT_MS,createFlPluginSession} from './fl-plugin-panel.js';
import {installFlLive} from './fl-live-ui.js';

/** A clock with timers that run only when the test moves time. */
function clock(start=1_700_000_000_000){
 let t=start,next=0;const timers=[];
 return{now:()=>t,later:(fn,ms)=>{timers.push({id:++next,fn,at:t+ms});return next;},cancel:id=>{const index=timers.findIndex(timer=>timer.id===id);if(index>=0)timers.splice(index,1);},
  advance(ms){const end=t+ms;for(;;){timers.sort((a,b)=>a.at-b.at||a.id-b.id);const due=timers[0];if(!due||due.at>end)break;timers.shift();t=due.at;due.fn();}t=end;},get waiting(){return timers.length;}};
}
const FX={kind:'fx',mixerTrack:5,slot:2},REF='fl.fx.5.1';
const LIST={n:'Fruity Filter',i:'f1a2b3c4d5',by:'mac-1',more:0,p:[[0,'Cutoff','c',0,1,'Hz'],[1,'Mode','q',0,1,'',['Low pass','Band pass','High pass']],[2,'Enabled','b',0,1,''],[3,'Level','r',0,1,'dB']]};
const DESKTOP={id:'mac-1',name:'Synthetic Sam',daw:'FL Studio',dawConnected:true};
/** A session on a picture the test owns: `sent` is every batch, `remote(ops, from)` is another member's write. */
function rig({state={'mx/5/2':{n:'Fruity Filter',m:1},[`px/pp/${REF}`]:LIST},target=FX,peers=[DESKTOP],canSend=true,...extra}={}){
 const time=clock(),sent=[],errors=[],unapplied=new FlUnapplied();let paints=0;
 const session=createFlPluginSession({target,getState:()=>state,send:ops=>{sent.push(ops);for(const [key,value]of ops){if(value===null)delete state[key];else state[key]=value;}return true;},selfId:()=>'web-test',peers:()=>peers,canSend:()=>canSend,unapplied,
  now:time.now,later:time.later,cancel:time.cancel,onPaint:()=>{paints++;},onError:error=>errors.push(error),...extra});
 const remote=(ops,from='mac-1')=>{for(const [key,value]of ops){if(value===null)delete state[key];else state[key]=value;}session.room({ops,own:false,from});};
 return{session,state,sent,errors,time,unapplied,remote,peers,get paints(){return paints;}};
}
const param=(session,id)=>session.model().params.find(item=>item.id===id);

test('a plug-in is addressed by its ref and its room prefix; FL slots count from 1 in mx/ and from 0 in fx/',()=>{
 assert.equal(flPluginRef(FX),'fl.fx.5.1');assert.equal(flPluginPrefix(FX),'fx/5/1');
 assert.equal(flPluginRef({kind:'gen',channel:3}),'fl.gen.3');assert.equal(flPluginPrefix({kind:'gen',channel:3}),'gen/3');
 assert.equal(flPluginRef({kind:'eq',mixerTrack:0}),'fl.eq.0');
 for(const bad of [{kind:'fx',mixerTrack:5,slot:0},{kind:'fx',mixerTrack:5,slot:11},{kind:'fx',mixerTrack:127,slot:1},{kind:'gen',channel:-1},{kind:'eq',mixerTrack:1.5},{kind:'al'},null])assert.throws(()=>flPluginRef(bad));
 assert.throws(()=>flPluginPrefix({kind:'eq',mixerTrack:1}));
});
test('the want names this member and the time in seconds, and is only withdrawn while it is still this member’s',()=>{
 assert.deepEqual(flWantOps(REF,{by:'web-a',now:1_700_000_000_999}),[[`px/pw/${REF}`,{by:'web-a',t:1_700_000_000}]]);
 assert.throws(()=>flWantOps(REF,{by:null,now:0}));
 assert.deepEqual(flWantCloseOps({[`px/pw/${REF}`]:{by:'web-a',t:1}},REF,'web-a'),[[`px/pw/${REF}`,null]]);
 assert.deepEqual(flWantCloseOps({[`px/pw/${REF}`]:{by:'web-b',t:1}},REF,'web-a'),[]);
 assert.deepEqual(flWantCloseOps({},REF,'web-a'),[]);
});
test('the parameter list is read as published; rows that are not parameters are left out',()=>{
 const state={[`px/pp/${REF}`]:{...LIST,more:4,p:[...LIST.p,'x',[0,'Again','c'],[-1,'Bad','c'],['7','Seven','z',NaN,null,5],[1.5,'Half','c']]}};
 const list=flCatalogue(state,REF,{name:'fruity filter'});
 assert.equal(list.name,'Fruity Filter');assert.equal(list.stale,false);assert.equal(list.more,4);
 assert.deepEqual(list.params.map(item=>[item.id,item.name,item.kind]),[[0,'Cutoff','c'],[1,'Mode','q'],[2,'Enabled','b'],[3,'Level','r'],[7,'Seven','c']]);
 assert.deepEqual(list.params[4],{id:7,name:'Seven',kind:'c',lo:0,hi:1,unit:'',choices:[]});
 assert.deepEqual(list.params[1].choices,['Low pass','Band pass','High pass']);
 // Another plug-in sits in the slot now: the list is the old plug-in's until the desktop answers again.
 assert.equal(flCatalogue(state,REF,{name:'Fruity Reeverb 2'}).stale,true);
 assert.equal(flCatalogue({},REF),null);assert.equal(flCatalogue({[`px/pp/${REF}`]:{n:'X'}},REF),null);
 const many={[`px/pp/${REF}`]:{n:'Big',p:Array.from({length:600},(_,index)=>[index,`P${index}`,'c',0,1,''])}};
 assert.equal(flCatalogue(many,REF).params.length,512);
});
test('a parameter write is the plug-in’s name first, then the bare value with four decimals',()=>{
 assert.deepEqual(flParamOps('fx/5/1','Fruity Filter',0,.123456),[['fx/5/1/plugin','Fruity Filter'],['fx/5/1/p/0',.1235]]);
 assert.deepEqual(flParamOps('gen/3','3x Osc',12,7),[['gen/3/plugin','3x Osc'],['gen/3/p/12',1]]);
 assert.equal(typeof flParamOps('gen/3','3x Osc',0,.5)[1][1],'number');
 for(const bad of [['fx/5','N',0,.5],['mx/5/1','N',0,.5],['fx/5/1','',0,.5],['fx/5/1','N',-1,.5],['fx/5/1','N','a',.5],['fx/5/1','N',0,NaN],['fx/5/1','N',0,'0.5']])assert.throws(()=>flParamOps(...bad));
 assert.equal(flParamValue({'fx/5/1/p/0':.25},'fx/5/1',0),.25);assert.equal(flParamValue({'fx/5/1/p/0':'x'},'fx/5/1',0),null);assert.equal(flParamValue({},'fx/5/1',0),null);
});
test('the plug-in is named as a member spelled it: the fresh list, else the room’s plugin key, else the slot',()=>{
 const state={'mx/5/2':{n:'Fruity filter'},'fx/5/1/plugin':'FRUITY FILTER'};
 assert.equal(flPluginName(state,FX,flCatalogue({[`px/pp/${REF}`]:LIST},REF,{name:'Fruity filter'})),'Fruity Filter');
 assert.equal(flPluginName(state,FX,null),'FRUITY FILTER');
 // The room's plugin key names an effect that is no longer in the slot.
 assert.equal(flPluginName({...state,'mx/5/2':{n:'Fruity Reeverb 2'}},FX,null),'Fruity Reeverb 2');
 assert.equal(flPluginName({'gen/3/plugin':'3x Osc'},{kind:'gen',channel:3},null),'3x Osc');
 assert.equal(flPluginName({},{kind:'gen',channel:3},null),null);
});
test('a parameter shows the desktop’s text, else its choice, its switch or a percentage',()=>{
 const [cutoff,mode,enabled]=flCatalogue({[`px/pp/${REF}`]:LIST},REF).params;
 assert.equal(flParamDisplay({[`px/pd/${REF}/0`]:' 1.2 kHz '},REF,cutoff,.5),'1.2 kHz');
 assert.equal(flParamDisplay({},REF,cutoff,.256),'26%');assert.equal(flParamDisplay({},REF,cutoff,null),'');
 assert.equal(flParamDisplay({},REF,mode,.5),'Band pass');assert.equal(flParamDisplay({},REF,enabled,1),'On');
 assert.equal(flChoiceIndex(mode,.74),1);assert.equal(flChoiceIndex(mode,.76),2);assert.equal(flChoiceValue(mode,1),.5);assert.equal(flChoiceValue(mode,9),1);
});

test('a moved control is sent at most 30 times a second, the last value goes out on release, and the key is held 300 ms',()=>{
 const time=clock(),sent=[];
 const writer=createFlLiveWriter({send:ops=>sent.push({at:time.now(),ops}),now:time.now,setTimer:time.later,clearTimer:time.cancel});
 const start=time.now();
 // 1 s of pointer moves every 4 ms.
 for(let i=0;i<250;i++){writer.write('k',[['k',i]]);time.advance(4);}
 assert.ok(sent.length<=30,`${sent.length} sends in a second`);assert.ok(sent.length>=25);
 for(let i=1;i<sent.length;i++)assert.ok(sent[i].at-sent[i-1].at>=FL_PARAM_SEND_MS-1);
 const before=sent.length;
 writer.write('k',[['k','last']]);writer.end('k');
 assert.equal(sent.length,before+1,'the final value goes out at once on release');
 assert.deepEqual(sent.at(-1).ops,[['k','last']]);assert.equal(sent.at(-1).at,time.now());
 assert.equal(writer.held('k'),true);time.advance(299);assert.equal(writer.held('k'),true);time.advance(2);assert.equal(writer.held('k'),false);
 assert.equal(writer.held('other'),false);assert.ok(time.now()>start);
 // A press without a move sends nothing and holds nothing afterwards.
 writer.begin('p');assert.equal(writer.held('p'),true);writer.end('p');assert.equal(writer.held('p'),false);assert.equal(sent.length,before+1);
});
test('each key has its own rate; a refused send releases the key and is reported',()=>{
 const time=clock(),sent=[],errors=[];let refuse=false;
 const writer=createFlLiveWriter({send:ops=>{if(refuse)throw new Error('refused');sent.push(ops);},now:time.now,setTimer:time.later,clearTimer:time.cancel,onError:(error,key)=>errors.push([error.message,key])});
 writer.write('a',[['a',1]]);writer.write('b',[['b',1]]);
 assert.equal(sent.length,2);
 refuse=true;time.advance(40);writer.write('a',[['a',2]]);
 assert.deepEqual(errors,[['refused','a']]);assert.equal(writer.held('a'),false);
});

test('opening asks for the list with px/pw, repeats it every 30 s and withdraws it on close',()=>{
 const {session,sent,state,time}=rig();
 session.start();
 assert.deepEqual(sent,[[[`px/pw/${REF}`,{by:'web-test',t:Math.floor(time.now()/1000)}]]]);
 time.advance(29_000);assert.equal(sent.length,1);
 time.advance(1_100);assert.equal(sent.length,2);assert.equal(sent[1][0][0],`px/pw/${REF}`);
 time.advance(30_000);assert.equal(sent.length,3);
 // A reconnect (the room's picture was replaced) asks again at once.
 delete state[`px/pw/${REF}`];session.room({ops:[],reset:true});assert.equal(sent.length,4);
 session.close();
 assert.deepEqual(sent.at(-1),[[`px/pw/${REF}`,null]]);
 time.advance(120_000);assert.equal(sent.length,5,'nothing is written after the panel closed');
});
test('closing leaves another member’s want alone, and a viewer writes none',()=>{
 const other=rig();other.session.start();other.state[`px/pw/${REF}`]={by:'web-other',t:1};other.session.close();
 assert.equal(other.sent.length,1);
 const viewer=rig({canSend:false});viewer.session.start();
 assert.deepEqual(viewer.sent,[]);assert.equal(viewer.session.model().canWrite,false);assert.equal(viewer.session.input(0,.5),false);
});
test('the panel draws the published list with the room’s values and the desktop’s texts',()=>{
 const {session,state}=rig();
 Object.assign(state,{'fx/5/1/p/0':.4,[`px/pd/${REF}/0`]:'850 Hz','fx/5/1/enabled':['Fruity Filter',0]});
 session.start();
 const model=session.model();
 assert.equal(model.title,'Fruity Filter · Insert 5 slot 2');assert.equal(model.status,null);assert.equal(model.canWrite,true);
 assert.deepEqual(model.params.map(item=>[item.id,item.name,item.kind,item.value,item.known,item.display]),[[0,'Cutoff','c',.4,true,'850 Hz'],[1,'Mode','q',null,false,''],[2,'Enabled','b',null,false,''],[3,'Level','r',null,false,'']]);
 assert.equal(model.plugin.enabled,false);
});
test('a drag writes the parameter key straight to the room, coalesced, with the plug-in named first in each batch',()=>{
 const {session,sent,time}=rig();
 session.start();sent.length=0;
 session.begin(0);
 for(let i=1;i<=100;i++){session.input(0,i/100);time.advance(5);}
 session.end(0);
 assert.ok(sent.length<=16,`${sent.length} batches in half a second`);
 for(const batch of sent){assert.equal(batch.length,2);assert.deepEqual(batch[0],['fx/5/1/plugin','Fruity Filter']);assert.equal(batch[1][0],'fx/5/1/p/0');assert.equal(typeof batch[1][1],'number');}
 assert.equal(sent.at(-1)[1][1],1,'the value at release is the last one sent');
 assert.equal(sent[0][1][1],.01,'the first move goes out at once');
});
test('a remote value does not pull a dragged control back; after the hold the room’s value shows (last writer wins)',()=>{
 const {session,remote,time,state}=rig();
 state['fx/5/1/p/0']=.2;session.start();
 // Not dragging: another member's change shows at once.
 remote([['fx/5/1/p/0',.3]]);assert.equal(param(session,0).value,.3);assert.equal(param(session,0).held,false);
 session.begin(0);session.input(0,.8);
 remote([['fx/5/1/p/0',.1]]);
 assert.equal(param(session,0).value,.8,'the dragged control keeps this page’s value');assert.equal(param(session,0).held,true);
 session.end(0);time.advance(200);
 remote([['fx/5/1/p/0',.15]]);
 assert.equal(param(session,0).value,.8,'still held 200 ms after the last send');
 time.advance(150);
 assert.equal(param(session,0).value,.15,'then the room’s value, which arrived last, shows');assert.equal(param(session,0).held,false);
 // Another parameter was never held.
 session.begin(0);session.input(0,.5);remote([['fx/5/1/p/1',.5]]);assert.equal(param(session,1).value,.5);session.end(0);
});
test('the panel repaints by itself when the hold ends',()=>{
 const r=rig();r.session.start();r.time.advance(FL_CATALOGUE_WAIT_MS+200);
 r.session.set(2,1);const before=r.paints;
 r.time.advance(450);assert.ok(r.paints>before);assert.equal(param(r.session,2).held,false);
});
test('a switch and a choice are one write each',()=>{
 const {session,sent}=rig();session.start();sent.length=0;
 assert.equal(session.set(2,1),true);assert.equal(session.set(1,.5),true);
 assert.deepEqual(sent,[[['fx/5/1/plugin','Fruity Filter'],['fx/5/1/p/2',1]],[['fx/5/1/plugin','Fruity Filter'],['fx/5/1/p/1',.5]]]);
});
test('a channel’s plug-in is written under gen/<channel> once a member has named it',()=>{
 const target={kind:'gen',channel:3},ref='fl.gen.3';
 const named=rig({target,state:{[`px/pp/${ref}`]:{n:'3x Osc',p:[[4,'Coarse','c',0,1,'']]}}});
 named.session.start();named.sent.length=0;named.session.set(4,.25);
 assert.deepEqual(named.sent,[[['gen/3/plugin','3x Osc'],['gen/3/p/4',.25]]]);assert.equal(named.session.model().title,'3x Osc · Channel 4');
 const unnamed=rig({target,state:{[`px/pp/${ref}`]:{p:[[4,'Coarse','c',0,1,'']]}}});
 unnamed.session.start();unnamed.sent.length=0;
 assert.equal(unnamed.session.model().canWrite,false);assert.match(unnamed.session.model().status.text,/has not named this plug-in/);
 assert.equal(unnamed.session.set(4,.25),false);assert.deepEqual(unnamed.sent,[]);assert.equal(unnamed.errors.length,1);
});

test('without an FL Studio in the session the panel says so and still works on the room',()=>{
 const {session,sent,time}=rig({peers:[{id:'web-other',name:'Other',daw:'Freestyle Studio',dawConnected:false}]});
 session.start();sent.length=0;
 assert.match(session.model().status.text,/No FL Studio is connected/);assert.equal(session.model().status.tone,'warn');
 assert.equal(session.model().params.length,4,'the list the room keeps is still drawn');
 assert.equal(session.set(0,.5),true);assert.equal(sent.length,1);
 time.advance(FL_ANSWER_WAIT_MS+500);
 assert.equal(param(session,0).note,null,'no "no answer" hint when nobody could answer');
 assert.equal(flDesktopPeer(DESKTOP),true);assert.equal(flDesktopPeer({...DESKTOP,dawConnected:false}),false);assert.equal(flDesktopPeer({...DESKTOP,daw:'Logic Pro'}),false);
});
test('a desktop that never lists the parameters: asking at first, then a hint; the list arriving clears it',()=>{
 const {session,remote,time}=rig({state:{'mx/5/2':{n:'Fruity Filter',m:1}}});
 session.start();
 assert.match(session.model().status.text,/Asking FL Studio/);assert.equal(session.model().status.tone,'info');
 time.advance(FL_CATALOGUE_WAIT_MS+150);
 assert.match(session.model().status.text,/has not listed this plug-in’s parameters/);assert.equal(session.model().status.tone,'warn');
 remote([[`px/pp/${REF}`,LIST]]);
 assert.equal(session.model().status,null);assert.equal(session.model().params.length,4);
 // The slot's plug-in is replaced: the old list is not drawn for the new plug-in.
 remote([['mx/5/2',{n:'Fruity Reeverb 2',m:1}]]);
 assert.equal(session.model().params.length,0);assert.match(session.model().status.text,/Asking FL Studio/,'the wait starts again for the new plug-in');
 time.advance(FL_CATALOGUE_WAIT_MS+150);assert.match(session.model().status.text,/has not listed/);
 // The desktop withdraws the list (`px/pp` = null) and lists the new plug-in.
 remote([[`px/pp/${REF}`,null]]);remote([[`px/pp/${REF}`,{n:'Fruity Reeverb 2',i:'',by:'mac-1',more:0,p:[[0,'Decay','c',0,1,'']]}]]);
 assert.equal(session.model().status,null);assert.deepEqual(session.model().params.map(item=>item.name),['Decay']);
 remote([['mx/5/2',null]]);
 assert.equal(session.model().status.text,'Slot 2 is empty.');
});
test('a write FL Studio never answers gets a hint after 3 s; a display text or a value from FL clears it',()=>{
 const {session,remote,time}=rig();
 session.start();time.advance(FL_CATALOGUE_WAIT_MS+150);
 session.set(0,.5);
 time.advance(FL_ANSWER_WAIT_MS-500);assert.equal(param(session,0).note,null);
 time.advance(700);
 assert.deepEqual(param(session,0).note,{kind:'silent',text:'No answer from FL Studio yet'});assert.match(session.model().status.text,/has not answered the last change/);
 remote([[`px/pd/${REF}/0`,'1.0 kHz']]);
 assert.equal(param(session,0).note,null);assert.equal(session.model().status,null);assert.equal(param(session,0).display,'1.0 kHz');
 // Answered in time: never a hint.
 session.set(1,.5);time.advance(100);remote([['fx/5/1/p/1',.5]]);time.advance(FL_ANSWER_WAIT_MS+500);
 assert.equal(param(session,1).note,null);
});

test('a key a member lists as unapplied 2 s after this page wrote it is "not applied in <member>’s DAW"',()=>{
 const tracker=new FlUnapplied();
 assert.equal(tracker.signal('mac-1',{cursor:{v:1}}),false);assert.equal(tracker.signal('mac-1',{freestyleLevel:1}),false);assert.equal(tracker.signal('',{freestyleLevel:1,unapplied:[]}),false);
 tracker.wrote('fx/5/1/p/0',1000);
 assert.equal(tracker.signal('mac-1',{freestyleLevel:1,unapplied:['fx/5/1/p/0','ch/1/vol',7]}),true);
 assert.equal(tracker.status('fx/5/1/p/0',2500),null,'not yet: the desktop retries');assert.equal(tracker.due(2500),500);
 assert.deepEqual(tracker.status('fx/5/1/p/0',3000),{from:'mac-1'});assert.equal(tracker.due(3000),null);
 assert.equal(tracker.status('ch/1/vol',9000),null,'a key this page did not write is not this page’s to flag');
 // A new write starts the 2 s again; an empty report clears; a member that left is forgotten.
 tracker.wrote('fx/5/1/p/0',3100);assert.equal(tracker.status('fx/5/1/p/0',3200),null);assert.deepEqual(tracker.status('fx/5/1/p/0',5100),{from:'mac-1'});
 tracker.signal('mac-1',{freestyleLevel:1,unapplied:[]});assert.equal(tracker.status('fx/5/1/p/0',9000),null);
 tracker.signal('mac-1',{freestyleLevel:1,unapplied:['fx/5/1/p/0']});tracker.peers(['web-test']);assert.equal(tracker.status('fx/5/1/p/0',9000),null);
 tracker.signal('mac-2',{freestyleLevel:1,over:1});assert.deepEqual(tracker.over(),['mac-2']);
 tracker.signal('mac-2',{freestyleLevel:1,unapplied:[]});assert.deepEqual(tracker.over(),[]);
});
test('the panel names the member whose DAW did not apply a parameter, and clears it when the report does',()=>{
 const {session,time,unapplied}=rig();
 session.start();time.advance(FL_CATALOGUE_WAIT_MS+150);
 session.set(0,.9);
 unapplied.signal('mac-1',{freestyleLevel:1,unapplied:['fx/5/1/p/0']});session.notice();
 time.advance(1000);assert.equal(param(session,0).note,null);
 time.advance(1200);
 assert.deepEqual(param(session,0).note,{kind:'unapplied',text:'Not applied in Synthetic Sam’s DAW'});
 assert.equal(session.model().status.text,'Not applied in Synthetic Sam’s DAW. The room keeps the value.');
 assert.equal(param(session,0).value,.9,'the room’s value is not put back');
 unapplied.signal('mac-1',{freestyleLevel:1,unapplied:[]});session.notice();time.advance(1000);
 assert.equal(param(session,0).note?.kind??null,'silent','without the report only the missing answer is left');
 unapplied.signal('mac-1',{freestyleLevel:1,over:1});
 assert.match(session.model().status.text,/Synthetic Sam’s FL Studio could not apply some changes|has not answered/);
});

test('the mixer-track EQ is three bands of [gain, frequency, bandwidth]; a band nobody published is not invented',()=>{
 const state={'mx/7/eq/0':[.5,.2,.4],'mx/7/eq/2':[.75,2,-1,9],'mx/7/eq/1':[.5,'x',.5],'px/pd/fl.eq.7/0':[-3.24,90],'px/pd/fl.eq.7/2':[4,8000]};
 const bands=flEqBands(state,7);
 assert.deepEqual(bands.map(band=>[band.label,band.known,band.gain,band.frequency,band.bandwidth,band.display]),[['Low',true,.5,.2,.4,'-3.2 dB · 90 Hz'],['Mid',false,null,null,null,''],['High',true,.75,1,0,'+4 dB · 8 kHz']]);
 assert.deepEqual(flEqBandOps(7,0,[.5,.2,.4],{gain:.61239}),[['mx/7/eq/0',[.6124,.2,.4]]]);
 assert.deepEqual(flEqBandOps(0,2,[.5,.2,.4],{frequency:2,bandwidth:.1}),[['mx/0/eq/2',[.5,1,.1]]]);
 assert.throws(()=>flEqBandOps(7,1,null,{gain:.5}),{code:'fl_eq_unknown'});
 assert.throws(()=>flEqBandOps(7,3,[.5,.5,.5],{gain:.5}));assert.throws(()=>flEqBandOps(126,0,[.5,.5,.5],{gain:.5}));assert.throws(()=>flEqBandOps(7,0,[.5,.5,.5],{gain:NaN}));
});
test('an EQ band drag writes the whole band, coalesced, and keeps the values that did not move',()=>{
 const {session,sent,time,remote,state}=rig({target:{kind:'eq',mixerTrack:7},state:{'mx/7/eq/0':[.5,.2,.4],'mx/7/eq/1':[.5,.5,.3]}});
 session.start();
 assert.deepEqual(sent[0],[['px/pw/fl.eq.7',{by:'web-test',t:Math.floor(time.now()/1000)}]]);sent.length=0;
 assert.equal(session.model().title,'Insert 7 · Equalizer');assert.equal(session.model().status,null);
 session.begin(0);
 for(let i=1;i<=40;i++){session.inputBand(0,'gain',.5+i/100);time.advance(5);}
 session.inputBand(0,'frequency',.33);
 remote([['mx/7/eq/0',[0,0,0]]]);
 assert.deepEqual(session.model().bands[0].gain,.9,'the dragged band keeps this page’s values');
 session.end(0);
 assert.ok(sent.length<=8,`${sent.length} batches in 200 ms`);
 for(const batch of sent){assert.equal(batch.length,1);assert.equal(batch[0][0],'mx/7/eq/0');assert.equal(batch[0][1].length,3);}
 assert.deepEqual(sent.at(-1),[['mx/7/eq/0',[.9,.33,.4]]]);
 assert.deepEqual(state['mx/7/eq/1'],[.5,.5,.3]);
 // The high band is unknown: it cannot be moved, and that is reported once.
 sent.length=0;assert.equal(session.inputBand(2,'gain',.7),false);assert.deepEqual(sent,[]);assert.equal(session.model().bands[2].known,false);
 time.advance(400);remote([['mx/7/eq/0',[.1,.1,.1]]]);assert.equal(session.model().bands[0].gain,.1);
});
test('an EQ no desktop has reported says so',()=>{
 const {session,time}=rig({target:{kind:'eq',mixerTrack:0},state:{}});
 session.start();assert.match(session.model().status.text,/Asking FL Studio for this track’s EQ/);assert.equal(session.model().title,'Master · Equalizer');
 time.advance(FL_CATALOGUE_WAIT_MS+150);assert.match(session.model().status.text,/has not reported this track’s EQ/);
});

test('the effect rack opens the panel from a slot’s menu and marks a bypass a member did not apply',async()=>{
 const state={'mx/5/1':{n:'EQ',m:1}},sent=[],menus=[],timers=[],dialogs=[];let ops=null,signal=null,t=50_000;
 const room={state:()=>state,join:async()=>({}),selfId:()=>'web-test',peers:()=>[DESKTOP],onOps(cb){ops=cb;return()=>{};},onSignal(cb){signal=cb;return()=>{};},onPresence(){return()=>{};},
  sendOps:batch=>{sent.push(batch);for(const [key,value]of batch){if(value===null)delete state[key];else state[key]=value;}return true;}};
 const buttons={};
 const host={innerHTML:'',querySelector:()=>null,querySelectorAll(selector){
  if(selector==='[data-fl-bypass]')return[buttons.led={dataset:{flBypass:'1'}}];
  if(selector==='[data-fl-slot]')return[buttons.slot={dataset:{flSlot:'1'},getBoundingClientRect:()=>({left:0,bottom:0})}];
  if(selector==='[data-fl-eq]')return /data-fl-eq/.test(host.innerHTML)?[buttons.eq={}]:[];
  return[];}};
 const dialog=(title,content,options)=>{const panel={innerHTML:'',isConnected:true,querySelector:()=>null},made={title,options,panel,listeners:{},querySelector:()=>panel,addEventListener(type,fn){made.listeners[type]=fn;},close(){made.listeners.close?.();}};dialogs.push(made);return made;};
 const row={kind:'flInsert',name:'Drums',fl:{insert:5}};
 const ui=installFlLive({getRoom:()=>room,isFlProject:()=>true,$:s=>s==='#effect-rack'?host:null,esc:String,toast(){},fail:error=>{throw error;},menu:(event,items)=>menus.push(items),dialog,
  now:()=>t,later:(fn,ms)=>{timers.push({fn,ms});},onRoomChange:()=>ui.renderEffects(row)});
 ui.sync();await Promise.resolve();await Promise.resolve();
 ui.renderEffects(row);
 buttons.slot.onclick({});
 const item=menus.at(-1).find(entry=>entry[0]==='Parameters…');assert.ok(item,'an occupied slot offers its parameters');
 item[2]();
 assert.equal(dialogs.length,1);assert.equal(dialogs[0].options.modeless,true);
 assert.deepEqual(sent.at(-1),[['px/pw/fl.fx.5.0',{by:'web-test',t:50}]]);
 item[2]();assert.equal(dialogs.length,1,'the same slot opens one panel');
 buttons.eq.onclick({});
 assert.equal(dialogs.length,2);assert.deepEqual(sent.at(-1),[['px/pw/fl.eq.5',{by:'web-test',t:50}]]);
 // The bypass: the shipped key, and the member's report on the lamp.
 buttons.led.onclick();
 assert.deepEqual(sent.at(-1),[['fx/5/0/enabled',['EQ',0]]]);
 ops([['fx/5/0/enabled',['EQ',0]]],{own:true});
 signal('mac-1',{freestyleLevel:1,unapplied:['fx/5/0/enabled']});
 assert.doesNotMatch(host.innerHTML,/data-fl-note/);
 t+=2100;timers.filter(timer=>timer.ms<6000).forEach(timer=>timer.fn());
 assert.match(host.innerHTML,/data-fl-note="unapplied"/);assert.match(host.innerHTML,/Not applied in Synthetic Sam’s DAW/);
 signal('mac-1',{freestyleLevel:1,unapplied:[]});
 assert.doesNotMatch(host.innerHTML,/data-fl-note/);
 // Closing a panel withdraws its want; leaving the FL project closes the rest.
 dialogs[0].close();
 assert.deepEqual(sent.at(-1),[['px/pw/fl.fx.5.0',null]]);assert.equal(ui.panels.size,1);
 for(const made of dialogs)made.close();
 assert.equal(ui.panels.size,0);
});
