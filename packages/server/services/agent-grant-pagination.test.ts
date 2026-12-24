import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);
    if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});

test('agent grant pages retain full history, stable ordering and account privacy',async t=>{
  const previous={...process.env},root=mkdtempSync(join(tmpdir(),'stock-grant-pages-'));
  Object.assign(process.env,{STORAGE_DIR:root,LOG_DIR:join(root,'logs'),NODE_ENV:'test'});
  delete process.env.APP_DEPLOYMENT;delete process.env.FNOS_SOCKET_PATH;delete process.env.STANDALONE_AUTH;
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const service=await import('./agent-access.service.ts');
  const operations=await import('./agent-tools.service.ts');
  const owner={id:'local-owner',displayName:'管理员',isGatewayAuthenticated:false,isGatewayAdmin:false};
  const other={id:'other-agent-owner',displayName:'其他账号',isGatewayAuthenticated:true,isGatewayAdmin:true};
  try{
    const db=getDatabase();
    db.prepare('INSERT INTO users(id,display_name)VALUES(?,?)').run(other.id,other.displayName);
    const insert=db.prepare('INSERT INTO agent_grants(id,user_id,family_id,name,scopes_json,token_hash,token_hint,created_at,expires_at,revoked_at)VALUES(?,?,?,?,?,?,?,?,?,?)');
    const ids=Array.from({length:105},(_,i)=>'history-'+String(i).padStart(3,'0'));
    for(const [i,id] of ids.entries())insert.run(id,owner.id,'default-family','历史授权 '+i,'["inventory:read"]',createHash('sha256').update('fixture-'+id).digest('hex'),'hint'+String(i).padStart(2,'0'),'2026-01-01T00:00:00.000Z',i%2?'2099-01-01T00:00:00.000Z':'2026-01-02T00:00:00.000Z',i%2?'2026-01-02T00:00:00.000Z':null);
    insert.run('private-other',other.id,'default-family','其他账号的私有授权','["inventory:read"]',createHash('sha256').update('other-fixture').digest('hex'),'other1','2099-01-01T00:00:00.000Z','2099-02-01T00:00:00.000Z',null);

    await t.test('reaches older than one hundred grants without duplicates or omissions',()=>{
      const seen:string[]=[];
      for(let page=1;page<=11;page++){
        const result=service.listAgentGrantsPage(owner,{page});
        assert.equal(result.pageSize,10);assert.equal(result.total,105);assert.equal(result.page,page);
        assert.equal(result.items.length,page===11?5:10);
        seen.push(...result.items.map(row=>row.id));
      }
      assert.deepEqual(seen,[...ids].reverse());
      assert.equal(new Set(seen).size,105);
      assert.deepEqual(service.listAgentGrantsPage(owner,{page:2}),service.listAgentGrantsPage(owner,{page:2}));
    });

    await t.test('scopes every page to the caller and never returns token hashes',()=>{
      const ownerRows=service.listAgentGrantsPage(owner,{page:1});
      assert.ok(ownerRows.items.every(row=>row.name!=='其他账号的私有授权'));
      for(const row of ownerRows.items){
        assert.deepEqual(row.scopes,['inventory:read']);
        assert.match(row.tokenHint,/^hint/);
        assert.ok(!('token' in row));assert.ok(!('tokenHash' in row));assert.ok(!('token_hash' in row));
      }
      const otherRows=service.listAgentGrantsPage(other,{page:99});
      assert.equal(otherRows.total,1);assert.equal(otherRows.page,1);
      assert.deepEqual(otherRows.items.map(row=>row.id),['private-other']);
      const empty=service.listAgentGrantsPage({...other,id:'no-grants'},{page:99});
      assert.equal(empty.page,1);assert.equal(empty.total,0);assert.deepEqual(empty.items,[]);
    });

    await t.test('keeps the effective-grant limit independent from historical pages',()=>{
      const input={familyId:'default-family',name:'有效授权',days:30,scopes:['inventory:read']};
      const active=Array.from({length:20},()=>service.createAgentGrant(owner,input));
      assert.equal(service.listAgentGrantsPage(owner,{page:1}).total,125);
      assert.throws(()=>service.createAgentGrant(owner,input),/20 份有效授权/);
      service.revokeAgentGrant(owner,active[0].id);
      assert.ok(service.createAgentGrant(owner,input).token.startsWith('jz_'));
      assert.throws(()=>service.createAgentGrant(owner,input),/20 份有效授权/);
    });

    await t.test('recovers from a deleted last page and preserves legacy callers',()=>{
      const last=service.listAgentGrantsPage(owner,{page:99});
      assert.equal(last.page,13);assert.equal(last.items.length,6);
      for(const row of last.items)db.prepare('DELETE FROM agent_grants WHERE id=?').run(row.id);
      const recovered=service.listAgentGrantsPage(owner,{page:13});
      assert.equal(recovered.total,120);assert.equal(recovered.page,12);assert.equal(recovered.items.length,10);
      assert.equal(service.listAgentGrants(owner).length,100);
      assert.equal(service.listAgentGrantsPage(owner,{pageSize:500}).pageSize,50);
      assert.equal(service.listAgentGrantsPage(owner,{page:0,pageSize:-1}).page,1);
      assert.equal(service.listAgentGrantsPage(owner,{page:0,pageSize:-1}).pageSize,10);
    });

    const activeGrant=db.prepare('SELECT id FROM agent_grants WHERE user_id=? AND revoked_at IS NULL AND expires_at>? LIMIT 1').get(owner.id,new Date().toISOString()) as {id:string};
    db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family',?,'member')").run(other.id);
    const operationIds=Array.from({length:65},(_,i)=>'owned-operation-'+String(i).padStart(3,'0'));
    const insertOperation=db.prepare('INSERT INTO agent_operations(id,grant_id,request_id,tool,params_json,snapshot_json,fingerprint,status,created_at,expires_at)VALUES(?,?,?,?,?,?,?,?,?,?)');
    for(const id of operationIds)insertOperation.run(id,activeGrant.id,id,'prepare_stock_in',JSON.stringify({name:'自己的物品'}),'{}','','rejected','2026-01-01T00:00:00.000Z','2099-01-01T00:00:00.000Z');
    insertOperation.run('other-operation','private-other','other-request','prepare_stock_in',JSON.stringify({name:'其他用户的秘密物品'}),'{}','','rejected','2099-01-01T00:00:00.000Z','2099-02-01T00:00:00.000Z');
    db.prepare("UPDATE agent_grants SET scopes_json='[\"inventory:read\",\"inventory:propose\"]' WHERE id='history-101'").run();
    db.prepare("INSERT INTO app_settings(setting_key,value_json)VALUES('agent.access',?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json").run(JSON.stringify({enabled:true}));
    insertOperation.run('revoked-pending','history-101','revoked-request','prepare_stock_in','{}','{}','','pending','2099-01-01T00:00:00.000Z','2099-02-01T00:00:00.000Z');

    await t.test('paginates operation history beyond fifty records and preserves unavailable pending status',()=>{
      const seen:string[]=[];
      for(let page=1;page<=7;page++){
        const result=operations.listAgentOperationsPage(owner,{page});
        assert.equal(result.total,66);assert.equal(result.pageSize,10);assert.equal(result.page,page);
        assert.equal(result.items.length,page===7?6:10);
        seen.push(...result.items.map(row=>row.operationId));
      }
      assert.deepEqual(seen,['revoked-pending',...operationIds.toReversed()]);
      assert.equal(new Set(seen).size,66);
      const unavailable=operations.listAgentOperationsPage(owner,{page:1}).items.find(row=>row.operationId==='revoked-pending');
      assert.equal(unavailable?.status,'unavailable');
      assert.equal(operations.listAgentOperations(owner).length,50);
      assert.equal(operations.listAgentOperationsPage(owner,{pageSize:500}).pageSize,50);
    });

    await t.test('opens the focused operation page without leaking other users or families',()=>{
      const focused=operations.listAgentOperationsPage(owner,{operationId:operationIds[0]});
      assert.equal(focused.total,66);assert.equal(focused.page,7);
      assert.ok(focused.items.some(row=>row.operationId===operationIds[0]));
      const privateFocus=operations.listAgentOperationsPage(owner,{operationId:'other-operation'});
      assert.equal(privateFocus.total,66);assert.equal(privateFocus.page,1);
      assert.ok(!JSON.stringify(privateFocus).includes('其他用户的秘密物品'));
      const otherRows=operations.listAgentOperationsPage(other,{operationId:operationIds[0]});
      assert.equal(otherRows.total,1);assert.equal(otherRows.page,1);
      assert.deepEqual(otherRows.items.map(row=>row.operationId),['other-operation']);
      db.prepare("DELETE FROM family_members WHERE user_id=? AND family_id='default-family'").run(owner.id);
      try{
        const inaccessible=operations.listAgentOperationsPage(owner,{operationId:operationIds[0],page:7});
        assert.equal(inaccessible.total,0);assert.equal(inaccessible.page,1);assert.deepEqual(inaccessible.items,[]);
      }finally{db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family',?,'owner')").run(owner.id);}
    });
  }finally{
    closeDatabaseForRestore();
    for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
    Object.assign(process.env,previous);
    rmSync(root,{recursive:true,force:true});
  }
});
