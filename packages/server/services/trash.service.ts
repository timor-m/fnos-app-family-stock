import {restoreDocument} from './document.service';
import {createError} from 'h3';
import {createId} from '../utils/identifier';
import {getDatabase} from '../database/client';
import {pageWindow} from '../utils/pagination';
import type {RequestUser} from '../utils/request-user';
import {trashKinds,type TrashEntry,type TrashKind} from '../../shared/trash';

const tables={profiles:'wardrobe_profiles',items:'wardrobe_items',brands:'wardrobe_brands',outfits:'wardrobe_outfits'} as const;
const fail=(message:string,statusCode=400):never=>{throw createError({statusCode,statusMessage:message});};
export function recordRecycleEvent(user:RequestUser,kind:TrashKind,id:string,action:'delete'|'restore',detail:unknown){
 getDatabase().prepare('INSERT INTO recycle_events(id,resource_type,resource_id,action,detail_json,operator_user_id) VALUES(?,?,?,?,?,?)').run(createId('recycle'),kind,id,action,JSON.stringify(detail),user.id);
}
// Restoration follows current permissions, including both members of a shared wardrobe.
const wardrobeWrite=`(p.owner_user_id=? OR (p.deleted_at IS NULL AND EXISTS(SELECT 1 FROM wardrobe_profile_shares s
 JOIN family_members viewer ON viewer.family_id=s.family_id AND viewer.user_id=?
 JOIN family_members owner ON owner.family_id=s.family_id AND owner.user_id=p.owner_user_id
 WHERE s.profile_id=p.id AND s.mode='collaborate')))`;
const inventoryEntries=`SELECT p.id,'inventory' kind,p.name,p.deleted_at deletedAt,u.display_name deletedByName,p.trash_revision revision,f.name sourceName,
 CASE WHEN EXISTS(SELECT 1 FROM inventory_assets a JOIN inventory_batches b ON b.id=a.batch_id WHERE b.product_id=p.id AND a.managed=1) THEN '设备' ELSE c.name END categoryName,
 (SELECT COUNT(*) FROM inventory_batches b WHERE b.product_id=p.id) batchCount,
 EXISTS(SELECT 1 FROM products other WHERE other.family_id=p.family_id AND other.id!=p.id AND other.deleted_at IS NULL AND p.barcode IS NOT NULL AND other.barcode=p.barcode) barcodeConflict
 FROM products p JOIN families f ON f.id=p.family_id JOIN category_templates c ON c.id=p.category_id
 JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=? LEFT JOIN users u ON u.id=p.deleted_by WHERE p.deleted_at IS NOT NULL`;
