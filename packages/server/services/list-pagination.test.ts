import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {H3Event} from 'h3';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});

test('subscription and account lists paginate filtered records without losing scope or totals',async t=>{
 const root=mkdtempSync(join(tmpdir(),'stock-list-pages-'));process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.APP_DEPLOYMENT='docker';process.env.NODE_ENV='test';delete process.env.FNOS_SOCKET_PATH;
 const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
 const subscriptions=await import('./subscription.service.ts'),auth=await import('./local-auth.service.ts');
 const {localAuthDatabase}=await import('./local-auth.database.ts');
 const admin={id:'local-owner',displayName:'管理员',isGatewayAuthenticated:false,isGatewayAdmin:false};
 try{
  const db=getDatabase();db.exec("INSERT INTO users(id,display_name)VALUES('stranger','外部');INSERT INTO families(id,name,owner_user_id)VALUES('other-family','其他家庭','stranger');INSERT INTO family_members(family_id,user_id,role)VALUES('other-family','stranger','owner')");
  const base={familyId:'default-family',amount:'12.00',currency:'CNY',cycle:'monthly',nextPaymentDate:'2099-12-01',status:'active'};
  for(let i=0;i<25;i++)subscriptions.saveSubscription(admin,{...base,name:'会员'+String(i).padStart(2,'0'),notes:i===24?'隐藏页关键词':''});
  subscriptions.saveSubscription(admin,{...base,name:'已取消会员',status:'cancelled',amount:'9999'});
  subscriptions.saveSubscription({...admin,id:'stranger'},{...base,familyId:'other-family',name:'外部私有会员'});
  await t.test('uses stable filtered subscription pages, full-family costs and last-page recovery',()=>{
   const first=subscriptions.listSubscriptionsPage(admin,'default-family',{page:1,status:'active'});
   const last=subscriptions.listSubscriptionsPage(admin,'default-family',{page:2,status:'active'});
   assert.equal(first.items.length,20);assert.equal(first.total,25);assert.equal(last.items.length,5);assert.equal(last.page,2);
   assert.ok(first.items.every(row=>!last.items.some(next=>next.id===row.id)));
   assert.deepEqual(first.monthlyTotals,last.monthlyTotals);assert.equal(first.monthlyTotals[0].amountCents,30000);
   const filtered=subscriptions.listSubscriptionsPage(admin,'default-family',{page:7,q:'隐藏页关键词',status:'active'});
   assert.equal(filtered.total,1);assert.equal(filtered.page,1);assert.equal(filtered.items[0].name,'会员24');
   assert.equal(subscriptions.listSubscriptionsPage(admin,'default-family',{status:'cancelled'}).total,1);
   for(const row of last.items)db.prepare('DELETE FROM subscriptions WHERE id=?').run(row.id);
   const corrected=subscriptions.listSubscriptionsPage(admin,'default-family',{page:2,status:'active'});
   assert.equal(corrected.page,1);assert.equal(corrected.items.length,20);assert.equal(corrected.total,20);
   assert.throws(()=>subscriptions.listSubscriptionsPage({...admin,id:'stranger'},'default-family',{page:1}),/家庭不存在/);
   assert.throws(()=>subscriptions.listSubscriptionsPage(admin,'default-family',{status:'invalid'}),/状态无效/);
  });
  const accountsDb=localAuthDatabase(),token='x'.repeat(43),now=Date.now();
  accountsDb.prepare('UPDATE local_accounts SET must_change_password=0 WHERE user_id=?').run('local-owner');
  accountsDb.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(createHash('sha256').update(token).digest('hex'),'local-owner',now+60000,now);
  for(let i=0;i<23;i++)accountsDb.prepare('INSERT INTO local_accounts(user_id,username,display_name,password_hash,password_salt,must_change_password,disabled_at)VALUES(?,?,?,?,?,?,?)').run('person-'+i,'member'+String(i).padStart(2,'0'),'账号'+i,'0'.repeat(128),'0'.repeat(32),0,i===22?'2099-01-01':null);
  const event=()=>new H3Event(new Request('http://localhost/app/fnos-app-family-stock/api/auth/accounts',{headers:{cookie:'family_stock_session='+token}}));
  await t.test('paginates accounts in SQL and returns public fields only, preserving admin checks',()=>{
   const first=auth.listLocalAccountsPage(event(),{page:1}),last=auth.listLocalAccountsPage(event(),{page:3});
   assert.equal(first.pageSize,10);assert.equal(first.total,24);assert.equal(first.accounts.length,10);assert.equal(last.accounts.length,4);
   assert.equal(first.accounts[0].userId,'local-owner');assert.ok(first.accounts.every(row=>!last.accounts.some(next=>next.userId===row.userId)));
   const disabled=auth.listLocalAccountsPage(event(),{page:99,status:'disabled',q:'MEMBER22'});
   assert.equal(disabled.total,1);assert.equal(disabled.page,1);assert.equal(disabled.accounts[0].username,'member22');
   assert.ok(!JSON.stringify(disabled).includes('password'));assert.ok(!JSON.stringify(disabled).includes('salt'));
   accountsDb.prepare('DELETE FROM local_accounts WHERE user_id<>?').run('local-owner');
   const corrected=auth.listLocalAccountsPage(event(),{page:3});assert.equal(corrected.page,1);assert.equal(corrected.total,1);
   assert.throws(()=>auth.listLocalAccountsPage(new H3Event(new Request('http://localhost')),{page:1}),/登录/);
   assert.throws(()=>auth.listLocalAccountsPage(event(),{status:'cancelled'}),/状态无效/);
  });
 }finally{auth.closeLocalAuthDatabase();closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
