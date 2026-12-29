import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';

// What locks Undo ("The project changed outside …") and what does not. Six views share this history.
const VIEWS=['Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band','Trashlab','Vegetable Studio'].filter(view=>existsSync(new URL(`../${view}/cloud-pattern-history.js`,import.meta.url)));
for(const view of VIEWS){
 const at=name=>new URL(`../${view}/${name}`,import.meta.url);
 test(`${view}: a share link made for a new project and a later save time do not lock Undo; another person's change does`,async()=>{
  const {CloudPatternHistory}=await import(at('cloud-pattern-history.js')),{normalizeCloudProject}=await import(at('cloud-session.js'));
  const project=({volume=.8,savedAt='2026-01-01T00:00:00Z',...more}={})=>normalizeCloudProject({id:'p',title:'P',bpm:120,timelineRevision:savedAt,share:{linkEnabled:false,visibility:'private'},role:'owner',lanes:[],placements:[],clips:[],patterns:[{id:'a',name:'a',bars:1,ppq:96,updatedAt:savedAt,pattern:{sources:[{id:'kick',kind:'sample',name:'Kick',audioFileId:'f',volume}],events:[]}}],...more});
  const opened=()=>{const history=new CloudPatternHistory({engine:{session:{}}});history.context=()=>({projectId:'p',trackId:'t',contextVersion:1});history.observe(project());history.entries=[{kind:'external_step'}];history.index=1;return history;};
  for(const same of[{share:{linkEnabled:true,visibility:'private'}},{savedAt:'2026-01-01T00:00:05Z'},{notes:'Ideas',studioUrl:'https://freestyle.audio/x'}]){const history=opened();assert.equal(history.drifted(project(same)),false);history.observe(project(same));assert.equal(history.blocked,null,JSON.stringify(same));assert.equal(history.entries.length,1);}
  for(const other of[{volume:.3},{title:'Renamed'},{bpm:90}]){const history=opened();assert.equal(history.drifted(project(other)),true);history.observe(project(other));assert.match(String(history.blocked),/changed outside/,JSON.stringify(other));}
 });
 test(`${view}: a channel save is fenced, so that a project read already under way does not bring the old value back`,async()=>{
  const [ops,app]=await Promise.all(['pattern-channel-ops.js','app.js'].map(name=>readFile(at(name),'utf8'))),made=app.split('\n').filter(line=>line.includes('new PatternChannelOps('));
  assert.ok(made.length);for(const line of made)assert.match(line,/fence:write=>engine\.session\.fenceMutation\(write,\{limitMs:30_000\}\)/);assert.equal(ops.split('this.client.call(operationId').length,2);assert.match(ops,/await this\.fence\(\(\)=>this\.client\.call\(operationId/);
  const {CloudSession}=await import(at('cloud-session.js')),session=Object.create(CloudSession.prototype),before=session.mutationEpoch||0,run=session.fenceMutation(async()=>'saved');assert.equal(session.mutationsInFlight,1);assert.equal(await run,'saved');assert.equal(session.mutationsInFlight,0);assert.ok(session.mutationEpoch>before);
  let settle;const slow=session.fenceMutation(()=>new Promise(resolve=>{settle=resolve;}),{limitMs:20}),idle=session.mutationsIdle(2000);assert.equal(await idle,true,'a write that never settles does not hold reads back for good');assert.equal(session.mutationsInFlight,0);
  const epoch=session.mutationEpoch;settle('late');assert.equal(await slow,'late');assert.equal(session.mutationsInFlight,0);assert.ok(session.mutationEpoch>epoch,'a read that overlapped its end is still repeated');
 });
}
