import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {flAutomationClips,flAutomationCreateOps,flAutomationTargetLabel,flChannelKnobValue,flChannelWordsKnown} from './fl-room.js';
import {installFlLive} from './fl-live-ui.js';

const KNOWS=['channel_volume','channel_pan'];
const fl=(id,extra={})=>({id,name:id,role:'editor',daw:'FL Studio',dawConnected:true,file:{versionId:'v',knows:KNOWS},...extra});
const web={id:'me',name:'Me',role:'owner',daw:'Freestyle Studio',dawConnected:false};

test('a channel can be automated once every FL Studio in the session that may edit knows both words',()=>{
 const yes=[[fl('a')],[web,fl('a'),fl('b')],[fl('a'),fl('v',{role:'viewer',file:undefined})],[fl('a'),{id:'l',role:'editor',daw:'Logic Pro',dawConnected:true}],
  [fl('a'),fl('idle',{dawConnected:false,file:undefined})],[fl('a',{daw:'fl_studio'})],[fl('a',{file:{knows:[...KNOWS,'later']}})]];
 const no=[null,[],[web],[fl('a',{file:undefined})],[fl('a',{file:null})],[fl('a',{file:{versionId:'v'}})],[fl('a',{file:{knows:'channel_volume channel_pan'}})],
  [fl('a',{file:{knows:['channel_volume']}})],[fl('a'),fl('b',{file:undefined})],[fl('a'),fl('b',{daw:'FL Studio 2025',file:undefined})],[fl('a'),fl('b',{daw:'fl_studio',file:undefined})],
  [fl('v',{role:'viewer'})],[fl('a',{dawConnected:false})]];
 for(const peers of yes)assert.equal(flChannelWordsKnown(peers),true,JSON.stringify(peers));
 for(const peers of no)assert.equal(flChannelWordsKnown(peers),false,JSON.stringify(peers));
});

test('the four words of a channel have their own names, a mixer track keeps its two',()=>{
 const state={'ch/0/name':'Kick','mx/2/name':'Drums'},label=target=>flAutomationTargetLabel(state,target);
 assert.equal(label({c:0,k:'vol'}),'Kick volume multiplier');assert.equal(label({c:0,k:'pan'}),'Kick pan offset');
 assert.equal(label({c:0,k:'channel_volume'}),'Kick volume');assert.equal(label({c:0,k:'channel_pan'}),'Kick pan');
 assert.equal(label({mt:2,k:'vol'}),'Drums volume');assert.equal(label({mt:2,k:'pan'}),'Drums pan');assert.equal(label({mt:0,k:'vol'}),'Master volume');
 assert.equal(label({mt:2,k:'channel_volume'}),null);assert.equal(label({c:0,k:'something'}),null);assert.equal(label({c:0,p:3}),'Kick parameter 4');
});

test('existing clips are listed with every word',()=>{
 for(const [k,name]of [['vol','Kick volume multiplier'],['pan','Kick pan offset'],['channel_volume','Kick volume'],['channel_pan','Kick pan'],['later','Automation 6']]){
  const [clip]=flAutomationClips({'ch/0/name':'Kick','at/5':{c:0,k},'am/5':[[0,.5,0,0],[96,1,0,0]],'pl/1/a1':{au:5,s:0,l:96}});
  assert.equal(clip.name,name);assert.equal(clip.points.length,2);assert.deepEqual(clip.target,{c:0,k});
 }
});

test('a new clip of a channel uses the words for its own volume and pan, one of a mixer track the old ones',()=>{
 const make=target=>flAutomationCreateOps({'ch/count':3},{target,playlistTrack:1,start:0,length:96,value:.5,id:'s-au1234'}).ops[0];
 assert.deepEqual(make({channel:0,control:'channel_volume'}),['at/3',{c:0,k:'channel_volume'}]);
 assert.deepEqual(make({channel:0,control:'channel_pan'}),['at/3',{c:0,k:'channel_pan'}]);
 assert.deepEqual(make({mixerTrack:2,control:'vol'}),['at/3',{mt:2,k:'vol'}]);
 for(const target of [{channel:0,control:'vol'},{channel:0,control:'pan'},{mixerTrack:2,control:'channel_volume'},{channel:0,control:'later'}])assert.throws(()=>make(target));
});

