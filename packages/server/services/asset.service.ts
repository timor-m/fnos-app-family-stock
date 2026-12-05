import {listMaintenance} from './maintenance.service';
import {createError} from 'h3';
import {getDatabase} from '../database/client';
import {createId} from '../utils/identifier';
import type {RequestUser} from '../utils/request-user';
import {assetToday,validAssetDate,warrantySummary,ownershipCost,elapsedUseDays,nextMaintenanceDate,deviceStatusLabels,type AssetInput,type DeviceStatus} from '../../shared/assets';

const fail=(message:string,statusCode=400):never=>{throw createError({statusCode,statusMessage:message});};
const text=(value:unknown,max=200)=>{if(value===null||value===undefined)return '';if(typeof value!=='string'||value.length>max)fail('设备资料格式或长度无效');return value.trim();};
const date=(value:unknown)=>{const v=text(value,10);if(v&&!validAssetDate(v))fail('设备日期格式无效');return v||null;};
type Batch={id:string;productId:string;familyId:string;name:string;brand:string|null;categoryKey:string;quantity:number;unit:string;locationId:string;storagePlaceId:string|null;locationName:string;storagePlaceName:string|null;purchasedAt:string|null;unitPrice:number|null;channel:string|null;status:string;version:number;coverImageId:string|null};
export type AssetRecord={batchId:string;originBatchId:string;managed:number;deviceNumber:string|null;serialNumber:string;startedAt:string|null;installationPosition:string;warrantyStart:string|null;warrantyUntil:string|null;warrantyProvider:string;warrantyNotes:string;deviceStatus:DeviceStatus;endedAt:string|null};
const assetColumns=`a.batch_id AS batchId,a.origin_batch_id AS originBatchId,a.managed,a.device_number AS deviceNumber,a.serial_number AS serialNumber,a.started_at AS startedAt,a.installation_position AS installationPosition,a.warranty_start AS warrantyStart,a.warranty_until AS warrantyUntil,a.warranty_provider AS warrantyProvider,a.warranty_notes AS warrantyNotes,a.device_status AS deviceStatus,a.ended_at AS endedAt`;
function requireBatch(user:RequestUser,batchId:string):Batch {
 const row=getDatabase().prepare(`SELECT b.id,b.product_id AS productId,p.family_id AS familyId,p.name,p.brand,p.cover_image_id AS coverImageId,c.system_key AS categoryKey,b.current_quantity AS quantity,b.unit,b.location_id AS locationId,b.storage_place_id AS storagePlaceId,l.name AS locationName,s.name AS storagePlaceName,b.purchased_at AS purchasedAt,b.unit_price AS unitPrice,b.channel,b.status,b.version FROM inventory_batches b JOIN products p ON p.id=b.product_id JOIN category_templates c ON c.id=p.category_id JOIN locations l ON l.id=b.location_id LEFT JOIN storage_places s ON s.id=b.storage_place_id JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=? WHERE b.id=? AND p.deleted_at IS NULL`).get(user.id,batchId) as Batch|undefined;
 if(!row)fail('物品不存在',404);return row;
}
export function assetForBatch(batchId:string) {return getDatabase().prepare(`SELECT ${assetColumns} FROM inventory_assets a WHERE a.batch_id=?`).get(batchId) as AssetRecord|undefined;}
function checkVersion(batch:Batch,value:unknown){if(!Number.isInteger(value)||value!==batch.version)fail('物品已变更，请刷新后重试',409);}
function event(batchId:string,action:string,detail:unknown,user:RequestUser){getDatabase().prepare('INSERT INTO asset_events(id,batch_id,action,detail_json,operator_user_id) VALUES(?,?,?,?,?)').run(createId('asset_event'),batchId,action,JSON.stringify(detail),user.id);}
function saveModel(productId:string,model:string) {
 const db=getDatabase(),previous=db.prepare('SELECT model FROM product_assets WHERE product_id=?').get(productId) as {model:string}|undefined;
 db.prepare('INSERT INTO product_assets(product_id,model) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET model=excluded.model').run(productId,model);
 if(previous?.model!==model)db.prepare('UPDATE products SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(productId);
}
function savePurchase(batch:Batch,body:Record<string,unknown>,startedAt:string|null) {
 const purchasedAt=date(body.purchasedAt),price=body.unitPrice===''||body.unitPrice===null||body.unitPrice===undefined?null:Number(body.unitPrice);
 if(price!==null&&(!Number.isFinite(price)||price<0))fail('购入价必须为非负数');
 if(purchasedAt&&startedAt&&startedAt<purchasedAt)fail('开始使用日期不能早于购买日期');
 const asset=assetForBatch(batch.id);
 if(asset?.endedAt&&((purchasedAt&&purchasedAt>asset.endedAt)||(startedAt&&startedAt>asset.endedAt)))fail('购买或启用日期不能晚于结束日期');
 getDatabase().prepare('UPDATE inventory_batches SET purchased_at=?,unit_price=?,channel=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(purchasedAt,price,text(body.channel),batch.id);
}
function touch(batchId:string){getDatabase().prepare('UPDATE inventory_batches SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(batchId);}
export function parseAssetInput(value:unknown):AssetInput|undefined {
 if(value===undefined||value===null)return undefined;
 if(typeof value!=='object'||Array.isArray(value))fail('设备资料格式无效');
 const body=value as Record<string,unknown>;
 if(body.managed!==undefined&&typeof body.managed!=='boolean')fail('单件设备管理设置无效');
 const warrantyStart=date(body.warrantyStart),warrantyUntil=date(body.warrantyUntil),startedAt=date(body.startedAt);
 if(warrantyStart&&warrantyUntil&&warrantyUntil<warrantyStart)fail('保修截止日不能早于起保日');
 if(startedAt&&startedAt>assetToday())fail('开始使用日期不能晚于今天');
 if(body.status!==undefined&&!['in_use','idle'].includes(String(body.status)))fail('初始设备状态无效');
 return {managed:body.managed===true,model:text(body.model),serialNumber:text(body.serialNumber),installationPosition:text(body.installationPosition),startedAt:startedAt||'',warrantyStart:warrantyStart||'',warrantyUntil:warrantyUntil||'',warrantyProvider:text(body.warrantyProvider),warrantyNotes:text(body.warrantyNotes,2000),status:body.status==='idle'?'idle':'in_use'};
}
function putAsset(batchId:string,origin:string,input:AssetInput,number:string|null) {
 getDatabase().prepare(`INSERT INTO inventory_assets(batch_id,origin_batch_id,managed,device_number,serial_number,started_at,installation_position,warranty_start,warranty_until,warranty_provider,warranty_notes,device_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id) DO UPDATE SET serial_number=excluded.serial_number,started_at=excluded.started_at,installation_position=excluded.installation_position,warranty_start=excluded.warranty_start,warranty_until=excluded.warranty_until,warranty_provider=excluded.warranty_provider,warranty_notes=excluded.warranty_notes`).run(batchId,origin,number?1:0,number,input.serialNumber,input.startedAt||null,input.installationPosition,input.warrantyStart||null,input.warrantyUntil||null,input.warrantyProvider,input.warrantyNotes,input.status);
}
// Called within the stock-in transaction; conversion of existing stock uses the explicit API below.
export function initializeStockAsset(user:RequestUser,batchId:string,input:AssetInput) {return configureAsset(user,batchId,input,true);}
function configureAsset(user:RequestUser,batchId:string,input:AssetInput,insideTransaction=false) {
 const db=getDatabase();if(!insideTransaction)db.exec('BEGIN IMMEDIATE');
 try {
  const batch=requireBatch(user,batchId),previous=assetForBatch(batchId);
  if(batch.categoryKey==='medicine'&&input.managed)fail('药品请使用药品生命周期管理');
  if(batch.status!=='active'||batch.quantity<=0)fail('历史物品不能转换管理方式',409);
  if(previous?.managed&&!input.managed)fail('已建立单件设备档案，不能直接改回数量管理',409);
  if(input.managed&&(!Number.isInteger(batch.quantity)||batch.quantity>1000))fail('单件管理需要整数数量，每次最多转换1000件');
  if(input.managed&&batch.quantity>1&&input.serialNumber)fail('多件设备请先统一创建，再分别填写序列号');
  if(input.startedAt&&batch.purchasedAt&&input.startedAt<batch.purchasedAt)fail('开始使用日期不能早于购买日期');
  saveModel(batch.productId,input.model);
  const ids:string[]=[];
  const total=input.managed&&!previous?.managed?batch.quantity:1;
  for(let i=0;i<total;i++){
   const id=i===0?batchId:createId('batch');
   if(i>0)db.prepare(`INSERT INTO inventory_batches(id,product_id,location_id,storage_place_id,current_quantity,unit,purchased_at,production_date,shelf_life_value,shelf_life_unit,expiration_date,unit_price,channel) SELECT ?,product_id,location_id,storage_place_id,1,unit,purchased_at,production_date,shelf_life_value,shelf_life_unit,expiration_date,unit_price,channel FROM inventory_batches WHERE id=?`).run(id,batchId);
   const number=previous?.deviceNumber||(input.managed?'DEV-'+createId('unit').slice(-12).toUpperCase():null);
   putAsset(id,previous?.originBatchId||batchId,input,number);
   if(input.managed)db.prepare('UPDATE inventory_assets SET managed=1,device_number=?,device_status=? WHERE batch_id=?').run(number,previous?.managed?previous.deviceStatus:input.status,id);
   event(id,input.managed&&!previous?.managed?'enable':'update',{before:previous||null,quantityBefore:batch.quantity,values:input},user);
   ids.push(id);
  }
  if(input.managed&&!previous?.managed)db.prepare('UPDATE inventory_batches SET current_quantity=1 WHERE id=?').run(batchId);
  else touch(batchId);
  if(!insideTransaction)db.exec('COMMIT');return {batchIds:ids};
 }catch(error){if(!insideTransaction)db.exec('ROLLBACK');throw error;}
}
export function getAssetDetail(user:RequestUser,batchId:string) {
 const batch=requireBatch(user,batchId),db=getDatabase();
 const model=(db.prepare('SELECT model FROM product_assets WHERE product_id=?').get(batch.productId) as {model:string}|undefined)?.model||'';
 const items=db.prepare(`SELECT ${assetColumns},b.version,b.purchased_at AS purchasedAt,b.unit_price AS unitPrice,b.channel,b.location_id AS locationId,b.storage_place_id AS storagePlaceId,l.name AS locationName,s.name AS storagePlaceName FROM inventory_assets a JOIN inventory_batches b ON b.id=a.batch_id JOIN locations l ON l.id=b.location_id LEFT JOIN storage_places s ON s.id=b.storage_place_id WHERE b.product_id=? ORDER BY a.managed DESC,b.created_at,b.id`).all(batch.productId) as unknown as Array<AssetRecord&{version:number;purchasedAt:string|null;unitPrice:number|null}>;
 return {batch,model,maintenance:listMaintenance(batchId),asset:assetForBatch(batchId)||null,items:items.map(item=>({...item,warranty:warrantySummary(item.warrantyStart,item.warrantyUntil),ownership:ownershipCost(item.purchasedAt,item.unitPrice,item.endedAt),elapsedUseDays:elapsedUseDays(item.startedAt,item.endedAt)})),events:db.prepare(`SELECT e.id,e.batch_id AS batchId,e.action,e.detail_json AS detailJson,e.occurred_at AS occurredAt,u.display_name AS operatorName FROM asset_events e JOIN users u ON u.id=e.operator_user_id JOIN inventory_batches b ON b.id=e.batch_id WHERE b.product_id=? ORDER BY e.rowid DESC LIMIT 100`).all(batch.productId)};
}
export function actOnAsset(user:RequestUser,batchId:string,body:Record<string,unknown>) {
 const db=getDatabase();db.exec('BEGIN IMMEDIATE');
 try {
  const batch=requireBatch(user,batchId);checkVersion(batch,body.version);
  if(body.action==='configure'){
   const input=parseAssetInput(body.asset);if(!input)fail('请填写设备或保修资料');
   if(input.managed&&!assetForBatch(batchId)?.managed&&body.confirmed!==true)fail('请确认将当前库存拆分为单件设备');
   if('purchasedAt' in body||'unitPrice' in body)savePurchase(batch,body,input.startedAt||null);
   const result=configureAsset(user,batchId,input,true);db.exec('COMMIT');return result;
  }
  const asset=assetForBatch(batchId);if(!asset?.managed)fail('请先开启单件设备管理',409);
  const before={batch,asset};
  if(['maintenance_save','maintenance_complete','maintenance_toggle'].includes(String(body.action))){
   if(['transferred','retired'].includes(asset.deviceStatus))fail('已结束使用的设备不能维护，请先纠正设备状态',409);
   const id=text(body.planId),previous=id?listMaintenance(batchId).find(plan=>plan.id===id):undefined;
   if(id&&!previous)fail('维护项目不存在',404);
   if(body.action==='maintenance_save'){
    const name=text(body.name),interval=Number(body.intervalValue),unit=text(body.intervalUnit),due=date(body.nextDue);
    if(!name||!due||!['days','months'].includes(unit)||!nextMaintenanceDate(due,interval,unit as 'days'|'months'))fail('请填写维护名称、有效周期和下次日期');
    if(previous?.lastCompletedAt&&due<=previous.lastCompletedAt)fail('下次维护日期必须晚于最近完成日期');
    if(db.prepare('SELECT 1 FROM asset_maintenance WHERE batch_id=? AND name=? AND id!=?').get(batchId,name,id))fail('已有同名维护项目，请编辑原项目');
    if(!id&&listMaintenance(batchId).length>=20)fail('每台设备最多记录20个维护项目');
    db.prepare(`INSERT INTO asset_maintenance(id,batch_id,name,interval_value,interval_unit,next_due) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,interval_value=excluded.interval_value,interval_unit=excluded.interval_unit,next_due=excluded.next_due`).run(id||createId('maintenance'),batchId,name,interval,unit,due);
   }else{
    if(!previous)fail('请先选择维护项目');
    if(body.action==='maintenance_toggle'){
     if(typeof body.enabled!=='boolean'||body.enabled===previous.enabled)fail('维护启用状态无效');
     db.prepare('UPDATE asset_maintenance SET enabled=? WHERE id=?').run(body.enabled?1:0,id);
    }else{
     if(!previous.enabled)fail('此维护项目已停用');
     if(body.confirmed!==true)fail('请确认已完成维护');
     const completed=date(body.completedAt);
     if(!completed||completed>assetToday()||(previous.lastCompletedAt&&completed<=previous.lastCompletedAt)||(batch.purchasedAt&&completed<batch.purchasedAt))fail('完成日期不能晚于今天、早于购买日期或不晚于最近完成日期');
     const nextDue=nextMaintenanceDate(completed,previous.intervalValue,previous.intervalUnit);
     db.prepare('UPDATE asset_maintenance SET last_completed_at=?,next_due=? WHERE id=?').run(completed,nextDue,id);
    }
   }
   touch(batchId);
   const next=listMaintenance(batchId);
   event(batchId,String(body.action),{before:previous||null,after:next.find(plan=>plan.id===id)||next.find(plan=>plan.name===text(body.name)),completedAt:body.completedAt||null,notes:text(body.notes,1000)},user);
   db.exec('COMMIT');return {batchId};
  }else if(body.action==='status'){
   const status=text(body.status) as DeviceStatus;
   if(!['in_use','idle','transferred','retired'].includes(status))fail('设备状态无效');
   if(status===asset.deviceStatus)fail('设备状态没有变化');
   if(body.confirmed!==true)fail('请确认设备状态变更');
   const terminal=['transferred','retired'].includes(status),endedAt=terminal?date(body.endedAt)||assetToday():null;
   if(endedAt&&(endedAt>assetToday()||(batch.purchasedAt&&endedAt<batch.purchasedAt)||(asset.startedAt&&endedAt<asset.startedAt)))fail('结束日期不能早于购买或启用日期，也不能晚于今天');
   const quantity=terminal?0:1,difference=quantity-batch.quantity;
   db.prepare('UPDATE inventory_assets SET device_status=?,ended_at=? WHERE batch_id=?').run(status,endedAt,batchId);
   db.prepare('UPDATE inventory_batches SET current_quantity=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(quantity,terminal?(status==='retired'?'discarded':'depleted'):'active',batchId);
   if(difference)db.prepare(`INSERT INTO inventory_transactions(id,family_id,product_id,batch_id,transaction_type,quantity,unit,from_location_id,reason,operator_user_id) VALUES(?,?,?,?,'adjust',?,?,?,?,?)`).run(createId('txn'),batch.familyId,batch.productId,batchId,difference,batch.unit,batch.locationId,'设备状态：'+deviceStatusLabels[status]+(text(body.reason,500)?'；'+text(body.reason,500):''),user.id);
  }else if(body.action==='move'){
   if(['transferred','retired'].includes(asset.deviceStatus))fail('已结束使用的设备不能移动',409);
   const locationId=text(body.locationId),placeId=text(body.storagePlaceId)||null;
   if(!db.prepare('SELECT 1 FROM locations WHERE id=? AND family_id=?').get(locationId,batch.familyId))fail('目标地点不存在',404);
   if(placeId&&!db.prepare('SELECT 1 FROM storage_places WHERE id=? AND location_id=?').get(placeId,locationId))fail('目标存放位置不存在',404);
   if(locationId===batch.locationId&&placeId===batch.storagePlaceId)fail('存放位置没有变化');
   db.prepare('UPDATE inventory_batches SET location_id=?,storage_place_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(locationId,placeId,batchId);
   for(const type of ['transfer_out','transfer_in'])db.prepare('INSERT INTO inventory_transactions(id,family_id,product_id,batch_id,transaction_type,quantity,unit,from_location_id,to_location_id,reason,operator_user_id) VALUES(?,?,?,?,?,1,?,?,?,?,?)').run(createId('txn'),batch.familyId,batch.productId,batchId,type,batch.unit,batch.locationId,locationId,'移动设备 '+asset.deviceNumber,user.id);
  }else if(body.action==='update'){
   const input=parseAssetInput(body.asset);if(!input||!input.managed)fail('设备资料无效');
   savePurchase(batch,body,input.startedAt||null);
   putAsset(batchId,asset.originBatchId,input,asset.deviceNumber);
   saveModel(batch.productId,input.model);
  }else fail('设备操作无效');
  event(batchId,text(body.action),{before,after:{batch:requireBatch(user,batchId),asset:assetForBatch(batchId)},reason:text(body.reason,500)},user);
  db.exec('COMMIT');return {batchId};
 }catch(error){db.exec('ROLLBACK');throw error;}
}


export function getAssetSummary(batchId:string) {
 const db=getDatabase(),asset=assetForBatch(batchId);
 if(!asset)return null;
 const row=db.prepare('SELECT p.model FROM product_assets p JOIN inventory_batches b ON b.product_id=p.product_id WHERE b.id=?').get(batchId) as {model:string}|undefined;
 const next=asset.managed&&['in_use','idle'].includes(asset.deviceStatus)?listMaintenance(batchId).find(plan=>plan.enabled):null;
 return {...asset,managed:Boolean(asset.managed),model:row?.model||'',nextMaintenance:next?{id:next.id,name:next.name,nextDue:next.nextDue,daysRemaining:next.daysRemaining}:null,warranty:warrantySummary(asset.warrantyStart,asset.warrantyUntil)};
}
export function assetReminders(user:RequestUser,familyId:string,locationId?:string) {
 const db=getDatabase();
 return (db.prepare(`SELECT a.batch_id AS batchId,a.device_number AS deviceNumber,a.warranty_until AS warrantyUntil,a.warranty_start AS warrantyStart,p.id AS productId,p.name,b.current_quantity AS quantity,b.unit,l.name AS locationName,s.name AS storagePlaceName FROM inventory_assets a JOIN inventory_batches b ON b.id=a.batch_id JOIN products p ON p.id=b.product_id JOIN locations l ON l.id=b.location_id LEFT JOIN storage_places s ON s.id=b.storage_place_id JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=? WHERE p.family_id=? AND p.deleted_at IS NULL AND b.status='active' AND b.current_quantity>0 AND a.device_status IN ('in_use','idle') AND (? IS NULL OR b.location_id=?)`).all(user.id,familyId,locationId||null,locationId||null) as Array<{batchId:string;deviceNumber:string|null;warrantyUntil:string|null;warrantyStart:string|null;productId:string;name:string;quantity:number;unit:string;locationName:string;storagePlaceName:string|null}>).map(row=>({...row,...warrantySummary(row.warrantyStart,row.warrantyUntil)})).filter(row=>row.state==='expiring');
}

export function pendingWarrantyPushes(familyIds:string[]) {
 const db=getDatabase(),today=assetToday();
 const cache=db.prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='asset.warranty-push'").get() as {value:string}|undefined;
 const sent=JSON.parse(cache?.value||'{}') as Record<string,string>;
 return (db.prepare(`SELECT a.batch_id AS batchId,a.device_number AS deviceNumber,a.warranty_until AS warrantyUntil,p.name,f.name AS familyName,l.name AS locationName FROM inventory_assets a JOIN inventory_batches b ON b.id=a.batch_id JOIN products p ON p.id=b.product_id JOIN families f ON f.id=p.family_id JOIN locations l ON l.id=b.location_id WHERE p.deleted_at IS NULL AND b.status='active' AND b.current_quantity>0 AND a.device_status IN ('in_use','idle') AND a.warranty_until>=? AND a.warranty_until<=date(?,'+30 days') AND (a.warranty_start IS NULL OR a.warranty_start<=?) ${familyIds.length?`AND p.family_id IN (${familyIds.map(()=>'?').join(',')})`:''} ORDER BY a.warranty_until,a.batch_id`).all(today,today,today,...familyIds) as Array<{batchId:string;deviceNumber:string|null;warrantyUntil:string;name:string;familyName:string;locationName:string}>).filter(item=>sent[item.batchId]!==item.warrantyUntil).slice(0,8);
}
export function markWarrantyPushesSent(items:Array<{batchId:string;warrantyUntil:string}>) {
 if(!items.length)return;
 const db=getDatabase();
 const row=db.prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='asset.warranty-push'").get() as {value:string}|undefined;
 const sent=JSON.parse(row?.value||'{}') as Record<string,string>;
 for(const item of items)sent[item.batchId]=item.warrantyUntil;
 db.prepare("INSERT INTO app_settings(setting_key,value_json) VALUES('asset.warranty-push',?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json").run(JSON.stringify(sent));
}
