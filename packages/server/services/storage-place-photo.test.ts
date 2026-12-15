import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,readdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {Jimp,JimpMime} from 'jimp';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});
test('storage-place photos: lifecycle, permissions, migration and portable backups',async t=>{
 const root=mkdtempSync(join(tmpdir(),'stock-place-photos-'));process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.NODE_ENV='test';delete process.env.APP_DEPLOYMENT;delete process.env.FNOS_SOCKET_PATH;
 const awaitSchema=await import('../database/schema.ts');
 const photos=await import('./storage-place-photo.service.ts'),catalog=await import('./catalog.service.ts');
 const {getDatabase,migrateDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
 const backup=await import('./backup.service.ts'),archive=await import('./backup-archive.ts');
 const admin={id:'local-owner',displayName:'管理员',isGatewayAuthenticated:false,isGatewayAdmin:false},member={id:'member',displayName:'成员',isGatewayAuthenticated:true,isGatewayAdmin:false},outsider={id:'outsider',displayName:'外部管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
 const db=getDatabase();db.exec("INSERT INTO users(id,display_name)VALUES('member','成员'),('outsider','外部管理员');INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','member','member');");
 const place=catalog.createStoragePlace(admin,'default-location','厨房抽屉'),png=await new Jimp({width:2000,height:1000,color:0x458667ff}).getBuffer(JimpMime.png);
 const row=()=>db.prepare('SELECT photo_path AS path,photo_version AS version FROM locations WHERE id=?').get(place.storagePlaceId) as {path:string|null;version:number};
 const files=()=>existsSync(join(root,'images','storage-places'))?readdirSync(join(root,'images','storage-places')):[];
 try{
  await t.test('migrates existing names without requiring photos',()=>{
   const old=new DatabaseSync(':memory:');try{
    const {legacySchemaSql}=awaitSchema;
    old.exec(legacySchemaSql);
    old.exec("INSERT INTO users(id,display_name)VALUES('u','用户');INSERT INTO families(id,name,owner_user_id)VALUES('f','家庭','u');INSERT INTO locations(id,family_id,name)VALUES('room','f','家中');INSERT INTO storage_places(id,location_id,name)VALUES('old','room','原抽屉');");
    migrateDatabase(old);migrateDatabase(old);assert.deepEqual({...old.prepare("SELECT name,parent_id,photo_path,photo_version FROM locations WHERE id='old'").get()},{name:'原抽屉',parent_id:'room',photo_path:null,photo_version:0});
   }finally{old.close();}
   const listed=catalog.listFamiliesForUser(admin)[0].locations.find(p=>p.id===place.storagePlaceId)!;assert.equal(listed.hasPhoto,false);assert.equal(listed.photoVersion,0);
  });
  await t.test('bounds and validates image contents before decoding',async()=>{
   await assert.rejects(photos.saveStoragePlacePhoto(admin,place.storagePlaceId,Buffer.alloc(8*1024**2+1),'image/png',0),/8 MB/);
   await assert.rejects(photos.saveStoragePlacePhoto(admin,place.storagePlaceId,Buffer.from('<svg/>'),'image/png',0),/内容无效/);
   const oversized=Buffer.from(png);oversized.writeUInt32BE(9000,16);await assert.rejects(photos.saveStoragePlacePhoto(admin,place.storagePlaceId,oversized,'image/png',0),/尺寸过大/);assert.deepEqual(files(),[]);
  });
  await t.test('normalizes and compresses to JPEG, exposes only scoped photo metadata',async()=>{
   assert.deepEqual(await photos.saveStoragePlacePhoto(admin,place.storagePlaceId,png,'image/png',0),{hasPhoto:true,photoVersion:1});
   const data=await photos.readStoragePlacePhoto(member,place.storagePlaceId),image=await Jimp.read(data);assert.equal(image.bitmap.width,1600);assert.equal(image.bitmap.height,800);assert.equal(data[0],255);
   const listed=catalog.listFamiliesForUser(member)[0].locations.find(p=>p.id===place.storagePlaceId)!;assert.equal(listed.hasPhoto,true);assert.equal(listed.photoVersion,1);assert.equal('photoPath' in listed,false);
   await assert.rejects(photos.readStoragePlacePhoto(outsider,place.storagePlaceId),/家庭不存在/);await assert.rejects(photos.saveStoragePlacePhoto(member,place.storagePlaceId,png,'image/png',1),/权限/);assert.throws(()=>photos.deleteStoragePlacePhoto(member,place.storagePlaceId,1),/权限/);
  });
  await t.test('preserves photos through full backup validation and migration, rejects corrupt references',async()=>{
   const job=backup.exportBackup(admin);let result:ReturnType<typeof backup.backupJob>|undefined;
   for(let i=0;i<600;i++){result=backup.backupJob(admin,job.id);if(result.status!=='running')break;await new Promise(r=>setTimeout(r,10));}assert.equal(result?.status,'complete',result?.error);
   const stage=join(root,'validated'),manifest=await archive.validateArchive(backup.backupDownload(admin,result!.result!.backupId!).path,stage);assert.equal(manifest.schemaVersion,17);assert.ok(manifest.files.some(f=>f.path.startsWith('images/storage-places/')));
   const {prepareRestoredDatabase}=await import('./backup-migration.ts');prepareRestoredDatabase(join(stage,'db','family-stock.sqlite'),'migration',{...admin,id:'restored-admin'},'photos-restore');
   const restored=new DatabaseSync(join(stage,'db','family-stock.sqlite'));const restoredPhoto=restored.prepare('SELECT photo_path AS path FROM locations WHERE id=?').get(place.storagePlaceId) as {path:string};restored.close();assert.equal(restoredPhoto.path,row().path);assert.ok(existsSync(join(stage,'images',restoredPhoto.path)));
   writeFileSync(join(stage,'images',restoredPhoto.path),Buffer.from('corrupted photo'));const corrupt=join(root,'corrupt.tar.gz');await archive.makeArchive(stage,corrupt,manifest.sourceId);await assert.rejects(archive.validateArchive(corrupt,join(root,'corrupt-validation')),/位置照片与数据库校验值不一致/);
  });
  await t.test('rejects stale changes and cleans up replaced and removed images',async()=>{
   const old=row().path!;await assert.rejects(photos.saveStoragePlacePhoto(admin,place.storagePlaceId,png,'image/png',0),/已更新/);
   const concurrent=await Promise.allSettled([photos.saveStoragePlacePhoto(admin,place.storagePlaceId,png,'image/png',1),photos.saveStoragePlacePhoto(admin,place.storagePlaceId,png,'image/png',1)]);assert.equal(concurrent.filter(result=>result.status==='fulfilled').length,1);assert.equal(files().length,1);assert.ok(!existsSync(join(root,'images',old)));
   assert.throws(()=>photos.deleteStoragePlacePhoto(admin,place.storagePlaceId,1),/已更新/);photos.deleteStoragePlacePhoto(admin,place.storagePlaceId,2);assert.deepEqual(files(),[]);assert.equal(row().version,3);await assert.rejects(photos.readStoragePlacePhoto(member,place.storagePlaceId),/没有照片/);
  });
  await t.test('removes images when a place or its containing location is deleted',async()=>{
   await photos.saveStoragePlacePhoto(admin,place.storagePlaceId,png,'image/png',3);catalog.deleteStoragePlace(admin,place.storagePlaceId);assert.deepEqual(files(),[]);
   db.prepare("INSERT INTO locations(id,family_id,name,kind)VALUES('second','default-family','第二个房屋','home')").run();const second=catalog.createStoragePlace(admin,'second','柜子');await photos.saveStoragePlacePhoto(admin,second.storagePlaceId,png,'image/png',0);assert.throws(()=>catalog.deleteLocation(admin,'second'),/下级/);catalog.deleteLocation(admin,second.storagePlaceId);catalog.deleteLocation(admin,'second');assert.deepEqual(files(),[]);
  });
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
