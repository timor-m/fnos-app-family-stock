import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});
test('subscription classifications, trial billing, paid history and forecasts stay distinct and family scoped',async t=>{
 const root=mkdtempSync(join(tmpdir(),'stock-subscription-billing-'));process.env.STORAGE_DIR=root;process.env.NODE_ENV='test';delete process.env.FNOS_SOCKET_PATH;delete process.env.APP_DEPLOYMENT;
 const {getDatabase,closeDatabaseForRestore,migrateDatabase}=await import('../database/client.ts'),s=await import('./subscription.service.ts'),b=await import('./subscription-billing.service.ts'),{createFamily}=await import('./catalog.service.ts');
 const pushService=await import('./push-notification.service.ts');
 const owner={id:'local-owner',displayName:'测试用户',isGatewayAuthenticated:false,isGatewayAdmin:false},other={id:'other',displayName:'外部用户',isGatewayAuthenticated:true,isGatewayAdmin:true};
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),year=Number(today.slice(0,4)),nextYear=year+1;
 const base={name:'AI 会员',amount:'29.90',currency:'CNY',cycle:'monthly',nextPaymentDate:today,status:'active',categoryKey:'ai',autoRenew:true,reminderDays:7};
 const make=(familyId:string,extra:Record<string,unknown>={})=>s.saveSubscription(owner,{...base,familyId,...extra});
 try{
 await t.test('upgrades an old subscription without inventing expenses and remains idempotent',async()=>{
  const old=new DatabaseSync(':memory:');try{const {legacySchemaSql}=await import('../database/schema.ts');old.exec(legacySchemaSql);old.exec("INSERT INTO users(id,display_name)VALUES('u','用户');INSERT INTO families(id,name,owner_user_id)VALUES('f','家庭','u');INSERT INTO subscriptions(id,family_id,name,amount_cents,currency,cycle,next_payment_date,billing_anchor_day,created_by,updated_by)VALUES('s','f','旧会员',12000,'CNY','yearly','2027-01-31',31,'u','u');");migrateDatabase(old);migrateDatabase(old);assert.deepEqual({...old.prepare("SELECT category_key,auto_renew,reminder_days,is_trial FROM subscriptions WHERE id='s'").get()},{category_key:'other',auto_renew:0,reminder_days:null,is_trial:0});assert.equal(old.prepare('SELECT COUNT(*) n FROM subscription_payments').get()!.n,0);assert.equal(old.prepare("SELECT amount_cents FROM subscriptions WHERE id='s'").get()!.amount_cents,12000);assert.equal(old.prepare('SELECT MAX(version) v FROM schema_migrations').get()!.v,17);}finally{old.close();}
 });
 await t.test('fills an existing v17 beta database and expires old renewal proposals once',()=>{
  const old=new DatabaseSync(':memory:');try{
   migrateDatabase(old);old.exec('DROP TABLE subscription_payments');
   for(const name of ['category_key','auto_renew','reminder_days','is_trial','trial_ends_on'])old.exec(`ALTER TABLE subscriptions DROP COLUMN ${name}`);
   old.exec(`DELETE FROM app_settings WHERE setting_key='subscription.billing-v1';
    INSERT INTO subscriptions(id,family_id,name,amount_cents,currency,cycle,next_payment_date,billing_anchor_day,created_by,updated_by)VALUES('old-sub','default-family','原订阅',1200,'CNY','monthly','2027-01-15',15,'local-owner','local-owner');
    INSERT INTO agent_grants(id,user_id,family_id,name,scopes_json,token_hash,token_hint,created_at,expires_at)VALUES('g','local-owner','default-family','测试','[]','hash','hint','2026-01-01','2099-01-01');
    INSERT INTO agent_operations(id,grant_id,request_id,tool,params_json,fingerprint,created_at,expires_at)VALUES('old-op','g','old-request','prepare_subscription_operation','{}','fp','2026-01-01','2099-01-01');`);
   migrateDatabase(old);assert.equal(old.prepare("SELECT status FROM agent_operations WHERE id='old-op'").get()!.status,'expired');
   old.exec("INSERT INTO agent_operations(id,grant_id,request_id,tool,params_json,fingerprint,created_at,expires_at)VALUES('new-op','g','new-request','prepare_subscription_operation','{}','fp','2026-01-01','2099-01-01')");migrateDatabase(old);assert.equal(old.prepare("SELECT status FROM agent_operations WHERE id='new-op'").get()!.status,'pending');assert.equal(old.prepare('SELECT COUNT(*) n FROM subscription_payments').get()!.n,0);assert.equal(old.prepare('SELECT MAX(version) v FROM schema_migrations').get()!.v,17);
  }finally{old.close();}
 });
 await t.test('upgrades beta.4 cycle constraints atomically and preserves every subscription field',async()=>{
  const old=new DatabaseSync(':memory:');try{
   const {schemaSql}=await import('../database/schema.ts');old.exec(schemaSql.replace(",'lifetime'",'').replace('next_payment_date TEXT,','next_payment_date TEXT NOT NULL,'));
   old.exec("INSERT INTO users(id,display_name)VALUES('local-owner','用户');INSERT INTO families(id,name,owner_user_id)VALUES('default-family','家庭','local-owner')");
   old.exec("INSERT INTO subscriptions(id,family_id,name,amount_cents,currency,cycle,next_payment_date,billing_anchor_day,category_key,auto_renew,reminder_days,is_trial,trial_ends_on,logo_path,logo_sha256,notes,version,created_by,updated_by)VALUES('beta4','default-family','原试用',5990,'USD','monthly','2027-01-31',31,'software',1,3,1,'2027-01-31','subscriptions/test.png','sha','保留备注',4,'local-owner','local-owner')");
   const before={...old.prepare("SELECT * FROM subscriptions WHERE id='beta4'").get()};migrateDatabase(old);migrateDatabase(old);assert.deepEqual({...old.prepare("SELECT * FROM subscriptions WHERE id='beta4'").get()},before);assert.equal(old.prepare('PRAGMA foreign_key_check').all().length,0);assert.ok(old.prepare("SELECT 1 FROM sqlite_master WHERE name='subscriptions_family_due'").get());
  }finally{old.close();}
 });
 await t.test('rolls a rejected subscription rebuild back without losing old data',async()=>{
  const old=new DatabaseSync(':memory:');try{
   const {legacySchemaSql}=await import('../database/schema.ts');old.exec(legacySchemaSql);old.exec("INSERT INTO users(id,display_name)VALUES('u','用户');INSERT INTO families(id,name,owner_user_id)VALUES('f','家庭','u');PRAGMA ignore_check_constraints=ON;INSERT INTO subscriptions(id,family_id,name,amount_cents,currency,cycle,next_payment_date,billing_anchor_day,created_by,updated_by)VALUES('bad','f','异常旧值',-1,'CNY','monthly','2027-01-31',31,'u','u');PRAGMA ignore_check_constraints=OFF");
   assert.throws(()=>migrateDatabase(old),/CHECK constraint/);assert.equal(old.prepare("SELECT name FROM subscriptions WHERE id='bad'").get()!.name,'异常旧值');assert.equal(old.prepare("SELECT 1 FROM sqlite_master WHERE name='subscriptions_upgrade'").get(),undefined);
  }finally{old.close();}
 });
 await t.test('lifetime purchases have actual costs but no recurring budget, forecasts, reminders or renewal',async()=>{
  const f=createFamily(owner,'买断测试').familyId,item=make(f,{name:'终身软件',cycle:'lifetime',nextPaymentDate:undefined,isTrial:true,trialEndsOn:today});
  assert.equal(item.nextPaymentDate,null);assert.equal(item.renewalDate,null);assert.equal(item.autoRenew,false);assert.equal(item.isTrial,false);assert.equal(item.trialEndsOn,null);assert.equal(item.reminderDays,null);
  assert.equal(s.listSubscriptionsPage(owner,f).monthlyTotals.length,0);assert.equal(s.subscriptionReminders([f]).length,0);assert.ok(!pushService.buildPushDigest(14,false,[f]).text.includes('终身软件'));assert.throws(()=>s.renewSubscription(owner,item.id,{version:item.version}),/无需续费/);
  assert.equal(b.subscriptionStatistics(owner,f,{year}).actualTotalCents,0);
  s.recordSubscriptionPayment(owner,item.id,{amount:'99.90',paidAt:`${year}-01-01`,requestId:'lifetime-payment-0001'});
  const stats=b.subscriptionStatistics(owner,f,{year});assert.equal(stats.actualTotalCents,9990);assert.equal(stats.monthlyActual[0].amountCents,9990);assert.equal(stats.monthlyBudgetCents,0);assert.equal(stats.forecastTotalCents,0);assert.deepEqual(stats.forecast,[]);assert.equal(stats.actualCategories[0].categoryKey,'ai');
  const regular=s.saveSubscription(owner,{...base,familyId:f,version:item.version},item.id);assert.equal(regular.cycle,'monthly');assert.equal(regular.nextPaymentDate,today);assert.equal(b.listSubscriptionPayments(owner,f).total,1);
  const bought=s.saveSubscription(owner,{...base,familyId:f,cycle:'lifetime',version:regular.version},item.id);assert.equal(bought.nextPaymentDate,null);assert.equal(b.listSubscriptionPayments(owner,f).total,1);assert.throws(()=>make(f,{cycle:'monthly',nextPaymentDate:null}),/文字内容|日期/);
 });
 await t.test('filters categories and preserves optional metadata for older clients',()=>{
  const f=createFamily(owner,'分类测试').familyId,item=make(f);make(f,{name:'视频会员',categoryKey:'entertainment'});
  const page=s.listSubscriptionsPage(owner,f,{categoryKey:'ai'});assert.equal(page.total,1);assert.equal(page.items[0].id,item.id);
  const {categoryKey,autoRenew,reminderDays,...legacy}=base;const changed=s.saveSubscription(owner,{...legacy,version:item.version},item.id);assert.equal(changed.categoryKey,'ai');assert.equal(changed.autoRenew,true);assert.equal(changed.reminderDays,7);
  for(const extra of [{categoryKey:'bogus'},{autoRenew:'yes'},{reminderDays:366},{reminderDays:1.5},{isTrial:true,trialEndsOn:null}])assert.throws(()=>make(f,extra));
 });
 await t.test('records exact actual money with idempotency, snapshots, currency isolation and preserved history after deletion',async()=>{
  const f=createFamily(owner,'付费历史测试').familyId,item=make(f),input={amount:'0.29',currency:'USD',paidAt:today,notes:'补录',requestId:'manual-payment-0001'};
  const first=s.recordSubscriptionPayment(owner,item.id,input);assert.equal(first.amountCents,29);assert.equal(s.recordSubscriptionPayment(owner,item.id,input).id,first.id);assert.throws(()=>s.recordSubscriptionPayment(owner,item.id,{...input,amount:'0.30'}),/请求编号/);assert.throws(()=>s.renewSubscription(owner,item.id,{...input,version:item.version}),/请求编号/);
  assert.throws(()=>s.recordSubscriptionPayment(other,item.id,{...input,requestId:'manual-payment-0002'}),/家庭不存在/);
  const snapshot=b.subscriptionStatistics(owner,f,{year,currency:'USD'});assert.equal(snapshot.actualTotalCents,29);assert.equal(snapshot.monthlyBudgetCents,0);assert.equal(snapshot.monthlyActual[Number(today.slice(5,7))-1].amountCents,29);
  await s.deleteSubscription(owner,item.id,{version:item.version});assert.equal(b.subscriptionStatistics(owner,f,{year,currency:'USD'}).actualTotalCents,29);assert.equal(b.listSubscriptionPayments(owner,f).items[0].subscriptionId,item.id);
  b.deleteSubscriptionPayment(owner,first.id);assert.equal(b.subscriptionStatistics(owner,f,{year,currency:'USD'}).actualTotalCents,0);
 });
 await t.test('renews and records one payment atomically, preventing stale or partial charges',()=>{
  const f=createFamily(owner,'续费测试').familyId,item=make(f),db=getDatabase();
  db.exec("CREATE TRIGGER abort_subscription_payment BEFORE INSERT ON subscription_payments BEGIN SELECT RAISE(ABORT,'payment failure'); END;");assert.throws(()=>s.renewSubscription(owner,item.id,{version:item.version}),/payment failure/);db.exec('DROP TRIGGER abort_subscription_payment');
  assert.equal(s.findSubscription(owner,item.id).version,item.version);assert.equal(b.listSubscriptionPayments(owner,f).total,0);
  const renewed=s.renewSubscription(owner,item.id,{version:item.version,amount:'19.90',paidAt:today});assert.equal(renewed.payment.amountCents,1990);assert.equal(b.listSubscriptionPayments(owner,f).total,1);assert.throws(()=>s.renewSubscription(owner,item.id,{version:item.version}),/已更新/);assert.equal(b.listSubscriptionPayments(owner,f).total,1);
  const explicit=s.renewSubscription(owner,item.id,{version:renewed.version,requestId:'explicit-renew-0001',paidAt:today});assert.equal(s.renewSubscription(owner,item.id,{version:renewed.version,requestId:'explicit-renew-0001',paidAt:today}).payment.id,explicit.payment.id);assert.equal(b.listSubscriptionPayments(owner,f).total,2);assert.throws(()=>s.renewSubscription(owner,item.id,{version:renewed.version,requestId:'explicit-renew-0001',paidAt:today,amount:'1.00'}),/请求编号/);
 });
 await t.test('forecasts anchored months and distinguishes non-renewing free trials from future automatic charges',()=>{
  const f=createFamily(owner,'预测与试用测试').familyId;
  make(f,{name:'月底年历',amount:'10.00',nextPaymentDate:`${nextYear}-01-31`,autoRenew:false});
  const trial=make(f,{name:'自动试用',amount:'20.00',isTrial:true,trialEndsOn:`${nextYear}-03-15`,nextPaymentDate:`${nextYear}-03-15`});
  make(f,{name:'手动试用',amount:'30.00',isTrial:true,autoRenew:false,trialEndsOn:`${nextYear}-03-15`,nextPaymentDate:`${nextYear}-03-15`});
  const stats=b.subscriptionStatistics(owner,f,{year:nextYear});assert.equal(stats.actualTotalCents,0);assert.equal(stats.forecast.some(row=>row.name==='手动试用'),false);assert.equal(stats.forecast.filter(row=>row.name==='自动试用').length,10);
  const end=new Date(Date.UTC(nextYear,2,0)).getUTCDate();assert.ok(stats.forecast.some(row=>row.name==='月底年历'&&row.paymentDate===`${nextYear}-02-${end}`));assert.ok(stats.forecast.some(row=>row.name==='月底年历'&&row.paymentDate===`${nextYear}-03-31`));
  const converted=s.renewSubscription(owner,trial.id,{version:trial.version,paidAt:today});assert.equal(converted.isTrial,false);assert.equal(converted.payment.amountCents,2000);
 });
 await t.test('honors individual reminder lead times and does not leak another family',()=>{
  const f=createFamily(owner,'独立提醒测试').familyId,date=(days:number)=>new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10);
  make(f,{name:'提前三十天',nextPaymentDate:date(20),reminderDays:30});make(f,{name:'仅当天',nextPaymentDate:date(2),reminderDays:0});make(f,{name:'跟随全局',nextPaymentDate:date(5),reminderDays:null});
  const reminders=s.subscriptionReminders([f],14);assert.ok(reminders.some(row=>row.name==='提前三十天'));assert.ok(reminders.some(row=>row.name==='跟随全局'));assert.ok(!reminders.some(row=>row.name==='仅当天'));
  make(f,{name:'试用结束提醒',isTrial:true,autoRenew:false,trialEndsOn:date(2),nextPaymentDate:date(2),reminderDays:3});
  const {buildPushDigest}=pushService;
  const digest=buildPushDigest(14,false,[f]);assert.ok(digest.text.includes('提前三十天'));assert.ok(!digest.text.includes('仅当天'));assert.ok(digest.text.includes('试用结束'));
  assert.throws(()=>b.subscriptionStatistics(other,f),/家庭不存在/);assert.throws(()=>b.listSubscriptionPayments(other,f),/家庭不存在/);assert.equal(getDatabase().prepare('PRAGMA foreign_key_check').all().length,0);
 });
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
