import assert from 'node:assert/strict';
import test from 'node:test';
import {documentCategories,documentTypes} from '../../shared/documents.ts';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync,cpSync,readdirSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Jimp,JimpMime} from 'jimp';
registerHooks({resolve(s,c,next){if(s.startsWith('.')&&c.parentURL&&!/\.(ts|js|json)$/.test(s)){const url=new URL(s+'.ts',c.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,c);}return next(s,c);}});
test('family documents preserve originals, isolate owners and integrate recovery',async t=>{
 const root=mkdtempSync(join(tmpdir(),'family-documents-'));process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.NODE_ENV='test';delete process.env.APP_DEPLOYMENT;delete process.env.FNOS_SOCKET_PATH;
 const d=await import('./document.service.ts'),{getDatabase,closeDatabaseForRestore,migrateDatabase}=await import('../database/client.ts');
 const {listTrash,restoreTrash}=await import('./trash.service.ts'),archive=await import('./backup-archive.ts'),backup=await import('./backup.service.ts'),{prepareRestoredDatabase}=await import('./backup-migration.ts');
 const owner={id:'local-owner',displayName:'我',isGatewayAuthenticated:false,isGatewayAdmin:false},viewer={id:'viewer',displayName:'家人',isGatewayAuthenticated:true,isGatewayAdmin:false},stranger={id:'stranger',displayName:'外人',isGatewayAuthenticated:true,isGatewayAdmin:false},admin={id:'system-admin',displayName:'设备管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
 const db=getDatabase();db.exec("INSERT INTO users(id,display_name) VALUES('viewer','家人'),('stranger','外人'),('system-admin','设备管理员'); INSERT INTO family_members(family_id,user_id,role) VALUES('default-family','viewer','member'),('default-family','system-admin','admin');");
 const png=await new Jimp({width:36,height:24,color:0x778899ff}).getBuffer(JimpMime.png),pdf=Buffer.from('%PDF-1.4\n1 0 obj <</Type /Catalog>> endobj\n%%EOF\n');
 const profile=d.saveDocumentProfile(owner,{name:'孩子'}),otherProfile=d.saveDocumentProfile(stranger,{name:'其他人员'});
 let doc:any;
 try{
  await t.test('migrates idempotently, keeps previous schema readable and supports people without accounts',()=>{
   migrateDatabase(db);migrateDatabase(db);assert.equal(db.prepare('SELECT MAX(version) v FROM schema_migrations').get()!.v,22);
   assert.equal(d.listDocumentProfiles(owner)[0].name,'孩子');assert.equal(d.listDocumentProfiles(admin).length,0);assert.equal(d.listDocumentProfiles(viewer).length,0);
   assert.throws(()=>d.saveDocumentProfile(viewer,{name:'偷改',version:1},profile.id),/无权/);
  });
  await t.test('upgrades v20 document rows without losing attachment order',async()=>{
   const {DatabaseSync}=await import('node:sqlite'),{schemaSql}=await import('../database/schema.ts');
   const old=new DatabaseSync(':memory:');
   try{
    old.exec(schemaSql.replace(/CHECK\(type IN \([^)]*\)\)/,"CHECK(type IN ('identity','household','passport','driving','bank','other'))").replace('cover_file_id TEXT, cover_page INTEGER NOT NULL DEFAULT 1 CHECK(cover_page BETWEEN 1 AND 500),',''));
    old.exec("INSERT INTO schema_migrations(version)VALUES(20);INSERT INTO users(id,display_name)VALUES('old','旧持有人');INSERT INTO document_profiles(id,owner_user_id,name)VALUES('p','old','旧人员');INSERT INTO documents(id,profile_id,name,type)VALUES('old-doc','p','旧证照','identity');");
    migrateDatabase(old);migrateDatabase(old);
    assert.equal(old.prepare('SELECT MAX(version) v FROM schema_migrations').get()!.v,22);
    assert.deepEqual({...old.prepare('SELECT name,cover_file_id,cover_page FROM documents').get()},{name:'旧证照',cover_file_id:null,cover_page:1});
   }finally{old.close();}
  });
  await t.test('upgrades v21 type constraints without losing shares, covers, attachments or trash',async()=>{
   const {DatabaseSync}=await import('node:sqlite'),{schemaSql}=await import('../database/schema.ts');
   const old=new DatabaseSync(':memory:');
   try{
    old.exec(schemaSql.replace(/CHECK\(type IN \([^)]*\)\)/,"CHECK(type IN ('identity','household','passport','driving','bank','other'))"));
    old.exec(`PRAGMA foreign_keys=ON;
     INSERT INTO schema_migrations(version)VALUES(21);
     INSERT INTO users(id,display_name)VALUES('old-owner','原主人'),('old-viewer','原家人');
     INSERT INTO families(id,name,owner_user_id)VALUES('old-family','原家庭','old-owner');
     INSERT INTO document_profiles(id,owner_user_id,name)VALUES('old-profile','old-owner','原人员');
     INSERT INTO documents(id,profile_id,name,type,cover_file_id,cover_page,version)VALUES('active','old-profile','原护照','passport','scan',2,7);
     INSERT INTO documents(id,profile_id,name,type,deleted_at,deleted_by,trash_revision)VALUES('trashed','old-profile','原其他证件','other','2026-01-01','old-owner',4);
     INSERT INTO document_files(id,document_id,name,page_name,sort_order,path,mime_type,size,sha256)VALUES('scan','active','扫描.pdf','签证页',1,'scan.pdf','application/pdf',10,'hash');
     INSERT INTO document_shares(document_id,user_id,family_id,granted_by)VALUES('active','old-viewer','old-family','old-owner');`);
    const tables=['documents','document_profiles','document_files','document_shares'];
    const before=tables.map(table=>old.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
    migrateDatabase(old);migrateDatabase(old);
    assert.deepEqual(tables.map(table=>old.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()),before);
    assert.equal(old.prepare('PRAGMA foreign_keys').get()!.foreign_keys,1);assert.deepEqual(old.prepare('PRAGMA foreign_key_check').all(),[]);
    for(const type of documentTypes)old.prepare("INSERT INTO documents(id,profile_id,name,type)VALUES(?,'old-profile',?,?)").run(type.value,type.label,type.value);
    assert.throws(()=>old.exec("INSERT INTO documents(id,profile_id,name,type)VALUES('invalid','old-profile','无效','unknown')"),/CHECK/);
    assert.ok(old.prepare("SELECT 1 FROM sqlite_master WHERE name='documents_profile'").get());
   }finally{old.close();}
  });
  await t.test('stages files privately and commits a multi-page document atomically',async()=>{
   const a=await d.uploadDocumentFile(owner,png,'image/png','正面.png'),b=await d.uploadDocumentFile(owner,pdf,'application/pdf','扫描.pdf');
   assert.deepEqual(d.readDocumentUpload(owner,b.id).data,pdf);
   assert.equal((await d.readDocumentThumbnail(owner,a.id,true)).mimeType,'image/jpeg');
   await assert.rejects(d.readDocumentThumbnail(viewer,a.id,true),/不存在或已过期/);
   for(const other of [viewer,stranger,admin])assert.throws(()=>d.readDocumentUpload(other,b.id),/不存在或已过期/);
   assert.throws(()=>d.saveDocument(viewer,{profileId:profile.id,name:'越权',type:'identity',files:[a]}),/无权/);
   assert.throws(()=>d.saveDocument(owner,{profileId:profile.id,name:'损坏',type:'identity',files:[a,{id:'missing'}]}),/过期或无权/);
   assert.equal(db.prepare('SELECT COUNT(*) n FROM documents').get()!.n,0);
   doc=d.saveDocument(owner,{profileId:profile.id,name:'孩子身份证',type:'identity',files:[{...a,pageName:'正面'},{...b,pageName:'补充扫描'}],expiresOn:'2035-01-01'});
   assert.throws(()=>d.readDocumentUpload(owner,b.id),/不存在或已过期/);
   assert.equal(doc.files.length,2);assert.equal(db.prepare('SELECT COUNT(*) n FROM document_uploads').get()!.n,0);
   assert.deepEqual(d.readDocumentFile(owner,doc.files[0].id).data,png);assert.deepEqual(d.readDocumentFile(owner,doc.files[1].id).data,pdf);
   assert.equal('path' in doc.files[0],false);assert.equal(d.listDocuments(owner,{}).total,1);
   assert.throws(()=>d.saveDocument(owner,{...doc,version:0},doc.id),/已更新/);
   assert.throws(()=>d.saveDocument(owner,{...doc,profileId:otherProfile.id},doc.id),/无权/);
   assert.throws(()=>d.deleteDocumentProfile(owner,profile.id,profile.version),/回收站/);
  });
  await t.test('enforces validation and keeps originals while reordering and removing pages',async()=>{
   for(const [data,mime,name] of [[png,'application/pdf','伪造.pdf'],[pdf,'image/png','伪造.png'],[png,'image/png','伪造.pdf'],[Buffer.alloc(0),'image/png','空.png']] as const)await assert.rejects(d.uploadDocumentFile(owner,data,mime,name));
   assert.throws(()=>d.saveDocument(owner,{...doc,files:[]},doc.id),/附件/);
   assert.throws(()=>d.saveDocument(owner,{...doc,files:[doc.files[0],doc.files[0]]},doc.id),/重复/);
   for(const expiresOn of ['2026-02-30','x','2026-13-01'])assert.throws(()=>d.saveDocument(owner,{...doc,expiresOn},doc.id),/日期无效/);
   assert.throws(()=>d.saveDocument(owner,{...doc,longTerm:true},doc.id),/只能选择/);
   const old=doc.files.map((f:any)=>f.id);doc=d.saveDocument(owner,{...doc,files:[doc.files[1],{...doc.files[0],pageName:'身份证正面'}]},doc.id);
   assert.deepEqual(doc.files.map((f:any)=>f.id),old.reverse());assert.deepEqual(d.readDocumentFile(owner,doc.files[1].id).data,png);
   assert.equal(db.prepare('SELECT COUNT(*) n FROM processing_jobs').get()!.n,0);
  });
  await t.test('chooses independent covers, validates ownership and falls back after removal',async()=>{
   const photo=doc.files.find((f:any)=>f.mimeType==='image/png'),scan=doc.files.find((f:any)=>f.mimeType==='application/pdf'),order=doc.files.map((f:any)=>f.id);
   assert.equal(doc.coverFileId,photo.id);assert.equal(d.listDocuments(owner).items[0].cover.id,photo.id);
   doc=d.saveDocument(owner,{...doc,coverFileId:scan.id,coverPage:2},doc.id);
   assert.equal(doc.coverPage,2);assert.equal(doc.cover.id,scan.id);assert.deepEqual(doc.files.map((f:any)=>f.id),order);
   for(const body of [{coverFileId:'another-record'},{coverFileId:scan.id,coverPage:501},{coverFileId:photo.id,coverPage:2}])assert.throws(()=>d.saveDocument(owner,{...doc,...body},doc.id),/封面/);
   const separate=await d.uploadDocumentFile(stranger,png,'image/png','他人.png');assert.throws(()=>d.saveDocument(owner,{...doc,coverFileId:separate.id},doc.id),/封面/);d.discardDocumentUpload(stranger,separate.id);
   const extra=await d.uploadDocumentFile(owner,png,'image/png','另一个封面.png');
   doc=d.saveDocument(owner,{...doc,files:[...doc.files,extra],coverFileId:extra.id,coverPage:1},doc.id);
   const {coverFileId,coverPage,...withoutCover}=doc;
   doc=d.saveDocument(owner,{...withoutCover,files:doc.files.filter((f:any)=>f.id!==extra.id)},doc.id);
   assert.equal(doc.coverFileId,photo.id);assert.equal(doc.coverPage,1);assert.deepEqual(doc.files.map((f:any)=>f.id),order);
   const thumb=await d.readDocumentThumbnail(owner,photo.id);assert.equal(thumb.data.subarray(0,2).toString('hex'),'ffd8');
   for(const other of [viewer,stranger,admin])await assert.rejects(d.readDocumentThumbnail(other,photo.id),/无权/);
   assert.deepEqual(d.readDocumentFile(owner,photo.id).data,png);
  });
  await t.test('summarizes only accessible active records with inclusive 30-day expiry boundaries',async()=>{
   const today=new Date().toLocaleDateString('sv-SE'),date=(days:number)=>{const value=new Date(`${today}T00:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
   const before=d.documentSummary(owner),created:any[]=[];
   for(const [n,expiresOn,longTerm] of [[0,date(-1),false],[1,today,false],[2,date(30),false],[3,date(31),false],[4,null,true],[5,null,false]] as const){
    const file=await d.uploadDocumentFile(owner,png,'image/png',`摘要${n}.png`);created.push(d.saveDocument(owner,{profileId:profile.id,name:`摘要${n}`,type:'other',files:[file],expiresOn,longTerm}));
   }
   const extra=await d.uploadDocumentFile(stranger,png,'image/png','其他人.png'),hidden=d.saveDocument(stranger,{profileId:otherProfile.id,name:'其他人资料',type:'other',expiresOn:today,files:[extra]});
   assert.deepEqual(d.documentSummary(owner),{total:before.total+6,profileCount:before.profileCount,expiringSoon:before.expiringSoon+2,expired:before.expired+1});
   for(const user of [viewer,admin])assert.deepEqual(d.documentSummary(user),{total:0,profileCount:0,expiringSoon:0,expired:0});
   const personal=d.documentSummary(owner);db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id=?").run(owner.id);assert.deepEqual(d.documentSummary(owner),personal);db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family',?,'owner')").run(owner.id);
   for(const row of created.slice(0,2))d.shareDocument(owner,row.id,{version:row.version,shares:[{userId:viewer.id,familyId:'default-family'}]});
   assert.deepEqual(d.documentSummary(viewer),{total:2,profileCount:1,expiringSoon:1,expired:1});
   for(const row of created){const current=d.getDocument(owner,row.id),receipt=d.deleteDocument(owner,row.id,current.version).trash;d.purgeDocument(owner,row.id,receipt.revision);}
   assert.deepEqual(d.documentSummary(owner),before);assert.equal(d.documentSummary(viewer).total,0);
   const receipt=d.deleteDocument(stranger,hidden.id,hidden.version).trash;d.purgeDocument(stranger,hidden.id,receipt.revision);
  });
  await t.test('saves every category and subtype, filters and searches privately, and round-trips backups',async()=>{
   const created=[];
   for(const [index,type] of documentTypes.entries()){
    const file=await d.uploadDocumentFile(owner,png,'image/png',`分类${index}.png`);
    const row=d.saveDocument(owner,{profileId:profile.id,name:`资料 ${index}`,type:type.value,files:[file]});created.push(row);
    assert.equal(d.getDocument(owner,row.id).type,type.value);
    assert.ok(d.listDocuments(owner,{category:type.category,type:type.value}).items.some(item=>item.id===row.id));
    assert.ok(d.listDocuments(owner,{q:type.label}).items.some(item=>item.id===row.id));
    assert.equal(d.listDocuments(stranger,{category:type.category,type:type.value}).total,0);
   }
   for(const category of documentCategories){
    const result=d.listDocuments(owner,{category:category.value,pageSize:50});
    assert.ok(created.filter(row=>documentTypes.find(type=>type.value===row.type)!.category===category.value).every(row=>result.items.some(item=>item.id===row.id)));
    assert.ok(result.items.every(row=>documentTypes.find(type=>type.value===row.type)!.category===category.value));
   }
   assert.equal(d.listDocuments(owner,{category:'contract',type:'identity'}).total,0);
   for(const query of [{category:'unknown'},{type:'unknown'}])assert.throws(()=>d.listDocuments(owner,query),/无效/);
   assert.throws(()=>d.saveDocument(owner,{...created[0],type:'unknown'},created[0].id),/证照类型/);
   const contract=created.find(row=>row.type==='contract')!;
   d.shareDocument(owner,contract.id,{version:contract.version,shares:[{userId:viewer.id,familyId:'default-family'}]});
   assert.deepEqual(d.listDocuments(viewer,{category:'contract'}).items.map(row=>row.id),[contract.id]);
   assert.equal(d.listDocuments(viewer,{category:'credential'}).total,0);
   const stage=join(root,'types-stage');mkdirSync(join(stage,'db'),{recursive:true});archive.backupOrigin(root);
   db.prepare('VACUUM INTO ?').run(join(stage,'db','family-stock.sqlite'));
   for(const directory of ['documents','images','secrets'])cpSync(join(root,directory),join(stage,directory),{recursive:true});
   const tar=join(root,'types.tar.gz');await archive.makeArchive(stage,tar,archive.backupOrigin(root));
   const destination=join(root,'types-restored');await archive.validateArchive(tar,destination);
   prepareRestoredDatabase(join(destination,'db','family-stock.sqlite'),'same',owner,'types-test');
   const {DatabaseSync}=await import('node:sqlite'),restored=new DatabaseSync(join(destination,'db','family-stock.sqlite'));
   try{for(const row of created)assert.equal(restored.prepare('SELECT type FROM documents WHERE id=?').get(row.id)!.type,row.type);}finally{restored.close();}
   for(const row of created){const current=d.getDocument(owner,row.id),receipt=d.deleteDocument(owner,row.id,current.version).trash;d.purgeDocument(owner,row.id,receipt.revision);}
  });
  await t.test('grants access to individual people and documents without administrator bypass',async()=>{
   for(const u of [viewer,stranger,admin]){assert.throws(()=>d.getDocument(u,doc.id),/无权/);assert.throws(()=>d.readDocumentFile(u,doc.files[0].id),/无权/);assert.equal(d.listDocuments(u,{q:'身份证'}).total,0);}
   assert.throws(()=>d.shareDocument(owner,doc.id,{version:doc.version,shares:[{userId:stranger.id,familyId:'default-family'}]}),/当前成员/);
   doc=d.shareDocument(owner,doc.id,{version:doc.version,shares:[{userId:viewer.id,familyId:'default-family'}]});
   assert.equal(d.getDocument(viewer,doc.id).canEdit,false);assert.equal(d.getDocument(viewer,doc.id).shares.length,0);assert.equal(d.listDocumentProfiles(viewer).length,0);
   assert.deepEqual(d.readDocumentFile(viewer,doc.files[0].id).data,pdf);
   assert.equal((await d.readDocumentThumbnail(viewer,doc.files[1].id)).mimeType,'image/jpeg');
   assert.equal(d.listDocuments(viewer,{q:'孩子'}).total,1);assert.equal(d.listDocuments(viewer,{q:'身份证'}).total,1);
   for(const fn of [()=>d.saveDocument(viewer,doc,doc.id),()=>d.shareDocument(viewer,doc.id,{version:doc.version,shares:[]}),()=>d.deleteDocument(viewer,doc.id,doc.version)])assert.throws(fn,/无权/);
   const privateFile=await d.uploadDocumentFile(owner,png,'image/png','私密.png');const privateDoc=d.saveDocument(owner,{profileId:profile.id,name:'其他私密证照',type:'other',files:[privateFile]});
   assert.equal(d.listDocuments(viewer,{}).total,1);assert.throws(()=>d.getDocument(viewer,privateDoc.id),/无权/);
  });
  await t.test('revokes membership permanently even after rejoining and handles explicit revocation',async()=>{
   db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id='viewer'").run();
   assert.throws(()=>d.getDocument(viewer,doc.id),/无权/);
   await assert.rejects(d.readDocumentThumbnail(viewer,doc.files[1].id),/无权/);
   db.exec("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','viewer','member')");assert.throws(()=>d.getDocument(viewer,doc.id),/无权/);
   doc=d.shareDocument(owner,doc.id,{version:doc.version,shares:[{userId:viewer.id,familyId:'default-family'}]});
   doc=d.shareDocument(owner,doc.id,{version:doc.version,shares:[]});assert.throws(()=>d.readDocumentFile(viewer,doc.files[0].id),/无权/);
  });
  await t.test('revokes grants when the owner leaves and paginates authorized results before returning people filters',async()=>{
   const original=d.saveDocumentProfile(owner,{name:'分页归档'});
   const rows=[];
   for(let n=0;n<23;n++){
    const f=await d.uploadDocumentFile(owner,png,'image/png',`附件${n}.png`);
    rows.push(d.saveDocument(owner,{profileId:original.id,name:'分页证照 '+String(n).padStart(2,'0'),type:n%2?'passport':'other',files:[f]}));
   }
   const a=d.listDocuments(owner,{profileId:original.id,page:1,sort:'name'}),b=d.listDocuments(owner,{profileId:original.id,page:2,sort:'name'});
   assert.equal(a.total,23);assert.equal(a.items.length,20);assert.equal(b.items.length,3);assert.ok(!a.items.some(item=>b.items.some(other=>item.id===other.id)));
   const shared=d.shareDocument(owner,rows[0].id,{version:rows[0].version,shares:[{userId:viewer.id,familyId:'default-family'}]});
   assert.ok(d.listDocuments(viewer,{}).people.some(p=>p.id===original.id));
   db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id='local-owner'").run();
   db.exec("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','local-owner','owner')");assert.throws(()=>d.getDocument(viewer,shared.id),/无权/);
   assert.ok(!d.listDocuments(viewer,{}).people.some(p=>p.id===original.id));
   for(const row of rows){const receipt=d.deleteDocument(owner,row.id,d.getDocument(owner,row.id).version).trash;d.purgeDocument(owner,row.id,receipt.revision);}
   d.deleteDocumentProfile(owner,original.id,original.version);
  });
  await t.test('integrates trash, restores privately and purges attachments with stale revision protection',()=>{
   doc=d.shareDocument(owner,doc.id,{version:doc.version,shares:[{userId:viewer.id,familyId:'default-family'}]});
   const result=d.deleteDocument(owner,doc.id,doc.version);assert.throws(()=>d.getDocument(viewer,doc.id),/无权/);assert.throws(()=>d.readDocumentFile(owner,doc.files[0].id),/无权/);
   assert.equal(listTrash(viewer,{scope:'documents'}).total,0);assert.equal(listTrash(admin,{scope:'documents'}).total,0);
   assert.equal(listTrash(owner,{scope:'documents'}).items[0].kind,'documents');
   assert.throws(()=>restoreTrash(viewer,result.trash),/无权/);restoreTrash(owner,result.trash);doc=d.getDocument(owner,doc.id);assert.equal(doc.shares.length,0);
   assert.throws(()=>d.purgeDocument(owner,doc.id,result.trash.revision),/变动/);
   const receipt=d.deleteDocument(owner,doc.id,doc.version).trash;
   assert.throws(()=>d.purgeDocument(owner,doc.id,receipt.revision-1),/变动/);d.purgeDocument(owner,doc.id,receipt.revision);
   assert.throws(()=>d.getDocument(owner,doc.id),/无权/);assert.equal(listTrash(owner,{scope:'documents'}).total,0);
   assert.equal(db.prepare('SELECT COUNT(*) n FROM document_file_deletions').get()!.n,0);
  });
  await t.test('cleans expired uploads and prevents other accounts from claiming upload tokens',async()=>{
   const file=await d.uploadDocumentFile(owner,png,'image/png','暂存.png');
   assert.throws(()=>d.saveDocument(stranger,{profileId:otherProfile.id,name:'窃取',type:'other',files:[file]}),/无权/);
   d.discardDocumentUpload(stranger,file.id);assert.equal(db.prepare('SELECT COUNT(*) n FROM document_uploads').get()!.n,1);
   assert.deepEqual(d.readDocumentUpload(owner,file.id).data,png);db.exec("UPDATE document_uploads SET created_at=datetime('now','-2 hours')");assert.throws(()=>d.readDocumentUpload(owner,file.id),/不存在或已过期/);d.cleanupDocumentFiles();assert.equal(db.prepare('SELECT COUNT(*) n FROM document_uploads').get()!.n,0);
  });
  await t.test('backs up, verifies originals, migrates ownership and prevents UID inheritance',async()=>{
   const remaining=d.listDocuments(owner,{}).items[0];let detail=d.getDocument(owner,remaining.id);
   const coverPdf=await d.uploadDocumentFile(owner,pdf,'application/pdf','备份封面.pdf');
   detail=d.saveDocument(owner,{...detail,files:[...detail.files,coverPdf],coverFileId:coverPdf.id,coverPage:2},detail.id);
   detail=d.shareDocument(owner,detail.id,{version:detail.version,shares:[{userId:viewer.id,familyId:'default-family'}]});
   const stage=join(root,'stage');mkdirSync(join(stage,'db'),{recursive:true});archive.backupOrigin(root);db.prepare('VACUUM INTO ?').run(join(stage,'db','family-stock.sqlite'));
   for(const directory of ['documents','images','secrets'])cpSync(join(root,directory),join(stage,directory),{recursive:true});
   const tar=join(root,'documents.tar.gz');const manifest=await archive.makeArchive(stage,tar,archive.backupOrigin(root));assert.equal(manifest.counts.documents,1);
   const restored=join(root,'restored');await archive.validateArchive(tar,restored);
   const filePath=(db.prepare("SELECT path FROM document_files WHERE mime_type='image/png' LIMIT 1").get() as any).path;assert.deepEqual(readFileSync(join(restored,'documents',filePath)),png);
   const {DatabaseSync}=await import('node:sqlite');
   prepareRestoredDatabase(join(restored,'db','family-stock.sqlite'),'migration',owner,'migration-test');
   const migrated=new DatabaseSync(join(restored,'db','family-stock.sqlite'));assert.equal(migrated.prepare('SELECT COUNT(*) n FROM document_shares').get()!.n,0);
   assert.notEqual(migrated.prepare('SELECT owner_user_id id FROM document_profiles WHERE id=?').get(profile.id)!.id,owner.id);
   assert.deepEqual({...migrated.prepare('SELECT cover_file_id,cover_page FROM documents WHERE id=?').get(detail.id)},{cover_file_id:coverPdf.id,cover_page:2});
   const invalid=new DatabaseSync(join(stage,'db','family-stock.sqlite'));invalid.prepare("UPDATE documents SET cover_file_id='missing-cover' WHERE id=?").run(detail.id);invalid.close();
   await assert.rejects(archive.makeArchive(stage,join(root,'invalid-cover.tar.gz'),archive.backupOrigin(root)),/封面引用无效/);
   const repaired=new DatabaseSync(join(stage,'db','family-stock.sqlite'));repaired.prepare('UPDATE documents SET cover_file_id=? WHERE id=?').run(coverPdf.id,detail.id);repaired.close();
   const marker=JSON.parse(String(migrated.prepare("SELECT value_json v FROM app_settings WHERE setting_key='restore.access-managed'").get()!.v));assert.ok(marker.documentProfileIds.includes(profile.id));migrated.close();
   const original=readFileSync(join(stage,'documents',filePath)),damaged=Buffer.from(original);damaged[damaged.length-1]^=1;writeFileSync(join(stage,'documents',filePath),damaged);
   await archive.makeArchive(stage,join(root,'corrupt.tar.gz'),archive.backupOrigin(root));
   await assert.rejects(archive.validateArchive(join(root,'corrupt.tar.gz'),join(root,'corrupt-validated')),/证照附件与数据库校验值不一致/);
   writeFileSync(join(stage,'documents',filePath),original);
   // Existing restore assignment endpoint accepts document profiles once, without family-wide grants.
   const originalOwner=db.prepare('SELECT owner_user_id id FROM document_profiles WHERE id=?').get(profile.id)!.id;
   db.prepare("INSERT INTO restored_users(historical_id,source_id,display_name,restore_id)VALUES(?,?,?,?)").run(String(originalOwner),'old-owner','旧持有人','assign-test');
   db.prepare("INSERT INTO app_settings(setting_key,value_json)VALUES('restore.access-managed',?)").run(JSON.stringify({restoreId:'assign-test',familyIds:[],documentProfileIds:[profile.id]}));
   backup.assignRestoredFamily(admin,{documentProfileId:profile.id,userId:viewer.id,displayName:'家人'});
   assert.equal(d.listDocumentProfiles(viewer).length,1);assert.throws(()=>backup.assignRestoredFamily(admin,{documentProfileId:profile.id,userId:stranger.id}),/已分配/);
  });
  await t.test('rolls document originals back together with the database after interrupted directory swaps',async()=>{
   const journal=await import('../database/restore-journal.ts');
   const {randomUUID}=await import('node:crypto');
   for(const committed of [false,true]){
    const base=join(root,'journal-'+committed),stage=join(base,'candidate');mkdirSync(join(base,'backups'),{recursive:true});
    for(const name of journal.restoreDirectories){mkdirSync(join(base,name),{recursive:true});mkdirSync(join(stage,name),{recursive:true});writeFileSync(join(base,name,'sentinel'),'original');writeFileSync(join(stage,name,'sentinel'),'replacement');}
    journal.installRestoredDirectories(base,randomUUID(),stage);
    if(committed)journal.commitRestoredDirectories(base,{restored:true});
    journal.rollbackInterruptedRestore(base);
    for(const name of journal.restoreDirectories)assert.equal(readFileSync(join(base,name,'sentinel'),'utf8'),committed?'replacement':'original');
   }
  });
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