test('a new clip starts where the channel’s own knob stands',()=>{
 const state={'ch/0/vol':.5,'ch/0/pan':-.5,'ch/1/vol':1.2,'mx/1/vol':.1,'ch/0/fx':1};
 assert.equal(flChannelKnobValue(state,0,'channel_volume'),.5);assert.equal(flChannelKnobValue(state,0,'channel_pan'),.25);
 assert.equal(flChannelKnobValue(state,1,'channel_volume'),1);assert.equal(flChannelKnobValue(state,1,'channel_pan'),.5);
 assert.equal(flChannelKnobValue(state,9,'channel_volume'),.78125);
});

function studio(peers,options={channelAutomation:true}){
 const sent=[],errors=[],toasts=[],state={'ch/count':2,'ch/0/name':'Kick','ch/0/vol':.5};
 const room={state:()=>state,join:async()=>({}),onOps(){},onState(cb){cb({joined:true,role:'editor'});},sendOps:ops=>{sent.push(ops);return true;},peers:()=>peers.now};
 const ui=installFlLive({...options,getRoom:()=>room,isFlProject:()=>true,$:()=>null,esc:String,uid:()=>'abcd1234',toast:text=>toasts.push(text),fail:error=>errors.push(error),later:()=>0});
 ui.sync();return{ui,sent,errors,toasts};
}
test('the page asks again when the item is chosen: an older FL Studio may have joined meanwhile',async()=>{
 const peers={now:[fl('a')]},{ui,sent,errors}=studio(peers);await Promise.resolve();await Promise.resolve();
 assert.equal(ui.canAutomateChannels(),true);
 const item=ui.automationItem({channel:0,control:'channel_volume'},.5,'Kick volume');
 peers.now=[fl('a'),fl('old',{file:{versionId:'v'}})];
 assert.equal(ui.canAutomateChannels(),false);item[2]();
 assert.deepEqual(sent,[]);assert.equal(errors.length,1);
 // A mixer track's clip has nothing to do with it.
 ui.automationItem({mixerTrack:1,control:'vol'},.8,'Drums volume')[2]();
 assert.deepEqual(sent[0][0],['at/2',{mt:1,k:'vol'}]);
 peers.now=[fl('a')];item[2]();
 assert.deepEqual(sent[1][0],['at/2',{c:0,k:'channel_volume'}]);
});
test('making them is switched off for now, whoever is here',async()=>{
 const {ui,sent,errors}=studio({now:[fl('a')]},{});await Promise.resolve();await Promise.resolve();
 assert.equal(ui.canAutomateChannels(),false);
 ui.automationItem({channel:0,control:'channel_volume'},.5,'Kick volume')[2]();
 assert.deepEqual(sent,[]);assert.equal(errors[0].code,'fl_words_unknown');
 ui.automationItem({mixerTrack:1,control:'vol'},.8,'Drums volume')[2]();
 assert.deepEqual(sent[0][0],['at/2',{mt:1,k:'vol'}]);
});
test('the channel menu shows no automation entry while it has none to offer',()=>{
 const app=fs.readFileSync(new URL('./app.js',import.meta.url),'utf8');
 const start=app.indexOf('function channelAutomationItems(c)'),source=app.slice(start,app.indexOf('\n',start));
 const items=known=>new Function('flLive','flSourceRef','flChannelKnobValue','c',`${source};return channelAutomationItems(c);`)(
  {active:true,canAutomateChannels:()=>known,state:()=>({'ch/4/vol':.5}),automationItem:(target,value,label)=>[label,'',()=>({target,value}),false,'']},()=>({channel:4}),flChannelKnobValue,{name:'Kick',cloudSource:{}});
 assert.deepEqual(items(false),[]);
 const shown=items(true);assert.deepEqual(shown.map(item=>item.label),['Volume','Panning']);
 assert.deepEqual(shown[0].run(),{target:{channel:4,control:'channel_volume'},value:.5});
 assert.deepEqual(shown[1].run().target,{channel:4,control:'channel_pan'});
 assert.match(app,/\.\.\.\(automation\.length\?\[\{label:'Create automation clip',submenu:automation\}\]:\[\]\)/);
});
