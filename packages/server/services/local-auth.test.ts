import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {createHash,scryptSync} from 'node:crypto';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,statSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {H3Event} from 'h3';
import {DatabaseSync} from 'node:sqlite';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});
test('Docker accounts migrate stable identities, manage families and isolate sessions',async t=>{
 const root=mkdtempSync(join(tmpdir(),'stock-multi-auth-'));process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.APP_DEPLOYMENT='docker';process.env.NODE_ENV='production';delete process.env.FNOS_SOCKET_PATH;
 const auth=await import('./local-auth.service.ts');const {localAuthDatabase}=await import('./local-auth.database.ts');
 const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');const {getRequestUser}=await import('../utils/request-user.ts');
 const {getGatewayUser}=await import('../utils/gateway-user.ts');const {default:guard}=await import('../middleware/01-local-auth.ts');
 const catalog=await import('./catalog.service.ts');const {getDashboard}=await import('./dashboard.service.ts');
 const {createManualStockIn,parseManualStockInInput}=await import('./inventory.service.ts');
 const {createAgentGrant,getAgentGrant,checkGrant}=await import('./agent-access.service.ts');
 const feedback=await import('./feedback-installation.service.ts');const {sendFeedbackRequest}=await import('./feedback-remote.service.ts');
 const event=(cookie='',path='auth/status',method='GET',headers:Record<string,string>={})=>new H3Event(new Request('http://localhost'+(process.env.APP_DEPLOYMENT==='docker'?'':'/app/fnos-app-family-stock')+'/api/'+path,{method,headers:{cookie,...headers}}));
 const cookie=(e:H3Event)=>e.res.headers.get('set-cookie')!.split(';')[0];
 const login=async(username:string,password:string)=>{const e=event();await auth.loginLocalAccount(e,{username,password});return cookie(e);};
 const legacyToken='legacy-'+'x'.repeat(36),salt='ab'.repeat(16),legacyPassword='legacy-password-123';
 mkdirSync(join(root,'auth'));const legacyPath=join(root,'auth','account.json');
 writeFileSync(legacyPath,JSON.stringify({username:'legacy_admin',salt,passwordHash:scryptSync(legacyPassword,salt,64).toString('hex'),sessions:[{hash:createHash('sha256').update(legacyToken).digest('hex'),expires:Date.now()+86400000}]}));
 let adminCookie='family_stock_session='+legacyToken,aliceCookie='',bobCookie='',aliceId='',bobId='',secondFamily='',grantId='';
 const db=getDatabase(),installation=feedback.resolveFeedbackAppsIdentity(db).clientId;
 try{
  await t.test('migrates the unreleased JSON account once while retaining passwords, stable user IDs and sessions',async()=>{
   const session=auth.localSession(event(adminCookie));assert.equal(session?.userId,'local-owner');assert.equal(session?.isAdmin,true);assert.equal(session?.mustChangePassword,false);
   assert.equal(auth.localAuthStatus(event()).configured,true);assert.ok(existsSync(legacyPath+'.migrated'));assert.ok(!existsSync(legacyPath));
   assert.equal(statSync(join(root,'auth','accounts.sqlite')).mode&0o777,0o600);
   assert.equal(getGatewayUser(event(adminCookie,undefined,undefined,{'x-trim-userid':'spoof','x-trim-isadmin':'true'})).uid,'local-owner');
   assert.equal((await catalog.listFamiliesForUser(getRequestUser(event(adminCookie))))[0].id,'default-family');
   adminCookie=await login('legacy_admin',legacyPassword);auth.closeLocalAuthDatabase();assert.ok(auth.localSession(event(adminCookie)));
   await assert.rejects(auth.setupLocalAccount(event(),{username:'overwrite',password:'different-password'}),/已设置/);
  });
  await t.test('enforces authentication, same-origin writes and distinct immutable account IDs',async()=>{
   assert.throws(()=>guard(event('','ocr/status')),/登录/);
   assert.throws(()=>auth.requireLocalBrowserRequest(event()),/页面/);
   assert.throws(()=>auth.requireLocalBrowserRequest(event('','auth/login','POST',{origin:'https://evil.test','x-family-stock-request':'1'})),/页面/);
   auth.requireLocalBrowserRequest(event('','auth/login','POST',{origin:'http://localhost','x-family-stock-request':'1'}));
   const a=await auth.createLocalAccount(event(adminCookie),{username:'alice',displayName:'小明',isAdmin:true});aliceId=a.userId;
   const b=await auth.createLocalAccount(event(adminCookie),{username:'bob',displayName:'小红'});bobId=b.userId;
   assert.notEqual(aliceId,bobId);assert.equal(auth.findLocalAccount(aliceId)?.isAdmin,0);
   assert.equal(a.temporaryPassword,'admin');await assert.rejects(auth.createLocalAccount(event(adminCookie),{username:'alice',displayName:'重复'}),/已存在/);
   assert.ok(!JSON.stringify(auth.listLocalAccounts(event(adminCookie))).includes('passwordHash'));
  });
  await t.test('allows configured proxy origins across browser actions and scopes Secure cookies to HTTPS access',async()=>{
   const previousOrigin=process.env.APP_ORIGIN,previousOrigins=process.env.APP_ORIGINS,previousSecure=process.env.AUTH_COOKIE_SECURE;
   const {backupAdmin}=await import('../utils/backup-admin.ts');
   const {agentManagementUser}=await import('../utils/agent-management.ts');
   process.env.APP_ORIGIN='https://legacy.example:9443';
   process.env.APP_ORIGINS=' https://nas.example:8443, https://nas.example:9024, http://nas.lan:3333, https://bad.example/path ';
   delete process.env.AUTH_COOKIE_SECURE;
   const check=(origin:string,extra:Record<string,string>={})=>event(adminCookie,'auth/login','POST',{'x-family-stock-request':'1',origin,...extra});
   try{
    for(const origin of ['https://nas.example:8443','https://nas.example:9024','http://nas.lan:3333','https://legacy.example:9443']){
     const request=check(origin);
     auth.requireLocalBrowserRequest(request);
     assert.equal(backupAdmin(request).id,'local-owner');
     assert.equal(agentManagementUser(request).id,'local-owner');
     await auth.loginLocalAccount(request,{username:'legacy_admin',password:legacyPassword});
     assert.equal(/; Secure(?:;|$)/i.test(request.res.headers.get('set-cookie')!),origin.startsWith('https://'));
    }
    for(const origin of ['https://nas.example:9025','https://nas.example','https://nas.example.evil:8443','https://bad.example/path','null']){
     for(const guard of [auth.requireLocalBrowserRequest,backupAdmin,agentManagementUser]){
      assert.throws(()=>guard(check(origin,{'x-forwarded-host':'nas.example:8443'})),/页面/);
     }
    }
    for(const guard of [auth.requireLocalBrowserRequest,backupAdmin,agentManagementUser]){
     assert.throws(()=>guard(check('https://nas.example:9024',{'sec-fetch-site':'cross-site'})),/页面/);
    }
    process.env.AUTH_COOKIE_SECURE='true';
    const secureRequest=check('http://nas.lan:3333');
    await auth.loginLocalAccount(secureRequest,{username:'legacy_admin',password:legacyPassword});
    assert.match(secureRequest.res.headers.get('set-cookie')!,/; Secure(?:;|$)/i);
   }finally{
    for(const [key,value] of Object.entries({APP_ORIGIN:previousOrigin,APP_ORIGINS:previousOrigins,AUTH_COOKIE_SECURE:previousSecure})){
     if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
   }
  });
  await t.test('saves profiles and family permissions together and rejects invalid creates without leftovers',async()=>{
   await assert.rejects(auth.createLocalAccount(event(adminCookie),{username:'invalid_family',displayName:'无效',families:[{familyId:'missing',role:'member'}]}),/家庭不存在/);
   assert.equal(localAuthDatabase().prepare('SELECT 1 FROM local_accounts WHERE username=?').get('invalid_family'),undefined);
   const created=await auth.createLocalAccount(event(adminCookie),{username:'combined',displayName:'合并保存',families:[{familyId:'default-family',role:'member'}]});
   assert.equal((db.prepare('SELECT role FROM family_members WHERE user_id=?').get(created.userId) as any).role,'member');
   await assert.rejects(auth.manageLocalAccount(event(adminCookie),{userId:created.userId,action:'profile',username:'invalid_rename',displayName:'不应保存',families:[{familyId:'missing',role:'admin'}]}),/家庭不存在/);
   assert.equal(auth.findLocalAccount(created.userId)?.username,'combined');
   await assert.rejects(auth.manageLocalAccount(event(adminCookie),{userId:created.userId,action:'profile',username:'alice',displayName:'重复',families:[]}),/已存在/);
   assert.ok(db.prepare('SELECT 1 FROM family_members WHERE user_id=?').get(created.userId));
   db.exec("INSERT INTO document_profiles(id,owner_user_id,name)VALUES('membership-profile','local-owner','授权测试');INSERT INTO documents(id,profile_id,name,type)VALUES('membership-doc','membership-profile','测试证照','other')");
   db.prepare("INSERT INTO document_shares(document_id,user_id,family_id,granted_by)VALUES('membership-doc',?,'default-family','local-owner')").run(created.userId);
   auth.setLocalFamilyPermissions(event(adminCookie),{userId:created.userId,families:[{familyId:'default-family',role:'admin'}]});
   assert.equal(db.prepare("SELECT COUNT(*) n FROM document_shares WHERE document_id='membership-doc'").get()!.n,1);
   await auth.manageLocalAccount(event(adminCookie),{userId:created.userId,action:'profile',username:'combined_saved',displayName:'已保存',families:[]});
   assert.equal(db.prepare("SELECT COUNT(*) n FROM document_shares WHERE document_id='membership-doc'").get()!.n,0);
   db.exec("DELETE FROM documents WHERE id='membership-doc';DELETE FROM document_profiles WHERE id='membership-profile'");
   assert.equal(auth.findLocalAccount(created.userId)?.username,'combined_saved');assert.equal(db.prepare('SELECT 1 FROM family_members WHERE user_id=?').get(created.userId),undefined);
   const before=(db.prepare('SELECT COUNT(*) AS n FROM users').get() as any).n;
   db.exec("CREATE TRIGGER reject_test_membership BEFORE INSERT ON family_members BEGIN SELECT RAISE(ABORT,'synthetic membership failure');END");
   try{
    await assert.rejects(auth.createLocalAccount(event(adminCookie),{username:'failed_create',displayName:'应回滚',families:[{familyId:'default-family',role:'member'}]}),/synthetic membership failure/);
    assert.equal(localAuthDatabase().prepare("SELECT 1 FROM local_accounts WHERE username='failed_create'").get(),undefined);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM users').get() as any).n,before);
    await assert.rejects(auth.manageLocalAccount(event(adminCookie),{userId:created.userId,action:'profile',username:'failed_rename',displayName:'应回滚',families:[{familyId:'default-family',role:'member'}]}),/synthetic membership failure/);
    assert.equal(auth.findLocalAccount(created.userId)?.username,'combined_saved');
   }finally{db.exec('DROP TRIGGER reject_test_membership');}

  });
  await t.test('requires first-login password changes and prevents ordinary accounts from using admin endpoints',async()=>{
   aliceCookie=await login('alice','admin');bobCookie=await login('bob','admin');
   assert.equal(auth.localSession(event(aliceCookie))?.mustChangePassword,true);
   assert.throws(()=>guard(event(aliceCookie,'dashboard')),/修改临时密码/);
   assert.throws(()=>guard(event(aliceCookie,'auth/accounts')),/修改临时密码/);
   const changed=event(aliceCookie);await auth.changeLocalPassword(changed,{currentPassword:'admin',password:'alice-password-123'});assert.equal(auth.localSession(event(aliceCookie)),null);aliceCookie=cookie(changed);
   const changedBob=event(bobCookie);await auth.changeLocalPassword(changedBob,{currentPassword:'admin',password:'bob-password-123'});bobCookie=cookie(changedBob);
   assert.equal(getGatewayUser(event(aliceCookie)).uid,aliceId);assert.equal(getGatewayUser(event(aliceCookie)).isAdmin,false);
   assert.throws(()=>auth.listLocalAccounts(event(aliceCookie)),/管理员/);
   await assert.rejects(auth.createLocalAccount(event(aliceCookie),{username:'escalate',displayName:'越权'}),/管理员/);
   assert.throws(()=>auth.localAccountDirectory(event(aliceCookie)),/家庭管理员/);
  });
  await t.test('associates each account only with its assigned family and enforces family roles',()=>{
   const admin=getRequestUser(event(adminCookie));const second=catalog.createFamily(admin,'第二家庭');secondFamily=second.familyId;
   auth.setLocalFamilyPermissions(event(adminCookie),{userId:aliceId,families:[{familyId:'default-family',role:'member'}]});
   auth.setLocalFamilyPermissions(event(adminCookie),{userId:bobId,families:[{familyId:secondFamily,role:'owner'}]});
   const alice=getRequestUser(event(aliceCookie)),bob=getRequestUser(event(bobCookie));
   assert.deepEqual(catalog.listFamiliesForUser(alice).map(f=>f.id),['default-family']);assert.deepEqual(catalog.listFamiliesForUser(bob).map(f=>f.id),[secondFamily]);
   createManualStockIn(parseManualStockInInput({familyId:secondFamily,locationId:second.locationId,categoryId:'category-medicine',name:'第二家庭私有物品',quantity:9,unit:'盒',expirationDate:'2099-01-01'}),bob);
   assert.equal(getDashboard(bob,secondFamily).summary.productCount,1);assert.equal(getDashboard(alice,secondFamily).summary.productCount,0);assert.equal(getDashboard(bob,'default-family').summary.productCount,0);
   assert.throws(()=>catalog.addFamilyMember(alice,'default-family',{userId:bobId}),/权限/);
   assert.throws(()=>catalog.addFamilyMember(admin,'default-family',{userId:'nonexistent-user'}),/已启用的本地账号/);
   assert.throws(()=>auth.setLocalFamilyPermissions(event(aliceCookie),{userId:aliceId,families:[{familyId:secondFamily,role:'owner'}]}),/管理员/);
   const invalidBefore=JSON.stringify(catalog.listFamiliesForUser(alice));assert.throws(()=>auth.setLocalFamilyPermissions(event(adminCookie),{userId:aliceId,families:[{familyId:'missing',role:'owner'}]}),/家庭不存在/);
   assert.equal(JSON.stringify(catalog.listFamiliesForUser(alice)),invalidBefore);
   auth.setLocalFamilyPermissions(event(adminCookie),{userId:aliceId,families:[{familyId:'default-family',role:'admin'}]});assert.ok(auth.localAccountDirectory(event(aliceCookie)).length>=3);
   assert.equal(auth.localSession(event(aliceCookie))?.isAdmin,false);
  });
  await t.test('renames accounts without changing login sessions, family permissions or historical operators',()=>{
   const alice=getRequestUser(event(aliceCookie));
   createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:'category-medicine',name:'迁移测试物品',quantity:2,unit:'盒',expirationDate:'2099-01-01'}),alice);
   const before=db.prepare('SELECT COUNT(*) AS n FROM inventory_transactions WHERE operator_user_id=?').get(aliceId) as {n:number};assert.ok(before.n>0);
   auth.updateLocalProfile(event(aliceCookie),{username:'alice_renamed',displayName:'改名后'});
   assert.equal(auth.localSession(event(aliceCookie))?.userId,aliceId);assert.equal(auth.localSession(event(aliceCookie))?.username,'alice_renamed');
   assert.equal(catalog.listFamiliesForUser(getRequestUser(event(aliceCookie)))[0].id,'default-family');
   assert.throws(()=>auth.updateLocalProfile(event(aliceCookie),{userId:bobId,username:'hijack',displayName:'越权'}),/其他账号/);
   assert.throws(()=>auth.updateLocalProfile(event(aliceCookie),{username:'bob',displayName:'重名'}),/已存在/);
   assert.equal((db.prepare('SELECT COUNT(*) AS n FROM inventory_transactions WHERE operator_user_id=?').get(aliceId) as {n:number}).n,before.n);
  });
  await t.test('keeps installation feedback identity stable while giving accounts separate unread scopes',async()=>{
   process.env.TRIM_SYS_MACHINE_ID='synthetic-fnos-machine';assert.equal(feedback.readFnOSMachineId(),null);
   const a=auth.localAuthStatus(event(aliceCookie)),b=auth.localAuthStatus(event(bobCookie));assert.notEqual(a.feedbackScope,b.feedbackScope);
   assert.equal(feedback.resolveFeedbackAppsIdentity().clientId,installation);
   let headers:Headers|undefined;await sendFeedbackRequest('/tickets',{}, {resolveIdentity:()=>feedback.resolveFeedbackAppsIdentity(),fetch:async(_url,init)=>{headers=new Headers(init?.headers);return new Response(JSON.stringify({success:true,data:{items:[],total:0}}));}});
   assert.equal(headers?.get('x-client-id'),installation);for(const name of ['cookie','authorization','x-device-id','x-debug'])assert.equal(headers?.get(name),null);
   auth.closeLocalAuthDatabase();assert.equal(auth.localAuthStatus(event(aliceCookie)).feedbackScope,a.feedbackScope);
  });
  await t.test('disable/reset revoke all sessions and MCP grants without reviving them on enable',async()=>{
   db.prepare("INSERT INTO app_settings(setting_key,value_json)VALUES('agent.access',?)").run(JSON.stringify({enabled:true,publicUrl:'http://127.0.0.1/mcp',consoleUrl:'http://127.0.0.1/app/fnos-app-family-stock'}));
   const grant=createAgentGrant(getRequestUser(event(aliceCookie)),{name:'测试授权',familyId:'default-family',scopes:['inventory:read'],days:7});grantId=grant.id;
   checkGrant(getAgentGrant(grantId));await auth.manageLocalAccount(event(adminCookie),{userId:aliceId,action:'disable'});
   assert.equal(auth.localSession(event(aliceCookie)),null);assert.throws(()=>checkGrant(getAgentGrant(grantId)),/停用|撤销/);
   await assert.rejects(login('alice_renamed','alice-password-123'),/用户名或密码错误/);
   await auth.manageLocalAccount(event(adminCookie),{userId:aliceId,action:'enable'});assert.equal(auth.localSession(event(aliceCookie)),null);
   aliceCookie=await login('alice_renamed','alice-password-123');assert.throws(()=>checkGrant(getAgentGrant(grantId)),/撤销/);
   await auth.manageLocalAccount(event(adminCookie),{userId:aliceId,action:'reset'});assert.equal(auth.localSession(event(aliceCookie)),null);
   aliceCookie=await login('alice_renamed','admin');assert.equal(auth.localSession(event(aliceCookie))?.mustChangePassword,true);
   const e=event(aliceCookie);await auth.changeLocalPassword(e,{currentPassword:'admin',password:'replacement-password'});aliceCookie=cookie(e);
   assert.equal(feedback.resolveFeedbackAppsIdentity().clientId,installation);
  });
  await t.test('transfers ownership before disabling/deleting and never grants a reused username old access',async()=>{
   await assert.rejects(auth.manageLocalAccount(event(adminCookie),{userId:bobId,action:'delete',confirmation:'bob'}),/所有者/);
   await assert.rejects(auth.manageLocalAccount(event(adminCookie),{userId:bobId,action:'disable'}),/所有者/);
   auth.setLocalFamilyPermissions(event(adminCookie),{userId:'local-owner',families:[{familyId:'default-family',role:'owner'},{familyId:secondFamily,role:'owner'}]});
   assert.equal((db.prepare('SELECT owner_user_id AS id FROM families WHERE id=?').get(secondFamily) as {id:string}).id,'local-owner');
   await auth.manageLocalAccount(event(adminCookie),{userId:bobId,action:'delete',confirmation:'bob'});assert.equal(auth.localSession(event(bobCookie)),null);
   await assert.rejects(auth.manageLocalAccount(event(adminCookie),{userId:'local-owner',action:'delete',confirmation:'legacy_admin'}),/管理员账号/);
   await assert.rejects(auth.manageLocalAccount(event(adminCookie),{userId:aliceId,action:'delete',confirmation:'wrong'}),/确认删除/);
   await auth.manageLocalAccount(event(adminCookie),{userId:aliceId,action:'delete',confirmation:'alice_renamed'});
   assert.equal(auth.localSession(event(aliceCookie)),null);assert.ok(db.prepare('SELECT 1 FROM inventory_transactions WHERE operator_user_id=?').get(aliceId));
   const replacement=await auth.createLocalAccount(event(adminCookie),{username:'alice_renamed',displayName:'新的小明'});assert.notEqual(replacement.userId,aliceId);
   assert.equal((db.prepare('SELECT COUNT(*) AS n FROM family_members WHERE user_id=?').get(replacement.userId) as {n:number}).n,0);
  });
  await t.test('password changes survive restart and a leftover migration file cannot restore an old password',async()=>{
   const e=event(adminCookie);await auth.changeLocalPassword(e,{currentPassword:legacyPassword,password:'new-admin-password-123'});adminCookie=cookie(e);
   copyFileSync(legacyPath+'.migrated',legacyPath);auth.closeLocalAuthDatabase();assert.ok(auth.localSession(event(adminCookie)));
   await assert.rejects(login('legacy_admin',legacyPassword),/用户名或密码错误/);
   adminCookie=await login('legacy_admin','new-admin-password-123');
   assert.equal(localAuthDatabase().prepare('PRAGMA integrity_check').get()!.integrity_check,'ok');
  });
  await t.test('damaged legacy credentials never silently bootstrap a default administrator',()=>{
   auth.closeLocalAuthDatabase();process.env.STORAGE_DIR=join(root,'damaged');mkdirSync(join(root,'damaged','auth'),{recursive:true});
   writeFileSync(join(root,'damaged','auth','account.json'),'invalid JSON');assert.throws(()=>auth.localAuthStatus(event()),/无法读取或迁移/);
   const damaged=new DatabaseSync(join(root,'damaged','auth','accounts.sqlite'));assert.equal((damaged.prepare('SELECT COUNT(*) AS n FROM local_accounts').get() as {n:number}).n,0);damaged.close();
   assert.equal(readFileSync(join(root,'damaged','auth','account.json'),'utf8'),'invalid JSON');
  });
  await t.test('new installations use admin/admin with forced change and retain persistent rate limits',async()=>{
   auth.closeLocalAuthDatabase();closeDatabaseForRestore();process.env.STORAGE_DIR=join(root,'fresh');
   const status=auth.localAuthStatus(event());assert.equal(status.configured,true);let c=await login('admin','admin');
   assert.equal(auth.localSession(event(c))?.mustChangePassword,true);assert.throws(()=>guard(event(c,'dashboard')),/修改临时密码/);
   const longPassword='长密码'.repeat(150);
   await assert.rejects(auth.changeLocalPassword(event(c),{currentPassword:'admin',password:'1234567'}),/至少/);
   await auth.changeLocalPassword(event(c),{currentPassword:'admin',password:longPassword});
   c=await login('admin',longPassword);
   const e=event(c);await auth.changeLocalPassword(e,{currentPassword:longPassword,password:'new-strong-password'});c=cookie(e);assert.equal(auth.localSession(event(c))?.mustChangePassword,false);
   for(let i=0;i<10;i++)await assert.rejects(login('admin','incorrect'),/用户名或密码错误/);
   auth.closeLocalAuthDatabase();await assert.rejects(login('admin','new-strong-password'),/尝试过多/);
   process.env.FNOS_SOCKET_PATH='/tmp/fixture.sock';delete process.env.APP_DEPLOYMENT;assert.equal(auth.localAuthRequired(),false);
   assert.equal(getGatewayUser(event('',undefined,undefined,{'x-trim-userid':'fnos-user','x-trim-isadmin':'true'})).uid,'fnos-user');
   assert.throws(()=>guard(event('','ocr/status')),/飞牛登录/);
   guard(event('','health'));
   const {default:saveRoute}=await import('../routes/api/subscriptions/index.ts');
   const {subscriptionJson}=await import('../utils/subscription-request.ts');
   const headers={origin:'https://nas.example','x-family-stock-request':'1','x-trim-userid':'local-owner'};
   const subscription={name:'会员',familyId:'default-family',amount:'10',currency:'CNY',cycle:'monthly',nextPaymentDate:'2027-01-01',status:'active'};
   const subscriptionRequest=(extra:Record<string,string>={})=>new H3Event(new Request('http://localhost/api/subscriptions',{
     method:'POST',headers:{...headers,...extra},body:JSON.stringify(subscription)
   }));
   assert.equal((await saveRoute(subscriptionRequest())).data.name,'会员');
   for(const extra of [{'sec-fetch-site':'cross-site'},{'x-family-stock-request':''},{'x-trim-userid':''},{origin:'null'}]){
    await assert.rejects(subscriptionJson(subscriptionRequest(extra)),/页面/);
   }
  });
 }finally{auth.closeLocalAuthDatabase();closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
