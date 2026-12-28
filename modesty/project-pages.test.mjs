import test from 'node:test';
import assert from 'node:assert/strict';
import {StudioApiAdapter} from './studio-api-adapter.js';

/** A project whose lanes come in pages: the card holds one of two and carries its own, longer tag. */
function adapter(listTag,projectTag='"r1.59e418"'){
 const api=Object.create(StudioApiAdapter.prototype),lanes=[{id:'a'},{id:'b'}];
 Object.assign(api,{operations:{listLanes:['get','/lanes',{parameters:[]}]},spec:{},request:(operation,args)=>({operation,args})});
 api.execute=async({operation,args})=>operation==='getProject'?{headers:{etag:projectTag},data:{id:'p',lanes:lanes.slice(0,1),clips:[],patterns:[],placements:[],counts:{lanes:2},truncated:{lanes:true}}}
  :{headers:{etag:listTag},data:{data:args.cursor?lanes.slice(1):lanes.slice(0,1),pagination:args.cursor?{hasMore:false}:{hasMore:true,nextCursor:'next'}}};
 return api;
}
test('a project too large for one answer opens with all its lanes',async()=>{const project=await adapter('"r1"').project({project_id:'p'});assert.deepEqual(project.lanes.map(lane=>lane.id),['a','b']);assert.equal(project.truncated.lanes,false);});
test('a compressed answer adds its encoding to the tag, which is not a change',async()=>{
 for(const [list,project] of [['"r1-gzip"','"r1.59e418"'],['"r1"','"r1.59e418-br"'],['W/"r1-zstd"','"r1.59e418-deflate"']])assert.equal((await adapter(list,project).project({project_id:'p'})).lanes.length,2,`${list} ${project}`);
 await assert.rejects(adapter('"r2-gzip"','"r1.59e418-gzip"').project({project_id:'p'}),{code:'studio_revision_changed'});
});
test('pages of a newer revision are still refused',async()=>{await assert.rejects(adapter('"r2"').project({project_id:'p'}),{code:'studio_revision_changed'});});
