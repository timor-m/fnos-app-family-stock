import {recordRecycleEvent} from './trash.service';
import {createError} from 'h3';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile,readFile,unlink} from 'node:fs/promises';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {Jimp,JimpMime} from 'jimp';
import {getDatabase} from '../database/client';
import {getAppConfig} from '../utils/runtime-config';
import {pageWindow} from '../utils/pagination';
import {imageDimensions} from '../utils/image-dimensions';
import {locationIds,locationPathSql} from './location-tree.service';
import type {RequestUser} from '../utils/request-user';
import {wardrobeCategories,wardrobeCategory,wardrobeSeasons,wardrobeGenders,currentWardrobeSeason,type WardrobeProfile,type WardrobeItem,type WardrobeBrand,type WardrobeOutfit} from '../../shared/wardrobe';

export type WardrobeResource='profiles'|'items'|'brands'|'outfits';
const tables={profiles:'wardrobe_profiles',items:'wardrobe_items',brands:'wardrobe_brands',outfits:'wardrobe_outfits'} as const;
type Row=Record<string,any>;
const fail=(message:string,statusCode=400):never=>{throw createError({statusCode,statusMessage:message});};
export function wardrobeResource(value:unknown):WardrobeResource{if(typeof value!=='string'||!Object.hasOwn(tables,value))fail('衣橱接口不存在',404);return value as WardrobeResource;}
function text(value:unknown,label:string,max:number,required=false){if(value==null&&!required)return '';if(typeof value!=='string')fail(`${label}格式无效`);const result=value.trim();if(result.length>max||required&&!result)fail(`请填写${max}字以内的${label}`);return result;}
function gender(value:unknown){const result=value??'unisex';if(!wardrobeGenders.some(item=>item.value===result))fail('请选择有效的衣物风格');return result as WardrobeProfile['gender'];}
function seasons(value:unknown){if(value===undefined)return wardrobeSeasons.map(item=>item.value);if(!Array.isArray(value)||!value.length||value.some(item=>!wardrobeSeasons.some(season=>season.value===item)))fail('请至少选择一个有效季节');return wardrobeSeasons.map(item=>item.value).filter(item=>value.includes(item));}
function price(value:unknown){if(value==null||value==='')return null;if(typeof value!=='string'&&typeof value!=='number')fail('价格格式无效');const amount=String(value);if(!/^\d{1,9}(\.\d{1,2})?$/.test(amount))fail('价格最多保留两位小数');const [whole,decimal='']=amount.split('.');return Number(whole)*100+Number(decimal.padEnd(2,'0'));}
function tags(value:unknown){if(value===undefined)return [];if(!Array.isArray(value)||value.length>12)fail('标签最多 12 个');return [...new Set(value.map(tag=>text(tag,'标签',24,true)))];}
function checkVersion(row:Row,version:unknown){if(!Number.isInteger(version)||row.version!==version)fail('记录已更新，请刷新后重试',409);}
// Shared access requires both the owner and the viewer to remain in the selected family.
const visibleProfile=`(p.owner_user_id=? OR EXISTS(SELECT 1 FROM wardrobe_profile_shares s
 JOIN family_members viewer ON viewer.family_id=s.family_id AND viewer.user_id=?
 JOIN family_members owner ON owner.family_id=s.family_id AND owner.user_id=p.owner_user_id
 WHERE s.profile_id=p.id))`;
