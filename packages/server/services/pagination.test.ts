import assert from 'node:assert/strict';
import test from 'node:test';
import {pageWindow} from '../utils/pagination.ts';

test('page bounds recover after deletions and normalize invalid client parameters',()=>{
 assert.deepEqual(pageWindow(0,99,20),{total:0,page:1,pageSize:20,offset:0});
 assert.deepEqual(pageWindow(41,99,20),{total:41,page:3,pageSize:20,offset:40});
 assert.deepEqual(pageWindow(20,2,20),{total:20,page:1,pageSize:20,offset:0});
 assert.deepEqual(pageWindow(41,2.9,20),{total:41,page:2,pageSize:20,offset:20});
 for(const page of [NaN,Infinity,-3,0,'invalid'])assert.equal(pageWindow(41,page,20).page,1);
});

test('page sizes retain the caller default and limit each database query to at most 50 rows',()=>{
 for(const pageSize of [undefined,NaN,Infinity,-1,0,'invalid']){
  assert.equal(pageWindow(100,1,pageSize).pageSize,20);
  assert.equal(pageWindow(100,1,pageSize,10).pageSize,10);
 }
 assert.deepEqual(pageWindow(100,2,'10',10),{total:100,page:2,pageSize:10,offset:10});
 assert.equal(pageWindow(100,1,10.9).pageSize,10);
 assert.equal(pageWindow(100,1,0.5).pageSize,1);
 assert.equal(pageWindow(100,1,51).pageSize,50);
 assert.equal(pageWindow(100,1,500000).pageSize,50);
});
