import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {parseOcrLines} from './ocr-rule-parser.ts';
import {packageExpiry} from '../../shared/medicine.ts';
registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});
test('explicit medicine packaging evidence identifies the category without changing intake',()=>{
  const fields=parseOcrLines('image',[{id:'line',text:'国药准字 H12345678',confidence:0.99}]);
  assert.equal(fields.find(field=>field.fieldKey==='categoryId')?.value,'category-medicine');
});
test('medicine expiry keeps opening uncertainty separate and respects packaging expiry',()=>{
  assert.deepEqual(packageExpiry('2099-01-01',{sealState:'unknown',openedAt:null,openedDays:null},'2026-11-29'),{expiry:'2099-01-01',expiryState:'valid'});
  assert.equal(packageExpiry('2099-01-01',{sealState:'opened',openedAt:'2026-11-20',openedDays:null},'2026-11-29').expiryState,'unknown');
  assert.equal(packageExpiry('2026-11-28',{sealState:'opened',openedAt:'2026-11-20',openedDays:null},'2026-11-29').expiryState,'expired');
  assert.equal(packageExpiry('2099-01-01',{sealState:'opened',openedAt:'2026-11-20',openedDays:10},'2026-11-29').expiry,'2026-11-30');
  assert.equal(packageExpiry('2026-02-31',{sealState:'sealed',openedAt:null,openedDays:null},'2026-11-29').expiryState,'unknown');
  assert.equal(packageExpiry(null,{sealState:'opened',openedAt:'2026-11-20',openedDays:10},'2026-11-29').expiryState,'unknown');
});
test('medicine packages own their lifecycle while common inventory retains its behavior',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'medicine-lifecycle-'));
  process.env.STORAGE_DIR=dir;process.env.NODE_ENV='test';
  mkdirSync(join(dir,'db'));
  const legacy=new DatabaseSync(join(dir,'db','family-stock.sqlite'));
  legacy.exec(readFileSync(new URL('../../../tests/fixtures/family-stock-v5.sql',import.meta.url),'utf8'));
  legacy.exec('INSERT INTO schema_migrations(version) VALUES(5)');legacy.close();
  const {getDatabase}=await import('../database/client.ts');
  const {createManualStockIn,parseManualStockInInput,applyStockOperation,updateInventoryBatchInfo}=await import('./inventory.service.ts');
  const {getMedicineLifecycle,actOnMedicine}=await import('./medicine-lifecycle.service.ts');
  const {getDashboard}=await import('./dashboard.service.ts');
  const {buildPushDigest}=await import('./push-notification.service.ts');
  const db=getDatabase();
  const user={id:'local-owner',displayName:'测试',isGatewayAdmin:false,isGatewayAuthenticated:false};
  const outsider={...user,id:'outsider'};
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  function stock(name:string,extra:Record<string,unknown>={}){
    return createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-medicine',name,quantity:2,unit:'瓶',expirationDate:'2099-12-31',...extra}),user);
  }
  function action(batch:string,body:Record<string,unknown>){return actOnMedicine(user,batch,body);}
  try{
    await t.test('non-destructive upgrade and non-medicine scope',()=>{
      assert.equal((db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as {v:number}).v,15);
      const food=stock('普通食品',{categoryId:'category-food',quantity:3,unit:'袋'});
      applyStockOperation(food.batchId,{operationType:'consume',quantity:1,reason:null},user);
      assert.equal(getDashboard(user,'default-family').inventory.find(row=>row.batchId===food.batchId)?.quantity,2);
      assert.throws(()=>getMedicineLifecycle(user,food.batchId));
      assert.throws(()=>action(food.batchId,{action:'setup',packageCount:2,unitsPerStock:1,baseUnit:'袋',packageKind:'袋'}));
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM medicine_packages').get() as {n:number}).n,0);
    });
    const drug=stock('两瓶药',{medicine:{genericName:'药品资料',instructions:'原文'},medicineBatchNumber:'LOT-1',lowStockThreshold:1});
    await t.test('unconfigured state, family isolation and explicit package confirmation',()=>{
      assert.throws(()=>parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-medicine',name:'日期测试',quantity:1,unit:'盒',expirationDate:'2026-02-31'}));
      assert.equal(getMedicineLifecycle(user,drug.batchId).lot,null);
      assert(getDashboard(user,'default-family',undefined,{inventoryOffset:100}).medicineReview.some(row=>row.batchId===drug.batchId));
      assert.deepEqual(getDashboard(outsider,'default-family').medicineReview,[]);
      assert.throws(()=>applyStockOperation(drug.batchId,{operationType:'consume',quantity:1,reason:null},user));
      assert.equal(getMedicineLifecycle(user,drug.batchId).profile.genericName,'药品资料');
      assert(getMedicineLifecycle(user,drug.batchId).events.some(event=>event.type==='stock_in'&&event.detail.quantity===2));
      assert.throws(()=>getMedicineLifecycle(outsider,drug.batchId));
      assert.throws(()=>actOnMedicine(outsider,drug.batchId,{action:'setup'}));
      const data=action(drug.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶',batchNumber:'LOT-1'});
      assert.deepEqual(data.packages.map(pack=>pack.quantity),[100,100]);
      assert(data.packages.every(pack=>pack.sealState==='unknown'));
      assert.throws(()=>action(drug.batchId,{action:'setup',packageCount:2}));
    });
    const packs=getMedicineLifecycle(user,drug.batchId).packages;
    const first=packs[0].id, second=packs[1].id;
    await t.test('splitting a box does not open it or start a clock',()=>{
      const data=action(drug.batchId,{action:'split',packageId:first,quantity:20,label:'独立包装'});
      assert.equal(data.packages.length,3);
      assert(data.packages.every(pack=>pack.sealState==='unknown'&&pack.openedAt===null));
      assert.equal(data.packages.reduce((sum,pack)=>sum+pack.quantity,0),200);
      assert.equal(data.batch.quantity,2);
    });
    await t.test('only the selected package opens; incomplete opening info stays unknown',()=>{
      action(drug.batchId,{action:'seal',packageId:second});
      let data=action(drug.batchId,{action:'open',packageId:first,openedAt:today});
      assert.equal(data.packages.find(pack=>pack.id===first)?.expiryState,'unknown');
      assert.equal(data.packages.find(pack=>pack.id===second)?.sealState,'sealed');
      assert.throws(()=>action(drug.batchId,{action:'seal',packageId:first}));
      assert.throws(()=>action(drug.batchId,{action:'open',packageId:first,openedAt:today,openedDays:10}));
      data=action(drug.batchId,{action:'open',packageId:first,openedAt:today,openedDays:10,reason:'核对说明书'});
      assert.equal(data.packages.find(pack=>pack.id===first)?.expiryState,'expiring');
      assert.equal(data.packages.find(pack=>pack.id===second)?.expiry,'2099-12-31');
      const summary=getDashboard(user,'default-family').inventory.find(row=>row.batchId===drug.batchId);
      assert.equal(summary?.daysRemaining,10);
      assert(buildPushDigest(14,false).expiring.some(row=>row.name==='两瓶药'));
    });
    await t.test('usage updates only one package and records an auditable stock transaction',()=>{
      const data=action(drug.batchId,{action:'use',packageId:first,quantity:2});
      assert.equal(data.packages.find(pack=>pack.id===first)?.quantity,78);
      assert.equal(data.packages.find(pack=>pack.id===second)?.quantity,100);
      assert.equal(data.batch.quantity,1.98);
      assert(data.events.some(event=>event.type==='use'&&event.detail.quantity===2));
      assert.throws(()=>action(drug.batchId,{action:'use',packageId:first,quantity:79}));
      assert.throws(()=>applyStockOperation(drug.batchId,{operationType:'consume',quantity:1,reason:null},user));
      assert.equal(getMedicineLifecycle(user,drug.batchId).batch.quantity,1.98);
    });
    await t.test('first opening and usage are atomic and validate dates',()=>{
      const before=getMedicineLifecycle(user,drug.batchId);
      assert.throws(()=>action(drug.batchId,{action:'use',packageId:second,quantity:2,opening:{openedAt:'2026-02-31'}}));
      assert.equal(getMedicineLifecycle(user,drug.batchId).events.length,before.events.length);
      assert.throws(()=>action(drug.batchId,{action:'use',packageId:second,quantity:2}));
      const data=action(drug.batchId,{action:'use',packageId:second,quantity:2,opening:{openedAt:today,openedDays:30}});
      assert.equal(data.packages.find(pack=>pack.id===second)?.quantity,98);
      assert.equal(data.packages.find(pack=>pack.id===second)?.sealState,'opened');
    });
    await t.test('moving a package retains opening history and updates both stock ledgers',()=>{
      db.prepare("INSERT INTO locations(id,family_id,name) VALUES('med-destination','default-family','另一个房间')").run();
      assert.throws(()=>action(drug.batchId,{action:'move',packageId:second,toLocationId:'not-my-location'}));
      assert.equal(getMedicineLifecycle(user,drug.batchId).packages.find(pack=>pack.id===second)?.quantity,98);
      const data=action(drug.batchId,{action:'move',packageId:second,toLocationId:'med-destination'});
      assert(!data.packages.some(pack=>pack.id===second));
      const moved=db.prepare('SELECT batch_id AS id FROM medicine_packages WHERE id=?').get(second) as {id:string};
      const target=getMedicineLifecycle(user,moved.id);
      assert.equal(target.packages[0].openedAt,today);
      assert.equal(target.lot?.originBatchId,drug.batchId);
      assert(target.events.some(event=>event.type==='open'));
      assert.equal(Number((data.batch.quantity+target.batch.quantity).toFixed(9)),1.96);
    });
    await t.test('expired packages can be discarded, never silently used; history persists',()=>{
      const expired=stock('过期药',{quantity:1,expirationDate:'2000-01-01'});
      let data=action(expired.batchId,{action:'setup',packageCount:1,unitsPerStock:12,baseUnit:'片',packageKind:'板'});
      const id=data.packages[0].id;
      assert.throws(()=>action(expired.batchId,{action:'use',packageId:id,quantity:1,confirmed:true}));
      data=action(expired.batchId,{action:'discard',packageId:id,reason:'过期'});
      assert.equal(data.batch.status,'discarded');assert.equal(data.packages[0].status,'discarded');
      assert(data.events.some(event=>event.type==='discard'));
      assert.throws(()=>action(expired.batchId,{action:'discard',packageId:id,reason:'重复'}));
    });
    await t.test('repeated split-unit usage ends exactly at zero with balanced stock history',()=>{
      const tablets=stock('拆零精度',{quantity:1,unit:'盒'});
      let data=action(tablets.batchId,{action:'setup',packageCount:1,unitsPerStock:12,baseUnit:'片',packageKind:'板'});
      const id=data.packages[0].id;
      action(tablets.batchId,{action:'seal',packageId:id});
      for(let count=0;count<12;count++)data=action(tablets.batchId,{action:'use',packageId:id,quantity:1,confirmed:true});
      assert.equal(data.packages[0].status,'used_up');assert.equal(data.batch.quantity,0);assert.equal(data.batch.status,'depleted');
      const ledger=db.prepare("SELECT SUM(CASE WHEN transaction_type IN ('consume','discard','transfer_out') THEN -quantity ELSE quantity END) AS balance FROM inventory_transactions WHERE batch_id=?").get(tablets.batchId) as {balance:number};
      assert(Math.abs(ledger.balance)<1e-8);
    });
    await t.test('unequal physical packs retain their actual amounts and reject invalid totals',()=>{
      const unequal=stock('不同余量',{quantity:1.6});
      assert.throws(()=>action(unequal.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶',packageQuantities:[100,100]}));
      assert.equal(getMedicineLifecycle(user,unequal.batchId).lot,null);
      const data=action(unequal.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶',packageQuantities:[100,60]});
      assert.deepEqual(data.packages.map(pack=>pack.quantity),[100,60]);
      const opened=action(unequal.batchId,{action:'open',packageId:data.packages[1].id});
      assert.equal(opened.packages.find(pack=>pack.id===data.packages[1].id)?.sealState,'opened');
      assert.equal(opened.packages.find(pack=>pack.id===data.packages[1].id)?.expiryState,'unknown');
    });
    await t.test('product category and unit edits cannot detach existing packages',()=>{
      assert.throws(()=>updateInventoryBatchInfo(drug.batchId,{categoryId:'category-food',name:'不应改类',unit:'瓶'},user));
      assert.throws(()=>createManualStockIn({familyId:'default-family',locationId:'default-location',categoryId:'category-food',productId:drug.productId,name:'不应改类',quantity:1,unit:'瓶'},user));
    });
    assert.equal((db.prepare('PRAGMA integrity_check').get() as {integrity_check:string}).integrity_check,'ok');
  }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
