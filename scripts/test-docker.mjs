#!/usr/bin/env node
// Real container smoke/update test; only creates and removes its own disposable volumes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
const image=process.env.DOCKER_TEST_IMAGE||'family-stock:iteration';
const replacement=process.env.DOCKER_UPDATE_IMAGE||image;
const suffix=`${process.pid}-${Date.now()}`;
const name=`stock-docker-test-${suffix}`,volume=`stock-docker-data-${suffix}`;
const otherVolume=`stock-docker-other-${suffix}`;
const docker=(args,input)=>execFileSync('docker',args,{encoding:'utf8',input,timeout:120000,maxBuffer:10*1024*1024,stdio:['pipe','pipe','pipe']}).trim();
const containerNode=code=>docker(['exec',name,'node','--input-type=module','-e',code]);
const hash=value=>createHash('sha256').update(value).digest('hex');
let base='',cookie='';
async function start(tag=image){
  const replacementEnvironment=tag===replacement?[
    '-e','VITE_DEV_SERVER_URL=http://127.0.0.1:9',
    '-e','APP_ORIGIN=https://legacy.example:9443',
    '-e','APP_ORIGINS=https://nas.example:8443,https://nas.example:9024,http://nas.lan:3333'
  ]:[];
  docker(['run','-d','--name',name,'--init','-p','127.0.0.1::3333','-v',`${volume}:/data`,'-e','TRIM_SYS_MACHINE_ID=synthetic-fnos-device-not-for-docker','-e','FNOS_SOCKET_PATH=/tmp/incorrect-fnos.sock',...replacementEnvironment,'-e','OCR_POLL_INTERVAL_MS=500',tag]);
  const address=docker(['port',name,'3333/tcp']);base=`http://${address}`;
  const deadline=Date.now()+60000;
  while(Date.now()<deadline){try{if((await fetch(base+'/healthz')).ok){const page=await fetch(base+'/');assert.equal(page.status,200);assert.match(await page.text(),/<div id="app">/);return;}}catch{}await new Promise(r=>setTimeout(r,100));}
  throw Error('Container did not become ready: '+docker(['logs',name]));
}
async function api(path,method='GET',body,extra={}){
  const r=await fetch(`${base}/api/${path}`,{method,headers:{origin:new URL(base).origin,'x-family-stock-request':'1',cookie,...(body instanceof FormData?{}:{'content-type':'application/json'}),...extra},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
  return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],setCookie:r.headers.get('set-cookie')};
}
const stored=key=>JSON.parse(containerNode(`import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync('/data/db/family-stock.sqlite');console.log(db.prepare('SELECT value_json AS value FROM app_settings WHERE setting_key=?').get(${JSON.stringify(key)}).value);db.close();`));
try {
  docker(['run', '--rm', image, '/opt/ocr/bin/python', '-c', `
import importlib.util
import importlib.metadata
import cv2
assert importlib.util.find_spec("sympy") is None
assert importlib.util.find_spec("mpmath") is None
packages = {dist.metadata["Name"].lower() for dist in importlib.metadata.distributions()}
assert "opencv-python-headless" in packages
assert "opencv-python" not in packages
assert "NONE" in next(line for line in cv2.getBuildInformation().splitlines() if line.strip().startswith("GUI:"))
print("Slim OCR dependencies verified")
`]);
  docker(['volume','create',volume]);docker(['volume','create',otherVolume]);
  const oldSchema=readFileSync(new URL('../tests/fixtures/family-stock-v5.sql',import.meta.url),'utf8');
  const clientId=randomBytes(32).toString('base64url');
  docker(['run','--rm','-i','-v',`${volume}:/data`,image,'node','--input-type=module'],`
    import{mkdirSync}from'node:fs';import{DatabaseSync}from'node:sqlite';
    mkdirSync('/data/db',{recursive:true});const db=new DatabaseSync('/data/db/family-stock.sqlite');db.exec(${JSON.stringify(oldSchema)});
    db.exec("INSERT INTO schema_migrations(version)VALUES(5);INSERT INTO users(id,display_name)VALUES('local-owner','更新前管理员');INSERT INTO families(id,name,owner_user_id)VALUES('default-family','保留测试家庭','local-owner');INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','local-owner','owner');INSERT INTO locations(id,family_id,name)VALUES('default-location','default-family','原有地点');INSERT INTO category_templates(id,system_key,name,icon,fields_json)VALUES('upgrade-category','upgrade-test','测试','box','[]');INSERT INTO products(id,family_id,category_id,name)VALUES('upgrade-product','default-family','upgrade-category','更新前物品');INSERT INTO inventory_batches(id,product_id,location_id,current_quantity,unit)VALUES('upgrade-batch','upgrade-product','default-location',7,'件');");
    db.prepare('INSERT INTO app_settings(setting_key,value_json)VALUES(?,?)').run('x-client-id',JSON.stringify(${JSON.stringify(clientId)}));db.close();
  `);
  await start();
  const rootPage=await fetch(base+'/');
  const rootHtml=await rootPage.text();
  assert.equal(rootPage.status,200);
  const assetPath=rootHtml.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(assetPath,'Docker page references root-relative JavaScript assets');
  assert.equal((await fetch(base+assetPath)).status,200);
  const legacy='/app/fnos-app-family-stock';
  for(const [path,target] of [[legacy,'/'],[legacy+'/','/'],[legacy+'/inventory?search=milk','/inventory?search=milk']]){
    const redirected=await fetch(base+path,{redirect:'manual'});
    assert.equal(redirected.status,308);
    assert.equal(redirected.headers.get('location'),target);
  }
  const legacyPost=await fetch(base+legacy+'/api/auth/login',{method:'POST',body:'{}',redirect:'manual'});
  assert.equal(legacyPost.status,308);
  assert.equal(legacyPost.headers.get('location'),'/api/auth/login');
  for(const path of ['session','dashboard','about','feedback/tickets','media/missing','backups','agent/settings'])assert.equal((await api(path)).status,401,path);
  assert.equal((await api('session','GET',undefined,{'x-trim-userid':'spoof','x-trim-isadmin':'true'})).status,401);
  const state=(await api('auth/status')).data.data;assert.equal(state.required,true);
  assert.equal((await api('auth/setup','POST',{username:'admin',password:'synthetic-test-password'},{'x-family-stock-request':''})).status,403);
  assert.equal((await api('auth/setup','POST',{username:'admin',password:'synthetic-test-password'},{'sec-fetch-site':'cross-site'})).status,403);
  let login;
  if(state.configured){login=await api('auth/login','POST',{username:'admin',password:'admin'});assert.equal(login.status,200);cookie=login.cookie;assert.equal((await api('auth/status')).data.data.mustChangePassword,true);assert.equal((await api('dashboard')).status,403);const changed=await api('auth/password','POST',{currentPassword:'admin',password:'synthetic-test-password'});assert.equal(changed.status,200,JSON.stringify(changed.data));cookie=changed.cookie;}
  else{login=await api('auth/setup','POST',{username:'admin',password:'synthetic-test-password'});assert.equal(login.status,200,JSON.stringify(login.data));cookie=login.cookie;}
  const migrated=await fetch(base+legacy+'/inventory',{headers:{cookie},redirect:'manual'});
  const migratedCookies=migrated.headers.getSetCookie();
  assert.ok(migratedCookies.some(value=>value.startsWith(cookie+';')&&/Path=\/(?:;|$)/.test(value)));
  assert.ok(migratedCookies.some(value=>value.includes('Path='+legacy+'/')&&/Max-Age=0|Expires=/i.test(value)));
  assert.equal((await api('config')).data.data.gatewayPrefix,'');
  const agentRoot=await api('agent/settings','PUT',{enabled:false,publicUrl:'',consoleUrl:base});
  assert.equal(agentRoot.status,200);
  assert.equal(agentRoot.data.data.consoleUrl,base);
  console.log('Docker root-path validation passed: root assets/API, legacy redirects, migrated session cookie and MCP confirmation address.');
  assert.equal((await api('auth/setup','POST',{username:'other',password:'synthetic-other-password'})).status,409);
  assert.equal((await api('session')).data.data.isAdmin,true);
  assert.equal((await api('feedback-transport')).data.data.machineIdAvailable,false);
  assert.equal(stored('x-client-id'),clientId);
  const about=(await api('about')).data.data;assert.equal(about.database.schemaVersion,19);
  const dashboard=await api('dashboard');assert.equal(dashboard.status,200);
  const backupPath=`/data/backups/before-update-${about.appVersion}-schema-${about.database.schemaVersion}.sqlite`;
  const dbEvidence=JSON.parse(containerNode(`
    import {DatabaseSync} from 'node:sqlite';
    import {existsSync} from 'node:fs';
    const db=new DatabaseSync('/data/db/family-stock.sqlite');
    console.log(JSON.stringify({
      quantity:db.prepare('SELECT current_quantity AS n FROM inventory_batches WHERE id=?').get('upgrade-batch').n,
      integrity:db.prepare('PRAGMA integrity_check').get().integrity_check,
      foreignKeys:db.prepare('PRAGMA foreign_key_check').all(),
      backup:existsSync(${JSON.stringify(backupPath)})
    }));
    db.close();
  `));
  assert.equal(dbEvidence.quantity,7);assert.equal(dbEvidence.integrity,'ok');assert.equal(dbEvidence.foreignKeys.length,0);assert.equal(dbEvidence.backup,true);
  assert.equal((await api('notifications/push/settings','PUT',{channel:'ntfy',ntfyServerUrl:'https://ntfy.example/',ntfyTopic:'docker_test',ntfyToken:'synthetic-secret-for-persistence',enabled:false})).status,200);
  const encrypted=stored('push_notification_settings').ntfyTokenEncrypted;assert.ok(encrypted);assert.ok(!encrypted.includes('synthetic-secret'));
  const keyHash=containerNode("import{readFileSync}from'node:fs';import{createHash}from'node:crypto';console.log(createHash('sha256').update(readFileSync('/data/secrets/ai-settings.key')).digest('hex'));");
  const fixtureCode="from PIL import Image,ImageDraw,ImageFont; im=Image.new('RGB',(840,240),'white'); d=ImageDraw.Draw(im); d.text((30,30),'FAMILY STOCK MILK',font=ImageFont.load_default(size=48),fill='black'); d.text((30,120),'2026-12-20  QTY 12',font=ImageFont.load_default(size=42),fill='black'); im.save('/tmp/stock-ocr-fixture.png')";
  docker(['exec',name,'/opt/ocr/bin/python','-c',fixtureCode]);
  const png=execFileSync('docker',['exec',name,'cat','/tmp/stock-ocr-fixture.png']);
  const draft=(await api('intakes','POST',{familyId:'default-family',locationId:'default-location'})).data.data;
  const intakeId=draft.id||draft.intakeId;assert.ok(intakeId);
  const form=new FormData();form.set('imageRole','product');form.set('image',new Blob([png],{type:'image/png'}),'test-label.png');
  const upload=await api(`intakes/${intakeId}/images`,'POST',form);assert.equal(upload.status,202,JSON.stringify(upload.data));
  let detail;const deadline=Date.now()+120000;
  while(Date.now()<deadline){detail=(await api(`intakes/${intakeId}`)).data.data;const raw=JSON.stringify(detail);if(raw.includes('FAMILY')&&raw.includes('MILK'))break;await new Promise(r=>setTimeout(r,500));}
  assert.match(JSON.stringify(detail),/FAMILY/);assert.match(JSON.stringify(detail),/MILK/);
  const imageId=upload.data.data.imageId;
  assert.ok(imageId,'uploaded media ID is returned');
  const imageResponse=await fetch(`${base}/api/media/${imageId}`,{headers:{cookie}});assert.equal(imageResponse.status,200);const imageHash=hash(Buffer.from(await imageResponse.arrayBuffer()));
  const accountSnapshot=()=>containerNode("import{readFileSync,existsSync}from'node:fs';import{DatabaseSync}from'node:sqlite';let a;if(existsSync('/data/auth/accounts.sqlite')){const db=new DatabaseSync('/data/auth/accounts.sqlite');a=db.prepare('SELECT username,password_hash AS passwordHash,password_salt AS salt FROM local_accounts WHERE user_id=?').get('local-owner');db.close();}else{const old=JSON.parse(readFileSync('/data/auth/account.json','utf8'));a={username:old.username,passwordHash:old.passwordHash,salt:old.salt};}console.log(JSON.stringify(a));");
  const accountBefore=accountSnapshot();
  docker(['rm','-f',name]);await start(replacement);
  assert.equal((await api('session')).status,200,'session persists across container replacement');
  assert.equal((await api('auth/status')).data.data.configured,true);
  assert.equal(Number(containerNode("import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync('/data/db/family-stock.sqlite');console.log(db.prepare('SELECT current_quantity AS n FROM inventory_batches WHERE id=?').get('upgrade-batch').n);db.close();")),7);
  assert.equal(stored('x-client-id'),clientId);assert.equal(stored('push_notification_settings').ntfyTokenEncrypted,encrypted);
  assert.equal(containerNode("import{readFileSync}from'node:fs';import{createHash}from'node:crypto';console.log(createHash('sha256').update(readFileSync('/data/secrets/ai-settings.key')).digest('hex'));"),keyHash);
  assert.equal(accountSnapshot(),accountBefore);
  const retained=await fetch(`${base}/api/media/${imageId}`,{headers:{cookie}});assert.equal(hash(Buffer.from(await retained.arrayBuffer())),imageHash);
  assert.match(JSON.stringify((await api(`intakes/${intakeId}`)).data),/MILK/);
  assert.equal((await api('auth/logout','POST',{})).status,200);assert.equal((await api('session')).status,401);
  assert.equal(stored('x-client-id'),clientId);
  login=await api('auth/login','POST',{username:'admin',password:'synthetic-test-password'});assert.equal(login.status,200);cookie=login.cookie;
  for(const origin of ['https://nas.example:8443','https://nas.example:9024','http://nas.lan:3333','https://legacy.example:9443']){
    const proxyLogin=await api('auth/login','POST',{username:'admin',password:'synthetic-test-password'},{origin});
    assert.equal(proxyLogin.status,200,origin);
    assert.equal(/; Secure(?:;|$)/i.test(proxyLogin.setCookie),origin.startsWith('https://'));
  }
  for(const origin of ['https://nas.example:9025','https://nas.example.evil:8443']){
    assert.equal((await api('auth/login','POST',{username:'admin',password:'synthetic-test-password'},{origin})).status,403);
  }
  assert.equal((await api('auth/login','POST',{username:'admin',password:'synthetic-test-password'},{origin:'https://nas.example:9024','sec-fetch-site':'cross-site'})).status,403);
  console.log('Docker proxy validation passed: two HTTPS ports, legacy APP_ORIGIN, HTTP access, Secure cookies and unlisted/cross-site origin rejection.');
  const oldCookie=cookie;const changed=await api('auth/password','POST',{currentPassword:'synthetic-test-password',password:'synthetic-new-password'});assert.equal(changed.status,200);cookie=changed.cookie;
  assert.equal((await api('session','GET',undefined,{cookie:oldCookie})).status,401);
  assert.equal((await api('auth/login','POST',{username:'admin',password:'synthetic-test-password'})).status,401);
  assert.equal((await api('session')).status,200);
  assert.equal(stored('x-client-id'),clientId);
  const adminCookie=cookie;
  const alice=(await api('auth/accounts','POST',{username:'alice',displayName:'测试成员甲',isAdmin:true})).data.data;
  const bob=(await api('auth/accounts','POST',{username:'bob',displayName:'测试成员乙'})).data.data;
  assert.ok(alice.userId&&bob.userId);assert.notEqual(alice.userId,bob.userId);
  const second=(await api('families','POST',{name:'隔离家庭'})).data.data;
  assert.equal((await api('auth/family-permissions','POST',{userId:alice.userId,families:[{familyId:'default-family',role:'member'}]})).status,200);
  assert.equal((await api('auth/family-permissions','POST',{userId:bob.userId,families:[{familyId:second.familyId,role:'owner'}]})).status,200);
  async function loginMember(username){
    const logged=await api('auth/login','POST',{username,password:'admin'});assert.equal(logged.status,200);cookie=logged.cookie;
    assert.equal((await api('auth/status')).data.data.mustChangePassword,true);assert.equal((await api('dashboard')).status,403);
    const changed=await api('auth/password','POST',{currentPassword:'admin',password:'synthetic-'+username+'-password'});assert.equal(changed.status,200);cookie=changed.cookie;return cookie;
  }
  let aliceCookie=await loginMember('alice');
  assert.equal((await api('session')).data.data.isAdmin,false);
  assert.equal((await api('auth/accounts')).status,403);assert.equal((await api('auth/accounts','POST',{username:'privilege',displayName:'不能创建'})).status,403);
  assert.equal((await api('auth/family-permissions','POST',{userId:alice.userId,families:[{familyId:second.familyId,role:'owner'}]})).status,403);
  assert.deepEqual((await api('families')).data.data.map(f=>f.id),['default-family']);
  assert.equal((await fetch(`${base}/api/media/${imageId}`,{headers:{cookie}})).status,200);
  const aliceScope=(await api('auth/status')).data.data.feedbackScope;
  const bobCookie=await loginMember('bob');
  assert.deepEqual((await api('families')).data.data.map(f=>f.id),[second.familyId]);
  assert.equal((await fetch(`${base}/api/media/${imageId}`,{headers:{cookie}})).status,404);
  assert.notEqual((await api('auth/status')).data.data.feedbackScope,aliceScope);assert.equal(stored('x-client-id'),clientId);
  cookie=aliceCookie;
  assert.equal((await api('auth/profile','POST',{username:'alice_renamed',displayName:'改名成员'})).status,200);
  assert.equal((await api('session')).data.data.uid,alice.userId);assert.equal((await api('auth/status')).data.data.feedbackScope,aliceScope);
  cookie=adminCookie;
  assert.equal((await api('auth/account-action','POST',{userId:bob.userId,action:'delete',confirmation:'bob'})).status,409);
  assert.equal((await api('auth/account-action','POST',{userId:alice.userId,action:'disable'})).status,200);
  assert.equal((await api('session','GET',undefined,{cookie:aliceCookie})).status,401);
  assert.equal((await api('auth/account-action','POST',{userId:alice.userId,action:'enable'})).status,200);
  assert.equal((await api('session','GET',undefined,{cookie:aliceCookie})).status,401);
  const reentry=await api('auth/login','POST',{username:'alice_renamed',password:'synthetic-alice-password'});assert.equal(reentry.status,200);aliceCookie=reentry.cookie;
  assert.equal((await api('auth/account-action','POST',{userId:alice.userId,action:'reset'})).status,200);
  assert.equal((await api('session','GET',undefined,{cookie:aliceCookie})).status,401);
  const resetLogin=await api('auth/login','POST',{username:'alice_renamed',password:'admin'});assert.equal(resetLogin.status,200);assert.equal((await api('auth/status','GET',undefined,{cookie:resetLogin.cookie})).data.data.mustChangePassword,true);
  assert.equal((await api('auth/account-action','POST',{userId:alice.userId,action:'delete',confirmation:'alice_renamed'})).status,200);
  const newAlice=(await api('auth/accounts','POST',{username:'alice_renamed',displayName:'新的账号'})).data.data;assert.notEqual(newAlice.userId,alice.userId);
  assert.equal(stored('x-client-id'),clientId);
  docker(['rm','-f',name]);
  docker(['run','--rm','-i','-v',`${volume}:/data`,replacement,'node','--input-type=module'],"import{writeFileSync}from'node:fs';import{execFileSync}from'node:child_process';writeFileSync('/tmp/reset-password','synthetic-offline-reset-password',{mode:0o600});execFileSync(process.execPath,['scripts/reset-local-admin-password.mjs','--password-file','/tmp/reset-password','--username','admin']);");
  await start(replacement);assert.equal((await api('session')).status,401);
  const recovered=await api('auth/login','POST',{username:'admin',password:'synthetic-offline-reset-password'});assert.equal(recovered.status,200);cookie=recovered.cookie;
  assert.equal((await api('auth/status')).data.data.mustChangePassword,true);assert.equal((await api('dashboard')).status,403);
  const recoveredPassword=await api('auth/password','POST',{currentPassword:'synthetic-offline-reset-password',password:'synthetic-recovered-password'});assert.equal(recoveredPassword.status,200);cookie=recoveredPassword.cookie;
  assert.equal(stored('x-client-id'),clientId);
  // A new deployment volume starts without an inherited admin or feedback identity.
  const fresh=JSON.parse(docker(['run','--rm','-i','-v',`${otherVolume}:/data`,replacement,'node','--input-type=module'],"import{existsSync}from'node:fs';console.log(JSON.stringify({admin:existsSync('/data/auth/account.json')||existsSync('/data/auth/accounts.sqlite'),database:existsSync('/data/db/family-stock.sqlite')}));"));
  assert.deepEqual(fresh,{admin:false,database:false});
  console.log('Docker validation passed: login/CSRF, fnOS header isolation, v5 migration, OCR image upload + recognition, container replacement, database/images/encryption/auth/client-id persistence, logout/password rotation, multi-account forced password changes, family/media isolation, permission denial, reset/disable/delete and immutable identity reuse.');
} finally {
  try{docker(['rm','-f',name]);}catch{}
  for(const v of [volume,otherVolume])try{docker(['volume','rm',v]);}catch{}
}
