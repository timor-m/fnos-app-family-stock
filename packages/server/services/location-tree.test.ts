import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});

test('location tree migrates old data atomically and shares one inventory location',async t=>{
 const root=mkdtempSync(join(tmpdir(),'stock-location-tree-'));process.env.STORAGE_DIR=root;process.env.NODE_ENV='test';delete process.env.FNOS_SOCKET_PATH;delete process.env.APP_DEPLOYMENT;
 const {migrateDatabase,getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
 const {legacySchemaSql}=await import('../database/schema.ts');
 const catalog=await import('./catalog.service.ts'),inventory=await import('./inventory.service.ts'),{listAssets}=await import('./asset-list.service.ts');
 const user={id:'local-owner',displayName:'管理员',isGatewayAuthenticated:false,isGatewayAdmin:false};
 try{
 await t.test('preserves IDs, photos, quantities, drafts and transactions, handles colliding IDs and retries',()=>{
  const db=new DatabaseSync(':memory:');try{
   db.exec(legacySchemaSql);
   db.exec(`INSERT INTO schema_migrations(version)VALUES(16);INSERT INTO users(id,display_name)VALUES('u','用户');INSERT INTO families(id,name,owner_user_id)VALUES('f','家庭','u');
    INSERT INTO locations(id,family_id,name,is_default)VALUES('room','f','家中',1);
    INSERT INTO storage_places(id,location_id,name,photo_path,photo_version)VALUES('shelf','room','柜子','storage-places/test.jpg',2),('room','room','抽屉',NULL,0);
    INSERT INTO category_templates(id,system_key,name,icon,fields_json)VALUES('c','c','品类','x','{}');
    INSERT INTO products(id,family_id,category_id,name)VALUES('p','f','c','物品');
    INSERT INTO inventory_batches(id,product_id,location_id,storage_place_id,current_quantity,unit)VALUES('b','p','room','shelf',7,'件'),('direct','p','room',NULL,2,'件'),('collision','p','room','room',3,'件');
    INSERT INTO inventory_transactions(id,family_id,product_id,batch_id,transaction_type,quantity,unit,to_location_id,operator_user_id)VALUES('tx','f','p','b','stock_in',7,'件','room','u');
    INSERT INTO intake_drafts(id,family_id,created_by,location_id,user_values_json)VALUES('d','f','u','room','{"locationId":"room","storagePlaceId":"shelf"}');`);
   db.exec('PRAGMA foreign_keys=ON');migrateDatabase(db);migrateDatabase(db);
   assert.equal(db.prepare("SELECT COUNT(*) n FROM locations WHERE family_id='f'").get()!.n,3);
   assert.equal(db.prepare("SELECT location_id FROM inventory_batches WHERE id='b'").get()!.location_id,'shelf');
   assert.equal(db.prepare("SELECT location_id FROM inventory_batches WHERE id='direct'").get()!.location_id,'room');
   assert.notEqual(db.prepare("SELECT location_id FROM inventory_batches WHERE id='collision'").get()!.location_id,'room');
   assert.equal(db.prepare('SELECT SUM(current_quantity) n FROM inventory_batches').get()!.n,12);
   assert.equal(db.prepare("SELECT photo_version FROM locations WHERE id='shelf'").get()!.photo_version,2);
   assert.deepEqual(JSON.parse(String(db.prepare("SELECT user_values_json FROM intake_drafts WHERE id='d'").get()!.user_values_json)),{locationId:'shelf'});
   assert.equal(db.prepare("SELECT to_location_id FROM inventory_transactions WHERE id='tx'").get()!.to_location_id,'room');
   assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
   assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='storage_places'").get(),undefined);
   assert.ok(!(db.prepare('PRAGMA table_info(inventory_batches)').all() as any[]).some(c=>c.name==='storage_place_id'));
  }finally{db.close();}
 });
 await t.test('rejects invalid old references without removing the original tables',()=>{
  const db=new DatabaseSync(':memory:');try{db.exec(legacySchemaSql);db.exec('PRAGMA foreign_keys=OFF');db.exec("INSERT INTO storage_places(id,location_id,name)VALUES('bad','missing','抽屉')");assert.throws(()=>migrateDatabase(db),/位置迁移失败/);assert.ok(db.prepare("SELECT 1 FROM storage_places WHERE id='bad'").get());assert.equal((db.prepare('PRAGMA table_info(locations)').all() as any[]).some(c=>c.name==='parent_id'),false);}finally{db.close();}
 });
 await t.test('rolls back a failure after table conversion and retries safely',()=>{
  const db=new DatabaseSync(':memory:');try{
   db.exec(legacySchemaSql);db.exec(`INSERT INTO users(id,display_name)VALUES('u','用户');INSERT INTO families(id,name,owner_user_id)VALUES('f','家庭','u');INSERT INTO locations(id,family_id,name)VALUES('room','f','家中');INSERT INTO storage_places(id,location_id,name)VALUES('shelf','room','柜子');INSERT INTO families(id,name,owner_user_id)VALUES('other-family','其他家庭','u');INSERT INTO locations(id,family_id,name)VALUES('other-room','other-family','其他家');INSERT INTO storage_places(id,location_id,name)VALUES('other-shelf','other-room','其他柜子');INSERT INTO intake_drafts(id,family_id,created_by,location_id,user_values_json)VALUES('draft','f','u','room','{"storagePlaceId":"other-shelf","locationId":"room"}');`);
   assert.throws(()=>migrateDatabase(db));assert.equal(db.prepare("SELECT location_id FROM storage_places WHERE id='shelf'").get()!.location_id,'room');assert.equal((db.prepare('PRAGMA table_info(locations)').all() as any[]).some(c=>c.name==='parent_id'),false);
   db.prepare("UPDATE intake_drafts SET user_values_json='{}'").run();migrateDatabase(db);assert.equal(db.prepare("SELECT parent_id FROM locations WHERE id='shelf'").get()!.parent_id,'room');
  }finally{db.close();}
 });
 await t.test('validates and restores an actual legacy archive using the same migration',async()=>{
  const source=join(root,'old-backup');mkdirSync(join(source,'db'),{recursive:true});
  const old=new DatabaseSync(join(source,'db','family-stock.sqlite'));
  old.exec(legacySchemaSql);old.exec(`INSERT INTO schema_migrations(version)VALUES(15);
   INSERT INTO users(id,display_name)VALUES('old-owner','旧用户');INSERT INTO families(id,name,owner_user_id)VALUES('old-family','旧家庭','old-owner');
   INSERT INTO family_members(family_id,user_id,role)VALUES('old-family','old-owner','owner');
   INSERT INTO locations(id,family_id,name)VALUES('old-home','old-family','老家');INSERT INTO storage_places(id,location_id,name)VALUES('old-cabinet','old-home','柜子');`);old.close();
  const archive=await import('./backup-archive.ts'),{prepareRestoredDatabase}=await import('./backup-migration.ts');
  const file=join(root,'legacy.tar.gz');await archive.makeArchive(source,file,archive.backupOrigin(source));
  const stage=join(root,'restored-old-backup'),manifest=await archive.validateArchive(file,stage);assert.equal(manifest.schemaVersion,15);
  prepareRestoredDatabase(join(stage,'db','family-stock.sqlite'),'migration',{...user,id:'new-owner'},'location-restore');
  const restored=new DatabaseSync(join(stage,'db','family-stock.sqlite'));try{assert.equal(restored.prepare("SELECT parent_id FROM locations WHERE id='old-cabinet'").get()!.parent_id,'old-home');assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length,0);assert.equal(restored.prepare("SELECT user_id FROM family_members WHERE family_id='old-family'").get()!.user_id,'new-owner');}finally{restored.close();}
 });
 await t.test('creates, searches, edits, transfers and reparents inventory without losing references',()=>{
  const db=getDatabase(),room=catalog.createLocation(user,'default-family',{name:'客厅'}).locationId;
  const cabinet=catalog.createLocation(user,'default-family',{name:'餐边柜',parentId:room}).locationId;
  const drawer=catalog.createLocation(user,'default-family',{name:'左上柜',parentId:cabinet}).locationId;
  const bedroom=catalog.createLocation(user,'default-family',{name:'卧室'}).locationId;
  const stock=inventory.createManualStockIn(inventory.parseManualStockInInput({familyId:'default-family',locationId:drawer,name:'茶叶',categoryId:'category-food',quantity:5,unit:'盒'}),user);
  assert.equal(listAssets(user,'default-family',{locationId:room}).physicalCount,1);
  assert.equal(listAssets(user,'default-family',{locationId:room,includeChildren:false}).physicalCount,0);
  assert.equal(listAssets(user,'default-family',{q:'餐边柜'}).physicalCount,1);
  assert.throws(()=>catalog.renameLocation(user,room,'客厅',drawer),/下级/);
  assert.throws(()=>catalog.createLocation(user,'default-family',{name:'左上柜',parentId:cabinet}),/同名/);
  catalog.createLocation(user,'default-family',{name:'左上柜',parentId:bedroom});
  catalog.renameLocation(user,cabinet,'餐边柜',bedroom);
  assert.equal(listAssets(user,'default-family',{locationId:room}).physicalCount,0);
  const result=listAssets(user,'default-family',{locationId:bedroom,view:'batches'});
  assert.equal(result.physicalCount,1);assert.equal(result.items[0].item.locationName,'卧室 / 餐边柜 / 左上柜');
  assert.equal(db.prepare('SELECT location_id FROM inventory_batches WHERE id=?').get(stock.batchId)!.location_id,drawer);
  assert.throws(()=>catalog.deleteLocation(user,bedroom),/下级/);assert.throws(()=>catalog.deleteLocation(user,drawer),/关联/);
  inventory.applyStockOperation(stock.batchId,inventory.parseStockOperationInput({operationType:'transfer',toLocationId:room,quantity:2}),user);
  assert.equal(listAssets(user,'default-family',{locationId:room,includeChildren:false}).physicalCount,1);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 });
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
