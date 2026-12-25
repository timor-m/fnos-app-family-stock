import assert from 'node:assert/strict';
import test from 'node:test';
import fs,{existsSync,mkdtempSync,mkdirSync,writeFileSync,readFileSync,cpSync,rmSync,readdirSync,symlinkSync} from 'node:fs';
import {registerHooks,syncBuiltinESMExports} from 'node:module';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
import {create} from 'tar';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});

test('complete backup, validation, same-install restore, migration handoff and rollback',async t=>{
  const storage=mkdtempSync(join(tmpdir(),'stock-backup-test-'));process.env.STORAGE_DIR=storage;process.env.NODE_ENV='test';
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const service=await import('./backup.service.ts');
  const wardrobe=await import('./wardrobe.service.ts');
  const subscriptions=await import('./subscription.service.ts');
  const billing=await import('./subscription-billing.service.ts');
  const archive=await import('./backup-archive.ts');
  const journal=await import('../database/restore-journal.ts');
  const {encryptAiSecret,decryptAiSecret}=await import('./ai-secret.service.ts');
  const {createManualStockIn,parseManualStockInInput}=await import('./inventory.service.ts');
  const {getDashboard}=await import('./dashboard.service.ts');
  const {getFamilyRole}=await import('../utils/access-control.ts');
  const {backupAdmin}=await import('../utils/backup-admin.ts');
  const {getFeedbackInstallation}=await import('./feedback-installation.service.ts');
  const {actOnMedicine,getMedicineLifecycle}=await import('./medicine-lifecycle.service.ts');
  const admin={id:'local-owner',displayName:'本机管理员',isGatewayAuthenticated:false,isGatewayAdmin:false};
  const migratedAdmin={id:'1000',displayName:'新设备管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
  const oldUser={id:'1000',displayName:'旧设备用户',isGatewayAuthenticated:true,isGatewayAdmin:false};
  let db=getDatabase();
  const live=()=>getDatabase();
  async function completed(job:{id:string}){
    for(let count=0;count<1000;count++){
      const status=service.backupJob(admin,job.id);if(status.status!=='running')return status;
      await new Promise(resolve=>setTimeout(resolve,10));
    }throw new Error('backup test job timeout');
  }
  function putSetting(key:string,value:unknown){live().prepare('INSERT INTO app_settings(setting_key,value_json) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json').run(key,JSON.stringify(value));}
  let backupId='',validationId='',originalArchive='';let medicineBatch='';let wardrobeProfile:any,wardrobeItem:any;
  try{
    db.prepare("INSERT INTO users(id,display_name) VALUES('1000','旧设备用户'),('2000','旧普通成员')").run();
    db.prepare("UPDATE families SET owner_user_id='1000' WHERE id='default-family'").run();
    db.prepare("DELETE FROM family_members WHERE family_id='default-family'").run();
    db.prepare("INSERT INTO family_members(family_id,user_id,role) VALUES('default-family','1000','owner'),('default-family','2000','member')").run();
    wardrobeProfile=wardrobe.listWardrobeProfiles(oldUser)[0];
    wardrobeProfile=wardrobe.saveWardrobe(oldUser,'profiles',{name:wardrobeProfile.name,version:wardrobeProfile.version,sharing:{mode:'view',familyId:'default-family'}},wardrobeProfile.id);
    wardrobeItem=wardrobe.saveWardrobe(oldUser,'items',{profileId:wardrobeProfile.id,name:'私人物品',categoryKey:'watch',seasons:['summer','winter'],price:'399'});
    const image=Buffer.from('an original product photograph');const sha=createHash('sha256').update(image).digest('hex');
    mkdirSync(join(storage,'images','draft'),{recursive:true});writeFileSync(join(storage,'images','draft','photo.jpg'),image);
    db.prepare("INSERT INTO intake_drafts(id,family_id,created_by,status) VALUES('draft','default-family','1000','needs_review')").run();
    db.prepare("INSERT INTO media_assets(id,intake_id,image_role,storage_path,mime_type,file_size,sha256) VALUES('photo','draft','product','draft/photo.jpg','image/jpeg',?,?)").run(image.length,sha);
    const input=parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-medicine',name:'随数据迁移的药品',quantity:2,unit:'瓶',expirationDate:'2099-01-01',coverImageId:'photo'});
    const stock=createManualStockIn(input,oldUser);medicineBatch=stock.batchId;
    const setup=actOnMedicine(oldUser,stock.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶'});
    actOnMedicine(oldUser,stock.batchId,{action:'open',packageId:setup.packages[0].id,openedAt:'2026-01-01',openedDays:10});
    const purchase=subscriptions.saveSubscription(oldUser,{familyId:'default-family',name:'终身软件备份',amount:'199.00',currency:'CNY',cycle:'lifetime',status:'active',categoryKey:'software'});
    subscriptions.recordSubscriptionPayment(oldUser,purchase.id,{amount:'199.00',paidAt:'2026-01-01',requestId:'backup-lifetime-payment'});
    const encrypted=encryptAiSecret('private-test-api-key');putSetting('ai.extraction',{enabled:true,providers:{custom:{apiKeyEncrypted:encrypted}}});
    putSetting('agent.access',{enabled:false});putSetting('push_notification_settings',{enabled:true,webhookUrlEncrypted:encryptAiSecret('https://example.invalid/hook')});
    db.prepare("INSERT INTO agent_grants(id,user_id,family_id,name,scopes_json,token_hash,token_hint,created_at,expires_at) VALUES('old-grant','1000','default-family','旧授权','[]','hash','hint','2026-01-01','2099-01-01')").run();
    db.prepare("INSERT INTO agent_operations(id,grant_id,request_id,tool,params_json,fingerprint,status,created_at,expires_at) VALUES('old-operation','old-grant','request','consume','{}','fingerprint','pending','2026-01-01','2099-01-01')").run();
    await t.test('admin-only operations and gateway identity checks do not overwrite source users',()=>{
      assert.throws(()=>service.listBackups(oldUser));assert.throws(()=>service.exportBackup(oldUser));
      const previous=process.env.FNOS_SOCKET_PATH;process.env.FNOS_SOCKET_PATH='/tmp/backup-test.sock';
      const event=(headers:Record<string,string>,method='GET')=>({req:new Request('http://localhost/api/backups',{method,headers}),method}) as any;
      try{
        assert.throws(()=>backupAdmin(event({})),/登录/);
        assert.throws(()=>backupAdmin(event({'x-trim-userid':'1000','x-trim-isadmin':'false'})),/管理员/);
        assert.equal(backupAdmin(event({'x-trim-userid':'1000','x-trim-username':'NewAdmin','x-trim-isadmin':'true'})).id,'1000');
        assert.equal((live().prepare("SELECT display_name AS name FROM users WHERE id='1000'").get() as {name:string}).name,'旧设备用户');
        assert.throws(()=>backupAdmin(event({'x-trim-userid':'1000','x-trim-isadmin':'true',origin:'https://evil.invalid'},'POST')),/页面/);
        assert.throws(()=>backupAdmin(event({'x-trim-userid':'1000','x-trim-isadmin':'true',authorization:'Bearer invalid'})),/管理员/);
      }finally{if(previous===undefined)delete process.env.FNOS_SOCKET_PATH;else process.env.FNOS_SOCKET_PATH=previous;}
    });
    await t.test('exports a portable snapshot with files, credentials and medicine records',async()=>{
      mkdirSync(join(storage,'auth'),{recursive:true});writeFileSync(join(storage,'auth','account.json'),'deployment-login-must-stay-local');
      const initial=service.exportBackup(admin);assert.throws(()=>service.exportBackup(admin),/维护任务/);
      const job=await completed(initial);assert.equal(job.status,'complete',job.error);backupId=job.result!.backupId as string;
      originalArchive=service.backupDownload(admin,backupId).path;
      const stage=join(storage,'test-inspected');const manifest=await archive.validateArchive(originalArchive,stage);
      assert.equal(manifest.counts.products,1);assert.equal(manifest.schemaVersion,22);
      assert(manifest.files.some(row=>row.path==='secrets/ai-settings.key'));assert(manifest.files.some(row=>row.path==='images/draft/photo.jpg'));
      assert(!manifest.files.some(row=>/ocr-venv|models|logs|^auth\//.test(row.path)));
      assert.equal(readFileSync(join(stage,'images','draft','photo.jpg')).toString(),image.toString());
      const copied=new DatabaseSync(join(stage,'db','family-stock.sqlite'),{readOnly:true});assert.equal((copied.prepare('SELECT COUNT(*) AS n FROM medicine_packages').get() as {n:number}).n,2);copied.close();
    });
    await t.test('legacy archives remain readable and environment changes cannot use same-install restoration',async()=>{
      const stage=join(storage,'test-inspected'),path=join(stage,'manifest.json');const manifest=JSON.parse(readFileSync(path,'utf8'));assert.equal(manifest.sourceDeployment,'standalone');
      const old={...manifest};delete old.sourceDeployment;writeFileSync(path,JSON.stringify(old));const legacy=join(storage,'legacy.tar.gz');
      await create({cwd:stage,file:legacy,gzip:true,portable:true},['manifest.json',...manifest.files.map((f:any)=>f.path)]);
      assert.equal((await archive.validateArchive(legacy,join(storage,'legacy-inspected'))).sourceDeployment,undefined);
      const previous=process.env.APP_DEPLOYMENT;process.env.APP_DEPLOYMENT='docker';
      try{const validation=await completed(await service.uploadBackup(admin,Readable.toWeb(fs.createReadStream(originalArchive))));assert.equal(validation.result!.sameInstallation,false);assert.throws(()=>service.restoreBackup(admin,{validationId:validation.result!.validationId,mode:'same',confirmation:'恢复数据'}),/其他安装/);}
      finally{if(previous===undefined)delete process.env.APP_DEPLOYMENT;else process.env.APP_DEPLOYMENT=previous;}
    });
    await t.test('upload validation is non-destructive and has an explicit preview',async()=>{
      const status=await completed(await service.uploadBackup(admin,Readable.toWeb(fs.createReadStream(originalArchive))));assert.equal(status.status,'complete',status.error);
      validationId=status.result!.validationId as string;assert.equal(status.result!.sameInstallation,true);
      assert.equal(getMedicineLifecycle(oldUser,medicineBatch).packages.length,2);
      assert.throws(()=>service.restoreBackup(admin,{validationId,mode:'same',confirmation:'wrong'}));
    });
    await t.test('same-install restore keeps membership and decrypts keys while retaining a rollback backup',async()=>{
      createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-food',name:'备份后新增',quantity:1,unit:'袋'}),oldUser);
      const status=await completed(service.restoreBackup(admin,{validationId,mode:'same',confirmation:'恢复数据'}));assert.equal(status.status,'complete',status.error);
      db=live();assert.equal((db.prepare('SELECT COUNT(*) AS n FROM products').get() as {n:number}).n,1);
      assert.equal(getFamilyRole(oldUser,'default-family'),'owner');assert.equal(decryptAiSecret(encrypted),'private-test-api-key');
      assert.equal(subscriptions.findSubscription(oldUser,purchase.id).nextPaymentDate,null);assert.equal(billing.subscriptionStatistics(oldUser,'default-family',{year:2026}).actualTotalCents,19900);
      assert.equal(wardrobe.getWardrobeRecord(oldUser,'items',wardrobeItem.id).name,'私人物品');
      assert.equal(wardrobe.getWardrobeRecord({...oldUser,id:'2000'},'profiles',wardrobeProfile.id).access,'view');
      assert.equal(wardrobe.getWardrobeRecord(admin,'profiles',wardrobeProfile.id).access,'view');
      assert.equal(readFileSync(join(storage,'images','draft','photo.jpg')).toString(),image.toString());
      assert((db.prepare("SELECT revoked_at FROM agent_grants WHERE id='old-grant'").get() as {revoked_at:string}).revoked_at);
      assert.equal((db.prepare("SELECT status FROM agent_operations WHERE id='old-operation'").get() as {status:string}).status,'rejected');
      for(const key of ['ai.extraction','agent.access','push_notification_settings'])assert.equal(JSON.parse((db.prepare('SELECT value_json AS value FROM app_settings WHERE setting_key=?').get(key) as {value:string}).value).enabled,false);
      const rollback=service.backupDownload(admin,status.result!.rollbackBackupId as string);const stage=join(storage,'test-rollback');const manifest=await archive.validateArchive(rollback.path,stage);assert.equal(manifest.counts.products,2);
    });
    await t.test('cross-install mode is mandatory and same numeric IDs cannot inherit old privileges',async()=>{
      writeFileSync(join(storage,'secrets','backup-origin.key'),randomBytes(32));const destinationOrigin=archive.backupOrigin(storage);const targetFeedback=getFeedbackInstallation();
      const validation=await completed(await service.uploadBackup(admin,Readable.toWeb(fs.createReadStream(originalArchive))));assert.equal(validation.status,'complete',validation.error);validationId=validation.result!.validationId as string;
      assert.equal(validation.result!.sameInstallation,false);assert.throws(()=>service.restoreBackup(admin,{validationId,mode:'same',confirmation:'恢复数据'}),/其他安装/);
      const status=await completed(service.restoreBackup(migratedAdmin,{validationId,mode:'migration',confirmation:'恢复数据'}));assert.equal(status.status,'complete',status.error);db=live();
      assert.equal(getFeedbackInstallation(),targetFeedback);assert.equal(archive.backupOrigin(storage),destinationOrigin);assert.equal(getFamilyRole(migratedAdmin,'default-family'),'owner');
      assert.equal(getFamilyRole({...oldUser,id:'2000'},'default-family'),null);assert.equal(getDashboard({...oldUser,id:'2000'},'default-family').inventory.length,0);
      const operator=db.prepare("SELECT t.operator_user_id AS id,u.display_name AS name FROM inventory_transactions t JOIN users u ON u.id=t.operator_user_id LIMIT 1").get() as {id:string;name:string};
      assert(operator.id.startsWith('historical-'));assert.equal(operator.name,'旧设备用户');assert.notEqual(operator.id,'1000');
      assert.equal((db.prepare("SELECT display_name AS name FROM users WHERE id='1000'").get() as {name:string}).name,'新设备管理员');
      assert.equal(decryptAiSecret(encrypted),'private-test-api-key');assert.equal(getMedicineLifecycle(migratedAdmin,medicineBatch).packages.length,2);
      const restored=subscriptions.publicSubscription(subscriptions.findSubscription(migratedAdmin,purchase.id));assert.equal(restored.cycle,'lifetime');assert.equal(restored.nextPaymentDate,null);assert.equal(restored.renewalDate,null);const costs=billing.subscriptionStatistics(migratedAdmin,'default-family',{year:2026});assert.equal(costs.actualTotalCents,19900);assert.equal(costs.monthlyBudgetCents,0);assert.equal(costs.forecastTotalCents,0);assert.equal(billing.listSubscriptionPayments(migratedAdmin,'default-family').total,1);
    });
    await t.test('migrated personal wardrobes require explicit assignment and cannot be seized again',()=>{
      assert.throws(()=>wardrobe.getWardrobeRecord(migratedAdmin,'items',wardrobeItem.id),/不存在/);
      assert.throws(()=>wardrobe.getWardrobeRecord({...oldUser,id:'2000'},'profiles',wardrobeProfile.id),/不存在/);
      const row=service.listBackups(migratedAdmin).recovery.wardrobes.find((p:any)=>p.id===wardrobeProfile.id);
      assert.equal(row.pending,true);assert.equal(row.ownerName,'旧设备用户');
      assert.throws(()=>service.assignRestoredFamily(oldUser,{wardrobeProfileId:wardrobeProfile.id,userId:'3000'}));
      service.assignRestoredFamily(migratedAdmin,{wardrobeProfileId:wardrobeProfile.id,userId:'3000',displayName:'新普通成员'});
      assert.equal(wardrobe.getWardrobeRecord({...oldUser,id:'3000'},'items',wardrobeItem.id).name,'私人物品');
      assert.equal(wardrobe.getWardrobeRecord({...oldUser,id:'3000'},'profiles',wardrobeProfile.id).sharing.mode,'private');
      assert.throws(()=>wardrobe.getWardrobeRecord(migratedAdmin,'items',wardrobeItem.id),/不存在/);
      assert.throws(()=>service.assignRestoredFamily(migratedAdmin,{wardrobeProfileId:wardrobeProfile.id,userId:'1000'}),/已分配/);
      assert.equal(service.listBackups(migratedAdmin).recovery.wardrobes.find((p:any)=>p.id===wardrobeProfile.id).pending,false);
    });
    await t.test('administrator reallocates families without rewriting historical actors',()=>{
      assert.throws(()=>service.assignRestoredFamily(oldUser,{familyId:'default-family',userId:'3000',role:'member'}));
      service.assignRestoredFamily(migratedAdmin,{familyId:'default-family',userId:'3000',displayName:'新普通成员',role:'member'});
      assert.equal(getDashboard({...oldUser,id:'3000'},'default-family').inventory.length,1);
      service.assignRestoredFamily(migratedAdmin,{familyId:'default-family',userId:'2000',displayName:'新系统用户',role:'owner'});
      assert.equal((live().prepare("SELECT owner_user_id AS id FROM families WHERE id='default-family'").get() as {id:string}).id,'2000');
      assert.equal(getFamilyRole(migratedAdmin,'default-family'),'admin');
      const historical=(live().prepare('SELECT historical_id AS id FROM restored_users LIMIT 1').get() as {id:string}).id;
      assert.throws(()=>service.assignRestoredFamily(migratedAdmin,{familyId:'default-family',userId:historical,role:'member'}));
      assert((service.listBackups(migratedAdmin).recovery.families[0].historicalMembers as Array<{name:string}>).some(row=>row.name==='旧普通成员'));
    });
    await t.test('Docker reassignment refuses old NAS IDs and disabled accounts and uses the target account name',async()=>{
      const previous=process.env.APP_DEPLOYMENT;process.env.APP_DEPLOYMENT='docker';
      const {localAuthDatabase,closeLocalAuthDatabase}=await import('./local-auth.database.ts');
      try{
        rmSync(join(storage,'auth','account.json'),{force:true});
        const auth=localAuthDatabase();auth.prepare("INSERT INTO local_accounts(user_id,username,display_name,password_hash,password_salt)VALUES('docker-member','docker_member','目标成员','unused','unused')").run();
        assert.equal(service.listBackups(migratedAdmin).localAccounts,true);
        assert.throws(()=>service.assignRestoredFamily(migratedAdmin,{familyId:'default-family',userId:'2000',role:'member'}),/已启用的本地账号/);
        auth.prepare("UPDATE local_accounts SET disabled_at=CURRENT_TIMESTAMP WHERE user_id='docker-member'").run();
        assert.throws(()=>service.assignRestoredFamily(migratedAdmin,{familyId:'default-family',userId:'docker-member',role:'member'}),/已启用的本地账号/);
        auth.prepare("UPDATE local_accounts SET disabled_at=NULL WHERE user_id='docker-member'").run();
        service.assignRestoredFamily(migratedAdmin,{familyId:'default-family',userId:'docker-member',displayName:'伪造名称',role:'member'});
        assert.equal(getFamilyRole({...oldUser,id:'docker-member'},'default-family'),'member');
        assert.equal((live().prepare("SELECT display_name AS name FROM users WHERE id='docker-member'").get() as any).name,'目标成员');
      }finally{closeLocalAuthDatabase();if(previous===undefined)delete process.env.APP_DEPLOYMENT;else process.env.APP_DEPLOYMENT=previous;}
    });
    await t.test('file corruption, missing keys, links and path escapes never reach live data',async()=>{
      const stage=join(storage,'test-inspected');const files=archive.regularFiles(stage,'images');
      writeFileSync(join(stage,files[0]),'modified');const corrupt=join(storage,'corrupt.tar.gz');await create({file:corrupt,cwd:stage,gzip:true},['manifest.json','db','images','secrets']);
      const status=await completed(await service.uploadBackup(migratedAdmin,Readable.toWeb(fs.createReadStream(corrupt))));assert.equal(status.status,'failed');
      assert.equal(getDashboard(migratedAdmin,'default-family').inventory.length,1);
      writeFileSync(join(storage,'outside.txt'),'untouched');const escape=join(storage,'escape.tar.gz');await create({file:escape,cwd:stage,gzip:true,preservePaths:true},['../outside.txt']);
      await assert.rejects(()=>archive.validateArchive(escape,join(storage,'reject-escape')));
      symlinkSync(join(storage,'outside.txt'),join(stage,'images','link'));const links=join(storage,'links.tar.gz');await create({file:links,cwd:stage,gzip:true},['images/link']);await assert.rejects(()=>archive.validateArchive(links,join(storage,'reject-link')));
      assert.equal(readFileSync(join(storage,'outside.txt'),'utf8'),'untouched');
    });
    await t.test('missing or mismatched keys and unexpected SQL triggers fail validation',async()=>{
      for(const variant of ['missing-key','wrong-key','unexpected-trigger','future-version']){
        const stage=join(storage,variant);const manifest=await archive.validateArchive(originalArchive,stage);
        if(variant==='missing-key'){
          rmSync(join(stage,'secrets','ai-settings.key'));manifest.files=manifest.files.filter(file=>file.path!=='secrets/ai-settings.key');
        }else if(variant==='wrong-key'){
          writeFileSync(join(stage,'secrets','ai-settings.key'),randomBytes(32));
          manifest.files.find(file=>file.path==='secrets/ai-settings.key')!.sha256=await archive.fileHash(join(stage,'secrets','ai-settings.key'));
        }else if(variant==='unexpected-trigger'){
          const database=new DatabaseSync(join(stage,'db','family-stock.sqlite'));database.exec("CREATE TRIGGER unexpected AFTER INSERT ON users BEGIN SELECT 1; END;");database.close();
          const record=manifest.files.find(file=>file.path==='db/family-stock.sqlite')!;record.sha256=await archive.fileHash(join(stage,record.path));record.size=fs.statSync(join(stage,record.path)).size;
        }else manifest.schemaVersion=999;
        writeFileSync(join(stage,'manifest.json'),JSON.stringify(manifest));
        const file=join(storage,variant+'.tar.gz');await create({file,cwd:stage,gzip:true},['manifest.json',...manifest.files.map(record=>record.path)]);
        await assert.rejects(()=>archive.validateArchive(file,join(storage,variant+'-rejected')));
      }
      assert.equal(getDashboard(migratedAdmin,'default-family').inventory.length,1);
    });
    await t.test('maintenance drains active requests and size failures release the upload slot',async()=>{
      const maintenance=await import('./data-maintenance.ts');let release=()=>{};
      maintenance.trackDataRequest(done=>{release=done;});
      const exportJob=service.exportBackup(migratedAdmin);await new Promise(resolve=>setTimeout(resolve,30));
      assert.equal(service.backupJob(migratedAdmin,exportJob.id).status,'running');assert.throws(()=>maintenance.assertDataAvailable(),/备份或恢复/);
      release();assert.equal((await completed(exportJob)).status,'complete');assert.equal(maintenance.maintenanceOperation(),null);
      const maximum=archive.backupLimits.compressed;archive.backupLimits.compressed=32;
      try{await assert.rejects(()=>service.uploadBackup(migratedAdmin,Readable.toWeb(fs.createReadStream(originalArchive))));}
      finally{archive.backupLimits.compressed=maximum;}
      assert.equal(service.listBackups(migratedAdmin).running,null);
    });
    await t.test('a mid-install filesystem failure rolls database, pictures and keys back together',async()=>{
      const source=await completed(await service.uploadBackup(migratedAdmin,Readable.toWeb(fs.createReadStream(originalArchive))));assert.equal(source.status,'complete',source.error);
      const before=getDashboard(migratedAdmin,'default-family').inventory.length;const oldRename=fs.renameSync;let injected=false;
      fs.renameSync=((from:any,to:any)=>{if(!injected&&String(from).includes('/restored/images')&&String(to)===join(storage,'images')){injected=true;throw new Error('injected install failure');}return oldRename(from,to);}) as typeof fs.renameSync;syncBuiltinESMExports();
      try{const status=await completed(service.restoreBackup(migratedAdmin,{validationId:source.result!.validationId,mode:'migration',confirmation:'恢复数据'}));assert.equal(status.status,'failed');assert(injected);}
      finally{fs.renameSync=oldRename;syncBuiltinESMExports();}
      assert.equal(getDashboard(migratedAdmin,'default-family').inventory.length,before);assert.equal(getFamilyRole({...oldUser,id:'3000'},'default-family'),'member');
      assert.equal(decryptAiSecret(encrypted),'private-test-api-key');assert.equal(readFileSync(join(storage,'images','draft','photo.jpg')).toString(),image.toString());
      assert(!existsSync(join(storage,'backups','restore-journal.json')));assert.equal((live().prepare('PRAGMA integrity_check').get() as {integrity_check:string}).integrity_check,'ok');
    });
    await t.test('backup deletion only removes the selected archive and is administrator-only',async()=>{
      const before=getDashboard(migratedAdmin,'default-family').inventory.length;
      const exported=await completed(service.exportBackup(migratedAdmin));assert.equal(exported.status,'complete',exported.error);
      const id=exported.result!.backupId as string;const path=service.backupDownload(migratedAdmin,id).path;
      assert.throws(()=>service.deleteBackup(oldUser,id));service.deleteBackup(migratedAdmin,id);
      assert(!existsSync(path));assert(existsSync(originalArchive));assert.equal(getDashboard(migratedAdmin,'default-family').inventory.length,before);
    });
    await t.test('startup rolls back an uncommitted directory swap and keeps a committed restore',async()=>{
      const source=join(storage,'test-rollback');
      const clientPath=fileURLToPath(new URL('../database/client.ts',import.meta.url));
      const probe=`import {registerHooks} from 'node:module';import {existsSync} from 'node:fs';import {fileURLToPath} from 'node:url';registerHooks({resolve(s,c,n){if(s.startsWith('.')&&c.parentURL&&!/\\.(ts|js|json)$/.test(s)){const u=new URL(s+'.ts',c.parentURL);if(existsSync(fileURLToPath(u)))return n(u.href,c);}return n(s,c);}});const {getDatabase}=await import(${JSON.stringify(pathToFileURL(clientPath).href)});const db=getDatabase();console.log(JSON.stringify(db.prepare('SELECT name FROM products ORDER BY name').all()));db.close();`;
      for(const committed of [false,true]){
        const boot=join(storage,committed?'boot-committed':'boot-rollback');const stage=join(boot,'candidate');mkdirSync(join(boot,'backups'),{recursive:true});
        for(const name of ['db','images','secrets','documents']){cpSync(join(source,name),join(boot,name),{recursive:true});cpSync(join(source,name),join(stage,name),{recursive:true});}
        const candidate=new DatabaseSync(join(stage,'db','family-stock.sqlite'));candidate.prepare('UPDATE products SET name=?').run('新数据');candidate.close();
        const id=randomUUID();journal.installRestoredDirectories(boot,id,stage);if(committed)journal.commitRestoredDirectories(boot,{restored:true});
        const result=execFileSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',probe],{env:{...process.env,STORAGE_DIR:boot,NODE_ENV:'test'},encoding:'utf8'});
        assert.equal(result.includes('新数据'),committed);assert(!existsSync(join(boot,'backups','restore-journal.json')));
      }
    });
  }finally{closeDatabaseForRestore();rmSync(storage,{recursive:true,force:true});}
});
