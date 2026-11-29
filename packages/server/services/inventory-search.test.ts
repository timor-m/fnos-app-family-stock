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


test('search includes medicine generic names and summaries cover all scoped batches without merging identities or units',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'stock-search-'));process.env.STORAGE_DIR=dir;process.env.NODE_ENV='test';
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const {createManualStockIn,parseManualStockInInput}=await import('./inventory.service.ts');
  const {getDashboard}=await import('./dashboard.service.ts');
  const user={id:'local-owner',displayName:'测试',isGatewayAdmin:false,isGatewayAuthenticated:false};
  const db=getDatabase();
  const stock=(extra:Record<string,unknown>={})=>createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-medicine',name:'品牌名',quantity:2,unit:'盒',expirationDate:'2099-01-01',medicine:{genericName:'测试通用名'},...extra}),user);
  try{
    const first=stock();
    for(let i=0;i<22;i++)stock({productId:first.productId});
    const separate=stock();
    const differentUnit=stock({productId:first.productId});db.prepare('UPDATE inventory_batches SET unit=? WHERE id=?').run('瓶',differentUnit.batchId);
    const dashboard=getDashboard(user,'default-family',undefined,{search:'测试通用名'});
    assert.equal(dashboard.inventoryCount,25);assert.equal(dashboard.inventory.length,20);assert.equal(dashboard.inventoryGroups.length,3);
    const group=dashboard.inventoryGroups.find(row=>row.productId===first.productId&&row.unit==='盒')!;
    assert.equal(group.quantity,46);assert.equal(group.batchCount,23);assert.equal(group.medicine,true);
    assert(dashboard.inventoryGroups.some(row=>row.productId===separate.productId));
    const page=getDashboard(user,'default-family',undefined,{search:'测试通用名',productId:first.productId,unit:'盒',inventoryOffset:20});
    assert.equal(page.inventory.length,3);assert.equal(page.inventoryCount,23);assert.equal(page.inventoryGroups.length,3);assert.equal(page.inventoryHasMore,false);
    assert(page.inventory.every(row=>row.productId===first.productId&&row.unit==='盒'));
    assert.equal(getDashboard(user,'default-family',undefined,{search:'不存在'}).inventoryGroups.length,0);
    assert.equal(getDashboard(user,'default-family',undefined,{productId:'not-found'}).inventoryCount,0);
    assert.deepEqual(getDashboard(user,'default-family','another-location').inventoryGroups,[]);
    assert.deepEqual(getDashboard({...user,id:'outsider'},'default-family').inventoryGroups,[]);
  }finally{closeDatabaseForRestore();rmSync(dir,{recursive:true,force:true});}
});