function access(user:RequestUser,resource:WardrobeResource,id:string,intent:'read'|'write'|'manage'='read'):Row{
 const db=getDatabase(),row=db.prepare(`SELECT * FROM ${tables[resource]} WHERE id=? AND deleted_at IS NULL`).get(id) as Row|undefined;
 if(!row)fail('衣橱记录不存在',404);
 const profile=db.prepare(`SELECT p.* FROM wardrobe_profiles p WHERE p.id=? AND p.deleted_at IS NULL AND ${visibleProfile}`).get(resource==='profiles'?id:row.profile_id,user.id,user.id) as Row|undefined;
 if(!profile)fail('衣橱记录不存在',404);
 if(profile.owner_user_id!==user.id&&intent!=='read'){
  if(intent==='manage')fail('仅档案所有者可以管理共享或删除档案',403);
  const share=db.prepare('SELECT mode FROM wardrobe_profile_shares WHERE profile_id=?').get(profile.id) as Row|undefined;
  if(share?.mode!=='collaborate')fail('此衣橱仅可查看',403);
 }
 return row;
}
function profilePublic(user:RequestUser,row:Row):WardrobeProfile{
 const db=getDatabase(),id=row.id;
 const share=db.prepare('SELECT s.mode,s.family_id AS familyId,f.name AS familyName FROM wardrobe_profile_shares s JOIN families f ON f.id=s.family_id WHERE s.profile_id=?').get(id) as Row|undefined;
 const owner=db.prepare('SELECT display_name FROM users WHERE id=?').get(row.owner_user_id) as Row;

 return {id,name:row.name,gender:row.gender,version:row.version,access:row.owner_user_id===user.id?'owner':share?.mode,ownerName:owner.display_name,sharing:share?{mode:share.mode,familyId:share.familyId,familyName:share.familyName}:{mode:'private',familyId:null,familyName:null},itemCount:Number((db.prepare('SELECT COUNT(*) n FROM wardrobe_items WHERE profile_id=? AND deleted_at IS NULL').get(id) as Row).n),brandCount:Number((db.prepare('SELECT COUNT(*) n FROM wardrobe_brands WHERE profile_id=? AND deleted_at IS NULL').get(id) as Row).n),outfitCount:Number((db.prepare('SELECT COUNT(*) n FROM wardrobe_outfits WHERE profile_id=? AND deleted_at IS NULL').get(id) as Row).n),totalPriceCents:Number((db.prepare('SELECT COALESCE(SUM(price_cents),0) n FROM wardrobe_items WHERE profile_id=? AND deleted_at IS NULL').get(id) as Row).n)};
}
const itemSelect=`SELECT i.*,CASE WHEN b.deleted_at IS NULL THEN b.name ELSE '品牌已在回收站' END AS brand_name,(SELECT COUNT(*) FROM wardrobe_outfit_items oi JOIN wardrobe_outfits wo ON wo.id=oi.outfit_id WHERE oi.item_id=i.id AND wo.deleted_at IS NULL) AS outfit_count FROM wardrobe_items i LEFT JOIN wardrobe_brands b ON b.id=i.brand_id`;
function itemPublic(user:RequestUser,row:Row):WardrobeItem{
 let locationName:string|null=null;
 if(row.location_id){
  const location=getDatabase().prepare(`SELECT l.family_id AS familyId,${locationPathSql('l')} AS name FROM locations l WHERE l.id=?`).get(row.location_id) as Row|undefined;
  if(location&&getDatabase().prepare('SELECT 1 FROM family_members WHERE family_id=? AND user_id=?').get(location.familyId,user.id))locationName=location.name;
 }
 return {kind:'item',id:row.id,profileId:row.profile_id,name:row.name,version:row.version,hasImage:Boolean(row.image_path),brandId:row.brand_id,brandName:row.brand_name??null,categoryKey:row.category_key,gender:row.gender,seasons:JSON.parse(row.seasons_json),priceCents:row.price_cents,size:row.size,locationId:row.location_id??null,locationName,storageNote:row.storage_note,notes:row.notes,tags:JSON.parse(row.tags_json),outfitCount:Number(row.outfit_count||0)};
}
function brandPublic(row:Row):WardrobeBrand{const aggregate=getDatabase().prepare('SELECT COUNT(*) n,COALESCE(SUM(price_cents),0) total FROM wardrobe_items WHERE brand_id=? AND profile_id=? AND deleted_at IS NULL').get(row.id,row.profile_id) as Row;return {kind:'brand',id:row.id,profileId:row.profile_id,name:row.name,version:row.version,hasImage:Boolean(row.image_path),itemCount:Number(aggregate.n),totalPriceCents:Number(aggregate.total)};}
function outfitPublic(user:RequestUser,row:Row):WardrobeOutfit{const items=(getDatabase().prepare(`${itemSelect} JOIN wardrobe_outfit_items oi ON oi.item_id=i.id WHERE oi.outfit_id=? AND i.profile_id=? AND i.deleted_at IS NULL ORDER BY oi.sort_order,i.id`).all(row.id,row.profile_id) as Row[]).map(row=>itemPublic(user,row));return {kind:'outfit',id:row.id,profileId:row.profile_id,name:row.name,version:row.version,notes:row.notes,seasons:JSON.parse(row.seasons_json),items,totalPriceCents:items.reduce((total,item)=>total+(item.priceCents||0),0)};}
function publicRecord(user:RequestUser,resource:WardrobeResource,row:Row){if(resource==='profiles')return profilePublic(user,row);if(resource==='brands')return brandPublic(row);if(resource==='outfits')return outfitPublic(user,row);return itemPublic(user,getDatabase().prepare(`${itemSelect} WHERE i.id=?`).get(row.id) as Row);}
export function getWardrobeRecord(user:RequestUser,resource:WardrobeResource,id:string){return publicRecord(user,resource,access(user,resource,id));}
export function listWardrobeProfiles(user:RequestUser){
 const db=getDatabase();
 if(!db.prepare('SELECT 1 FROM wardrobe_profiles WHERE owner_user_id=?').get(user.id))db.prepare('INSERT INTO wardrobe_profiles(id,owner_user_id,name)VALUES(?,?,?)').run(randomUUID(),user.id,'我的衣橱');
 return (db.prepare(`SELECT p.* FROM wardrobe_profiles p WHERE p.deleted_at IS NULL AND ${visibleProfile} ORDER BY (p.owner_user_id=?) DESC,p.created_at,p.id`).all(user.id,user.id,user.id) as Row[]).map(row=>profilePublic(user,row));
}
export type WardrobeQuery={profileId?:string;q?:string;sort?:string;page?:unknown;pageSize?:unknown;season?:string;category?:string;gender?:string;brandId?:string;locationId?:string};
export function listWardrobe(user:RequestUser,resource:Exclude<WardrobeResource,'profiles'>,query:WardrobeQuery){
 const profileId=query.profileId||'';access(user,'profiles',profileId);const db=getDatabase(),alias=resource==='items'?'i':'r',where=[`${alias}.profile_id=?`,`${alias}.deleted_at IS NULL`],args:Array<string|number>=[profileId];
 const q=(query.q||'').trim().toLowerCase().slice(0,200);
 if(q){where.push(`instr(lower(${alias}.name${resource==='items'?"||' '||coalesce(CASE WHEN b.deleted_at IS NULL THEN b.name END,'')||' '||i.size||' '||i.storage_note||' '||i.tags_json||' '||i.notes":resource==='outfits'?"||' '||r.notes":''}),?)>0`);args.push(q);}
 let resolvedSeason=query.season==='auto'?currentWardrobeSeason():query.season||'';
 if(resolvedSeason==='all')resolvedSeason='';
 if(resolvedSeason){if(!wardrobeSeasons.some(season=>season.value===resolvedSeason))fail('季节筛选无效');if(resource!=='brands'){where.push(`EXISTS(SELECT 1 FROM json_each(${alias}.seasons_json) WHERE value=?)`);args.push(resolvedSeason);}}
 if(resource==='items'){
  if(query.gender&&query.gender!=='all'){where.push('i.gender=?');args.push(gender(query.gender));}
  if(query.category){const parent=wardrobeCategories.find(item=>item.key===query.category);const keys=parent?parent.children.map(item=>item.key):wardrobeCategory(query.category)?[query.category]:[];if(!keys.length)fail('分类筛选无效');where.push(`i.category_key IN (${keys.map(()=>'?').join(',')})`);args.push(...keys);}
  if(query.brandId){access(user,'brands',query.brandId);where.push('i.brand_id=?');args.push(query.brandId);}
  if(query.locationId){
   const location=db.prepare('SELECT family_id AS familyId FROM locations WHERE id=?').get(query.locationId) as Row|undefined;
   if(!location||!db.prepare('SELECT 1 FROM family_members WHERE family_id=? AND user_id=?').get(location.familyId,user.id))fail('位置不存在或无权访问',404);
   const ids=locationIds(query.locationId);where.push(`i.location_id IN (${ids.map(()=>'?').join(',')})`);args.push(...ids);
  }
 }
 const from=resource==='items'?'wardrobe_items i LEFT JOIN wardrobe_brands b ON b.id=i.brand_id':`${tables[resource]} r`;
 const sort=query.sort||'created-desc';if(!['name-asc','name-desc','price-asc','price-desc','created-asc','created-desc'].includes(sort))fail('衣橱排序方式无效');
 const direction=sort.endsWith('-desc')?'DESC':'ASC';
 const price=resource==='items'?'i.price_cents':resource==='brands'?'COALESCE((SELECT SUM(wi.price_cents) FROM wardrobe_items wi WHERE wi.brand_id=r.id AND wi.profile_id=r.profile_id AND wi.deleted_at IS NULL),0)':'COALESCE((SELECT SUM(wi.price_cents) FROM wardrobe_outfit_items oi JOIN wardrobe_items wi ON wi.id=oi.item_id WHERE oi.outfit_id=r.id AND wi.profile_id=r.profile_id AND wi.deleted_at IS NULL),0)';
 const order=sort.startsWith('price-')?`sort_price IS NULL,sort_price ${direction},${alias}.name COLLATE NOCASE`:sort.startsWith('name-')?`${alias}.name COLLATE NOCASE ${direction}`:`julianday(${alias}.created_at) ${direction}`;
 const total=Number((db.prepare(`SELECT COUNT(*) n FROM ${from} WHERE ${where.join(' AND ')}`).get(...args) as Row).n),window=pageWindow(total,query.page,query.pageSize);
 const rows=db.prepare(`SELECT ${alias}.*,${sort.startsWith('price-')?price:'NULL'} AS sort_price${resource==='items'?",CASE WHEN b.deleted_at IS NULL THEN b.name ELSE '品牌已在回收站' END AS brand_name,(SELECT COUNT(*) FROM wardrobe_outfit_items oi JOIN wardrobe_outfits wo ON wo.id=oi.outfit_id WHERE oi.item_id=i.id AND wo.deleted_at IS NULL) AS outfit_count":''} FROM ${from} WHERE ${where.join(' AND ')} ORDER BY ${order},${alias}.id DESC LIMIT ? OFFSET ?`).all(...args,window.pageSize,window.offset) as Row[];
 const items=rows.map(row=>resource==='items'?itemPublic(user,row):resource==='brands'?brandPublic(row):outfitPublic(user,row));
 return {items,total,page:window.page,pageSize:window.pageSize,resolvedSeason};
}
/** Search owned and explicitly shared archives without page-local filters. */
export function searchWardrobeItems(user:RequestUser,q:string,page?:unknown){
 const db=getDatabase(),where=`p.deleted_at IS NULL AND i.deleted_at IS NULL AND ${visibleProfile} AND instr(lower(i.name||' '||coalesce(CASE WHEN b.deleted_at IS NULL THEN b.name END,'')||' '||i.size||' '||i.storage_note||' '||i.tags_json||' '||i.notes||' '||p.name),?)>0`,args=[user.id,user.id,q.trim().toLowerCase().slice(0,200)];
 const from='wardrobe_items i JOIN wardrobe_profiles p ON p.id=i.profile_id LEFT JOIN wardrobe_brands b ON b.id=i.brand_id';
 const total=Number((db.prepare(`SELECT COUNT(*) n FROM ${from} WHERE ${where}`).get(...args) as Row).n),window=pageWindow(total,page,10);
 const rows=db.prepare(`SELECT i.*,CASE WHEN b.deleted_at IS NULL THEN b.name ELSE '品牌已在回收站' END AS brand_name,p.name AS profile_name,(SELECT COUNT(*) FROM wardrobe_outfit_items oi JOIN wardrobe_outfits wo ON wo.id=oi.outfit_id WHERE oi.item_id=i.id AND wo.deleted_at IS NULL) AS outfit_count FROM ${from} WHERE ${where} ORDER BY i.updated_at DESC,i.id DESC LIMIT ? OFFSET ?`).all(...args,window.pageSize,window.offset) as Row[];
 return {items:rows.map(row=>({...itemPublic(user,row),profileName:row.profile_name})),total,page:window.page,pageSize:window.pageSize};
}
export function saveWardrobe(user:RequestUser,resource:WardrobeResource,body:Record<string,unknown>,id?:string){
 const db=getDatabase(),existing=id?access(user,resource,id,resource==='profiles'?'manage':'write'):null;if(existing)checkVersion(existing,body.version);
 const profileId=existing?.profile_id||text(body.profileId,'衣橱档案',128,resource!=='profiles');if(resource!=='profiles')access(user,'profiles',profileId,'write');
 const name=text(body.name,resource==='brands'?'品牌名称':resource==='profiles'?'档案名称':resource==='outfits'?'搭配名称':'衣物名称',80,true),newId=id||randomUUID();
 let sharing:{mode:string;familyId:string}|undefined;
 if(resource==='profiles'&&body.sharing!==undefined){
  if(!body.sharing||typeof body.sharing!=='object'||Array.isArray(body.sharing))fail('共享设置无效');
  const input=body.sharing as Record<string,unknown>,mode=String(input.mode);
  if(!['private','view','collaborate'].includes(mode))fail('共享方式无效');
  const familyId=mode==='private'?'':text(input.familyId,'共享家庭',128,true);
  if(familyId&&!db.prepare('SELECT 1 FROM family_members WHERE family_id=? AND user_id=?').get(familyId,user.id))fail('请选择自己已加入的家庭');
  sharing={mode,familyId};
 }
 let columns:string[],values:Array<string|number|null>;
 if(resource==='profiles'){columns=['name','gender'];values=[name,gender(body.gender)];}
 else if(resource==='brands'){columns=['name'];values=[name];}
 else if(resource==='outfits'){columns=['name','notes','seasons_json'];values=[name,text(body.notes,'搭配备注',2000),JSON.stringify(seasons(body.seasons))];}
 else{
  const categoryKey=text(body.categoryKey,'衣物分类',64,true);if(!wardrobeCategory(categoryKey))fail('请选择有效的衣物子分类');
  const brandId=text(body.brandId,'品牌',128)||null;if(brandId&&(existing?.brand_id===brandId?db.prepare('SELECT profile_id FROM wardrobe_brands WHERE id=?').get(brandId) as Row:access(user,'brands',brandId)).profile_id!==profileId)fail('品牌不属于当前衣橱');
  const locationId=text(body.locationId,'存放位置',128)||null;
  if(locationId&&existing?.location_id!==locationId){
   const location=db.prepare('SELECT family_id AS familyId FROM locations WHERE id=?').get(locationId) as Row|undefined;
   if(!location||!db.prepare('SELECT 1 FROM family_members WHERE family_id=? AND user_id=?').get(location.familyId,user.id))fail('位置不存在或无权选择',404);
  }
  columns=['name','category_key','brand_id','gender','seasons_json','price_cents','size','location_id','storage_note','notes','tags_json'];values=[name,categoryKey,brandId,gender(body.gender),JSON.stringify(seasons(body.seasons)),price(body.price),text(body.size,'尺码',40),locationId,text(body.storageNote,'存放说明',200),text(body.notes,'衣物备注',2000),JSON.stringify(tags(body.tags))];
 }
 let itemIds:string[]=[];
 if(resource==='outfits'){
  if(!Array.isArray(body.itemIds)||body.itemIds.length<1||body.itemIds.length>20)fail('每套搭配请选择 1–20 件衣物');itemIds=[...new Set(body.itemIds.map(value=>text(value,'衣物 ID',128,true)))];
  for(const itemId of itemIds)if(access(user,'items',itemId).profile_id!==profileId)fail('搭配只能引用当前衣橱的衣物');
 }
 db.exec('BEGIN IMMEDIATE');
 try{
  if(existing){const changed=db.prepare(`UPDATE ${tables[resource]} SET ${columns.map(column=>`${column}=?`).join(',')},version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?`).run(...values,newId,body.version as number);if(!changed.changes)fail('记录已更新，请刷新后重试',409);}
  else{const ownerColumn=resource==='profiles'?'owner_user_id':'profile_id';db.prepare(`INSERT INTO ${tables[resource]}(id,${ownerColumn},${columns.join(',')})VALUES(${Array(columns.length+2).fill('?').join(',')})`).run(newId,resource==='profiles'?user.id:profileId,...values);}
  if(sharing){db.prepare('DELETE FROM wardrobe_profile_shares WHERE profile_id=?').run(newId);if(sharing.mode!=='private')db.prepare('INSERT INTO wardrobe_profile_shares(profile_id,family_id,mode)VALUES(?,?,?)').run(newId,sharing.familyId,sharing.mode);}
  if(resource==='outfits'){db.prepare('DELETE FROM wardrobe_outfit_items WHERE outfit_id=? AND item_id IN (SELECT id FROM wardrobe_items WHERE deleted_at IS NULL)').run(newId);itemIds.forEach((itemId,index)=>db.prepare('INSERT INTO wardrobe_outfit_items(outfit_id,item_id,sort_order)VALUES(?,?,?)').run(newId,itemId,index));}
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');if(String(error).includes('UNIQUE constraint failed'))fail('当前衣橱中已存在同名记录',409);throw error;}
 return getWardrobeRecord(user,resource,newId);
}
function assetPath(path:string){if(!/^wardrobe\/(items|brands)\/[a-f0-9-]{36}\.(jpg|png)$/.test(path))fail('衣橱图片路径无效');return join(getAppConfig().storageDir,'images',path);}
function cleanupImage(path:string|null|undefined){if(path)try{unlinkSync(assetPath(path));}catch{}}
export function deleteWardrobe(user:RequestUser,resource:WardrobeResource,id:string,version:unknown){
 const db=getDatabase();db.exec('BEGIN IMMEDIATE');
 try{
  const result=archiveWardrobe(user,resource,id,version);
  db.exec('COMMIT');return result;
 }catch(error){db.exec('ROLLBACK');throw error;}
}

function archiveWardrobe(user:RequestUser,resource:WardrobeResource,id:string,version:unknown){
 const db=getDatabase();
  const row=access(user,resource,id,resource==='profiles'?'manage':'write');checkVersion(row,version);
  const archivedName=resource==='items'?row.name:`__deleted__${randomUUID()}`;
  const changed=db.prepare(`UPDATE ${tables[resource]} SET name=?,deleted_name=?,deleted_at=CURRENT_TIMESTAMP,deleted_by=?,trash_revision=trash_revision+1,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=? AND deleted_at IS NULL`).run(archivedName,row.name,user.id,id,version as number);
  if(!changed.changes)fail('记录已更新，请刷新后重试',409);
  const trash={kind:resource,id,revision:Number(row.trash_revision)+1};
  recordRecycleEvent(user,resource,id,'delete',{name:row.name,revision:trash.revision});
  return {deleted:true,trash};
}
export async function saveWardrobeImage(user:RequestUser,resource:'items'|'brands',id:string,data:Buffer,mime:string,version:number){
 const row=access(user,resource,id,'write');checkVersion(row,version);const logo=resource==='brands',limit=(logo?2:8)*1024**2;
 if(!data.length||data.length>limit)fail(`请选择 ${logo?2:8} MB 以内的 JPG 或 PNG`,413);
 const [width,height]=imageDimensions(data,mime);if(width<1||height<1||width>(logo?4096:8192)||height>(logo?4096:8192)||width*height>(logo?8:16)*1024**2)fail('图片尺寸过大，请压缩后重新选择');
 let buffer:Buffer;try{const image=await Jimp.read(data);const max=logo?256:1600;if(image.bitmap.width>max||image.bitmap.height>max)image.scaleToFit({w:max,h:max});buffer=logo?await image.getBuffer(JimpMime.png):await image.getBuffer(JimpMime.jpeg,{quality:82});}catch{fail('图片无法解码');}
 checkVersion(access(user,resource,id,'write'),version);const path=`wardrobe/${resource}/${randomUUID()}.${logo?'png':'jpg'}`,full=assetPath(path);await mkdir(join(getAppConfig().storageDir,'images','wardrobe',resource),{recursive:true});await writeFile(full,buffer,{flag:'wx',mode:0o600});
 try{access(user,resource,id,'write');if(!getDatabase().prepare(`UPDATE ${tables[resource]} SET image_path=?,image_sha256=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?`).run(path,createHash('sha256').update(buffer).digest('hex'),id,version).changes)fail('记录已更新，请刷新后重试',409);}catch(error){await unlink(full).catch(()=>{});throw error;}
 cleanupImage(row.image_path);return getWardrobeRecord(user,resource,id);
}
export function deleteWardrobeImage(user:RequestUser,resource:'items'|'brands',id:string,version:number){const row=access(user,resource,id,'write');checkVersion(row,version);if(!getDatabase().prepare(`UPDATE ${tables[resource]} SET image_path=NULL,image_sha256=NULL,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?`).run(id,version).changes)fail('记录已更新，请刷新后重试',409);cleanupImage(row.image_path);return getWardrobeRecord(user,resource,id);}
export async function readWardrobeImage(user:RequestUser,resource:'items'|'brands',id:string){const row=access(user,resource,id);if(!row.image_path)fail('图片不存在',404);const data=await readFile(assetPath(row.image_path)).catch(()=>fail('图片文件不存在',404));access(user,resource,id);return {data,mime:resource==='brands'?'image/png':'image/jpeg'};}


export function changeWardrobeItems(user: RequestUser, profileId:string, items: {id:string;version:unknown}[], categoryKey?:string) {
  if (categoryKey !== undefined && !wardrobeCategory(categoryKey)) fail('请选择有效的衣物分类');
  const db = getDatabase();
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const item of items) {
      const row = access(user,'items',item.id,'write');
      if (row.profile_id !== profileId) fail('所选衣物不属于当前档案',409);
      checkVersion(row,item.version);
      if (categoryKey === undefined) archiveWardrobe(user,'items',item.id,item.version);
      else db.prepare('UPDATE wardrobe_items SET category_key=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(categoryKey,item.id);
    }
    db.exec('COMMIT');
  } catch(error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
