import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});

test('unified asset pages preserve mixed ordering, filters, expiry, medicine and family boundaries',async t=>{
  const storage=mkdtempSync(join(tmpdir(),'stock-asset-pages-'));process.env.STORAGE_DIR=storage;process.env.NODE_ENV='test';
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const {listAssets}=await import('./asset-list.service.ts');
  const inventory=await import('./inventory.service.ts');
  const subscription=await import('./subscription.service.ts');
  const {actOnMedicine}=await import('./medicine-lifecycle.service.ts');
  const {getDashboard}=await import('./dashboard.service.ts');
  const admin={id:'local-owner',displayName:'分页测试',isGatewayAuthenticated:false,isGatewayAdmin:false};
  const outsider={id:'outsider',displayName:'其他家庭管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
  const db=getDatabase(),today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  const date=(days:number)=>new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10);
  function family(id:string){
    db.prepare('INSERT INTO families(id,name,owner_user_id)VALUES(?,?,?)').run(id,id,admin.id);
    db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES(?,?,'owner')").run(id,admin.id);
    for(const suffix of ['a','b'])db.prepare('INSERT INTO locations(id,family_id,name)VALUES(?,?,?)').run(id+'-'+suffix,id,'room '+suffix);
    db.prepare('INSERT INTO locations(id,parent_id,family_id,name)VALUES(?,?,?,?)').run(id+'-shelf',id+'-a',id,'shelf');
    return id;
  }
  function stock(familyId:string,name:string,extra:Record<string,unknown>={}){
    return inventory.createManualStockIn(inventory.parseManualStockInInput({familyId,locationId:familyId+'-a',categoryId:'category-food',name,quantity:1,unit:'件',expirationDate:date(90),...extra}),admin);
  }
  function subscribe(familyId:string,name:string,extra:Record<string,unknown>={}){
    return subscription.saveSubscription(admin,{familyId,name,amount:'12.90',currency:'CNY',cycle:'monthly',nextPaymentDate:date(90),platformUrl:'',cancelUrl:'',notes:'',status:'active',...extra});
  }
  function allPages(familyId:string,options:Parameters<typeof listAssets>[2]={}){
    const first=listAssets(admin,familyId,{...options,page:1,pageSize:20}),items=[...first.items];
    for(let page=2;page<=Math.ceil(first.total/20);page++)items.push(...listAssets(admin,familyId,{...options,page,pageSize:20}).items);
    assert.equal(items.length,first.total);assert.equal(new Set(items.map(item=>item.key)).size,first.total);
    assert.ok(items.every(item=>item.item),'every selected row is hydrated');return {...first,items};
  }
  try{
    await t.test('restocking merges compatible batches only and keeps a separate receipt',()=>{
      const id=family('restock');
      const first=stock(id,'milk',{lowStockThreshold:3,purchasedAt:date(-1)});
      const base={productId:first.productId,restockMode:'auto',targetBatchId:first.batchId};
      const refill=(extra={})=>stock(id,'milk',{...base,...extra});
      const merged=refill({quantity:2,lowStockThreshold:''});
      assert.equal(merged.batchId,first.batchId);
      assert.equal(merged.merged,true);
      assert.notEqual(merged.transactionId,first.transactionId);
      assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_transactions WHERE batch_id=? AND transaction_type='stock_in'").get(first.batchId)?.n,2);
      const group=()=>allPages(id).items[0].item;
      assert.equal(group().quantity,3);
      assert.equal(group().lowStockThreshold,3);
      refill({updateThreshold:true,lowStockThreshold:0});
      assert.equal(group().lowStockThreshold,0);
      refill({updateThreshold:true,lowStockThreshold:''});
      assert.equal(group().lowStockThreshold,null);
      for(const change of [{restockMode:'separate'},{expirationDate:date(91)},{unitPrice:5},{channel:'store'},
        {locationId:id+'-b'},{unit:'瓶'},{productionDate:date(-2)},{purchasedAt:date(0)}]){
        assert.notEqual(refill(change).batchId,first.batchId);
      }
      const priced={unitPrice:10,purchasedAt:date(-1)};
      const paid=stock(id,'milk',{...priced,productId:first.productId});
      assert.equal(refill({...priced,targetBatchId:paid.batchId,purchasedAt:date(0)}).merged,false);
      assert.equal(refill({...priced,targetBatchId:null}).batchId,paid.batchId);
      const medicine=stock(id,'pill',{categoryId:'category-medicine'});
      assert.equal(stock(id,'pill',{categoryId:'category-medicine',productId:medicine.productId,restockMode:'auto'}).merged,false);
    });
    const mixed=family('mixed-pages');
    const products=Array.from({length:45},(_,index)=>{
      const name='item '+String(index).padStart(3,'0')+(index%2===0?' needle':'');
      return {...stock(mixed,name,{locationId:mixed+(index%2===0?'-a':'-b'),storagePlaceId:index%4===0?mixed+'-shelf':undefined}),name};
    });
    stock(mixed,products[0].name,{productId:products[0].productId,quantity:2,locationId:mixed+'-b'});
    stock(mixed,products[0].name,{productId:products[0].productId,quantity:3});
    stock(mixed,products[0].name,{productId:products[0].productId,quantity:4,unit:'盒',storagePlaceId:mixed+'-shelf'});
    for(let index=0;index<12;index++)subscribe(mixed,'item '+String(index*3).padStart(3,'0'),{notes:'needle in notes'});
    subscribe(mixed,'cancelled service',{status:'cancelled'});

    await t.test('globally sorts more than forty groups and subscriptions across all page boundaries',()=>{
      const result=allPages(mixed);
      assert.equal(result.physicalCount,46);assert.equal(result.subscriptionCount,12);assert.equal(result.total,58);
      const names=result.items.map(entry=>entry.item.name.toLowerCase());
      assert.deepEqual(names,[...names].sort());
      assert.ok(result.items.slice(0,20).some(entry=>entry.kind==='subscription'));
      const group=result.items.find(entry=>entry.kind==='physical'&&entry.item.productId===products[0].productId&&entry.item.unit==='件')!;
      assert.equal(group.item.categoryId,'category-food');
      assert.equal(group.item.locationId,null);
      assert.equal(group.item.storagePlaceId,null);
      const single=result.items.find(entry=>entry.kind==='physical'&&entry.item.productId===products[4].productId)!;
      assert.equal(single.item.locationId,mixed+'-shelf');
      assert.equal(single.item.storagePlaceId,null);
      assert.equal(group.item.quantity,6);assert.equal(group.item.batchCount,3);assert.deepEqual(new Set(group.item.locations),new Set(['room a / shelf','room a','room b']));
      const batches=allPages(mixed,{view:'batches',assetType:'physical'});assert.equal(batches.total,48);
      const selected=allPages(mixed,{view:'batches',assetType:'physical',productId:products[0].productId,unit:'件'});
      assert.equal(selected.total,3);assert.equal(selected.items.reduce((sum,entry)=>sum+entry.item.quantity,0),6);
    });

    await t.test('sorts inventory names, expiry and latest stock-in time before paging, with undated records last',()=>{
      const id=family('inventory-sort'),created=new Map<string,string>();
      const stocks=Array.from({length:25},(_,i)=>{
        const item=stock(id,'Stock '+String(25-i).padStart(2,'0'),{expirationDate:i===24?'':date(i%5+10)}),at=`2026-01-${String(i+1).padStart(2,'0')} 08:00:00`;
        db.prepare('UPDATE inventory_batches SET created_at=? WHERE id=?').run(at,item.batchId);created.set(item.batchId,at);created.set(item.productId,at);return item;
      });
      for(let i=0;i<5;i++){const item=subscribe(id,'Service '+i,{nextPaymentDate:date(20+i)}),at=`2026-02-0${i+1} 08:00:00`;db.prepare('UPDATE subscriptions SET created_at=? WHERE id=?').run(at,item.id);created.set(item.id,at);}
      const latest=stock(id,'Stock 25',{productId:stocks[0].productId,expirationDate:date(30)}),latestAt='2026-03-01 08:00:00';db.prepare('UPDATE inventory_batches SET created_at=? WHERE id=?').run(latestAt,latest.batchId);created.set(latest.batchId,latestAt);created.set(stocks[0].productId,latestAt);
      for(const view of ['summary','batches'])for(const sort of ['name-asc','name-desc','date-asc','date-desc','created-asc','created-desc']){
        const result=allPages(id,{view,sort});assert.equal(result.total,view==='summary'?30:31);assert.equal(new Set(result.items.map(entry=>entry.key)).size,result.total);
        const values=result.items.map(entry=>sort.startsWith('name-')?entry.item.name.toLowerCase():sort.startsWith('created-')?created.get(entry.kind==='subscription'?entry.item.id:view==='summary'?entry.item.productId:entry.item.batchId):entry.kind==='subscription'?entry.item.nextPaymentDate:view==='summary'?entry.item.earliestExpiry:entry.item.managementExpirationDate||entry.item.expirationDate);
        const present=values.filter(value=>value!=null) as string[],ordered=[...present].sort();if(sort.endsWith('desc'))ordered.reverse();assert.deepEqual(present,ordered,view+' '+sort);
        if(sort.startsWith('date-'))assert.equal(values.at(-1),null);
      }
      assert.equal(allPages(id,{sort:'created-desc'}).items[0].item.productId,stocks[0].productId);
      assert.throws(()=>listAssets(admin,id,{sort:'invalid'}),/排序方式无效/);
    });

    await t.test('asset filters retain accurate chip counts and search filters before paging',()=>{
      const physical=allPages(mixed,{assetType:'physical'}),subs=allPages(mixed,{assetType:'subscription'});
      assert.equal(physical.total,46);assert.equal(physical.subscriptionCount,12);assert.ok(physical.items.every(entry=>entry.kind==='physical'));
      assert.equal(subs.total,12);assert.equal(subs.physicalCount,46);assert.ok(subs.items.every(entry=>entry.kind==='subscription'));
      const searched=allPages(mixed,{q:'  NEEDLE  '});assert.equal(searched.physicalCount,24);assert.equal(searched.subscriptionCount,12);assert.equal(searched.total,36);
      assert.ok(searched.items.every(entry=>[entry.item.name,entry.item.notes].some(value=>String(value||'').toLowerCase().includes('needle'))));
      const empty=listAssets(admin,mixed,{q:'not present anywhere',page:99});assert.equal(empty.total,0);assert.equal(empty.page,1);assert.deepEqual(empty.items,[]);
    });

    await t.test('location and storage filters apply to physical items without removing subscriptions',()=>{
      const a=allPages(mixed,{locationId:mixed+'-a'}),b=allPages(mixed,{locationId:mixed+'-b'}),shelf=allPages(mixed,{storagePlaceId:mixed+'-shelf'});
      assert.equal(a.physicalCount,24);assert.equal(b.physicalCount,23);assert.equal(shelf.physicalCount,13);
      for(const result of [a,b,shelf])assert.equal(result.subscriptionCount,12);
      const missing=listAssets(admin,mixed,{locationId:'missing-location'});assert.equal(missing.physicalCount,0);assert.equal(missing.total,12);assert.ok(missing.items.every(entry=>entry.kind==='subscription'));
    });

    await t.test('expiry includes overdue, today and day thirty, excluding day thirty one and cancelled subscriptions',()=>{
      const id=family('expiry-pages');
      for(const days of [-1,0,30,31]){stock(id,'physical '+days,{expirationDate:date(days)});subscribe(id,'subscription '+days,{nextPaymentDate:date(days)});}
      stock(id,'unknown expiration',{expirationDate:''});subscribe(id,'cancelled today',{nextPaymentDate:today,status:'cancelled'});
      const result=allPages(id,{scope:'expiry'});assert.equal(result.physicalCount,3);assert.equal(result.subscriptionCount,3);assert.equal(result.total,6);
      const names=new Set(result.items.map(entry=>entry.item.name));
      assert.deepEqual(names,new Set(['physical -1','physical 0','physical 30','subscription -1','subscription 0','subscription 30']));
      const dates=result.items.map(entry=>entry.kind==='subscription'?entry.item.nextPaymentDate:entry.item.managementExpirationDate||entry.item.expirationDate);
      assert.deepEqual(dates,[...dates].sort());
      const onlySubscriptions=listAssets(admin,id,{scope:'expiry',assetType:'subscription',locationId:'missing'});assert.equal(onlySubscriptions.total,3);assert.equal(onlySubscriptions.physicalCount,0);
    });

    await t.test('sorts mixed expiry dates and names before pagination with stable ties',()=>{
      const id=family('expiry-sort');
      for(let i=0;i<18;i++)stock(id,'Stock '+String(18-i).padStart(2,'0'),{expirationDate:date(i%7-2)});
      for(let i=0;i<9;i++)subscribe(id,'service '+String(9-i).padStart(2,'0'),{nextPaymentDate:date(i%7-2)});
      const asc=allPages(id,{scope:'expiry',sort:'date-asc'}),desc=allPages(id,{scope:'expiry',sort:'date-desc'}),named=allPages(id,{scope:'expiry',sort:'name-asc'});
      const dates=(entries:typeof asc.items)=>entries.map(entry=>entry.kind==='subscription'?entry.item.nextPaymentDate:entry.item.managementExpirationDate||entry.item.expirationDate);
      assert.equal(asc.total,27);assert.deepEqual(dates(asc.items),[...dates(asc.items)].sort());assert.deepEqual(dates(desc.items),[...dates(desc.items)].sort().reverse());
      const names=named.items.map(entry=>entry.item.name.toLowerCase());assert.deepEqual(names,[...names].sort());
      assert.equal(new Set(desc.items.map(entry=>entry.key)).size,27);assert.deepEqual(new Set(asc.items.map(entry=>entry.key)),new Set(named.items.map(entry=>entry.key)));
      assert.deepEqual(allPages(id,{scope:'expiry'}).items.map(entry=>entry.key),asc.items.map(entry=>entry.key));
      assert.equal(listAssets(admin,id,{scope:'expiry',sort:'date-desc',assetType:'subscription'}).total,9);
      assert.throws(()=>listAssets(admin,id,{scope:'expiry',sort:'invalid'}),/排序方式无效/);
    });

    await t.test('medicine page eligibility and effective dates agree with dashboard after package opening',()=>{
      const id=family('medicine-pages');
      const make=(name:string,expirationDate:string|null=date(90))=>stock(id,name,{categoryId:'category-medicine',unit:'瓶',quantity:2,expirationDate:expirationDate||'',medicine:{genericName:'通用药 '+name}});
      const opened=make('opened medicine');let data=actOnMedicine(admin,opened.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶'});
      actOnMedicine(admin,opened.batchId,{action:'open',packageId:data.packages[0].id,openedAt:today,openedDays:5});actOnMedicine(admin,opened.batchId,{action:'seal',packageId:data.packages[1].id});
      const uncertain=make('uncertain opening');data=actOnMedicine(admin,uncertain.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶'});
      for(const pack of data.packages)actOnMedicine(admin,uncertain.batchId,{action:'open',packageId:pack.id,openedAt:today});
      const expired=make('expired medicine',date(-1));actOnMedicine(admin,expired.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶'});
      const unknown=make('unknown packaging',null);actOnMedicine(admin,unknown.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶'});
      const dashboard=getDashboard(admin,id),due=listAssets(admin,id,{scope:'expiry',assetType:'physical'});
      assert.deepEqual(new Set(due.items.map(entry=>entry.item.batchId)),new Set(dashboard.expiring.map(item=>item.batchId)));
      assert.deepEqual(new Set(due.items.map(entry=>entry.item.batchId)),new Set([opened.batchId,expired.batchId]));
      for(const entry of due.items){const row=dashboard.inventory.find(item=>item.batchId===entry.item.batchId)!;assert.equal(entry.item.managementExpirationDate,row.managementExpirationDate);assert.equal(entry.item.daysRemaining,row.daysRemaining);}
      const generic=listAssets(admin,id,{q:'通用药 opened',assetType:'physical'});assert.equal(generic.total,1);assert.equal(generic.items[0].item.productId,opened.productId);
    });

    await t.test('low inventory includes exhausted physical items and uses medicine available stock',()=>{
      const id=family('low-pages');const exhausted=stock(id,'finished food',{lowStockThreshold:1});
      inventory.applyStockOperation(exhausted.batchId,{operationType:'consume',quantity:1,reason:null},admin);
      stock(id,'low active food',{quantity:1,lowStockThreshold:2});stock(id,'enough food',{quantity:10,lowStockThreshold:2});
      const med=stock(id,'unknown medicine stock',{categoryId:'category-medicine',unit:'瓶',quantity:2,lowStockThreshold:1});
      actOnMedicine(admin,med.batchId,{action:'setup',packageCount:2,unitsPerStock:100,baseUnit:'毫升',packageKind:'瓶'});
      const result=allPages(id,{stock:'low',assetType:'physical'});assert.equal(result.total,3);
      const depleted=result.items.find(entry=>entry.kind==='depleted')!;assert.equal(depleted.item.productId,exhausted.productId);assert.equal(depleted.item.quantity,0);
      assert.ok(result.items.some(entry=>entry.kind==='physical'&&entry.item.productId===med.productId));
      subscribe(id,'not a stock item');
      assert.equal(listAssets(admin,id,{stock:'low'}).subscriptionCount,0);
      for (const deviceStatus of ['all','in_use','idle']) {
        const devices=listAssets(admin,id,{stock:'low',deviceStatus});
        assert.equal(devices.total,0,'ordinary stock must not appear as depleted devices');
      }
      const atLocation=listAssets(admin,id,{stock:'low',assetType:'physical',locationId:id+'-a'});assert.ok(atLocation.items.every(entry=>entry.kind!=='depleted'));assert.equal(atLocation.total,2);
    });

    await t.test('deleting the final row clamps mixed pages and outsiders cannot query a family',async()=>{
      const id=family('delete-pages');for(let index=0;index<20;index++)stock(id,'entry '+String(index).padStart(2,'0'));
      const last=subscribe(id,'zzz final row');const before=listAssets(admin,id,{page:2});assert.equal(before.total,21);assert.equal(before.items[0].item.id,last.id);
      await subscription.deleteSubscription(admin,last.id,{version:last.version});const after=listAssets(admin,id,{page:2});assert.equal(after.page,1);assert.equal(after.total,20);assert.equal(after.items.length,20);
      assert.throws(()=>listAssets(outsider,id),/家庭不存在/);assert.throws(()=>listAssets(outsider,id,{assetType:'subscription',scope:'expiry',q:'entry'}),/家庭不存在/);
    });
    await t.test('bulk inventory operations enforce membership, full products and rollback on a stale row',()=>{
      const id=family('bulk-stock');
      const first=stock(id,'咖啡',{quantity:2}),second=stock(id,'牛奶');
      const a={id:first.batchId,locationId:id+'-a',quantity:2,unit:'件',batchCount:1};
      const b={...a,id:second.batchId,quantity:1};
      const target={toLocationId:id+'-b'};
      assert.throws(()=>inventory.changeInventoryList(outsider,id,[a],target));
      assert.throws(()=>inventory.changeInventoryList(admin,id,[a,{...b,quantity:9}],target));
      assert.equal(listAssets(admin,id,{view:'batches',locationId:id+'-a'}).total,2);
      inventory.changeInventoryList(admin,id,[a,b],target);
      assert.equal(listAssets(admin,id,{view:'batches',locationId:id+'-b'}).total,2);
      const group={...a,id:first.productId};
      assert.throws(()=>inventory.changeInventoryList(admin,id,[group,{...b,id:second.productId,batchCount:2}]));
      assert.equal(listAssets(admin,id,{}).total,2);
      inventory.changeInventoryList(admin,id,[group,{...b,id:second.productId}]);
      assert.equal(listAssets(admin,id,{}).total,0);
      const third=stock(id,'茶叶');
      stock(id,'茶叶',{productId:third.productId,locationId:id+'-b'});
      assert.equal(listAssets(admin,id,{locationId:id+'-a'}).items[0].item.completeProduct,false);
      assert.throws(()=>inventory.changeInventoryList(admin,id,[{...b,id:third.productId}]));
    });
    await t.test('home settings belong to the signed-in member and family',async()=>{
      const {saveHome}=await import('./home.service.ts');
      const id=family('home'),other=family('other-home');
      const member={...outsider,id:'member-home',isGatewayAdmin:false};
      db.prepare('INSERT INTO users(id,display_name)VALUES(?,?)').run(member.id,'成员');
      db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES(?,?,'member')").run(id,member.id);
      const original=getDashboard(admin,id).homePreferences;
      const custom={modules:['analysis','recent'],actions:['scan'],limit:3,chart:'category'};
      assert.throws(()=>saveHome(outsider,id,custom));
      for(const modules of [[],['wardrobe'],['invalid'],['metrics','metrics']]){
        assert.throws(()=>saveHome(member,id,{...custom,modules}));
      }
      saveHome(member,id,{...custom,userId:admin.id});
      assert.deepEqual(getDashboard(member,id).homePreferences,custom);
      assert.deepEqual(getDashboard(admin,id).homePreferences,original);
      saveHome(admin,id,custom);
      assert.deepEqual(getDashboard(admin,other).homePreferences,original);
      assert.equal(getDashboard(outsider,id).homePreferences,undefined);
    });
    await t.test('home stats include every active batch in scope before paging',()=>{
      const id=family('stats-home');
      for(let i=0;i<23;i++)stock(id,'库存'+i,{locationId:id+(i<20?'-a':'-b'),expirationDate:date(i-1)});
      const view=getDashboard(admin,id,undefined,{inventoryLimit:5});
      assert.ok(view.inventory.length<23);
      assert.deepEqual(view.homeStats?.category.map(row=>row.count),[23]);
      assert.deepEqual(view.homeStats?.location.map(row=>row.count),[20,3]);
      assert.deepEqual(view.homeStats?.expiry.map(row=>row.count),[1,8,14]);
      assert.deepEqual(getDashboard(admin,id,id+'-b').homeStats?.location,[{label:'room b',count:3}]);
    });
  }finally{closeDatabaseForRestore();rmSync(storage,{recursive:true,force:true});}
});
