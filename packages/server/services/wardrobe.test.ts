import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Jimp,JimpMime} from 'jimp';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});
test('personal wardrobes isolate accounts and preserve seasons, taxonomy, brands and linked outfits',async t=>{
 const root=mkdtempSync(join(tmpdir(),'family-wardrobe-'));process.env.STORAGE_DIR=root;process.env.LOG_DIR=join(root,'logs');process.env.NODE_ENV='test';delete process.env.APP_DEPLOYMENT;delete process.env.FNOS_SOCKET_PATH;
 const w=await import('./wardrobe.service.ts'),{getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');const backup=await import('./backup.service.ts'),archive=await import('./backup-archive.ts');const {currentWardrobeSeason}=await import('../../shared/wardrobe.ts');
 const owner={id:'local-owner',displayName:'本人',isGatewayAuthenticated:false,isGatewayAdmin:false},other={id:'other',displayName:'其他用户',isGatewayAuthenticated:true,isGatewayAdmin:false},admin={id:'admin',displayName:'系统管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
 const db=getDatabase();db.exec("INSERT INTO users(id,display_name)VALUES('other','其他用户'),('admin','系统管理员');");
 const profile=w.listWardrobeProfiles(owner)[0],second=w.saveWardrobe(owner,'profiles',{name:'代管档案',gender:'female'}) as any,foreign=w.listWardrobeProfiles(other)[0];let brand:any,item:any,outfit:any;
 const data={profileId:profile.id,name:'测试针织衫',categoryKey:'knitwear',gender:'unisex',seasons:['spring','autumn'],price:'499.95',size:'M',storageNote:'衣柜二层',tags:['通勤','休闲']};const png=await new Jimp({width:32,height:24,color:0x567856ff}).getBuffer(JimpMime.png);
 try{
  await t.test('upgrades v11 archives without changing owners or enabling sharing',async()=>{
   const {migrateDatabase}=await import('../database/client.ts');
   db.prepare("INSERT INTO wardrobe_items(id,profile_id,name,category_key,seasons_json,storage_note)VALUES('legacy-item',?,'旧衣物','coat','[\"winter\"]','原存放说明')").run(profile.id);
   db.exec('DROP TABLE wardrobe_profile_shares;DELETE FROM schema_migrations WHERE version>11;INSERT OR IGNORE INTO schema_migrations(version)VALUES(11)');
   migrateDatabase(db);
   assert.equal((db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as any).v,19);
   const legacy=w.getWardrobeRecord(owner,'items','legacy-item') as any;assert.equal(legacy.storageNote,'原存放说明');assert.equal(legacy.locationId,null);assert.equal(legacy.locationName,null);
   db.prepare("DELETE FROM wardrobe_items WHERE id='legacy-item'").run();
   assert.equal(w.listWardrobeProfiles(owner).length,2);assert.equal(w.listWardrobeProfiles(owner)[0].sharing?.mode,'private');
   assert.throws(()=>w.getWardrobeRecord(other,'profiles',profile.id),/不存在/);
  });
  await t.test('separates wardrobe archives by login account, even from family and system administrators',()=>{
   assert.equal(w.listWardrobeProfiles(owner).length,2);assert.deepEqual(w.listWardrobeProfiles(other).map(p=>p.id),[foreign.id]);assert.throws(()=>w.getWardrobeRecord(admin,'profiles',profile.id),/不存在/);assert.throws(()=>w.listWardrobe(other,'items',{profileId:profile.id}),/不存在/);assert.equal(w.listWardrobeProfiles(owner).find(p=>p.id===profile.id)?.name,'我的衣橱');
  });
  await t.test('keeps exact prices, predefined subcategories and multiple seasons, and rejects invalid fields',()=>{
   brand=w.saveWardrobe(owner,'brands',{profileId:profile.id,name:'测试品牌'});item=w.saveWardrobe(owner,'items',{...data,brandId:brand.id});assert.equal(item.priceCents,49995);assert.deepEqual(item.seasons,['spring','autumn']);assert.equal(item.brandName,'测试品牌');
   for(const change of [{price:'1.001'},{price:'1e3'},{price:['12']},{categoryKey:'bad'},{seasons:[]},{seasons:['unknown']},{gender:'bad'},{tags:Array(13).fill('x')}])assert.throws(()=>w.saveWardrobe(owner,'items',{...data,...change}));
   const otherBrand=w.saveWardrobe(owner,'brands',{profileId:second.id,name:'另一档案品牌'});assert.throws(()=>w.saveWardrobe(owner,'items',{...data,brandId:otherBrand.id}),/不属于/);
   assert.throws(()=>w.saveWardrobe(other,'items',{...data,profileId:foreign.id,brandId:brand.id}),/不存在/);
  });
  await t.test('reuses family locations without changing wardrobe ownership or legacy storage notes',async()=>{
   const catalog=await import('./catalog.service.ts');
   item=w.saveWardrobe(owner,'items',{...data,brandId:brand.id,locationId:'default-location',version:item.version},item.id);
   assert.equal(item.locationId,'default-location');assert.equal(item.locationName,'家中');assert.equal(item.storageNote,'衣柜二层');
   assert.equal(w.listWardrobe(owner,'items',{profileId:profile.id,locationId:'default-location'}).total,1);
   assert.throws(()=>w.listWardrobe(owner,'items',{profileId:profile.id,locationId:'missing'}),/位置不存在/);
   assert.throws(()=>w.saveWardrobe(other,'items',{...data,profileId:foreign.id,locationId:'default-location'}),/位置不存在或无权选择/);
   catalog.createLocation(owner,'default-family',{name:'备用位置'});
   assert.throws(()=>catalog.deleteLocation(owner,'default-location'),/衣物/);
  });
  await t.test('links outfits to existing garments and calculates their current price instead of duplicating records',()=>{
   outfit=w.saveWardrobe(owner,'outfits',{profileId:profile.id,name:'通勤搭配',seasons:['spring','autumn'],itemIds:[item.id],notes:'日常出门'});assert.equal(outfit.totalPriceCents,49995);assert.equal(outfit.items[0].id,item.id);
   item=w.saveWardrobe(owner,'items',{...data,brandId:brand.id,price:'399',version:item.version},item.id);assert.equal((w.getWardrobeRecord(owner,'outfits',outfit.id) as any).totalPriceCents,39900);
   assert.throws(()=>w.saveWardrobe(owner,'outfits',{profileId:second.id,name:'跨档案',itemIds:[item.id]}),/当前衣橱/);assert.throws(()=>w.saveWardrobe(other,'outfits',{profileId:foreign.id,name:'跨账号',itemIds:[item.id]}),/不存在/);
   assert.throws(()=>w.saveWardrobe(owner,'items',{...data,version:1},item.id),/已更新/);
  });
  await t.test('filters before paging, provides stable batches and handles automatic seasons across year boundaries',()=>{
   for(let i=0;i<44;i++)w.saveWardrobe(owner,'items',{...data,name:'冬日外套 '+i,categoryKey:'coat',seasons:['winter'],gender:i%2?'female':'male',price:'10'});
   const first=w.listWardrobe(owner,'items',{profileId:profile.id,season:'winter',category:'outerwear',page:1}),last=w.listWardrobe(owner,'items',{profileId:profile.id,season:'winter',category:'outerwear',page:3});assert.equal(first.total,44);assert.equal(first.items.length,20);assert.equal(last.items.length,4);assert.ok(!first.items.some(a=>last.items.some(b=>b.id===a.id)));
   assert.equal(w.listWardrobe(owner,'items',{profileId:profile.id,season:'spring'}).total,1);assert.equal(w.listWardrobe(owner,'items',{profileId:profile.id,gender:'female'}).total,22);assert.equal(w.listWardrobe(owner,'items',{profileId:profile.id,q:'通勤'}).total,45);
   for(const [at,expected] of [['2026-01-01','winter'],['2026-03-01','spring'],['2026-06-01','summer'],['2026-09-01','autumn'],['2026-12-01','winter']])assert.equal(currentWardrobeSeason(new Date(at+'T00:00:00Z')),expected);
   assert.equal(w.listWardrobe(owner,'items',{profileId:profile.id,season:'auto'}).resolvedSeason,currentWardrobeSeason());
  });
  await t.test('global wardrobe search spans owned profiles and seasons without leaking other accounts',()=>{
   const extra=w.saveWardrobe(owner,'items',{...data,profileId:second.id,name:'冬日外套 跨档案'});
   const privateItem=w.saveWardrobe(other,'items',{...data,profileId:foreign.id,name:'冬日外套 私密'});
   const first=w.searchWardrobeItems(owner,'冬日外套',1),next=w.searchWardrobeItems(owner,'冬日外套',2);
   assert.equal(first.total,45);assert.equal(first.items.length,10);assert.equal(next.items.length,10);assert.ok(!first.items.some(a=>next.items.some(b=>a.id===b.id)));
   assert.equal(w.searchWardrobeItems(owner,'跨档案').items[0].profileName,'代管档案');assert.equal(w.searchWardrobeItems(owner,'针织衫').total,1);
   assert.equal(w.searchWardrobeItems(admin,'冬日外套').total,0);assert.equal(w.searchWardrobeItems(other,'冬日外套').total,1);assert.equal(w.searchWardrobeItems(owner,'%').total,0);
   w.deleteWardrobe(owner,'items',extra.id,extra.version);w.deleteWardrobe(other,'items',privateItem.id,privateItem.version);
  });
  await t.test('sorts complete wardrobes by name, price and creation time before paging and keeps edits from changing entry time',()=>{
   const archive=w.saveWardrobe(owner,'profiles',{name:'排序验收'}) as any,dates=new Map<string,string>();
   try{
    const rows=Array.from({length:27},(_,i)=>{
     const row=w.saveWardrobe(owner,'items',{...data,profileId:archive.id,name:'Sort '+String(27-i).padStart(2,'0'),price:i===26?'':String(i*10)}) as any;
     const at=`2026-01-${String(i+1).padStart(2,'0')} 08:00:00`;dates.set(row.id,at);db.prepare('UPDATE wardrobe_items SET created_at=? WHERE id=?').run(at,row.id);return row;
    });
    for(const sort of ['name-asc','name-desc','price-asc','price-desc','created-asc','created-desc']){
     const pages=[1,2,3].map(page=>w.listWardrobe(owner,'items',{profileId:archive.id,sort,page,pageSize:10})),items=pages.flatMap(page=>page.items) as any[];
     assert.equal(pages[0].total,27);assert.equal(new Set(items.map(row=>row.id)).size,27);
     const values=items.map(row=>sort.startsWith('name')?row.name:sort.startsWith('price')?row.priceCents:dates.get(row.id)),present=values.filter(value=>value!==null),expected=[...present].sort((a,b)=>typeof a==='number'?a-b:String(a).localeCompare(String(b)));
     if(sort.endsWith('desc'))expected.reverse();assert.deepEqual(present,expected,sort);if(sort.startsWith('price'))assert.equal(values.at(-1),null);
    }
    w.saveWardrobe(owner,'items',{...data,profileId:archive.id,name:rows[0].name,version:rows[0].version},rows[0].id);
    assert.equal(w.listWardrobe(owner,'items',{profileId:archive.id,sort:'created-asc'}).items[0].id,rows[0].id);
    const cheap=w.saveWardrobe(owner,'brands',{profileId:archive.id,name:'便宜品牌'}) as any,expensive=w.saveWardrobe(owner,'brands',{profileId:archive.id,name:'贵品牌'}) as any;
    w.saveWardrobe(owner,'items',{...data,profileId:archive.id,name:'便宜单品',price:'10',brandId:cheap.id});w.saveWardrobe(owner,'items',{...data,profileId:archive.id,name:'高价单品',price:'100',brandId:expensive.id});
    assert.deepEqual(w.listWardrobe(owner,'brands',{profileId:archive.id,sort:'price-desc'}).items.map(row=>row.id),[expensive.id,cheap.id]);
    const low=w.saveWardrobe(owner,'outfits',{profileId:archive.id,name:'低价搭配',itemIds:[rows[1].id]}) as any,high=w.saveWardrobe(owner,'outfits',{profileId:archive.id,name:'高价搭配',itemIds:[rows[25].id]}) as any;
    assert.deepEqual(w.listWardrobe(owner,'outfits',{profileId:archive.id,sort:'price-asc'}).items.map(row=>row.id),[low.id,high.id]);
    assert.throws(()=>w.listWardrobe(owner,'items',{profileId:archive.id,sort:'invalid'}),/排序方式无效/);
   }finally{w.deleteWardrobe(owner,'profiles',archive.id,archive.version);}
  });
  await t.test('authorizes photos separately, checks stale edits and strips filesystem paths from public records',async()=>{
   item=await w.saveWardrobeImage(owner,'items',item.id,png,'image/png',item.version);brand=await w.saveWardrobeImage(owner,'brands',brand.id,png,'image/png',brand.version);assert.equal(item.hasImage,true);assert.equal('image_path' in item,false);assert.equal((await w.readWardrobeImage(owner,'items',item.id)).mime,'image/jpeg');
   await assert.rejects(w.readWardrobeImage(other,'items',item.id),/不存在/);await assert.rejects(w.readWardrobeImage(admin,'brands',brand.id),/不存在/);await assert.rejects(w.saveWardrobeImage(other,'items',item.id,png,'image/png',item.version),/不存在/);
   await assert.rejects(w.saveWardrobeImage(owner,'items',item.id,png,'image/svg+xml',item.version),/内容无效/);await assert.rejects(w.saveWardrobeImage(owner,'brands',brand.id,Buffer.alloc(2*1024**2+1),'image/png',brand.version),/2 MB/);
   assert.throws(()=>w.deleteWardrobeImage(owner,'items',item.id,item.version-1),/已更新/);
  });
  await t.test('shares only the selected archive, enforces read and collaboration roles and revokes search and photos immediately',async()=>{
   const catalog=await import('./catalog.service.ts');
   db.prepare("INSERT INTO families(id,name,owner_user_id)VALUES('private-location-family','位置家庭',?)").run(owner.id);
   db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('private-location-family',?,'owner')").run(owner.id);
   const privateLocation=catalog.createLocation(owner,'private-location-family',{name:'私人衣柜'}).locationId;
   let shared=w.saveWardrobe(owner,'profiles',{name:'家庭共享验收'}) as any;
   const privateItem=w.saveWardrobe(owner,'items',{...data,profileId:second.id,name:'共享隔离私密衣物'}) as any;
   const sharedItem=w.saveWardrobe(owner,'items',{...data,profileId:shared.id,name:'共享隔离公开衣物',locationId:privateLocation}) as any;
   const photo=await w.saveWardrobeImage(owner,'items',sharedItem.id,png,'image/png',sharedItem.version) as any;
   const change=(mode:string,familyId='default-family')=>shared=w.saveWardrobe(owner,'profiles',{name:shared.name,version:shared.version,sharing:{mode,familyId}},shared.id);
   try{
    assert.equal(shared.sharing.mode,'private');assert.equal(shared.access,'owner');
    assert.throws(()=>change('view','not-my-family'),/已加入/);assert.throws(()=>change('bad'),/共享方式/);
    db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family',?,'member')").run(other.id);
    change('view');
    assert.equal((w.getWardrobeRecord(other,'profiles',shared.id) as any).access,'view');
    assert.ok(w.listWardrobeProfiles(other).some(row=>row.id===shared.id));
    assert.equal(w.listWardrobe(other,'items',{profileId:shared.id}).total,1);
    const sharedLocation=w.getWardrobeRecord(other,'items',sharedItem.id) as any;assert.equal(sharedLocation.locationId,privateLocation);assert.equal(sharedLocation.locationName,null);
    assert.equal((w.getWardrobeRecord(owner,'items',sharedItem.id) as any).locationName,'私人衣柜');
    assert.equal(w.searchWardrobeItems(other,'共享隔离').total,1);assert.equal(w.searchWardrobeItems(admin,'共享隔离').total,0);
    assert.equal((await w.readWardrobeImage(other,'items',photo.id)).mime,'image/jpeg');
    assert.throws(()=>w.getWardrobeRecord(other,'items',privateItem.id),/不存在/);
    for(const resource of ['items','brands','outfits'] as const)assert.throws(()=>w.saveWardrobe(other,resource,{...data,profileId:shared.id}),/仅可查看/);
    assert.throws(()=>w.deleteWardrobe(other,'items',photo.id,photo.version),/仅可查看/);
    assert.throws(()=>w.deleteWardrobeImage(other,'items',photo.id,photo.version),/仅可查看/);
    await assert.rejects(w.saveWardrobeImage(other,'items',photo.id,png,'image/png',photo.version),/仅可查看/);
    change('collaborate');
    assert.equal((w.getWardrobeRecord(other,'profiles',shared.id) as any).access,'collaborate');
    const sharedBrand=w.saveWardrobe(other,'brands',{profileId:shared.id,name:'共享品牌'}) as any;
    const added=w.saveWardrobe(other,'items',{...data,profileId:shared.id,brandId:sharedBrand.id}) as any;
    const look=w.saveWardrobe(other,'outfits',{profileId:shared.id,name:'共享搭配',itemIds:[added.id]}) as any;
    assert.equal(look.items[0].id,added.id);
    w.saveWardrobe(other,'items',{...data,profileId:shared.id,version:added.version},added.id);
    assert.throws(()=>w.saveWardrobe(other,'profiles',{name:'越权',version:shared.version,sharing:{mode:'private'}},shared.id),/仅档案所有者/);
    assert.throws(()=>w.deleteWardrobe(other,'profiles',shared.id,shared.version),/仅档案所有者/);
    const upload=w.saveWardrobeImage(other,'items',photo.id,png,'image/png',photo.version);
    change('view');await assert.rejects(upload,/仅可查看/);
    change('collaborate');w.deleteWardrobe(other,'outfits',look.id,look.version);
    change('private');assert.equal(w.searchWardrobeItems(other,'共享隔离').total,0);
    assert.throws(()=>w.getWardrobeRecord(other,'items',photo.id),/不存在/);await assert.rejects(w.readWardrobeImage(other,'items',photo.id),/不存在/);
    change('view');db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id=?").run(other.id);
    assert.ok(!w.listWardrobeProfiles(other).some(row=>row.id===shared.id));assert.equal(w.searchWardrobeItems(other,'共享隔离').total,0);
    db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family',?,'member')").run(other.id);
    db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id=?").run(owner.id);
    assert.throws(()=>w.getWardrobeRecord(other,'profiles',shared.id),/不存在/);
    db.prepare("INSERT INTO family_members(family_id,user_id,role)VALUES('default-family',?,'owner')").run(owner.id);
   }finally{
    db.prepare("DELETE FROM family_members WHERE family_id='default-family' AND user_id=?").run(other.id);
    w.deleteWardrobe(owner,'profiles',shared.id,shared.version);w.deleteWardrobe(owner,'items',privateItem.id,privateItem.version);
   }
  });
  await t.test('backs up wardrobe photos and logos and detects a corrupted image reference',async()=>{
   const job=backup.exportBackup(owner);let status:any;for(let i=0;i<600;i++){status=backup.backupJob(owner,job.id);if(status.status!=='running')break;await new Promise(r=>setTimeout(r,10));}assert.equal(status.status,'complete',status.error);
   const stage=join(root,'stage'),manifest=await archive.validateArchive(backup.backupDownload(owner,status.result.backupId).path,stage);assert.equal(manifest.schemaVersion,19);assert.ok(manifest.files.some(file=>file.path.startsWith('images/wardrobe/items/')));assert.ok(manifest.files.some(file=>file.path.startsWith('images/wardrobe/brands/')));
   const file=(db.prepare('SELECT image_path path FROM wardrobe_items WHERE id=?').get(item.id) as any).path;writeFileSync(join(stage,'images',file),'corrupt');const bad=join(root,'bad.tar.gz');await archive.makeArchive(stage,bad,manifest.sourceId);await assert.rejects(archive.validateArchive(bad,join(root,'bad-stage')),/衣橱图片与数据库校验值不一致/);
  });
  await t.test('soft deletes wardrobes while preserving private images and temporarily hiding linked garments',()=>{
   w.deleteWardrobe(owner,'brands',brand.id,brand.version);item=w.getWardrobeRecord(owner,'items',item.id);assert.equal(item.brandId,brand.id);assert.equal(item.brandName,'品牌已在回收站');w.deleteWardrobe(owner,'items',item.id,item.version);assert.equal((w.getWardrobeRecord(owner,'outfits',outfit.id) as any).items.length,0);
   assert.throws(()=>w.deleteWardrobe(other,'profiles',profile.id,profile.version),/不存在/);w.deleteWardrobe(owner,'profiles',profile.id,profile.version);assert.equal(w.listWardrobeProfiles(owner).length,1);assert.ok((db.prepare('SELECT COUNT(*) n FROM wardrobe_items WHERE profile_id=?').get(profile.id) as any).n>0);
   assert.ok(readdirSync(join(root,'images','wardrobe','items')).length>0);assert.ok(readdirSync(join(root,'images','wardrobe','brands')).length>0);
  });
  await t.test('batch category changes and archive are restricted to one writable profile and atomic',()=>{
   const target=w.saveWardrobe(owner,'profiles',{name:'批量测试',gender:'unisex'}) as any;
   const items=['A','B'].map(name=>w.saveWardrobe(owner,'items',{...data,name,profileId:target.id}) as any);
   const selected=items.map(({id,version})=>({id,version}));
   const first=()=>w.getWardrobeRecord(owner,'items',items[0].id) as any;
   assert.throws(()=>w.changeWardrobeItems(other,target.id,selected,'shirt'));
   assert.throws(()=>w.changeWardrobeItems(owner,foreign.id,selected,'shirt'));
   assert.throws(()=>w.changeWardrobeItems(owner,target.id,[selected[0],{...selected[1],version:-1}],'shirt'));
   assert.equal(first().categoryKey,'knitwear');
   w.changeWardrobeItems(owner,target.id,selected,'shirt');
   assert.equal(first().categoryKey,'shirt');
   assert.throws(()=>w.changeWardrobeItems(owner,target.id,[{...selected[0],version:first().version},selected[1]]));
   assert.equal(first().name,'A');
   w.changeWardrobeItems(owner,target.id,selected.map(row=>({...row,version:row.version+1})));
   assert.throws(first);
  });
 }finally{closeDatabaseForRestore();rmSync(root,{recursive:true,force:true});}
});
