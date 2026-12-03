#!/usr/bin/env node
// Disposable fnOS Unix socket -> real Docker HTTP restore; never touches user volumes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const image=process.env.DOCKER_TEST_IMAGE||'family-stock:local';
const suffix=`${process.pid}-${Date.now()}`,source=`stock-source-${suffix}`,target=`stock-target-${suffix}`;
const sourceVolume=source+'-data',targetVolume=target+'-data',work=mkdtempSync(join(tmpdir(),'stock-handoff-'));
const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',timeout:60000,maxBuffer:10*1024*1024,stdio:['pipe','pipe','pipe']}).trim();
const node=(name,code)=>docker(['exec',name,'node','--input-type=module','-e',code]);
let base='',cookie='',passed=false;
function sourceApi(path,method='GET',body,raw=false){return JSON.parse(node(source,`
 import http from 'node:http';
 const req=http.request({socketPath:'/tmp/stock-fnos.sock',path:'/api/'+${JSON.stringify(path)},method:${JSON.stringify(method)},headers:{'x-trim-userid':'1000','x-trim-username':'NAS-original','x-trim-isadmin':'true','content-type':${JSON.stringify(raw?'image/png':'application/json')},origin:'http://localhost','host':'localhost','x-family-stock-request':'1'}},res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>console.log(body));});req.on('error',e=>{throw e});req.end(${raw?`Buffer.from(${JSON.stringify(body)},'base64')`:JSON.stringify(body===undefined?'':JSON.stringify(body))});
 `));}
