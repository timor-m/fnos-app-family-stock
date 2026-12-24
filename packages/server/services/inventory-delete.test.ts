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


test('deleting a misrecorded product hides all its batches, retains audit and rejects stale writes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'stock-delete-'));process.env.STORAGE_DIR=dir;process.env.NODE_ENV='test';
 const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
 const {createManualStockIn,parseManualStockInInput,applyStockOperation,deleteInventoryProduct,undoStockConsumption}=await import('./inventory.service.ts');
 const {getDashboard}=await import('./dashboard.service.ts');
 const {actOnMedicine,getMedicineLifecycle}=await import('./medicine-lifecycle.service.ts');
 const user={id:'local-owner',displayName:'测试',isGatewayAuthenticated:false,isGatewayAdmin:false};
 const stock=(extra:Record<string,unknown>={})=>createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',name:'物品',categoryId:'category-food',quantity:2,unit:'件',lowStockThreshold:3,...extra}),user);
 const db=getDatabase();
 try {
  const first=stock(),second=stock({productId:first.productId}),sameName=stock();
  const consume=applyStockOperation(first.batchId,{operationType:'consume',quantity:1,reason:null},user);
  const before=db.prepare('SELECT current_quantity FROM inventory_batches WHERE id=?').get(first.batchId);
  assert.throws(()=>deleteInventoryProduct(first.batchId,{...user,id:'outsider'}),/不存在/);
  deleteInventoryProduct(first.batchId,user);
  deleteInventoryProduct(second.batchId,user);
  const dashboard=getDashboard(user,'default-family');
  assert(!dashboard.inventory.some(row=>row.productId===first.productId));
  assert(dashboard.inventory.some(row=>row.productId===sameName.productId));
  assert(!dashboard.lowStock.some(row=>row.productId===first.productId));
  assert.deepEqual(db.prepare('SELECT current_quantity FROM inventory_batches WHERE id=?').get(first.batchId),before);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM inventory_transactions WHERE product_id=? AND reason LIKE '删除误录%'").get(first.productId)!.n,1);
  assert.throws(()=>applyStockOperation(first.batchId,{operationType:'consume',quantity:1,reason:null},user),/不存在/);
  assert.throws(()=>undoStockConsumption(first.batchId,consume.transactionIds[0],user),/不存在/);
  assert.notEqual(stock({productId:first.productId}).productId,first.productId);
  const med=stock({categoryId:'category-medicine'});
  const setup=actOnMedicine(user,med.batchId,{action:'setup',packageCount:1,unitsPerStock:12,baseUnit:'片',packageKind:'盒'});
  deleteInventoryProduct(med.batchId,user);
  assert.throws(()=>getMedicineLifecycle(user,med.batchId),/不存在/);
  assert.throws(()=>actOnMedicine(user,med.batchId,{action:'use',packageId:setup.packages[0].id,quantity:1}),/不存在/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM medicine_packages WHERE batch_id=?').get(med.batchId)!.n,1);
 } finally {closeDatabaseForRestore();rmSync(dir,{recursive:true,force:true});}
});
