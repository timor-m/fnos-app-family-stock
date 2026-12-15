import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,mkdirSync,readdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {Jimp,JimpMime} from 'jimp';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});
test('subscription lifecycle, scoped reminders, logos, old schema and cross-deployment backups',async t=>{
 const root=mkdtempSync(join(tmpdir(),'stock-subscriptions-'));process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.NODE_ENV='test';delete process.env.APP_DEPLOYMENT;delete process.env.FNOS_SOCKET_PATH;
 const service=await import('./subscription.service.ts');const {getDatabase,closeDatabaseForRestore,migrateDatabase}=await import('../database/client.ts');
 const {getDashboard}=await import('./dashboard.service.ts');const {buildPushDigest}=await import('./push-notification.service.ts');
 const backup=await import('./backup.service.ts'),archive=await import('./backup-archive.ts');
 const admin={id:'local-owner',displayName:'管理员',isGatewayAuthenticated:false,isGatewayAdmin:false};
 const member={id:'member',displayName:'成员',isGatewayAuthenticated:true,isGatewayAdmin:false};
 const outsider={id:'outsider',displayName:'其他家庭',isGatewayAuthenticated:true,isGatewayAdmin:true};
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),date=(n:number)=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
 const base={familyId:'default-family',name:'测试视频会员',amount:'29.90',currency:'CNY',cycle:'monthly',nextPaymentDate:today,platformUrl:'https://example.invalid/watch',cancelUrl:'https://example.invalid/cancel',notes:'测试说明',status:'active'};
 let item:ReturnType<typeof service.saveSubscription>,png:Buffer,sourceArchive='';
 async function done(job:{id:string},user=admin){for(let i=0;i<600;i++){const result=backup.backupJob(user,job.id);if(result.status!=='running'){assert.equal(result.status,'complete',result.error);return result.result!;}await new Promise(r=>setTimeout(r,10));}throw Error('backup timeout');}
 try{
  const db=getDatabase();db.exec("INSERT INTO users(id,display_name)VALUES('member','成员'),('outsider','其他家庭');INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','member','member');INSERT INTO families(id,name,owner_user_id)VALUES('other-family','其他家庭','outsider');INSERT INTO family_members(family_id,user_id,role)VALUES('other-family','outsider','owner');");
  await t.test('creates exact money values and rejects invalid dates, URLs, cycles and status',()=>{
   item=service.saveSubscription(admin,base);assert.equal(item.amountCents,2990);assert.equal(service.listSubscriptions(member,'default-family').length,1);
   assert.equal(service.saveSubscription(admin,{...base,name:'金额精度',amount:'0.29',status:'cancelled'}).amountCents,29);
   for(const change of [{amount:'1.001'},{amount:'-1'},{amount:'1e3'},{amount:Infinity},{currency:'bad4'},{nextPaymentDate:'2026-02-30'},{nextPaymentDate:'2026-13-01'},{platformUrl:'javascript:alert(1)'},{cancelUrl:'https://user:pass@example.invalid'},{cycle:'bad'},{status:'deleted'},{name:''}])assert.throws(()=>service.saveSubscription(admin,{...base,...change}));
  });
  await t.test('isolates reads, writes and logos even from administrators without family membership',async()=>{
   assert.throws(()=>service.listSubscriptions(outsider,'default-family'),/家庭不存在/);
   assert.throws(()=>service.saveSubscription(outsider,{...base,version:item.version},item.id),/家庭不存在/);
   assert.throws(()=>service.saveSubscription(member,{...base,version:item.version},item.id),/权限/);
   assert.throws(()=>service.renewSubscription(member,item.id,{version:item.version}),/权限/);
   await assert.rejects(service.deleteSubscription(outsider,item.id,{version:item.version}),/家庭不存在/);
   await assert.rejects(service.readSubscriptionLogo(outsider,item.id),/家庭不存在/);
   assert.equal(getDashboard(outsider,'default-family').subscriptionReminders?.length,0);
  });
  await t.test('advances one period only, clamps month ends and preserves billing anchors across February',()=>{
   assert.equal(service.nextSubscriptionPayment('2026-01-31','monthly',31),'2026-02-28');assert.equal(service.nextSubscriptionPayment('2026-02-28','monthly',31),'2026-03-31');
   assert.equal(service.nextSubscriptionPayment('2024-02-29','yearly',29),'2025-02-28');assert.equal(service.nextSubscriptionPayment('2027-02-28','yearly',29),'2028-02-29');
   assert.equal(service.nextSubscriptionPayment('2026-11-30','quarterly',30),'2027-02-28');assert.equal(service.nextSubscriptionPayment('2026-12-29','weekly',29),'2027-01-05');
   const row=service.saveSubscription(admin,{...base,name:'月底测试',nextPaymentDate:'2026-01-31'});const renewed=service.renewSubscription(admin,row.id,{version:row.version});assert.equal(renewed.nextPaymentDate,'2026-02-28');
   assert.equal(row.renewalDate,renewed.nextPaymentDate);
   assert.equal(renewed.renewalDate,'2026-03-31');
   assert.throws(()=>service.renewSubscription(admin,row.id,{version:row.version}),/已更新/);
   assert.equal(service.renewSubscription(admin,row.id,{version:renewed.version}).nextPaymentDate,'2026-03-31');
   const stopped=service.saveSubscription(admin,{...base,status:'cancelled',version:item.version},item.id);item=stopped;
   assert.throws(()=>service.renewSubscription(admin,item.id,{version:item.version}),/取消/);
   assert.throws(()=>service.saveSubscription(admin,{...base,version:1},item.id),/已更新/);
   item=service.saveSubscription(admin,{...base,version:item.version},item.id);
  });
  await t.test('normalizes valid local logos and rejects spoofed, oversized and stale uploads',async()=>{
   png=await new Jimp({width:400,height:100,color:0x2f6b4fff}).getBuffer(JimpMime.png);
   item=await service.saveSubscriptionLogo(admin,item.id,png,'image/png',item.version);assert.equal(item.hasLogo,true);assert.ok(item.logoVersion);
   const saved=await service.readSubscriptionLogo(member,item.id);const image=await Jimp.read(saved);assert.equal(image.bitmap.width,256);assert.equal(image.bitmap.height,64);
   assert.ok(!('logoPath' in item));
   await assert.rejects(service.saveSubscriptionLogo(admin,item.id,png,'image/png',item.version-1),/已更新/);
   await assert.rejects(service.saveSubscriptionLogo(member,item.id,png,'image/png',item.version),/权限/);
   await assert.rejects(service.saveSubscriptionLogo(admin,item.id,Buffer.from('<svg/>'),'image/png',item.version),/图片内容/);
   await assert.rejects(service.saveSubscriptionLogo(admin,item.id,Buffer.alloc(2*1024**2+1),'image/png',item.version),/2 MB/);
   const bad=Buffer.from(png);bad.writeUInt32BE(100000,16);await assert.rejects(service.saveSubscriptionLogo(admin,item.id,bad,'image/png',item.version),/尺寸/);
   const files=readdirSync(join(root,'images','subscriptions'));assert.equal(files.length,1);
   db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id='local-owner'").run();
   await assert.rejects(service.readSubscriptionLogo(admin,item.id),/家庭不存在/);
   db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','local-owner','owner')").run();
   const pending=service.saveSubscriptionLogo(admin,item.id,png,'image/png',item.version);
   db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id='local-owner'").run();
   await assert.rejects(pending,/家庭不存在/);assert.deepEqual(readdirSync(join(root,'images','subscriptions')),files);
   db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','local-owner','owner')").run();
  });
  await t.test('reuses current reminder scope and excludes cancelled and distant charges',()=>{
   service.saveSubscription(admin,{...base,name:'已逾期会员',nextPaymentDate:date(-1)});
   service.saveSubscription(admin,{...base,name:'下周订阅',nextPaymentDate:date(7)});
   service.saveSubscription(admin,{...base,name:'遥远订阅',nextPaymentDate:date(60)});
   service.saveSubscription(admin,{...base,name:'已取消会员',status:'cancelled'});
   service.saveSubscription(outsider,{...base,familyId:'other-family',name:'其他家庭私有服务'});
   const digest=buildPushDigest(14,false,['default-family']);assert.ok(digest.subscriptionCount!>=3);assert.match(digest.text,/测试视频会员/);assert.match(digest.text,/已逾期会员/);assert.match(digest.text,/CNY 29.90/);
   for(const name of ['遥远订阅','已取消会员','其他家庭私有服务'])assert.ok(!digest.text.includes(name));
   assert.equal(digest.totalCount,digest.subscriptionCount);
   const dashboard=getDashboard(member,'default-family');assert.ok(dashboard.subscriptionReminders?.some(s=>s.id===item.id));assert.ok(!dashboard.subscriptionReminders?.some(s=>s.name==='其他家庭私有服务'));
   assert.ok(buildPushDigest(14,false,['other-family']).text.includes('其他家庭私有服务'));
  });
  await t.test('includes full active family subscriptions without changing physical location filters or pagination',async()=>{
   const beyondReminder=service.saveSubscription(admin,{...base,name:'月底续费服务',nextPaymentDate:date(28)});
   const {createManualStockIn,parseManualStockInInput}=await import('./inventory.service.ts');
   const stock=(productId?:string)=>createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-food',name:'分页测试实物',quantity:1,unit:'盒',expirationDate:'2099-01-01',productId}),admin);
   const first=stock();for(let i=0;i<21;i++)stock(first.productId);
   const all=getDashboard(member,'default-family');
   assert.ok(all.subscriptions.some(row=>row.id===item.id&&row.hasLogo));
   assert.ok(all.subscriptions.some(row=>row.id===beyondReminder.id));
   assert.ok(all.subscriptions.some(row=>row.name==='遥远订阅'));
   assert.ok(all.subscriptions.every(row=>row.familyId==='default-family'&&row.status==='active'));
   assert.ok(!all.subscriptions.some(row=>row.name==='已取消会员'||row.name==='其他家庭私有服务'));
   assert.ok(!all.subscriptionReminders.some(row=>row.id===beyondReminder.id));
   assert.ok(all.subscriptions.every(row=>!('logoPath' in row)&&!('billingAnchorDay' in row)));
   assert.equal(all.summary.activeBatchCount,22);assert.equal(all.summary.productCount,1);assert.equal(all.summary.totalQuantity,22);
   assert.equal(all.inventoryCount,22);assert.equal(all.inventory.length,20);assert.equal(all.inventoryHasMore,true);
   const page=getDashboard(member,'default-family',undefined,{inventoryOffset:20,inventoryLimit:2,productId:first.productId});
   assert.equal(page.inventory.length,2);assert.equal(page.inventoryHasMore,false);assert.equal(page.inventoryCount,22);
   assert.deepEqual(page.subscriptions,all.subscriptions);
   assert.throws(()=>getDashboard(member,'default-family','no-such-location',{storagePlaceId:'no-such-place'}),/不属于/);
   const inMissingPlace=getDashboard(member,'default-family','no-such-location',{search:'不存在'});
   assert.equal(inMissingPlace.inventory.length,0);assert.deepEqual(inMissingPlace.subscriptions,all.subscriptions);
   assert.deepEqual(getDashboard(outsider,'default-family').subscriptions,[]);
   assert.deepEqual(getDashboard(outsider,'other-family').subscriptions.map(row=>row.name),['其他家庭私有服务']);
  });
  await t.test('upgrades a version 8 database without losing existing records',()=>{
   const old=new DatabaseSync(':memory:');try{migrateDatabase(old);old.exec("DROP TABLE subscriptions;DELETE FROM schema_migrations;INSERT INTO schema_migrations(version)VALUES(8)");migrateDatabase(old);assert.equal((old.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as any).v,17);assert.equal((old.prepare('SELECT COUNT(*) AS n FROM subscriptions').get() as any).n,0);assert.ok(old.prepare("SELECT 1 FROM families WHERE id='default-family'").get());}finally{old.close();}
  });
  await t.test('backs up logos, rejects missing or corrupt references, and restores into a new deployment',async()=>{
   process.env.FNOS_SOCKET_PATH='/tmp/test-source.sock';const result=await done(backup.exportBackup(admin));sourceArchive=backup.backupDownload(admin,String(result.backupId)).path;
   const stage=join(root,'inspected');const manifest=await archive.validateArchive(sourceArchive,stage);assert.equal(manifest.schemaVersion,17);assert.equal(manifest.sourceDeployment,'fnos');assert.ok(manifest.counts.subscriptions>0);assert.ok(manifest.counts.subscription_payments>=2);assert.ok(manifest.files.some(f=>f.path.startsWith('images/subscriptions/')));
   const source=new DatabaseSync(join(stage,'db','family-stock.sqlite'));const path=(source.prepare('SELECT logo_path AS p FROM subscriptions WHERE id=?').get(item.id) as any).p;source.close();
   const original=readFileSync(join(stage,'images',path));writeFileSync(join(stage,'images',path),'corrupt');
   const broken=join(root,'broken.tar.gz');await archive.makeArchive(stage,broken,manifest.sourceId);await assert.rejects(archive.validateArchive(broken,join(root,'bad-inspected')),/Logo/);writeFileSync(join(stage,'images',path),original);
   rmSync(join(stage,'images',path));assert.throws(()=>archive.inspectBackupDatabase(stage),/Logo/);
   closeDatabaseForRestore();delete process.env.FNOS_SOCKET_PATH;process.env.STORAGE_DIR=join(root,'target');process.env.APP_DEPLOYMENT='docker';getDatabase();
   const target={id:'target-admin',displayName:'目标管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
   const validation=await done(await backup.uploadBackup(target,Readable.toWeb(Readable.from(readFileSync(sourceArchive)))),target);assert.equal(validation.sameInstallation,false);
   await done(backup.restoreBackup(target,{validationId:validation.validationId,mode:'migration',confirmation:'恢复数据'}),target);
   const rows=service.listSubscriptions(target,'default-family');assert.ok(rows.some(s=>s.id===item.id&&s.hasLogo));assert.ok((await service.readSubscriptionLogo(target,item.id)).equals(original));
   assert.throws(()=>service.listSubscriptions(member,'default-family'),/家庭不存在/);
   const restored=getDatabase().prepare('SELECT created_by AS creator,updated_by AS updater FROM subscriptions WHERE id=?').get(item.id) as any;assert.match(restored.creator,/^historical-/);assert.match(restored.updater,/^historical-/);assert.equal(getDatabase().prepare('SELECT COUNT(*) AS n FROM subscription_payments').get()!.n,manifest.counts.subscription_payments);assert.match(String(getDatabase().prepare('SELECT created_by FROM subscription_payments LIMIT 1').get()!.created_by),/^historical-/);
   assert.equal(getDatabase().prepare('PRAGMA foreign_key_check').all().length,0);
   closeDatabaseForRestore();assert.equal(service.listSubscriptions(target,'default-family').length,rows.length);
   const settings=JSON.parse((getDatabase().prepare("SELECT value_json AS v FROM app_settings WHERE setting_key='push_notification_settings'").get() as any).v);assert.equal(settings.enabled,false);
  });
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