async function api(path,method='GET',body,extra={}){
 const r=await fetch(base+'/api/'+path,{method,headers:{origin:new URL(base).origin,cookie,'x-family-stock-request':'1','content-type':Buffer.isBuffer(body)?'application/gzip':'application/json',...extra},body:body===undefined?undefined:Buffer.isBuffer(body)?body:JSON.stringify(body)});
 const payload=await r.json();if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return {status:r.status,...payload};
}
async function done(start,sourceMode=false){assert.ok(start.data?.id,JSON.stringify(start));for(let i=0;i<400;i++){const result=sourceMode?sourceApi('backups/jobs/'+start.data.id):await api('backups/jobs/'+start.data.id);if(result.data.status!=='running'){assert.equal(result.data.status,'complete',JSON.stringify(result));return result.data.result;}await new Promise(r=>setTimeout(r,50));}throw Error('backup job timeout');}
const dbState=()=>JSON.parse(node(target,`import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync('/data/db/family-stock.sqlite');console.log(JSON.stringify({owner:db.prepare("SELECT owner_user_id AS id FROM families WHERE id='nas-family'").get().id,quantity:db.prepare("SELECT current_quantity AS n FROM inventory_batches WHERE id='nas-batch'").get().n,operator:db.prepare("SELECT u.display_name AS name,t.operator_user_id AS id FROM inventory_transactions t JOIN users u ON u.id=t.operator_user_id LIMIT 1").get(),feedback:JSON.parse(db.prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='x-client-id'").get().value),foreignKeys:db.prepare('PRAGMA foreign_key_check').all(),integrity:db.prepare('PRAGMA integrity_check').get().integrity_check}));db.close();`));
try{
 docker(['volume','create',sourceVolume]);docker(['volume','create',targetVolume]);
 // The Docker-built source fixture uses root routes with fnOS socket identity.
 // Seed an actual older fnOS database, then let the current application migrate it.
 const schema=readFileSync(new URL('../tests/fixtures/family-stock-v5.sql',import.meta.url),'utf8');
 docker(['run','--rm','-i','-v',`${sourceVolume}:/data`,image,'node','--input-type=module'],`
 import{DatabaseSync}from'node:sqlite';import{mkdirSync,writeFileSync}from'node:fs';import{createHash}from'node:crypto';
 mkdirSync('/data/db',{recursive:true});mkdirSync('/data/images/nas-photo',{recursive:true});const photo=Buffer.from('fnos-test-image');writeFileSync('/data/images/nas-photo/photo.jpg',photo);
 const db=new DatabaseSync('/data/db/family-stock.sqlite');db.exec(${JSON.stringify(schema)});
 db.exec("INSERT INTO schema_migrations(version)VALUES(5);INSERT INTO users(id,display_name)VALUES('1000','NAS原操作人'),('2000','NAS原成员');INSERT INTO families(id,name,owner_user_id)VALUES('nas-family','飞牛迁移家庭','1000');INSERT INTO family_members(family_id,user_id,role)VALUES('nas-family','1000','owner'),('nas-family','2000','member');INSERT INTO locations(id,family_id,name)VALUES('nas-location','nas-family','旧储物间');INSERT INTO category_templates(id,system_key,name,icon,fields_json)VALUES('nas-category','nas-test','测试','box','[]');INSERT INTO products(id,family_id,category_id,name)VALUES('nas-product','nas-family','nas-category','飞牛迁移物品');INSERT INTO inventory_batches(id,product_id,location_id,current_quantity,unit)VALUES('nas-batch','nas-product','nas-location',7,'件');INSERT INTO intake_drafts(id,family_id,created_by,status)VALUES('nas-photo','nas-family','1000','needs_review');");
 db.prepare("INSERT INTO media_assets(id,intake_id,image_role,storage_path,mime_type,file_size,sha256)VALUES('nas-photo','nas-photo','product','nas-photo/photo.jpg','image/jpeg',?,?)").run(photo.length,createHash('sha256').update(photo).digest('hex'));
 db.exec("UPDATE products SET cover_image_id='nas-photo';INSERT INTO inventory_transactions(id,family_id,product_id,batch_id,transaction_type,quantity,unit,operator_user_id)VALUES('nas-transaction','nas-family','nas-product','nas-batch','stock_in',7,'件','1000')");db.close();
 `);
 docker(['run','-d','--name',source,'--init','-v',`${sourceVolume}:/data`,'-e','APP_DEPLOYMENT=fnos','-e','FNOS_SOCKET_PATH=/tmp/stock-fnos.sock','-e','TRIM_SYS_MACHINE_ID=synthetic-source-machine',image]);
 for(let i=0;i<100;i++){try{if(sourceApi('session').data.uid==='1000')break;}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal(sourceApi('session').data.uid,'1000');assert.equal(sourceApi('auth/status').data.required,false);
 const setting=sourceApi('notifications/push/settings','PUT',{channel:'ntfy',ntfyServerUrl:'https://ntfy.example/',ntfyTopic:'handoff',ntfyToken:'synthetic-migration-secret',enabled:false});assert.equal(setting.ok,true,JSON.stringify(setting));

 const sub=sourceApi('subscriptions','POST',{familyId:'nas-family',name:'飞牛视频会员',amount:'29.90',currency:'CNY',cycle:'monthly',nextPaymentDate:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),platformUrl:'https://example.invalid',cancelUrl:'https://example.invalid/cancel',status:'active'});assert.equal(sub.ok,true,JSON.stringify(sub));
 docker(['exec',source,'/opt/ocr/bin/python','-c',"from PIL import Image;Image.new('RGB',(80,80),'green').save('/tmp/subscription-logo.png')"]);
 const png=execFileSync('docker',['exec',source,'cat','/tmp/subscription-logo.png']);
 const logo=sourceApi(`subscriptions/${sub.data.id}/logo?version=${sub.data.version}`,'POST',png.toString('base64'),true);assert.equal(logo.ok,true,JSON.stringify(logo));
 const exported=await done(sourceApi('backups/export','POST',{}),true);assert.equal(exported.manifest.sourceDeployment,'fnos');
 docker(['cp',`${source}:/data/backups/exports/${exported.backupId}.tar.gz`,join(work,'fnos.tar.gz')]);
 docker(['run','-d','--name',target,'--init','-p','127.0.0.1::3333','-v',`${targetVolume}:/data`,image]);
 base=`http://${docker(['port',target,'3333/tcp'])}`;
 for(let i=0;i<200;i++){try{if((await api('auth/status')).status===200)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal((await api('auth/login','POST',{username:'admin',password:'admin'})).status,200);
 assert.equal((await api('auth/password','POST',{currentPassword:'admin',password:'synthetic-target-password'})).status,200);
 assert.equal((await api('auth/status')).data.authenticated,true);
 const targetAdminCookie=cookie;
 const created=await api('auth/accounts','POST',{username:'nas_member',displayName:'Docker新成员',families:[]});assert.equal(created.status,200,JSON.stringify(created));const memberId=created.data.userId;
 const feedback=node(target,`import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync('/data/db/family-stock.sqlite');console.log(JSON.parse(db.prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='x-client-id'").get().value));db.close();`);
 const validated=await done(await api('backups/validate','POST',readFileSync(join(work,'fnos.tar.gz'))));assert.equal(validated.sameInstallation,false);assert.equal(validated.manifest.sourceDeployment,'fnos');
 assert.equal((await api('backups/restore','POST',{validationId:validated.validationId,mode:'same',confirmation:'恢复数据'})).status,400);
 const restored=await done(await api('backups/restore','POST',{validationId:validated.validationId,mode:'migration',confirmation:'恢复数据'}));assert.ok(restored.rollbackBackupId);
 assert.equal(cookie,targetAdminCookie);assert.equal((await api('session')).data.uid,'local-owner');
 let state=dbState();assert.equal(state.quantity,7);assert.equal(state.owner,'local-owner');assert.equal(state.operator.name,'NAS-original');assert.match(state.operator.id,/^historical-/);assert.equal(state.feedback,feedback);assert.equal(state.integrity,'ok');assert.deepEqual(state.foreignKeys,[]);

 const migratedSubscriptions=await api('subscriptions?familyId=nas-family');assert.equal(migratedSubscriptions.status,200);assert.equal(migratedSubscriptions.data[0].name,'飞牛视频会员');assert.equal(migratedSubscriptions.data[0].hasLogo,true);
 const migratedLogo=await fetch(base+`/api/subscriptions/${sub.data.id}/logo`,{headers:{cookie}});assert.equal(migratedLogo.status,200);assert.equal(migratedLogo.headers.get('content-type'),'image/png');assert.ok((await migratedLogo.arrayBuffer()).byteLength>0);
 const restoredDashboard=(await api('dashboard?familyId=nas-family')).data;assert.equal(restoredDashboard.subscriptionReminders[0].name,'飞牛视频会员');
 assert.ok(restoredDashboard.subscriptions.some(item=>item.id===sub.data.id&&item.name==='飞牛视频会员'&&item.hasLogo));
 assert.equal((await api('backups')).data.localAccounts,true);assert.equal((await api('auth/accounts')).data.accounts.length,2);
 assert.equal((await api('backups/assign','POST',{familyId:'nas-family',userId:'2000',role:'member'})).status,400);
 assert.equal((await api('auth/account-action','POST',{userId:memberId,action:'disable'})).status,200);
 assert.equal((await api('backups/assign','POST',{familyId:'nas-family',userId:memberId,role:'member'})).status,400);
 assert.equal((await api('auth/account-action','POST',{userId:memberId,action:'enable'})).status,200);
 assert.equal((await api('backups/assign','POST',{familyId:'nas-family',userId:memberId,displayName:'伪造名称',role:'member'})).status,200);
 const recovered=(await api('backups')).data.recovery.families.find(f=>f.id==='nas-family');assert.equal(recovered.members.find(m=>m.userId===memberId).name,'Docker新成员');
 const imageResponse=await fetch(base+'/api/media/nas-photo',{headers:{cookie}});assert.equal(imageResponse.status,200);assert.equal(await imageResponse.text(),'fnos-test-image');
 const push=(await api('notifications/push/settings')).data;assert.equal(push.enabled,false);assert.equal(push.ntfyTopic,'handoff');assert.ok(push.ntfyTokenConfigured); // restored key can decrypt on demand
 assert.equal(node(target,`import{DatabaseSync}from'node:sqlite';import{readFileSync}from'node:fs';import{createDecipheriv}from'node:crypto';const db=new DatabaseSync('/data/db/family-stock.sqlite');const setting=JSON.parse(db.prepare("SELECT value_json AS v FROM app_settings WHERE setting_key='push_notification_settings'").get().v);const [,iv,tag,cipher]=setting.ntfyTokenEncrypted.split(':');const decipher=createDecipheriv('aes-256-gcm',readFileSync('/data/secrets/ai-settings.key'),Buffer.from(iv,'base64url'));decipher.setAuthTag(Buffer.from(tag,'base64url'));const actual=Buffer.concat([decipher.update(Buffer.from(cipher,'base64url')),decipher.final()]).toString();console.log(actual==='synthetic-migration-secret'?'decrypted':'mismatch');db.close();`),'decrypted');
 const privateSub=await api('subscriptions','POST',{familyId:'default-family',name:'未授权家庭的订阅',amount:'10',currency:'CNY',cycle:'monthly',nextPaymentDate:'2027-01-01',status:'active'});assert.equal(privateSub.status,200);
 assert.equal((await api('auth/login','POST',{username:'nas_member',password:'admin'})).status,200);assert.equal((await api('auth/status')).data.mustChangePassword,true);
 assert.equal((await api('auth/password','POST',{currentPassword:'admin',password:'synthetic-member-password'})).status,200);

 assert.equal((await api('subscriptions?familyId=nas-family')).data[0].name,'飞牛视频会员');
 assert.equal((await api(`subscriptions/${sub.data.id}`,'PATCH',{name:'越权',version:1})).status,403);
 assert.equal((await api(`subscriptions/${sub.data.id}/renew`,'POST',{version:1})).status,403);
 const memberLogo=await fetch(base+`/api/subscriptions/${sub.data.id}/logo`,{headers:{cookie}});assert.equal(memberLogo.status,200);
 assert.equal((await api('subscriptions?familyId=default-family')).status,404);
 assert.equal((await api(`subscriptions/${privateSub.data.id}`,'PATCH',{name:'跨家庭篡改',version:privateSub.data.version})).status,404);
 assert.equal((await fetch(base+`/api/subscriptions/${privateSub.data.id}/logo`,{headers:{cookie}})).status,404);

 assert.equal((await api('families')).data.some(f=>f.id==='nas-family'),true);assert.equal((await api('backups')).status,403);
 cookie=targetAdminCookie;docker(['restart',target]);base=`http://${docker(['port',target,'3333/tcp'])}`;for(let i=0;i<200;i++){try{if((await api('session')).status===200)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal((await api('auth/login','POST',{username:'admin',password:'synthetic-target-password'})).status,200);
 assert.equal(dbState().feedback,feedback);assert.equal(dbState().quantity,7);
 const rollbackResponse=await fetch(base+'/api/backups/'+restored.rollbackBackupId+'/download',{headers:{cookie}});assert.equal(rollbackResponse.status,200);assert.ok((await rollbackResponse.arrayBuffer()).byteLength>0);
 console.log('PASS: fnOS Unix-socket export -> Docker restore, retained target accounts/sessions/client identity, isolated source users, active-account reassignment, image/key persistence, subscription/Logo recovery and permissions, restart and rollback archive.');
 passed=true;
 if(process.env.DOCKER_RESTORE_KEEP==='1')console.log('Review container:',target,'URL:',base);else docker(['rm','-f',target]);
}finally{
 try{docker(['rm','-f',source]);}catch{}try{docker(['volume','rm',sourceVolume]);}catch{}
 if(!passed||process.env.DOCKER_RESTORE_KEEP!=='1'){try{docker(['rm','-f',target]);}catch{}try{docker(['volume','rm',targetVolume]);}catch{}}
 rmSync(work,{recursive:true,force:true});
}
