import {locationPathSql} from './location-tree.service';
import {createError} from 'h3';
import {getDatabase} from '../database/client';
import {createId} from '../utils/identifier';
import type {RequestUser} from '../utils/request-user';
import {applyStockOperation} from './inventory.service';
import {emptyMedicineProfile, packageExpiry, type MedicineProfile, type MedicinePackage} from '../../shared/medicine';

type Batch = {id:string; productId:string; specification:string|null; brand:string|null; familyId:string; quantity:number; unit:string; expirationDate:string|null; batchNumber:string|null; status:string; locationId:string; locationName:string; storagePlaceName:string|null; coverImageId:string|null};
type Lot = {batchId:string; originBatchId:string; batchNumber:string; unitsPerStock:number; baseUnit:string};
type Pack = Omit<MedicinePackage,'expiry'|'expiryState'|'unit'>;
const fail = (message:string, statusCode=400):never => {throw createError({statusCode,statusMessage:message});};
const round = (value:number) => Number(value.toFixed(9));
const today = () => new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
function number(value:unknown, name:string, maximum=1e9) {
  if (!['number','string'].includes(typeof value) || value === '') return fail(`${name}无效`);
  const result = Number(value);
  if (!Number.isFinite(result) || result <= 0 || result > maximum) return fail(`${name}无效`);
  return result;
}
function text(value:unknown, limit=200) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > limit) return fail('文字内容格式或长度无效');
  return value.trim();
}
function date(value:unknown) {
  const result = text(value,10);
  const parsed = new Date(`${result}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==result || result>today()) return fail('请填写真实且不晚于今天的开封日期');
  return result;
}
function batchFor(user:RequestUser, batchId:string):Batch {
  const result = getDatabase().prepare(`SELECT b.id,p.id AS productId,p.specification,p.brand,p.family_id AS familyId,b.current_quantity AS quantity,b.unit,
    b.expiration_date AS expirationDate,b.medicine_batch_number AS batchNumber,b.status,b.location_id AS locationId,${locationPathSql('l')} AS locationName,NULL AS storagePlaceName,p.cover_image_id AS coverImageId
    FROM inventory_batches b JOIN products p ON p.id=b.product_id JOIN category_templates c ON c.id=p.category_id
    JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=? JOIN locations l ON l.id=b.location_id

    WHERE b.id=? AND c.system_key='medicine' AND p.deleted_at IS NULL`).get(user.id,batchId) as Batch|undefined;
  if (!result) return fail('药品批次不存在',404);
  return result;
}
function lotFor(batchId:string) {
  return getDatabase().prepare(`SELECT batch_id AS batchId,origin_batch_id AS originBatchId,batch_number AS batchNumber,
    units_per_stock AS unitsPerStock,base_unit AS baseUnit FROM medicine_lots WHERE batch_id=?`).get(batchId) as Lot|undefined;
}
function packsFor(batchId:string) {
  return getDatabase().prepare(`SELECT id,batch_id AS batchId,parent_id AS parentId,label,quantity,seal_state AS sealState,
    opened_at AS openedAt,opened_days AS openedDays,status FROM medicine_packages WHERE batch_id=? ORDER BY
    CASE WHEN status='active' AND seal_state='opened' THEN 0 WHEN status='active' THEN 1 ELSE 2 END,rowid`).all(batchId) as Pack[];
}
function event(batchId:string, packId:string|null, type:string, detail:Record<string,unknown>, user:RequestUser) {
  getDatabase().prepare(`INSERT INTO medicine_events(id,batch_id,package_id,event_type,detail_json,operator_user_id) VALUES(?,?,?,?,?,?)`)
    .run(createId('med-event'),batchId,packId,type,JSON.stringify(detail),user.id);
}
export function getMedicineLifecycle(user:RequestUser,batchId:string) {
  const db=getDatabase(); const batch=batchFor(user,batchId); const lot=lotFor(batchId);
  const profileRow=db.prepare('SELECT data_json AS data FROM medicine_profiles WHERE product_id=?').get(batch.productId) as {data:string}|undefined;
  const ingredients=(db.prepare('SELECT ingredients FROM products WHERE id=?').get(batch.productId) as {ingredients:string|null}).ingredients;
  const profile={...emptyMedicineProfile(),ingredients:ingredients||'',...JSON.parse(profileRow?.data||'{}')} as MedicineProfile;
  const packages=packsFor(batchId).map(pack=>({...pack,unit:lot?.baseUnit||batch.unit,...packageExpiry(batch.expirationDate,pack,today())}));
  const events=db.prepare(`SELECT e.id,p.label AS packageLabel,e.event_type AS type,e.detail_json AS detail,e.occurred_at AS occurredAt,u.display_name AS operatorName
    FROM medicine_events e JOIN users u ON u.id=e.operator_user_id LEFT JOIN medicine_packages p ON p.id=e.package_id WHERE e.batch_id=? OR e.package_id IN (SELECT id FROM medicine_packages WHERE batch_id=?) ORDER BY e.rowid DESC`).all(batchId,batchId) as Array<{id:string;type:string;detail:string;occurredAt:string;operatorName:string}>;
  const entries=db.prepare(`SELECT t.id,'stock_in' AS type,NULL AS packageLabel,t.occurred_at AS occurredAt,u.display_name AS operatorName,t.quantity,t.unit
    FROM inventory_transactions t JOIN users u ON u.id=t.operator_user_id WHERE t.batch_id=? AND t.transaction_type='stock_in' ORDER BY t.rowid DESC`).all(lot?.originBatchId||batchId) as Array<{id:string;type:string;packageLabel:null;occurredAt:string;operatorName:string;quantity:number;unit:string}>;
  const birth=entries.map(({quantity,unit,...row})=>({...row,detail:{quantity,unit}}));
  const images=batch.coverImageId ? db.prepare(`SELECT m.id,m.image_role AS role FROM media_assets m JOIN intake_drafts d ON d.id=m.intake_id WHERE m.intake_id=(SELECT intake_id FROM media_assets WHERE id=?) AND d.family_id=?`).all(batch.coverImageId,batch.familyId) : [];
  return {batch,lot:lot||null,profile,packages,events:[...events.map(row=>({...row,detail:JSON.parse(row.detail)})),...birth],images};
}
export function actOnMedicine(user:RequestUser,batchId:string,body:Record<string,unknown>) {
  const db=getDatabase(); db.exec('BEGIN IMMEDIATE');
  try {
    const batch=batchFor(user,batchId); const lot=lotFor(batchId); const action=body.action;
    if (action==='profile') {
      const profile=emptyMedicineProfile();
      const value=body.profile;
      if (!value || typeof value!=='object' || Array.isArray(value)) fail('药品资料格式无效');
      for (const key of Object.keys(profile) as (keyof MedicineProfile)[]) profile[key]=text((value as Record<string,unknown>)[key],key==='instructions'?10000:2000);
      db.prepare(`INSERT INTO medicine_profiles(product_id,data_json) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET data_json=excluded.data_json`).run(batch.productId,JSON.stringify(profile));
      event(batchId,null,'profile',{},user);
    } else if (action==='setup') {
      if (lot || batch.status!=='active' || batch.quantity<=0) fail('此批次已确认包装或已经结束，请刷新后重试',409);
      const count=number(body.packageCount,'实际包装数',1000);
      if (!Number.isInteger(count)) fail('实际包装数必须为整数');
      const ratio=number(body.unitsPerStock,'每库存单位包含数量',1000000);
      const baseUnit=text(body.baseUnit,12); const kind=text(body.packageKind,30);
      if (!baseUnit || !kind) fail('请填写包装名称和使用单位');
      const perPackage=round(batch.quantity*ratio/count);
      if (perPackage<=0 || perPackage>1e9 || Math.abs(perPackage*count-batch.quantity*ratio)>1e-7) fail('包装数量无法精确分配，请调整数量');
      const quantities=body.packageQuantities===undefined?Array.from({length:count},()=>perPackage):body.packageQuantities;
      if(!Array.isArray(quantities)||quantities.length!==count)fail('请填写每个包装的实际剩余量');
      const actual=(quantities as unknown[]).map(value=>number(value,'包装剩余量'));
      if(Math.abs(actual.reduce((sum,value)=>sum+value,0)-batch.quantity*ratio)>1e-7)fail('各包装剩余量之和必须等于当前库存总量');
      db.prepare('INSERT INTO medicine_lots(batch_id,origin_batch_id,batch_number,units_per_stock,base_unit) VALUES(?,?,?,?,?)')
        .run(batchId,batchId,text(body.batchNumber),ratio,baseUnit);
      for(let index=0;index<count;index++) db.prepare('INSERT INTO medicine_packages(id,batch_id,label,quantity) VALUES(?,?,?,?)')
        .run(createId('med-pack'),batchId,`${kind} ${index+1}`,actual[index]);
      event(batchId,null,'setup',{count,ratio,baseUnit,kind},user);
    } else {
      if (!lot) fail('请先确认本批药品的实际包装');
      const pack=packsFor(batchId).find(row=>row.id===body.packageId);
      if (!pack || pack.status!=='active' || pack.quantity<=0) fail('此包装不存在或已经结束',409);
      const quantity=action==='use'||action==='split' ? number(body.quantity,'数量') : pack.quantity;
      if (quantity>pack.quantity) fail('数量不能超过该包装的剩余量',409);
      if (action==='seal') {
        if (!['unknown','sealed'].includes(pack.sealState)) fail('已开封包装不能改为未开封',409);
        db.prepare("UPDATE medicine_packages SET seal_state='sealed' WHERE id=?").run(pack.id);
        event(batchId,pack.id,'seal',{},user);
      } else if (action==='open') {
        if (pack.sealState==='opened' && !text(body.reason)) fail('修改开封记录请填写核对原因');
        const openedAt=body.openedAt==null||body.openedAt===''?null:date(body.openedAt);
        const days=body.openedDays==null||body.openedDays===''?null:number(body.openedDays,'开封后期限',100000);
        if (days!==null && !Number.isInteger(days)) fail('开封后期限请填写整数天');
        db.prepare("UPDATE medicine_packages SET seal_state='opened',opened_at=?,opened_days=? WHERE id=?").run(openedAt,days,pack.id);
        event(batchId,pack.id,pack.sealState==='opened'?'correct_opening':'open',{openedAt,openedDays:days,previousOpenedAt:pack.openedAt,previousDays:pack.openedDays,reason:text(body.reason)},user);
      } else if (action==='split') {
        if (quantity===pack.quantity) fail('拆分数量应小于剩余量；整包装无需拆分');
        const label=text(body.label,60); if (!label) fail('请填写新包装名称');
        const id=createId('med-pack');
        db.prepare('UPDATE medicine_packages SET quantity=? WHERE id=?').run(round(pack.quantity-quantity),pack.id);
        db.prepare(`INSERT INTO medicine_packages(id,batch_id,parent_id,label,quantity,seal_state,opened_at,opened_days) VALUES(?,?,?,?,?,?,?,?)`)
          .run(id,batchId,pack.id,label,quantity,pack.sealState,pack.openedAt,pack.openedDays);
        event(batchId,pack.id,'split',{quantity,newPackageId:id,label},user);
      } else if (action==='use'||action==='discard'||action==='move') {
        const reason=text(body.reason,200);
        if (action==='discard' && !reason) fail('请填写丢弃原因');
        if (action==='use') {
          if (body.opening) {
            if (pack.sealState==='opened' || typeof body.opening!=='object' || Array.isArray(body.opening)) fail('开封信息无效');
            const opening=body.opening as Record<string,unknown>;
            const openedAt=opening.openedAt==null||opening.openedAt===''?null:date(opening.openedAt);
            const days=opening.openedDays==null||opening.openedDays===''?null:number(opening.openedDays,'开封后期限',100000);
            if (days!==null && !Number.isInteger(days)) fail('开封后期限请填写整数天');
            db.prepare("UPDATE medicine_packages SET seal_state='opened',opened_at=?,opened_days=? WHERE id=?").run(openedAt,days,pack.id);
            event(batchId,pack.id,'open',{openedAt,openedDays:days},user);
            pack.sealState='opened'; pack.openedAt=openedAt; pack.openedDays=days;
          }
          const state=packageExpiry(batch.expirationDate,pack,today());
          if (state.expiryState==='expired') fail('该包装已过期，请使用清理操作',409);
          // A known packaging expiry remains binding when opening metadata is incomplete.
          if (batch.expirationDate && batch.expirationDate<today()) fail('该批药品已过期，请使用清理操作',409);
          if ((state.expiryState==='unknown'||pack.sealState==='unknown'||pack.sealState==='sealed') && body.confirmed!==true) fail('请核对包装状态、说明书及期限后确认记录');
        }
        const remainingTotal=round(packsFor(batchId).filter(row=>row.status==='active').reduce((sum,row)=>sum+row.quantity,0)-quantity);
        const stockQuantity=round(batch.quantity-round(remainingTotal/lot!.unitsPerStock));
        if (stockQuantity<=0 || Math.abs(stockQuantity*lot!.unitsPerStock-quantity)>1e-6) fail('该用量无法精确换算，请调整使用单位');
        const result=applyStockOperation(batchId,action==='move'?{operationType:'transfer',quantity:stockQuantity,toLocationId:text(body.toLocationId),toStoragePlaceId:text(body.toStoragePlaceId)||null,reason}: {operationType:action==='use'?'consume':'discard',quantity:stockQuantity,reason:reason||null},user,{manageTransaction:false,medicineLifecycle:true});
        if (action==='move') {
          const destination=result.destinationBatchId!;
          db.prepare('INSERT INTO medicine_lots(batch_id,origin_batch_id,batch_number,units_per_stock,base_unit) VALUES(?,?,?,?,?)')
            .run(destination,lot!.originBatchId,lot!.batchNumber,lot!.unitsPerStock,lot!.baseUnit);
          db.prepare('UPDATE medicine_packages SET batch_id=? WHERE id=?').run(destination,pack.id);
          const location=db.prepare('SELECT name FROM locations WHERE id=?').get(text(body.toLocationId)) as {name:string};
          event(destination,pack.id,'move_in',{fromBatchId:batchId,fromLocationName:batch.locationName},user);
          event(batchId,pack.id,'move',{toBatchId:destination,toLocationName:location.name},user);
        } else {
          const remaining=round(pack.quantity-quantity);
          db.prepare('UPDATE medicine_packages SET quantity=?,status=? WHERE id=?').run(remaining,remaining===0?(action==='use'?'used_up':'discarded'):'active',pack.id);
          event(batchId,pack.id,action,{quantity,unit:lot!.baseUnit,reason,transactions:result.transactionIds,confirmed:body.confirmed===true},user);
        }
      } else fail('不支持的药品操作');
    }
    // Touch the batch version so existing pending agent operations become stale.
    db.prepare('UPDATE inventory_batches SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(batchId);
    const snapshot=getMedicineLifecycle(user,batchId);
    db.exec('COMMIT'); return snapshot;
  } catch(error) {db.exec('ROLLBACK');throw error;}
}
