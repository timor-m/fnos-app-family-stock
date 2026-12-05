import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync,createReadStream,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {Jimp,JimpMime} from 'jimp';
import {emptyAssetInput,assetToday} from '../../shared/assets.ts';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});

test('recycle bin restores identities, relationships and images within current permissions',async t=>{
 const root=mkdtempSync(join(tmpdir(),'stock-trash-'));process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.NODE_ENV='test';delete process.env.APP_DEPLOYMENT;delete process.env.FNOS_SOCKET_PATH;
 const {getDatabase,closeDatabaseForRestore,migrateDatabase}=await import('../database/client.ts');
 const inventory=await import('./inventory.service.ts'),trash=await import('./trash.service.ts'),wardrobe=await import('./wardrobe.service.ts'),assets=await import('./asset.service.ts');
 const medicine=await import('./medicine-lifecycle.service.ts'),maintenance=await import('./maintenance.service.ts');
 const owner={id:'local-owner',displayName:'本人',isGatewayAuthenticated:false,isGatewayAdmin:false};
 const member={id:'member',displayName:'家庭成员',isGatewayAuthenticated:true,isGatewayAdmin:false},outsider={id:'outsider',displayName:'外部管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
 let db=getDatabase();db.exec("UPDATE users SET display_name='本人' WHERE id='local-owner';INSERT INTO users(id,display_name) VALUES('member','家庭成员'),('outsider','外部管理员');INSERT INTO family_members(family_id,user_id,role) VALUES('default-family','member','member')");
 const stock=(extra:Record<string,unknown>={})=>inventory.createManualStockIn(inventory.parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-tool',name:'回收验收物品',quantity:2,unit:'件',...extra}),owner);
 const restore=(receipt:any,extra:Record<string,unknown>={})=>trash.restoreTrash(owner,{...receipt,...extra});
 const callAsset=(id:string,body:Record<string,unknown>)=>assets.actOnAsset(owner,id,{version:assets.getAssetDetail(owner,id).batch.version,...body});
 let profile:any,item:any,brand:any,outfit:any;
 try{
  await t.test('inventory restores all batches without resetting consumption, terminal devices or medicine packaging',()=>{
   const ordinary=stock();stock({productId:ordinary.productId,quantity:3});
   inventory.applyStockOperation(ordinary.batchId,{operationType:'consume',quantity:1,reason:null},owner);
   const before=db.prepare('SELECT id,current_quantity,status FROM inventory_batches WHERE product_id=? ORDER BY id').all(ordinary.productId);
   const receipt=inventory.deleteInventoryProduct(ordinary.batchId,owner).trash;
   assert.ok(trash.listTrash(owner).items.some(e=>e.id===ordinary.productId&&e.batchCount===2&&e.deletedByName==='本人'));
   assert.equal(trash.listTrash(outsider).total,0);
   assert.throws(()=>trash.restoreTrash(outsider,receipt),/不存在|权限/);
   trash.restoreTrash(member,receipt);
   assert.deepEqual(db.prepare('SELECT id,current_quantity,status FROM inventory_batches WHERE product_id=? ORDER BY id').all(ordinary.productId),before);
   assert.throws(()=>restore(receipt),/已恢复|变动/);
   const newer=inventory.deleteInventoryProduct(ordinary.batchId,owner).trash;
   assert.throws(()=>restore(receipt),/变动/);restore(newer);

   const device=stock({asset:{...emptyAssetInput(),managed:true,installationPosition:'机房下方',warrantyUntil:assetToday()}});
   const other=assets.getAssetDetail(owner,device.batchId).items.find(e=>e.batchId!==device.batchId)!;
   callAsset(other.batchId,{action:'maintenance_save',name:'保养',intervalValue:30,intervalUnit:'days',nextDue:assetToday()});
   callAsset(device.batchId,{action:'status',status:'retired',confirmed:true});
   const identity=assets.getAssetDetail(owner,other.batchId).items.map(e=>[e.batchId,e.deviceNumber,e.deviceStatus]);
   const deleted=inventory.deleteInventoryProduct(other.batchId,owner).trash;
   assert.ok(!maintenance.maintenanceReminders(owner,'default-family').some(e=>e.productId===device.productId));
   restore(deleted);
   assert.deepEqual(assets.getAssetDetail(owner,other.batchId).items.map(e=>[e.batchId,e.deviceNumber,e.deviceStatus]),identity);
   assert.equal(assets.getAssetDetail(owner,device.batchId).batch.quantity,0);
   assert.ok(maintenance.maintenanceReminders(owner,'default-family').some(e=>e.productId===device.productId));

   const med=stock({categoryId:'category-medicine',unit:'瓶',expirationDate:'2099-01-01'});
   const lot=medicine.actOnMedicine(owner,med.batchId,{action:'setup',packageCount:1,unitsPerStock:12,baseUnit:'片',packageKind:'瓶'});
   const packages=db.prepare('SELECT * FROM medicine_packages WHERE batch_id=? ORDER BY id').all(med.batchId);
   assert.ok(lot.packages.length);restore(inventory.deleteInventoryProduct(med.batchId,owner).trash);
   assert.deepEqual(db.prepare('SELECT * FROM medicine_packages WHERE batch_id=? ORDER BY id').all(med.batchId),packages);
  });
  await t.test('conflicting barcodes never merge stock and legacy deleted inventory is recoverable',()=>{
   const old=stock({name:'旧条码物品',barcode:'trash-duplicate'}),receipt=inventory.deleteInventoryProduct(old.batchId,owner).trash;
   const current=stock({name:'新条码物品',barcode:'trash-duplicate',quantity:9});
   assert.ok(trash.listTrash(owner,{q:'旧条码'}).items[0].barcodeConflict);
   assert.throws(()=>restore(receipt),/相同条码/);restore(receipt,{clearBarcode:true});
   assert.equal(db.prepare('SELECT barcode FROM products WHERE id=?').get(old.productId)!.barcode,null);
   assert.equal(db.prepare('SELECT current_quantity n FROM inventory_batches WHERE id=?').get(current.batchId)!.n,9);
   const legacy=stock({name:'旧版删除物品'});db.prepare("UPDATE products SET deleted_at='2026-01-01 00:00:00',deleted_by=NULL WHERE id=?").run(legacy.productId);
   const entry=trash.listTrash(owner,{q:'旧版删除物品'}).items[0];assert.equal(entry.revision,0);assert.equal(entry.deletedByName,null);restore(entry);
  });
  await t.test('wardrobe deletion preserves private photos, brands and outfit links across edits',async()=>{
   profile=wardrobe.listWardrobeProfiles(owner)[0];brand=wardrobe.saveWardrobe(owner,'brands',{profileId:profile.id,name:'原品牌'});
   item=wardrobe.saveWardrobe(owner,'items',{profileId:profile.id,name:'原衣物',categoryKey:'shirt',price:'100',brandId:brand.id});
   const png=await new Jimp({width:16,height:16,color:0x567856ff}).getBuffer(JimpMime.png);
   brand=await wardrobe.saveWardrobeImage(owner,'brands',brand.id,png,'image/png',brand.version);item=await wardrobe.saveWardrobeImage(owner,'items',item.id,png,'image/png',item.version);
   const imagePath=db.prepare('SELECT image_path p FROM wardrobe_items WHERE id=?').get(item.id)!.p as string;
   outfit=wardrobe.saveWardrobe(owner,'outfits',{profileId:profile.id,name:'原搭配',itemIds:[item.id]});
   const brandReceipt=wardrobe.deleteWardrobe(owner,'brands',brand.id,brand.version).trash;
   assert.equal((wardrobe.getWardrobeRecord(owner,'items',item.id) as any).brandId,brand.id);
   assert.equal(wardrobe.listWardrobe(owner,'brands',{profileId:profile.id}).total,0);
   const duplicate=wardrobe.saveWardrobe(owner,'brands',{profileId:profile.id,name:'原品牌'});
   assert.throws(()=>restore(brandReceipt),/同名/);restore(brandReceipt,{name:'恢复品牌'});
   assert.equal((wardrobe.getWardrobeRecord(owner,'items',item.id) as any).brandName,'恢复品牌');
   assert.notEqual(duplicate.id,brand.id);
   const receipt=wardrobe.deleteWardrobe(owner,'items',item.id,item.version).trash;
   assert.ok(existsSync(join(root,'images',imagePath)));await assert.rejects(()=>wardrobe.readWardrobeImage(owner,'items',item.id),/不存在/);
   assert.equal((wardrobe.getWardrobeRecord(owner,'outfits',outfit.id) as any).items.length,0);
   assert.equal(wardrobe.searchWardrobeItems(owner,'原衣物').total,0);
   assert.equal(trash.listTrash(outsider,{scope:'wardrobe'}).total,0);
   const other=wardrobe.saveWardrobe(owner,'items',{profileId:profile.id,name:'新衣物',categoryKey:'shirt',price:'200'});
   outfit=wardrobe.saveWardrobe(owner,'outfits',{profileId:profile.id,name:'改名搭配',itemIds:[other.id],version:outfit.version},outfit.id);
   restore(receipt);
   const recovered=wardrobe.getWardrobeRecord(owner,'outfits',outfit.id) as any;
   assert.equal(recovered.items.length,2);assert.equal(recovered.totalPriceCents,30000);
   assert.ok((await wardrobe.readWardrobeImage(owner,'items',item.id)).data.length>0);
  });
  await t.test('profile restore retains independently deleted children and supports name conflicts',()=>{
   item=wardrobe.getWardrobeRecord(owner,'items',item.id);
   const child=wardrobe.deleteWardrobe(owner,'items',item.id,item.version).trash;
   profile=wardrobe.getWardrobeRecord(owner,'profiles',profile.id);
   const parent=wardrobe.deleteWardrobe(owner,'profiles',profile.id,profile.version).trash;
   assert.throws(()=>restore(child),/先.*恢复/);
   assert.ok(!trash.listTrash(owner,{scope:'wardrobe'}).items.some(e=>e.id===item.id));
   wardrobe.saveWardrobe(owner,'profiles',{name:profile.name});
   assert.throws(()=>restore(parent),/同名/);restore(parent,{name:'恢复衣橱'});
   assert.throws(()=>wardrobe.getWardrobeRecord(owner,'items',item.id),/不存在/);
   assert.ok(trash.listTrash(owner,{scope:'wardrobe'}).items.some(e=>e.id===item.id));restore(child);
   assert.equal((wardrobe.getWardrobeRecord(owner,'outfits',outfit.id) as any).items.length,2);
  });
  await t.test('current sharing and membership determine who may see and restore wardrobe trash',()=>{
   profile=wardrobe.getWardrobeRecord(owner,'profiles',profile.id);
   const sharing=(mode:string)=>{profile=wardrobe.saveWardrobe(owner,'profiles',{name:profile.name,version:profile.version,sharing:{mode,familyId:'default-family'}},profile.id);};
   sharing('collaborate');item=wardrobe.getWardrobeRecord(owner,'items',item.id);
   const receipt=wardrobe.deleteWardrobe(member,'items',item.id,item.version).trash;
   assert.ok(trash.listTrash(member,{scope:'wardrobe'}).items.some(e=>e.id===item.id));
   sharing('view');assert.ok(!trash.listTrash(member,{scope:'wardrobe'}).items.some(e=>e.id===item.id));assert.throws(()=>trash.restoreTrash(member,receipt),/权限|不存在/);
   sharing('collaborate');trash.restoreTrash(member,receipt);
   item=wardrobe.getWardrobeRecord(owner,'items',item.id);const again=wardrobe.deleteWardrobe(member,'items',item.id,item.version).trash;
   db.prepare("DELETE FROM family_members WHERE user_id='member'").run();assert.throws(()=>trash.restoreTrash(member,again),/权限|不存在/);restore(again);
  });
  await t.test('pagination and search are scoped before counting',()=>{
   for(let n=0;n<26;n++){const entry=stock({name:`分页回收 ${n}`});inventory.deleteInventoryProduct(entry.batchId,owner);}
   const a=trash.listTrash(owner,{scope:'inventory',q:'分页回收',page:1}),b=trash.listTrash(owner,{scope:'inventory',q:'分页回收',page:2});
   assert.equal(a.total,26);assert.equal(a.items.length,20);assert.equal(b.items.length,6);assert.equal(new Set([...a.items,...b.items].map(e=>e.id)).size,26);
   assert.equal(trash.listTrash(outsider,{q:'分页回收'}).total,0);
   assert.throws(()=>trash.listTrash(owner,{scope:'unknown'}),/筛选/);
  });
  await t.test('v14 migration exposes old soft-deleted stock without inventing wardrobe records',()=>{
   const path=join(root,'v14.sqlite');db.prepare('VACUUM INTO ?').run(path);const old=new DatabaseSync(path);
   old.exec('DROP TABLE recycle_events');
   for(const table of ['products','wardrobe_profiles','wardrobe_items','wardrobe_brands','wardrobe_outfits'])for(const column of ['deleted_by','trash_revision',...(table==='products'?[]:['deleted_at','deleted_name'])])old.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
   old.exec('DELETE FROM schema_migrations;INSERT INTO schema_migrations(version)VALUES(14)');
   const count=old.prepare('SELECT COUNT(*) n FROM products WHERE deleted_at IS NOT NULL').get()!.n;
   migrateDatabase(old);assert.equal(old.prepare('SELECT COUNT(*) n FROM products WHERE deleted_at IS NOT NULL AND trash_revision=0').get()!.n,count);
   assert.equal(old.prepare('SELECT MAX(version) v FROM schema_migrations').get()!.v,15);old.close();
  });
  await t.test('backup and full same-install restore preserve trash, images and deletion revisions',async()=>{
   const backup=await import('./backup.service.ts'),archive=await import('./backup-archive.ts');
   const completed=async(job:{id:string})=>{for(let n=0;n<1000;n++){const state=backup.backupJob(owner,job.id);if(state.status!=='running'){assert.equal(state.status,'complete',state.error);return state;}await new Promise(resolve=>setTimeout(resolve,10));}throw new Error('backup timeout');};
   item=wardrobe.getWardrobeRecord(owner,'items',item.id);const deletedItem=wardrobe.deleteWardrobe(owner,'items',item.id,item.version).trash;
   const before=trash.listTrash(owner,{q:'原衣物'}).items[0];
   const exported=await completed(backup.exportBackup(owner)),path=backup.backupDownload(owner,String(exported.result!.backupId)).path;
   const stage=join(root,'verified'),manifest=await archive.validateArchive(path,stage);assert.ok(manifest.counts.recycled_records>0);assert.ok(manifest.counts.recycle_events>0);
   restore(deletedItem);
   const validated=await completed(await backup.uploadBackup(owner,Readable.toWeb(createReadStream(path))));
   await completed(backup.restoreBackup(owner,{validationId:validated.result!.validationId,mode:'same',confirmation:'恢复数据'}));db=getDatabase();
   assert.deepEqual(trash.listTrash(owner,{q:'原衣物'}).items[0],before);restore(deletedItem);assert.ok((await wardrobe.readWardrobeImage(owner,'items',item.id)).data.length>0);
   const migrated=join(root,'migrated');cpSync(stage,migrated,{recursive:true});
   const {prepareRestoredDatabase}=await import('./backup-migration.ts');prepareRestoredDatabase(join(migrated,'db','family-stock.sqlite'),'migration',{...outsider,id:'new-admin'},'trash-migration');
   const copy=new DatabaseSync(join(migrated,'db','family-stock.sqlite'));
   assert.ok(copy.prepare("SELECT 1 FROM wardrobe_items WHERE deleted_at IS NOT NULL AND deleted_by LIKE 'historical-%'").get());
   assert.ok(copy.prepare("SELECT 1 FROM recycle_events WHERE operator_user_id LIKE 'historical-%'").get());
   assert.equal(copy.prepare('PRAGMA foreign_key_check').all().length,0);copy.close();
  });
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
