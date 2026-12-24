import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});
test('record-only items preserve location, reject consumption and migrate old records safely',async()=>{
 const root=mkdtempSync(join(tmpdir(),'stock-record-only-'));process.env.STORAGE_DIR=root;process.env.NODE_ENV='test';delete process.env.FNOS_SOCKET_PATH;delete process.env.APP_DEPLOYMENT;
 const {getDatabase,closeDatabaseForRestore,migrateDatabase}=await import('../database/client.ts');
 const s=await import('./inventory.service.ts'),{listAssets}=await import('./asset-list.service.ts'),{getDashboard}=await import('./dashboard.service.ts'),{buildPushDigest}=await import('./push-notification.service.ts');
 const user={id:'local-owner',displayName:'用户',isGatewayAuthenticated:false,isGatewayAdmin:false};
 const input={familyId:'default-family',locationId:'default-location',categoryId:'category-tool',name:'备用钥匙',quantity:1,unit:'把',trackingMode:'record',lowStockThreshold:5};
 try{
  const item=s.createManualStockIn(s.parseManualStockInInput(input),user),db=getDatabase();
  const row=db.prepare('SELECT tracking_mode,low_stock_threshold FROM products WHERE id=?').get(item.productId)!;assert.equal(row.tracking_mode,'record');assert.equal(row.low_stock_threshold,null);
  assert.throws(()=>s.applyStockOperation(item.batchId,{operationType:'consume',quantity:1,reason:null},user),/仅记录/);
  const listed=listAssets(user,'default-family').items[0].item as any;assert.equal(listed.trackingMode,'record');
  assert.equal(getDashboard(user,'default-family').lowStock.length,0);assert.equal(buildPushDigest().lowStock.length,0);
  db.exec("INSERT INTO locations(id,family_id,name,kind)VALUES('drawer','default-family','书桌抽屉','home')");
  const moved=s.applyStockOperation(item.batchId,{operationType:'transfer',quantity:1,toLocationId:'drawer',reason:null},user);assert.ok(moved.destinationBatchId);
  const detail=listAssets(user,'default-family',{view:'batches'}).items[0].item as any;assert.equal(detail.locationId,'drawer');assert.equal(detail.trackingMode,'record');
  s.updateInventoryBatchInfo(moved.destinationBatchId!,s.parseInventoryBatchUpdateInput({...input,trackingMode:'stock'}),user);
  assert.equal(db.prepare('SELECT tracking_mode FROM products WHERE id=?').get(item.productId)!.tracking_mode,'stock');
  assert.doesNotThrow(()=>s.applyStockOperation(moved.destinationBatchId!,{operationType:'consume',quantity:1,reason:null},user));
  assert.throws(()=>s.parseManualStockInInput({...input,trackingMode:'invalid'}),/记录方式/);
  assert.throws(()=>s.parseManualStockInInput({...input,categoryId:'category-medicine'}),/药品/);
  const old=new DatabaseSync(':memory:');try{migrateDatabase(old);old.exec("DROP TRIGGER inventory_product_version;ALTER TABLE products DROP COLUMN tracking_mode;INSERT INTO products(id,family_id,category_id,name,default_unit)VALUES('old','default-family','category-tool','老物品','件')");migrateDatabase(old);migrateDatabase(old);assert.equal(old.prepare("SELECT tracking_mode FROM products WHERE id='old'").get()!.tracking_mode,'stock');assert.equal(old.prepare('PRAGMA integrity_check').get()!.integrity_check,'ok');}finally{old.close();}
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
