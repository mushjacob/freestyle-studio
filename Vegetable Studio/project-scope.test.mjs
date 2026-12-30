/** project-scope.js: what began in a new project goes on when that project gets its first track. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {sameProjectScope} from './project-scope.js';

const scope=(extra={})=>({projectId:'p1',trackId:'t1',loadVersion:2,contextVersion:3,...extra});
test('the same project, also as its JSON',()=>{assert.equal(sameProjectScope(scope(),scope()),true);assert.equal(sameProjectScope(JSON.stringify(scope()),scope()),true);});
test('the first track of a project without one',()=>{assert.equal(sameProjectScope(scope({trackId:''}),scope()),true);assert.equal(sameProjectScope(JSON.stringify(scope({trackId:''})),scope()),true);});
test('everything else is a change',()=>{
 for(const change of [{projectId:'p2'},{trackId:'t2'},{loadVersion:3},{contextVersion:4}])assert.equal(sameProjectScope(scope(),scope(change)),false);
 assert.equal(sameProjectScope(scope({trackId:''}),scope({projectId:'p2'})),false);assert.equal(sameProjectScope(scope({trackId:''}),scope({loadVersion:3})),false);
 assert.equal(sameProjectScope(scope(),scope({trackId:''})),false);assert.equal(sameProjectScope(undefined,scope()),false);assert.equal(sameProjectScope('no json',scope()),false);
});