export function listTrash(user:RequestUser,query:{scope?:unknown;q?:unknown;page?:unknown}={}){
 const scope=query.scope||'all';if(!['all','inventory','wardrobe','documents'].includes(String(scope)))fail('回收站筛选无效');
 const q=typeof query.q==='string'?query.q.trim().toLowerCase().slice(0,200):'';
 const sections:string[]=[],args:string[]=[];
 if(scope==='all'||scope==='inventory'){sections.push(inventoryEntries);args.push(user.id);}
 if(scope==='all'||scope==='wardrobe')for(const kind of ['profiles','items','brands','outfits'] as const){
  const profile=kind==='profiles',join=profile?'':'JOIN wardrobe_profiles p ON p.id=r.profile_id';
  sections.push(`SELECT ${profile?'p':'r'}.id,'${kind}' kind,COALESCE(${profile?'p':'r'}.deleted_name,${profile?'p':'r'}.name) name,${profile?'p':'r'}.deleted_at deletedAt,u.display_name deletedByName,${profile?'p':'r'}.trash_revision revision,
   ${profile?"'个人衣橱'":"p.name"} sourceName,'${{profiles:'衣橱档案',items:'衣物',brands:'品牌',outfits:'搭配'}[kind]}' categoryName,0 batchCount,0 barcodeConflict
   FROM ${tables[kind]} ${profile?'p':'r'} ${join} LEFT JOIN users u ON u.id=${profile?'p':'r'}.deleted_by
   WHERE ${profile?'p':'r'}.deleted_at IS NOT NULL AND ${profile?'p.owner_user_id=?':`p.deleted_at IS NULL AND ${wardrobeWrite}`}`);
  args.push(...(profile?[user.id]:[user.id,user.id]));
 }
 if(scope==='all'||scope==='documents'){
  sections.push(`SELECT d.id,'documents' kind,d.name,d.deleted_at deletedAt,u.display_name deletedByName,d.trash_revision revision,p.name sourceName,'家庭证照' categoryName,0 batchCount,0 barcodeConflict
   FROM documents d JOIN document_profiles p ON p.id=d.profile_id LEFT JOIN users u ON u.id=d.deleted_by WHERE d.deleted_at IS NOT NULL AND p.owner_user_id=?`);args.push(user.id);
 }
 const cte=`WITH entries AS (${sections.join(' UNION ALL ')})`,where="WHERE (?='' OR instr(lower(name||' '||sourceName||' '||categoryName),?)>0)",params=[...args,q,q];
 const db=getDatabase(),total=Number((db.prepare(`${cte} SELECT COUNT(*) n FROM entries ${where}`).get(...params) as {n:number}).n);
 const {offset,...pagination}=pageWindow(total,query.page);
 const items=db.prepare(`${cte} SELECT * FROM entries ${where} ORDER BY deletedAt DESC,kind,id LIMIT ? OFFSET ?`).all(...params,pagination.pageSize,offset).map(row=>({...row,barcodeConflict:Boolean(row.barcodeConflict)})) as TrashEntry[];
 return {...pagination,items};
}
export function restoreTrash(user:RequestUser,body:Record<string,unknown>){
 const kind=body.kind as TrashKind,id=typeof body.id==='string'?body.id:'';
 if(!trashKinds.includes(kind)||!id||!Number.isInteger(body.revision))fail('恢复参数无效');
 if(kind==='documents')return restoreDocument(user,body);
 const db=getDatabase();db.exec('BEGIN IMMEDIATE');
 try{
  let row:Record<string,any>|undefined;
  if(kind==='inventory')row=db.prepare(`SELECT p.* FROM products p JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=? WHERE p.id=?`).get(user.id,id);
  else{
   row=db.prepare(`SELECT * FROM ${tables[kind]} WHERE id=?`).get(id);
   if(row){
    const profileId=kind==='profiles'?id:row.profile_id;
    const allowed=db.prepare(`SELECT p.* FROM wardrobe_profiles p WHERE p.id=? AND ${kind==='profiles'?'p.owner_user_id=?':wardrobeWrite}`).get(profileId,...(kind==='profiles'?[user.id]:[user.id,user.id]));
    if(!allowed)row=undefined;
    else if(kind!=='profiles'&&allowed.deleted_at)fail('请先从回收站恢复所属衣橱档案',409);
   }
  }
  if(!row)fail('回收站记录不存在或已无恢复权限',404);
  if(!row.deleted_at||row.trash_revision!==body.revision)fail('记录已恢复或再次变动，请刷新回收站',409);
  const originalName=kind==='inventory'?row.name:row.deleted_name||row.name;
  const name=body.name===undefined?originalName:body.name;
  if(typeof name!=='string'||!name.trim()||name.trim().length>80)fail('请填写80字以内的恢复名称');
  const recoveredName=name.trim();
  let barcodeCleared=false;
  if(kind==='inventory'){
   const conflict=row.barcode&&db.prepare('SELECT 1 FROM products WHERE family_id=? AND barcode=? AND deleted_at IS NULL AND id!=?').get(row.family_id,row.barcode,id);
   if(conflict&&body.clearBarcode!==true)fail('已有物品使用相同条码，请确认以无条码恢复；不会合并或覆盖现有库存',409);
   barcodeCleared=Boolean(conflict&&body.clearBarcode===true);
   db.prepare('UPDATE products SET name=?,barcode=?,deleted_at=NULL,deleted_by=NULL,trash_revision=trash_revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(recoveredName,conflict?null:row.barcode,id);
  }else{
   const unique=kind==='profiles'?'owner_user_id':kind==='items'?null:'profile_id';
   if(unique&&db.prepare(`SELECT 1 FROM ${tables[kind]} WHERE ${unique}=? AND name=? AND id!=?`).get(row[unique],recoveredName,id))fail('已有同名记录，请修改恢复名称后重试，不会覆盖现有记录',409);
   db.prepare(`UPDATE ${tables[kind]} SET name=?,deleted_at=NULL,deleted_by=NULL,deleted_name=NULL,trash_revision=trash_revision+1,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(recoveredName,id);
  }
  recordRecycleEvent(user,kind,id,'restore',{name:recoveredName,originalName,revision:body.revision,barcodeCleared});
  db.exec('COMMIT');return {restored:true,kind,id};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
