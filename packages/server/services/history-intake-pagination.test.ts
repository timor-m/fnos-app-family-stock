import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});

test('history and intake pages remain complete, stable, filtered and family scoped', async t => {
  const root=mkdtempSync(join(tmpdir(),'stock-history-intake-pages-'));
  process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.NODE_ENV='test';
  delete process.env.APP_DEPLOYMENT;delete process.env.FNOS_SOCKET_PATH;
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const inventory=await import('./inventory.service.ts');
  const {listIntakeDrafts}=await import('./intake.service.ts');
  const admin={id:'local-owner',displayName:'管理员',isGatewayAuthenticated:false,isGatewayAdmin:false};
  const outsider={id:'outsider',displayName:'其他家庭',isGatewayAuthenticated:true,isGatewayAdmin:true};
  try {
    const db=getDatabase();
    db.exec("INSERT INTO users(id,display_name)VALUES('outsider','其他家庭');INSERT INTO families(id,name,owner_user_id)VALUES('other-family','其他家庭','outsider');INSERT INTO family_members(family_id,user_id,role)VALUES('other-family','outsider','owner');");
    for(let i=0;i<43;i++){
      const input=inventory.parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-food',name:`历史物品${String(i).padStart(2,'0')}`,brand:i<3?'目标品牌':'常见品牌',quantity:1,unit:'盒'});
      const row=inventory.createManualStockIn(input,admin);
      inventory.applyStockOperation(row.batchId,{operationType:'consume',quantity:1,reason:'分页检查'},admin);
    }
    const insertDraft=db.prepare("INSERT INTO intake_drafts(id,family_id,created_by,category_id,user_values_json,status,processing_stage)VALUES(?,?,?,?,?,?,?)");
    for(let i=0;i<51;i++){
      const status=i<30?'draft':i<35?'failed':i<40?'queued':i<48?'completed':'cancelled';
      insertDraft.run(`page-task-${String(i).padStart(2,'0')}`,'default-family',admin.id,'category-food',JSON.stringify({name:i===2?'含%符号':`拍照草稿${i}`}),status,status==='queued'?'ocr_processing':status);
    }
    insertDraft.run('other-task','other-family',outsider.id,'category-food',JSON.stringify({name:'别人的草稿'}),'draft','draft');

    await t.test('loads every history row exactly once and filters before pagination',()=>{
      const first=inventory.getInventoryHistory(admin,'default-family',undefined,{page:1});
      const second=inventory.getInventoryHistory(admin,'default-family',undefined,{page:2});
      const last=inventory.getInventoryHistory(admin,'default-family',undefined,{page:3});
      assert.equal(first.total,43);assert.equal(first.items.length,20);assert.equal(second.items.length,20);assert.equal(last.items.length,3);
      assert.equal(new Set([...first.items,...second.items,...last.items].map(row=>row.transactionId)).size,43);
      assert.deepEqual(inventory.getInventoryHistory(admin,'default-family',undefined,{page:1}),first);
      const filtered=inventory.getInventoryHistory(admin,'default-family',undefined,{page:10,pageSize:2,q:'目标品牌'});
      assert.equal(filtered.total,3);assert.equal(filtered.page,2);assert.equal(filtered.items.length,1);
      assert.ok(filtered.items.every(row=>row.brand==='目标品牌'));
      assert.equal(inventory.getInventoryHistory(admin,'default-family','missing-location',{page:1}).total,0);
      assert.equal(inventory.getInventoryHistory(outsider,'default-family',undefined,{page:1}).total,0);
      assert.equal(inventory.getInventoryHistory(admin,'default-family').length,43);
    });

    await t.test('continues beyond the old 30-task limit and applies pending/status/search scopes',()=>{
      const first=listIntakeDrafts(admin,'default-family',{page:1,status:'pending'});
      const second=listIntakeDrafts(admin,'default-family',{page:2,status:'pending'});
      assert.equal(first.total,40);assert.equal(first.items.length,20);assert.equal(second.items.length,20);
      assert.deepEqual(first.meta,{pendingCount:40,actionCount:35,processingCount:5});
      assert.deepEqual(second.meta,first.meta);
      assert.equal(new Set([...first.items,...second.items].map(row=>row.id)).size,40);
      assert.equal(listIntakeDrafts(admin,'default-family',{page:1,status:'all'}).total,48);
      assert.equal(listIntakeDrafts(admin,'default-family',{page:1,status:'review'}).total,35);
      assert.equal(listIntakeDrafts(admin,'default-family',{page:1,status:'processing'}).total,5);
      assert.equal(listIntakeDrafts(admin,'default-family',{page:1,status:'completed'}).total,8);
      const searched=listIntakeDrafts(admin,'default-family',{page:99,q:'%'});
      assert.equal(searched.total,1);assert.equal(searched.page,1);assert.equal(searched.items[0].userValues.name,'含%符号');
      assert.deepEqual(searched.meta,first.meta);
      assert.deepEqual(listIntakeDrafts(admin,'default-family',{page:1,status:'completed'}).meta,first.meta);
      assert.throws(()=>listIntakeDrafts(outsider,'default-family',{page:1}),/家庭不存在/);
      assert.deepEqual(listIntakeDrafts(outsider,'other-family',{page:1}).items.map(row=>row.id),['other-task']);
      assert.deepEqual(listIntakeDrafts(outsider,'other-family',{page:1}).meta,{pendingCount:1,actionCount:1,processingCount:0});
      assert.equal(listIntakeDrafts(admin,'default-family').length,30);
    });

    await t.test('clamps deleted last pages, bounds page size, and handles invalid requests',()=>{
      const last=listIntakeDrafts(admin,'default-family',{page:3});
      for(const row of last.items)db.prepare('DELETE FROM intake_drafts WHERE id=?').run(row.id);
      const after=listIntakeDrafts(admin,'default-family',{page:3});
      assert.equal(after.total,40);assert.equal(after.page,2);assert.equal(after.items.length,20);
      assert.equal(listIntakeDrafts(admin,'default-family',{page:Infinity,pageSize:Infinity}).page,1);
      assert.equal(listIntakeDrafts(admin,'default-family',{page:0,pageSize:-1}).pageSize,20);
      assert.equal(listIntakeDrafts(admin,'default-family',{pageSize:1000}).pageSize,50);
      const historyLast=inventory.getInventoryHistory(admin,'default-family',undefined,{page:3});
      for(const row of historyLast.items)db.prepare('UPDATE products SET deleted_at=CURRENT_TIMESTAMP WHERE id=?').run(row.productId);
      const historyAfter=inventory.getInventoryHistory(admin,'default-family',undefined,{page:3});
      assert.equal(historyAfter.total,40);assert.equal(historyAfter.page,2);assert.equal(historyAfter.items.length,20);
    });
  } finally {closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
