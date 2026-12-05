import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,mkdirSync,cpSync,rmSync,createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});


import {emptyAssetInput,ownershipCost,warrantyEnd,warrantySummary,assetToday,elapsedUseDays,nextMaintenanceDate} from '../../shared/assets.ts';

test('device conversion, individual lifecycle, warranties and family access preserve ordinary stock',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'stock-assets-'));process.env.STORAGE_DIR=dir;process.env.NODE_ENV='test';
 const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
 const stock=await import('./inventory.service.ts'),assets=await import('./asset.service.ts');
 let db=getDatabase();
 const user={id:'local-owner',displayName:'测试',isGatewayAuthenticated:false,isGatewayAdmin:false};
 const create=(extra:Record<string,unknown>={})=>stock.createManualStockIn(stock.parseManualStockInInput({familyId:'default-family',locationId:'default-location',name:'水泵',categoryId:'category-tool',quantity:2,unit:'台',purchasedAt:'2025-01-01',unitPrice:365,...extra}),user);
 const input={...emptyAssetInput(),managed:true,model:'WP-100',warrantyStart:'2025-02-01',warrantyUntil:'2027-02-01'};
 const call=(id:string,body:Record<string,unknown>)=>assets.actOnAsset(user,id,{version:assets.getAssetDetail(user,id).batch.version,...body});
 try {
  await t.test('converts only with explicit consent and preserves original history',()=>{
   const result=create();const before=db.prepare('SELECT COUNT(*) AS n FROM inventory_transactions').get()!.n;
   assert.throws(()=>call(result.batchId,{action:'configure',asset:input}),/确认/);
   const enabled=call(result.batchId,{action:'configure',asset:input,confirmed:true}) as {batchIds:string[]};
   assert.equal(enabled.batchIds.length,2);
   const detail=assets.getAssetDetail(user,result.batchId);
   assert.equal(new Set(detail.items.map(i=>i.deviceNumber)).size,2);
   assert.ok(detail.items.every(i=>i.managed===1));
   assert.equal(db.prepare('SELECT SUM(current_quantity) AS n FROM inventory_batches WHERE product_id=?').get(result.productId)!.n,2);
   assert.equal(db.prepare('SELECT COUNT(*) AS n FROM inventory_transactions').get()!.n,before);
   assert.throws(()=>stock.applyStockOperation(result.batchId,{operationType:'consume',quantity:1,reason:null},user),/设备详情/);
   assert.throws(()=>assets.getAssetDetail({...user,id:'outsider'},result.batchId),/不存在/);
   assert.throws(()=>assets.actOnAsset(user,result.batchId,{version:1,action:'status',status:'retired',confirmed:true}),/刷新/);
   const second=enabled.batchIds[1];
   call(second,{action:'update',asset:{...input,serialNumber:'PUMP-B',warrantyStart:'2026-02-01',warrantyUntil:'2028-02-01'},purchasedAt:'2026-01-01',unitPrice:720,channel:'设备商'});
   assert.equal(assets.getAssetDetail(user,result.batchId).items.find(i=>i.batchId===result.batchId)!.warrantyUntil,'2027-02-01');
   assert.equal(assets.getAssetDetail(user,second).asset!.warrantyUntil,'2028-02-01');
   call(second,{action:'update',asset:{...input,startedAt:'2026-01-10'},purchasedAt:'2026-01-01',unitPrice:720});
   const invalidPurchase=stock.parseInventoryBatchUpdateInput({name:'水泵',categoryId:'category-tool',unit:'台',purchasedAt:'2026-02-01'});
   assert.throws(()=>stock.updateInventoryBatchInfo(second,invalidPurchase,user),/购买日期/);

   const deviceNumber=assets.getAssetDetail(user,second).asset!.deviceNumber;
   db.prepare("INSERT INTO locations(id,family_id,name,kind) VALUES('workshop','default-family','车间','home')").run();
   call(second,{action:'move',locationId:'workshop'});
   assert.equal(assets.getAssetDetail(user,second).batch.locationId,'workshop');
   assert.equal(assets.getAssetDetail(user,second).asset!.deviceNumber,deviceNumber);
   call(second,{action:'status',status:'idle',confirmed:true});
   assert.equal(assets.getAssetDetail(user,second).batch.quantity,1);
   call(second,{action:'status',status:'transferred',endedAt:'2026-10-01',confirmed:true});
   assert.equal(assets.getAssetDetail(user,second).batch.quantity,0);
   assert.equal(assets.getAssetDetail(user,second).items.find(i=>i.batchId===second)!.ownership.days,274);
   assert.throws(()=>call(second,{action:'move',locationId:'default-location'}),/不能移动/);
   call(second,{action:'status',status:'in_use',confirmed:true});
   assert.equal(assets.getAssetDetail(user,second).batch.quantity,1);
   assert.equal(assets.getAssetDetail(user,second).asset!.endedAt,null);
   call(second,{action:'status',status:'retired',confirmed:true});
   assert.equal(assets.getAssetDetail(user,result.batchId).batch.quantity,1);
   assert.equal(assets.getAssetDetail(user,second).batch.status,'discarded');
  });
  await t.test('fractional conversion rolls back, ordinary warranties remain quantity-managed',()=>{
   const result=create({name:'滤芯',quantity:2.5});
   assert.throws(()=>call(result.batchId,{action:'configure',asset:input,confirmed:true}),/整数/);
   assert.equal(assets.getAssetDetail(user,result.batchId).asset,null);
   call(result.batchId,{action:'configure',asset:{...input,managed:false}});
   stock.applyStockOperation(result.batchId,{operationType:'consume',quantity:0.5,reason:null},user);
   assert.equal(assets.getAssetDetail(user,result.batchId).batch.quantity,2);
   assert.equal(assets.getAssetDetail(user,result.batchId).asset!.deviceNumber,null);
   stock.applyStockOperation(result.batchId,{operationType:'transfer',quantity:1,toLocationId:'workshop',toStoragePlaceId:null,reason:null},user) as {destinationBatchId:string};
   const destination=db.prepare("SELECT id FROM inventory_batches WHERE product_id=? AND location_id='workshop'").get(result.productId) as {id:string};
   assert.equal(assets.getAssetDetail(user,destination.id).asset!.warrantyUntil,input.warrantyUntil);
   call(result.batchId,{action:'configure',asset:{...input,status:'idle'},confirmed:true});
   assert.equal(assets.getAssetDetail(user,result.batchId).asset!.deviceStatus,'idle');

  });
  await t.test('new intake initializes per-unit records and reminders stop for terminal devices',()=>{
   const today=assetToday();
   const result=create({quantity:2,asset:{...input,warrantyStart:today,warrantyUntil:today}});
   let reminders=assets.assetReminders(user,'default-family').filter(r=>r.productId===result.productId);
   assert.equal(reminders.length,2);
   call(reminders[0].batchId,{action:'status',status:'idle',confirmed:true});
   assert.equal(assets.assetReminders(user,'default-family').filter(r=>r.productId===result.productId).length,2);
   call(reminders[0].batchId,{action:'status',status:'retired',confirmed:true});
   assert.equal(assets.assetReminders(user,'default-family').filter(r=>r.productId===result.productId).length,1);
   assert.deepEqual(assets.assetReminders({...user,id:'outsider'},'default-family'),[]);
  });
  await t.test('device state filters include historical units and warranty pushes are once per deadline',async()=>{
   const {listAssets}=await import('./asset-list.service.ts');
   const historical=listAssets(user,'default-family',{deviceStatus:'retired',view:'batches'});
   assert.ok(historical.items.length>=2);
   assert.ok(historical.items.every(item=>item.item.asset.deviceStatus==='retired'));
   const active=listAssets(user,'default-family',{deviceStatus:'idle',view:'batches'});
   assert.ok(active.items.every(item=>item.item.asset.deviceStatus==='idle'));
   const pending=assets.pendingWarrantyPushes(['default-family']);assert.ok(pending.length>0);
   assets.markWarrantyPushesSent(pending);
   assert.equal(assets.pendingWarrantyPushes(['default-family']).length,0);
   const changed=pending[0];
   const nextDate=new Date(Date.parse(assetToday())+86400000).toISOString().slice(0,10);
   db.prepare('UPDATE inventory_assets SET warranty_until=? WHERE batch_id=?').run(nextDate,changed.batchId);
   assert.ok(assets.pendingWarrantyPushes(['default-family']).some(item=>item.batchId===changed.batchId));
  });
  await t.test('photo review drafts persist optional asset data and complete through the same stock-in path',async()=>{
   const intake=await import('./intake.service.ts');
   const draft=intake.createIntakeDraft(user,{familyId:'default-family',locationId:'default-location',categoryId:'category-tool'});
   intake.updateIntakeDraft(user,draft.id,{values:{name:'拍照核对的机械设备',categoryId:'category-tool',locationId:'default-location',quantity:2,unit:'台',asset:{...input,model:'PHOTO-PUMP',status:'idle'}}});
   const saved=intake.getIntakeDetail(user,draft.id);
   assert.equal((saved.userValues.asset as {model:string}).model,'PHOTO-PUMP');
   // Review-ready fixture isolates the new management flow from the OCR runtime.
   db.prepare("UPDATE intake_drafts SET status='needs_review' WHERE id=?").run(draft.id);
   const completed=intake.completeIntake(user,draft.id,{});
   const detail=assets.getAssetDetail(user,completed.batchId);
   assert.equal(detail.items.length,2);assert.equal(detail.model,'PHOTO-PUMP');
   assert.ok(detail.items.every(item=>item.deviceStatus==='idle'));
   assert.throws(()=>intake.completeIntake(user,draft.id,{}),/已经完成/);
  });
  await t.test('maintenance stays per-device, records completion, reschedules and follows lifecycle without changing stock',async()=>{
   const maintenance=await import('./maintenance.service.ts');
   const result=create({quantity:2,asset:{...input,installationPosition:'厨房水槽下方',startedAt:'2026-01-01'}});
   const detail=assets.getAssetDetail(user,result.batchId),second=detail.items.find(i=>i.batchId!==result.batchId)!.batchId;
   assert.equal(detail.asset!.installationPosition,'厨房水槽下方');
   assert.equal(detail.items[0].elapsedUseDays,elapsedUseDays('2026-01-01',null));
   const today=assetToday();
   call(second,{action:'maintenance_save',name:'更换滤芯',intervalValue:6,intervalUnit:'months',nextDue:today});
   const plan=assets.getAssetDetail(user,second).maintenance[0];
   assert.equal(assets.getAssetDetail(user,result.batchId).maintenance.length,0);
   assert.equal(maintenance.maintenanceReminders(user,'default-family').filter(r=>r.productId===result.productId).length,1);
   assert.deepEqual(maintenance.maintenanceReminders({...user,id:'outsider'},'default-family'),[]);
   assert.throws(()=>call(result.batchId,{action:'maintenance_complete',planId:plan.id,completedAt:today,confirmed:true}),/不存在/);
   assert.throws(()=>call(second,{action:'maintenance_save',name:'更换滤芯',intervalValue:0,intervalUnit:'months',nextDue:today}),/有效周期/);
   assert.throws(()=>call(second,{action:'maintenance_save',name:'更换滤芯',intervalValue:1,intervalUnit:'months',nextDue:today}),/同名/);
   assert.throws(()=>call(second,{action:'maintenance_complete',planId:plan.id,completedAt:today}),/确认/);
   const version=assets.getAssetDetail(user,second).batch.version;
   call(second,{action:'maintenance_complete',planId:plan.id,completedAt:today,notes:'换芯并冲洗',confirmed:true});
   const saved=assets.getAssetDetail(user,second);
   assert.equal(saved.maintenance[0].lastCompletedAt,today);
   assert.equal(saved.maintenance[0].nextDue,nextMaintenanceDate(today,6,'months'));
   assert.equal(saved.batch.quantity,1);assert.equal(saved.asset!.warrantyUntil,input.warrantyUntil);
   assert.equal(saved.asset!.deviceNumber,detail.items.find(i=>i.batchId===second)!.deviceNumber);
   assert.ok(saved.events.some(e=>e.action==='maintenance_complete'&&e.detailJson.includes('换芯并冲洗')));
   assert.throws(()=>assets.actOnAsset(user,second,{version,action:'maintenance_complete',planId:plan.id,completedAt:today,confirmed:true}),/刷新/);
   call(second,{action:'maintenance_save',name:'润滑保养',intervalValue:30,intervalUnit:'days',nextDue:today});
   const active=assets.getAssetDetail(user,second).maintenance.find(i=>i.name==='润滑保养')!;
   call(second,{action:'maintenance_toggle',planId:active.id,enabled:false});
   assert.ok(!maintenance.maintenanceReminders(user,'default-family').some(i=>i.id===active.id));
   call(second,{action:'maintenance_toggle',planId:active.id,enabled:true});
   call(second,{action:'status',status:'idle',confirmed:true});
   assert.ok(maintenance.maintenanceReminders(user,'default-family').some(i=>i.id===active.id));
   call(second,{action:'status',status:'retired',confirmed:true});
   assert.ok(!maintenance.maintenanceReminders(user,'default-family').some(i=>i.id===active.id));
   assert.throws(()=>call(second,{action:'maintenance_toggle',planId:active.id,enabled:false}),/结束使用/);
   call(second,{action:'status',status:'idle',confirmed:true});
   assert.ok(maintenance.maintenanceReminders(user,'default-family').some(i=>i.id===active.id));
   const ordinary=create({quantity:1});assert.throws(()=>call(ordinary.batchId,{action:'maintenance_save',name:'保养',intervalValue:1,intervalUnit:'months',nextDue:today}),/单件设备/);
  });
  await t.test('delivery failure retries warranties, successful delivery suppresses duplicates',async()=>{
   const push=await import('./push-notification.service.ts');
   const maintenance=await import('./maintenance.service.ts');
   const result=create({quantity:1,asset:{...input,warrantyStart:assetToday(),warrantyUntil:assetToday()}});
   let code=503;const received:Array<Record<string,any>>=[];
   const server=createServer((req,res)=>{let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{received.push(JSON.parse(body));res.writeHead(code);res.end('test');});});
   await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
   const address=server.address() as {port:number};
   try {
    push.updatePushSettings({enabled:true,channel:'webhook',webhookUrl:`http://127.0.0.1:${address.port}/`,familyIds:['default-family']});
    await assert.rejects(push.sendPushDigestNow(),/推送发送失败/);
    assert.ok(assets.pendingWarrantyPushes(['default-family']).some(i=>i.batchId===result.batchId));
    assert.ok(maintenance.pendingMaintenancePushes(['default-family']).length>0);
    code=200;await push.sendPushDigestNow();
    assert.ok(received[1].text.includes('保修截止'));
    assert.ok(received[1].text.includes('设备维护'));
    assert.equal(maintenance.pendingMaintenancePushes(['default-family']).length,0);
    assert.equal(assets.pendingWarrantyPushes(['default-family']).length,0);
    const next=await push.sendPushDigestNow();assert.equal(next.digest.warrantyCount,0);
    const nextDue=new Date(Date.parse(assetToday())+86400000).toISOString().slice(0,10);
    db.prepare("UPDATE asset_maintenance SET next_due=? WHERE enabled=1 AND name='润滑保养'").run(nextDue);
    const onlyMaintenance=push.buildPushDigest(14,false,['default-family']);
    assert.ok(onlyMaintenance.maintenanceCount!>0);assert.ok(onlyMaintenance.totalCount>=onlyMaintenance.maintenanceCount!);
    assert.ok(onlyMaintenance.title.includes('待维护'));

   }finally{await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}
  });
  await t.test('backup export, verification, same-install preparation and migration preserve device identity and isolate permissions',async()=>{
   const archive=await import('./backup-archive.ts');
   const {prepareRestoredDatabase}=await import('./backup-migration.ts');
   const stage=join(dir,'snapshot');mkdirSync(join(stage,'db'),{recursive:true});
   const sourceId=archive.backupOrigin(stage);
   if(existsSync(join(dir,'secrets')))cpSync(join(dir,'secrets'),join(stage,'secrets'),{recursive:true});
   db.prepare('VACUUM INTO ?').run(join(stage,'db','family-stock.sqlite'));
   const file=join(dir,'devices.tar.gz'),manifest=await archive.makeArchive(stage,file,sourceId);
   assert.ok(manifest.counts.asset_maintenance>0);
   assert.equal(manifest.counts.inventory_assets,db.prepare('SELECT COUNT(*) n FROM inventory_assets').get()!.n);assert.ok(manifest.counts.asset_events>0);
   const inspected=join(dir,'verified');await archive.validateArchive(file,inspected);
   const migrated=join(dir,'migrated');cpSync(inspected,migrated,{recursive:true});
   prepareRestoredDatabase(join(inspected,'db','family-stock.sqlite'),'same',user,'same-assets');
   const same=new DatabaseSync(join(inspected,'db','family-stock.sqlite'));
   assert.equal(same.prepare('SELECT COUNT(*) n FROM inventory_assets').get()!.n,manifest.counts.inventory_assets);
   assert.equal(same.prepare('SELECT COUNT(*) n FROM asset_maintenance').get()!.n,manifest.counts.asset_maintenance);
   assert.ok(same.prepare("SELECT 1 FROM family_members WHERE user_id='local-owner'").get());
   const deviceNumbers=same.prepare('SELECT device_number FROM inventory_assets WHERE managed=1 ORDER BY device_number').all();same.close();
   const newAdmin={...user,id:'new-admin',isGatewayAdmin:true,isGatewayAuthenticated:true};
   prepareRestoredDatabase(join(migrated,'db','family-stock.sqlite'),'migration',newAdmin,'migrate-assets');
   const restored=new DatabaseSync(join(migrated,'db','family-stock.sqlite'));
   assert.deepEqual(restored.prepare('SELECT device_number FROM inventory_assets WHERE managed=1 ORDER BY device_number').all(),deviceNumbers);
   assert.equal(restored.prepare("SELECT COUNT(*) n FROM family_members WHERE user_id='local-owner'").get()!.n,0);
   assert.ok(restored.prepare("SELECT 1 FROM family_members WHERE user_id='new-admin' AND role='owner'").get());
   assert.ok(restored.prepare("SELECT 1 FROM asset_events WHERE operator_user_id LIKE 'historical-%'").get());
   assert.equal(restored.prepare('SELECT COUNT(*) n FROM asset_maintenance').get()!.n,manifest.counts.asset_maintenance);
   assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length,0);restored.close();
   const invalidPlan=new DatabaseSync(join(migrated,'db','family-stock.sqlite'));
   invalidPlan.prepare("UPDATE asset_maintenance SET next_due='2026-02-30' WHERE id=(SELECT id FROM asset_maintenance LIMIT 1)").run();invalidPlan.close();
   assert.throws(()=>archive.inspectBackupDatabase(migrated),/维护计划日期或周期/);
   const invalid=new DatabaseSync(join(inspected,'db','family-stock.sqlite'));
   invalid.prepare("UPDATE inventory_batches SET current_quantity=9 WHERE id=(SELECT batch_id FROM inventory_assets WHERE managed=1 AND device_status='in_use' LIMIT 1)").run();invalid.close();
   assert.throws(()=>archive.inspectBackupDatabase(inspected),/设备状态与库存数量不一致/);
  });
  await t.test('full same-install restore preserves actual maintenance plans, locations and event attribution',async()=>{
   const backup=await import('./backup.service.ts');
   const before=db.prepare('SELECT * FROM asset_maintenance ORDER BY id').all();
   const positions=db.prepare('SELECT batch_id,installation_position FROM inventory_assets ORDER BY batch_id').all();
   async function complete(job:{id:string}){for(let n=0;n<1000;n++){const state=backup.backupJob(user,job.id);if(state.status!=='running'){assert.equal(state.status,'complete',state.error);return state;}await new Promise(resolve=>setTimeout(resolve,10));}throw new Error('backup timeout');}
   const exported=await complete(backup.exportBackup(user));
   const path=backup.backupDownload(user,String(exported.result!.backupId)).path;
   const validated=await complete(await backup.uploadBackup(user,Readable.toWeb(createReadStream(path))));
   db.prepare("UPDATE asset_maintenance SET enabled=0").run();
   await complete(backup.restoreBackup(user,{validationId:validated.result!.validationId,mode:'same',confirmation:'恢复数据'}));
   db=getDatabase();
   assert.deepEqual(db.prepare('SELECT * FROM asset_maintenance ORDER BY id').all(),before);
   assert.deepEqual(db.prepare('SELECT batch_id,installation_position FROM inventory_assets ORDER BY batch_id').all(),positions);
   assert.ok(db.prepare("SELECT 1 FROM asset_events WHERE action='maintenance_complete' AND operator_user_id='local-owner'").get());
   assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  });
  await t.test('dates, calendar months and cost distinguish ownership from use',()=>{
   assert.equal(warrantyEnd('2024-01-31',1),'2024-02-29');
   assert.equal(nextMaintenanceDate('2024-01-31',1,'months'),'2024-02-29');
   assert.equal(nextMaintenanceDate('2026-12-31',1,'days'),'2027-01-01');
   assert.equal(elapsedUseDays('2026-12-05',null,'2026-12-05'),1);
   assert.equal(elapsedUseDays('2026-11-01','2026-11-30','2026-12-05'),30);
   assert.equal(elapsedUseDays(null,null),null);
   assert.equal(warrantyEnd('2023-01-31',1),'2023-02-28');
   assert.equal(warrantySummary('2027-01-01','2028-01-01','2026-12-05').state,'not_started');
   assert.equal(warrantySummary(null,'2026-12-04','2026-12-05').state,'expired');
   assert.equal(ownershipCost('2026-12-05',100,null,'2026-12-05').dailyCost,100);
   assert.equal(ownershipCost(null,100,null).dailyCost,null);
   assert.deepEqual(ownershipCost('2026-12-05',null,null,'2026-12-05'),{days:1,dailyCost:null});
   assert.throws(()=>assets.parseAssetInput({warrantyStart:'2026-12-05',warrantyUntil:'2025-12-05'}),/早于/);
   assert.throws(()=>assets.parseAssetInput({warrantyStart:'2026-02-30'}),/日期/);
  });
  await t.test('v13 upgrades retain device identities and install an empty maintenance table',async()=>{
   const path=join(dir,'legacy-v13.sqlite');db.prepare('VACUUM INTO ?').run(path);
   const old=new DatabaseSync(path);const identities=old.prepare('SELECT batch_id,device_number,device_status FROM inventory_assets ORDER BY batch_id').all();
   old.exec("DROP TABLE asset_maintenance;ALTER TABLE inventory_assets DROP COLUMN installation_position;DELETE FROM schema_migrations;INSERT INTO schema_migrations(version) VALUES(13)");
   const {migrateDatabase}=await import('../database/client.ts');migrateDatabase(old);
   assert.deepEqual(old.prepare('SELECT batch_id,device_number,device_status FROM inventory_assets ORDER BY batch_id').all(),identities);
   assert.equal(old.prepare('SELECT COUNT(*) n FROM asset_maintenance').get()!.n,0);
   assert.equal(old.prepare('SELECT installation_position AS position FROM inventory_assets LIMIT 1').get()!.position,'');
   assert.equal(old.prepare('SELECT MAX(version) v FROM schema_migrations').get()!.v,15);old.close();
  });
  await t.test('v12 migration leaves ordinary stock unchanged and does not opt devices in',async()=>{
   const legacyPath=join(dir,'legacy-v12.sqlite');db.prepare('VACUUM INTO ?').run(legacyPath);
   const legacy=new DatabaseSync(legacyPath);
   const before=legacy.prepare('SELECT id,current_quantity,version FROM inventory_batches ORDER BY id').all();
   const {migrateDatabase}=await import('../database/client.ts');
   legacy.exec('DROP TABLE asset_maintenance; DROP TABLE asset_events; DROP TABLE inventory_assets; DROP TABLE product_assets; DELETE FROM schema_migrations; INSERT INTO schema_migrations(version) VALUES(12)');
   migrateDatabase(legacy);
   assert.equal(legacy.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()!.v,15);
   assert.equal(legacy.prepare('SELECT COUNT(*) n FROM inventory_assets').get()!.n,0);
   assert.deepEqual(legacy.prepare('SELECT id,current_quantity,version FROM inventory_batches ORDER BY id').all(),before);
   legacy.close();
  });
 }finally{closeDatabaseForRestore();rmSync(dir,{recursive:true,force:true});}
});
