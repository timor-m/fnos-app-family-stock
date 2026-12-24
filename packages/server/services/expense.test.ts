import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';


registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});
const {parseExpenseFilters}=await import('./expense.service.ts');

test('expense filters default to current month and actual spending',()=>{
 const filters=parseExpenseFilters({},'2026-12-15');
 assert.deepEqual([filters.from,filters.to,filters.measure],['2026-12-01','2026-12-15','actual']);
});
test('expense filters normalize types, currencies and bounds',()=>{
 const filters=parseExpenseFilters({types:'goods,goods,medicine',currencies:'CNY',amountMin:'10.25',amountMax:'100',direction:'asc',sort:'amount',q:'牛奶'},'2026-12-15');
 assert.deepEqual(filters.types,['goods','medicine']);assert.deepEqual(filters.currencies,['CNY']);
 assert.equal(filters.amountMinCents,1025);assert.equal(filters.amountMaxCents,10000);assert.equal(filters.direction,'asc');
});
test('custom range is validated',()=>{
 assert.equal(parseExpenseFilters({range:'custom',from:'2026-01-01',to:'2026-02-01'},'2026-12-15').from,'2026-01-01');
 assert.equal(parseExpenseFilters({range:'custom',from:'bad',to:'2026-02-01'},'2026-12-15').range,'month');
});
test('stats are empty without inventory access',async()=>{
 const storage=mkdtempSync(join(tmpdir(),'family-stock-expense-empty-')),previousStorage=process.env.STORAGE_DIR,previousNodeEnv=process.env.NODE_ENV;
 process.env.STORAGE_DIR=storage;process.env.NODE_ENV='test';
 try{
  const {getExpenseStats}=await import('./expense.service.ts');
  const result=getExpenseStats({id:'missing-user',isGatewayAdmin:false,isGatewayAuthenticated:false} as any,{});
  assert.equal(result.recordTotal,0);assert.equal(result.total.length,0);
 }finally{
  const {closeDatabaseForRestore}=await import('../database/client.ts');closeDatabaseForRestore();
  if(previousStorage===undefined)delete process.env.STORAGE_DIR;else process.env.STORAGE_DIR=previousStorage;
  if(previousNodeEnv===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previousNodeEnv;
  rmSync(storage,{recursive:true,force:true});
 }
});

test('actual spending includes purchased stock and paid subscriptions with separate currency totals',async()=>{
 const storage=mkdtempSync(join(tmpdir(),'family-stock-expense-'));process.env.STORAGE_DIR=storage;process.env.NODE_ENV='test';
 const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
 const inventory=await import('./inventory.service.ts');
 const subscriptions=await import('./subscription.service.ts');
 const admin={id:'expense-admin',displayName:'统计测试',isGatewayAuthenticated:false,isGatewayAdmin:false} as any;
 const db=getDatabase();db.prepare('INSERT OR IGNORE INTO users(id,display_name)VALUES(?,?)').run(admin.id,admin.displayName);
 try{
  const suffix=storage.split('-').at(-1)!,familyId='expense-family-'+suffix,locationId='expense-location-'+suffix;
  db.prepare('INSERT INTO families(id,name,owner_user_id)VALUES(?,?,?)').run(familyId,'测试家庭',admin.id);
  db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES(?,?,'owner')").run(familyId,admin.id);
  db.prepare('INSERT INTO locations(id,family_id,name)VALUES(?,?,?)').run(locationId,familyId,'家');
  db.prepare('INSERT INTO locations(id,family_id,name)VALUES(?,?,?)').run(locationId+'-empty',familyId,'书房');
  inventory.createManualStockIn(inventory.parseManualStockInInput({familyId,locationId,categoryId:'category-food',name:'牛奶',quantity:2,unit:'盒',unitPrice:12.5,purchasedAt:'2026-12-10'}),admin);
  const item=subscriptions.saveSubscription(admin,{familyId,name:'视频会员',amount:'12.90',currency:'CNY',cycle:'monthly',nextPaymentDate:'2026-12-20',platformUrl:'',cancelUrl:'',notes:'',status:'active'});
  subscriptions.recordSubscriptionPayment(admin,item.id,{amount:'12.90',currency:'CNY',paidAt:'2026-12-11',requestId:'expense-test-payment-'+suffix});
  const {getExpenseStats}=await import('./expense.service.ts');
  const result=getExpenseStats(admin,{familyId,range:'custom',from:'2026-12-01',to:'2026-12-31'});
  assert.equal(result.recordTotal,2);assert.deepEqual(result.total,[{currency:'CNY',amountCents:3790,count:2}]);
  assert.equal(result.byType.length,2);assert.equal(result.byCategory.find(row=>row.id==='category-food')?.amountCents,2500);
  assert.equal(result.entries.find(row=>row.sourceType==='subscription')?.amountCents,1290);
  assert.deepEqual(new Set(result.locations.map(row=>row.label)),new Set(['家','书房']));
  const child=locationId+'-child',leaf=locationId+'-leaf',sibling=locationId+'-sibling';
  for(const [id,name,parent] of [[child,'厨房',locationId],[leaf,'冰箱',child],[sibling,'客厅',locationId]])db.prepare('INSERT INTO locations(id,family_id,name,parent_id)VALUES(?,?,?,?)').run(id,familyId,name,parent);
  for(const [id,name,price] of [[child,'厨房用品',6],[leaf,'冷冻食品',9],[sibling,'客厅用品',7]] as const)inventory.createManualStockIn(inventory.parseManualStockInInput({familyId,locationId:id,categoryId:'category-food',name,quantity:1,unit:'件',unitPrice:price,purchasedAt:'2026-12-10'}),admin);
  const tree=getExpenseStats(admin,{familyId,range:'all',locationIds:locationId});assert.equal(tree.recordTotal,4);assert.equal(tree.total[0].amountCents,4700);assert.ok(!tree.entries.some(row=>row.sourceType==='subscription'));
  assert.deepEqual(tree.locations.find(row=>row.id===leaf),{id:leaf,label:'家 / 厨房 / 冰箱',nodeName:'冰箱',parentId:child});assert.equal(tree.entries.find(row=>row.name==='冷冻食品')?.locationName,'家 / 厨房 / 冰箱');
  const branch=getExpenseStats(admin,{familyId,range:'all',locationIds:child});assert.equal(branch.recordTotal,2);assert.equal(branch.total[0].amountCents,1500);
  assert.equal(getExpenseStats(admin,{familyId,range:'all',locationIds:leaf}).recordTotal,1);assert.equal(getExpenseStats(admin,{familyId,range:'all',locationIds:'unknown'}).recordTotal,0);
  assert.equal(getExpenseStats(admin,{familyId,range:'all',locationIds:locationId+'-empty'}).recordTotal,0);assert.equal(getExpenseStats(admin,{familyId,range:'all'}).recordTotal,5);
  const wardrobe=await import('./wardrobe.service.ts'),wardrobeProfile=wardrobe.listWardrobeProfiles(admin)[0];
  wardrobe.saveWardrobe(admin,'items',{profileId:wardrobeProfile.id,name:'位置衣物',categoryKey:'coat',price:'1.00',locationId:leaf,storageNote:'左侧'});
  const clothing=getExpenseStats(admin,{familyId,range:'all',types:'wardrobe'});
  assert.equal(clothing.recordTotal,1);assert.equal(clothing.entries[0].locationId,leaf);assert.equal(clothing.entries[0].locationName,'家 / 厨房 / 冰箱');
  closeDatabaseForRestore();
 }finally{rmSync(storage,{recursive:true,force:true});}
});
