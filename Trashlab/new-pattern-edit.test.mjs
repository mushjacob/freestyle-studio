import test from 'node:test';
import assert from 'node:assert/strict';
import {rebaseLocalEdits} from './cloud-edit-rebase.js';
import {normalizeCloudProject,serializeCloudPattern} from './cloud-session.js';

const fresh={id:'local-1',name:'Pattern 2',bars:1,steps:{},notes:{}},sounds=['kick','keys'].map(id=>({id})),base={patterns:[fresh],channels:sounds,clips:[],selectedPattern:'local-1'},saved={patterns:[{...fresh,id:'saved-1',cloudId:'saved-1'}],channels:sounds,clips:[],selectedPattern:'saved-1'},ids={patterns:{'local-1':'saved-1'}};
const edited=change=>({...base,patterns:[{...fresh,...change}]});
test('a new pattern whose length and name change while it is saved keeps both, under its saved id',()=>{
 const out=rebaseLocalEdits(edited({bars:2,name:'Beat'}),base,saved,ids);assert.equal(out.patterns.length,1);assert.deepEqual(out.patterns[0],{...fresh,id:'saved-1',cloudId:'saved-1',bars:2,name:'Beat'});assert.equal(out.selectedPattern,'saved-1');
});
test('steps and notes entered in a new, empty pattern while it is saved are kept under its saved id',()=>{
 const steps={kick:[true,false,true]},notes={keys:[{id:'n1',start:0,duration:1,pitch:60}]},out=rebaseLocalEdits(edited({steps,notes,bars:2}),base,saved,ids);
 assert.deepEqual(out.patterns,[{...fresh,id:'saved-1',cloudId:'saved-1',bars:2,steps,notes}]);assert.equal(out.selectedPattern,'saved-1');
});
test('they are kept on top of what else was saved meanwhile',()=>{
 const other={id:'p0',name:'Pattern 1',bars:1,steps:{kick:[true]},notes:{}},out=rebaseLocalEdits({...edited({steps:{kick:[true]}}),patterns:[other,{...fresh,steps:{kick:[true]}}]},{...base,patterns:[other,fresh]},{...saved,patterns:[{...other,name:'Renamed'},...saved.patterns]},ids);
 assert.deepEqual(out.patterns.map(pattern=>[pattern.id,pattern.name,pattern.steps]),[['p0','Renamed',{kick:[true]}],['saved-1','Pattern 2',{kick:[true]}]]);
});
// The second save: the pattern went out with a kick, came back with rows of its own, and more was entered meanwhile.
const KICK='pattern-source:["p0","sample:k"]',OWN='pattern-source:["saved-1","sample:k"]',HAT='sample:h';
const channels=[{id:KICK,sourceId:'sample:k'},{id:HAT,sourceId:HAT}],sent={...fresh,steps:{[KICK]:[true,false]}},stored={...fresh,id:'saved-1',cloudSources:{[OWN]:'sample:k'},steps:{[OWN]:[.78125,false]},notes:{[OWN]:[]}};
const second=(change,to=stored)=>rebaseLocalEdits({patterns:[{...sent,...change}],channels},{patterns:[sent],channels},{patterns:[to],channels:[...channels,{id:OWN,sourceId:'sample:k'}]},ids).patterns[0];
test('what is entered while the first steps of a new pattern are saved goes to the row that plays the same sound',()=>{
 const out=second({steps:{[KICK]:[true,true],[HAT]:[false,true]}});assert.equal(out.id,'saved-1');assert.deepEqual(out.steps,{[OWN]:[true,true],[HAT]:[false,true]});assert.deepEqual(out.cloudSources,stored.cloudSources);
 assert.deepEqual(second({steps:{[KICK]:[false,false]}}).steps,{[OWN]:[false,false]});assert.deepEqual(second({steps:{}}).steps,{[OWN]:[]});
 assert.deepEqual(second({notes:{[HAT]:[{id:'n',start:0,duration:1,pitch:60}]}}).steps,stored.steps);
});
test('it is refused, not guessed, when something else was saved or a row has no place',()=>{
 for(const attempt of [()=>second({steps:{[KICK]:[true,true]}},{...stored,steps:{[OWN]:[false,.78125]}}),()=>second({steps:{[KICK]:[true,false],'sample:gone':[true]}}),()=>second({steps:{[KICK]:[true,true]},cloudRaw:{a:1}})])assert.throws(attempt,{code:'edit_rebase_conflict'});
});
// Pattern 1 alone uses the kick, so its channel is named after the sound. Pattern 2 (with a kick) and the empty Pattern 3 go
// out in one save. That makes the kick a shared sound: every pattern has a kick channel of its own then, and the old one is gone.
const kick={id:'sample:k',kind:'sample',name:'Kick',audioFileId:'k',volume:.5,order:0},hit=tick=>({id:'e'+tick,type:'sample',sourceId:'sample:k',tick,velocity:.78});
const stored3=(...patterns)=>normalizeCloudProject({id:'p',name:'P',bpm:120,timelineRevision:'r',lanes:[],placements:[],clips:[],patterns:patterns.map(([id,sources,events])=>({id,name:id,ppq:96,bars:1,lengthTicks:384,pattern:{version:1,sources,events}}))},{},{projectId:'p',trackId:null});
function sharedWhileSaving(){
 const page=stored3(['p1',[kick],[hit(0)]]),add=(id,steps)=>({id,name:id,bars:1,steps,notes:{}}),sent={...page,patterns:[...page.patterns,add('local-2',{'sample:k':[true]}),add('local-3',{})]};
 return{sent,local:steps=>({...sent,patterns:sent.patterns.map(pattern=>pattern.id==='local-3'?{...pattern,steps}:pattern)}),ids:{patterns:{'local-2':'p2','local-3':'p3'}},confirmed:(...more)=>stored3(['p1',[kick],[hit(0)]],['p2',[{...kick,volume:.9}],[hit(0)]],['p3',[],[]],...more)};
}
test('a step in a new, empty pattern is not lost when its sound becomes shared in the same save',()=>{
 const {sent,local,ids,confirmed}=sharedWhileSaving(),after=confirmed();assert.ok(!after.channels.some(channel=>channel.id==='sample:k'),'the channel has another name now');
 const out=rebaseLocalEdits(local({'sample:k':[false,true]}),sent,after,ids),pattern=out.patterns.find(item=>item.id==='p3'),written=serializeCloudPattern(pattern,out).pattern;
 assert.equal(written.sources.length,1);assert.equal(written.sources[0].audioFileId,'k');assert.equal(written.sources[0].volume,.5,'with the settings of the channel it was entered on');assert.deepEqual(written.events.map(event=>event.tick),[24]);
});
test('a row whose sound is gone, or could be one of several, raises the conflict and is never dropped',()=>{
 const {sent,local,ids}=sharedWhileSaving(),edit=local({'sample:k':[false,true]}),lost=stored3(['p1',[],[]],['p2',[],[]],['p3',[],[]]),several=stored3(['p1',[],[]],['p2',[kick],[hit(0)]],['p3',[],[]],['p4',[kick],[hit(0)]]);
 for(const after of [lost,several])assert.throws(()=>rebaseLocalEdits(edit,sent,after,ids),{code:'edit_rebase_conflict'});
});
test('a sound added together with the step goes along',()=>{
 const added={...base,channels:[...sounds,{id:'new-sound'}],patterns:[{...fresh,steps:{'new-sound':[true]}}]},out=rebaseLocalEdits(added,base,saved,ids);assert.deepEqual(out.patterns[0].steps,{'new-sound':[true]});assert.ok(out.channels.some(channel=>channel.id==='new-sound'));
});
test('notes off the grid come back in ticks and still count as the same notes',()=>{
 const note={id:'n',start:.3333333,duration:.1666667,pitch:60,velocity:.8},back={...note,id:'saved-n',start:32/96,duration:16/96},channels=sounds,first={...fresh,notes:{keys:[note]}};
 const out=rebaseLocalEdits({patterns:[{...first,steps:{kick:[true]}}],channels},{patterns:[first],channels},{patterns:[{...fresh,id:'saved-1',cloudSources:{keys:'keys'},notes:{keys:[back]}}],channels},ids).patterns[0];
 assert.deepEqual(out.steps,{kick:[true]});assert.deepEqual(out.notes,{keys:[back]});
});
test('without the id Freestyle gave it, nothing is carried over',()=>assert.throws(()=>rebaseLocalEdits(edited({bars:2}),base,saved,{}),{code:'edit_rebase_conflict'}));
