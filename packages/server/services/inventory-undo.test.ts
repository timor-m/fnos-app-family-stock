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

test('undo consumption is scoped to its actor and latest movement, including depleted batches',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'inventory-undo-'));
  process.env.STORAGE_DIR=dir;process.env.NODE_ENV='test';
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const {createManualStockIn,parseManualStockInInput,applyStockOperation,undoStockConsumption}=await import('./inventory.service.ts');
  const user={id:'local-owner',displayName:'测试',isGatewayAdmin:false,isGatewayAuthenticated:false};
  const db=getDatabase();
  const stock=()=>createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-food',name:'工具',quantity:2,unit:'件'}),user);
  const current=(id:string)=>(db.prepare('SELECT current_quantity AS n FROM inventory_batches WHERE id=?').get(id) as {n:number}).n;
  try {
    const {batchId}=stock();
    const first=applyStockOperation(batchId,{operationType:'consume',quantity:1,reason:null},user);
    assert.throws(()=>undoStockConsumption(batchId,first.transactionIds[0],{...user,id:'outsider'}));
    assert.equal(current(batchId),1);
    const second=applyStockOperation(batchId,{operationType:'consume',quantity:1,reason:null},user);
    assert.equal(current(batchId),0);
    assert.throws(()=>undoStockConsumption(batchId,first.transactionIds[0],user),/后续操作/);
    assert.equal(current(batchId),0);
    assert.equal(undoStockConsumption(batchId,second.transactionIds[0],user).currentQuantity,1);
    assert.throws(()=>undoStockConsumption(batchId,second.transactionIds[0],user),/后续操作/);
    assert.equal(current(batchId),1);
    assert.equal((db.prepare("SELECT status FROM inventory_batches WHERE id=?").get(batchId) as {status:string}).status,'active');
    const other=stock();
    assert.throws(()=>undoStockConsumption(other.batchId,second.transactionIds[0],user));
    const next=applyStockOperation(batchId,{operationType:'consume',quantity:0.5,reason:null},user);
    applyStockOperation(batchId,{operationType:'adjust',targetQuantity:4,reason:'盘点'},user);
    assert.throws(()=>undoStockConsumption(batchId,next.transactionIds[0],user),/后续操作/);
    assert.equal(current(batchId),4);
  } finally {closeDatabaseForRestore();rmSync(dir,{recursive:true,force:true});}
});
