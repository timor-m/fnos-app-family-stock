import {locationPathSql,locationIds,resolveLocation,legacyPlaceId} from './location-tree.service';
import {createError} from 'h3';
import {getDatabase} from '../database/client';
import {requireFamilyAccess} from '../utils/access-control';
import type {RequestUser} from '../utils/request-user';
import {pageWindow} from '../utils/pagination';
import {inventorySelect,hydrateInventory,type InventoryRow} from './inventory-read.service';
import {findSubscription,publicSubscription} from './subscription.service';

type Options={includeChildren?:boolean;deviceStatus?:string;page?:unknown;pageSize?:unknown;assetType?:string;view?:string;scope?:string;sort?:string;q?:string;locationId?:string;storagePlaceId?:string;stock?:string;productId?:string;unit?:string};
type Entry={kind:'physical'|'subscription'|'depleted';id:string;unit:string;name:string;sortDate:string|null};

/** Select and count the combined list in SQL; hydrate only the selected page. */
export function listAssets(user:RequestUser,familyId:string,options:Options={}) {
  requireFamilyAccess(user,familyId);
  const db=getDatabase(),expiry=options.scope==='expiry',summary=!expiry&&options.view!=='batches';
  const sort=options.sort||(expiry?'date-asc':'name-asc');
  if(!(expiry?['date-asc','date-desc','name-asc','name-desc']:['date-asc','date-desc','name-asc','name-desc','created-asc','created-desc']).includes(sort))throw createError({statusCode:400,statusMessage:'排序方式无效'});
  if(options.deviceStatus&&!['all','in_use','idle','transferred','retired'].includes(options.deviceStatus))throw createError({statusCode:400,statusMessage:'设备状态筛选无效'});
  const direction=sort.endsWith('-desc')?'DESC':'ASC';
  const order=sort.startsWith('date-')?`sortDate IS NULL,sortDate ${direction},name COLLATE NOCASE`:sort.startsWith('created-')?`sortCreated IS NULL,sortCreated ${direction},name COLLATE NOCASE`:`name COLLATE NOCASE ${direction}${expiry?',sortDate':''}`;
  const selectedLocation=options.locationId&&options.storagePlaceId?resolveLocation(options.locationId,options.storagePlaceId):options.storagePlaceId?legacyPlaceId(options.storagePlaceId):options.locationId||'';
  const ids=selectedLocation?locationIds(selectedLocation,options.includeChildren!==false):[];
  const args={locationIds:JSON.stringify(ids),familyId,deviceStatus:expiry?'':options.deviceStatus||'',today:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),q:(options.q||'').trim().toLowerCase(),locationId:options.locationId||'',storagePlaceId:options.storagePlaceId||'',stock:expiry?'':options.stock||'',productId:options.productId||'',unit:options.unit||'',assetType:['physical','subscription'].includes(options.assetType||'')?options.assetType!:'all'};
  // The effective medicine expiry matches packageExpiry, including unknown opening dates.
  const effective=`CASE WHEN c.system_key='medicine' AND ml.batch_id IS NOT NULL THEN (
    SELECT MIN(CASE WHEN b.expiration_date IS NULL THEN NULL
      WHEN b.expiration_date<a.today THEN b.expiration_date
      WHEN mp.seal_state='opened' THEN CASE WHEN mp.opened_at IS NULL OR mp.opened_days IS NULL THEN NULL ELSE MIN(b.expiration_date,date(mp.opened_at,'+'||mp.opened_days||' days')) END
      ELSE b.expiration_date END)
    FROM medicine_packages mp WHERE mp.batch_id=b.id AND mp.status='active'
  ) ELSE b.expiration_date END`;
  const available=`CASE WHEN c.system_key='medicine' THEN COALESCE((SELECT SUM(mp.quantity/ml.units_per_stock)
    FROM medicine_packages mp WHERE mp.batch_id=b.id AND mp.status='active' AND mp.seal_state!='unknown'
    AND b.expiration_date>=a.today AND (mp.seal_state!='opened' OR (mp.opened_at IS NOT NULL AND mp.opened_days IS NOT NULL AND date(mp.opened_at,'+'||mp.opened_days||' days')>=a.today))),0)
    ELSE b.current_quantity END`;
  const displayDate=expiry?'effectiveExpiry':"CASE WHEN deviceManaged=1 THEN warrantyUntil ELSE COALESCE(effectiveExpiry,warrantyUntil) END";
  const sql=`WITH args AS (SELECT :locationIds locationIds,:familyId familyId,:today today,:q q,:locationId locationId,:storagePlaceId storagePlaceId,:stock stock,:productId productId,:unit unit,:assetType assetType,:deviceStatus deviceStatus),
    batches AS (
      SELECT b.id,b.status AS batchStatus,b.product_id productId,p.name,p.brand,p.specification,p.category_id categoryId,p.default_unit defaultUnit,
        p.tracking_mode trackingMode,p.cover_image_id coverImageId,p.low_stock_threshold threshold,b.unit_price unitPrice,b.channel,b.unit,julianday(b.created_at) createdAt,b.current_quantity quantity,b.location_id locationId,NULL storagePlaceId,
        ${locationPathSql('l')} locationName,NULL storagePlaceName,c.name categoryName,c.system_key categoryKey,
        COALESCE(ia.managed,0) deviceManaged,ia.device_status deviceStatus,pa.model deviceModel,ia.warranty_until warrantyUntil,
        json_extract(mpr.data_json,'$.genericName') medicineGenericName,${effective} effectiveExpiry,${available} availableQuantity
      FROM inventory_batches b JOIN products p ON p.id=b.product_id JOIN category_templates c ON c.id=p.category_id
      JOIN locations l ON l.id=b.location_id
      LEFT JOIN inventory_assets ia ON ia.batch_id=b.id LEFT JOIN product_assets pa ON pa.product_id=p.id
      LEFT JOIN medicine_lots ml ON ml.batch_id=b.id LEFT JOIN medicine_profiles mpr ON mpr.product_id=p.id CROSS JOIN args a
      WHERE p.family_id=a.familyId AND p.deleted_at IS NULL AND (b.status='active' OR (a.deviceStatus!='' AND ia.managed=1))
    ), low_products AS (
      SELECT p.id,p.name,p.brand,p.specification,p.category_id categoryId,p.default_unit unit,p.low_stock_threshold threshold,
        (SELECT MAX(julianday(ib.created_at)) FROM inventory_batches ib WHERE ib.product_id=p.id) createdAt,
        ROUND(COALESCE(SUM(b.availableQuantity),0),9) quantity
      FROM products p LEFT JOIN batches b ON b.productId=p.id AND b.batchStatus='active' CROSS JOIN args a
      WHERE p.family_id=a.familyId AND p.deleted_at IS NULL AND p.low_stock_threshold IS NOT NULL
      GROUP BY p.id HAVING ROUND(COALESCE(SUM(b.availableQuantity),0),9)<=p.low_stock_threshold
    ), filtered AS (
      SELECT b.* FROM batches b CROSS JOIN args a WHERE (a.deviceStatus='' OR (b.deviceManaged=1 AND (a.deviceStatus='all' OR b.deviceStatus=a.deviceStatus)))
      AND ((a.locationId='' AND a.storagePlaceId='') OR b.locationId IN (SELECT value FROM json_each(a.locationIds)))
      AND (a.q='' OR instr(lower(coalesce(b.name,'')||' '||coalesce(b.medicineGenericName,'')||' '||coalesce(b.brand,'')||' '||coalesce(b.specification,'')||' '||coalesce(b.deviceModel,'')||' '||coalesce(b.categoryName,'')||' '||coalesce(b.locationName,'')||' '||coalesce(b.storagePlaceName,'')),a.q)>0)
      ${expiry?"AND b.effectiveExpiry IS NOT NULL AND b.effectiveExpiry<=date(a.today,'+30 days')":`AND (a.stock!='low' OR b.productId IN(SELECT id FROM low_products)) AND (a.productId='' OR b.productId=a.productId) AND (a.unit='' OR b.unit=a.unit)`}
    ), physical_entries AS (
      ${summary?`SELECT 'physical' kind,productId id,unit,name,MIN(${displayDate}) sortDate,MAX(createdAt) sortCreated FROM filtered GROUP BY productId,unit`:`SELECT 'physical' kind,id,unit,name,${displayDate} sortDate,createdAt sortCreated FROM filtered`}
      ${summary?`UNION ALL SELECT 'depleted',p.id,p.unit,p.name,NULL,p.createdAt FROM low_products p CROSS JOIN args a
        WHERE a.stock='low' AND a.deviceStatus='' AND a.locationId='' AND a.storagePlaceId='' AND a.productId=''
        AND NOT EXISTS(SELECT 1 FROM batches b WHERE b.productId=p.id)
        AND (a.q='' OR instr(lower(p.name||' '||coalesce(p.brand,'')||' '||coalesce(p.specification,'')),a.q)>0)`:''}
    ), subscription_entries AS (
      SELECT 'subscription' kind,s.id,'' unit,s.name,s.next_payment_date sortDate,julianday(s.created_at) sortCreated FROM subscriptions s CROSS JOIN args a
      WHERE s.family_id=a.familyId AND s.status='active' AND a.deviceStatus='' AND a.stock!='low'
        AND (a.q='' OR instr(lower(s.name||' '||s.notes||' '||s.platform_url),a.q)>0)
        ${expiry?"AND s.cycle!='lifetime' AND s.next_payment_date<=date(a.today,'+30 days')":''}
    ), entries AS (SELECT * FROM physical_entries UNION ALL SELECT * FROM subscription_entries), selected AS (
      SELECT e.* FROM entries e CROSS JOIN args a WHERE a.assetType='all' OR (a.assetType='physical' AND e.kind!='subscription') OR (a.assetType='subscription' AND e.kind='subscription')
    )`;
  const counts=db.prepare(sql+` SELECT (SELECT COUNT(*) FROM physical_entries) physicalCount,(SELECT COUNT(*) FROM subscription_entries) subscriptionCount,(SELECT COUNT(*) FROM selected) total`).get(args) as {physicalCount:number;subscriptionCount:number;total:number};
  const {offset,...pagination}=pageWindow(counts.total,options.page,options.pageSize);
  const selected=db.prepare(sql+` SELECT * FROM selected ORDER BY ${order},kind,id,unit LIMIT :limit OFFSET :offset`).all({...args,limit:pagination.pageSize,offset}) as Entry[];
  const batchIds=selected.filter(e=>e.kind==='physical'&&!summary).map(e=>e.id);
  const batches=batchIds.length?hydrateInventory(db.prepare(`${inventorySelect} WHERE b.id IN (${batchIds.map(()=>'?').join(',')})`).all(...batchIds) as InventoryRow[]):[];
  const byBatch=new Map(batches.map(item=>[item.batchId,item]));
  const groupEntries=selected.filter(e=>e.kind==='physical'&&summary);
  const groups=groupEntries.length?db.prepare(sql+` SELECT productId,name,brand,specification,medicineGenericName,categoryId,trackingMode,coverImageId,unit,threshold lowStockThreshold,
    CASE WHEN COUNT(*)=1 THEN MIN(unitPrice) END unitPrice,
    CASE WHEN COUNT(*)=1 THEN MIN(channel) END channel,
    ROUND(SUM(quantity),9) quantity,COUNT(*) batchCount,
    COUNT(*)=(SELECT COUNT(*) FROM inventory_batches all_batches WHERE all_batches.product_id=filtered.productId AND all_batches.status='active' AND all_batches.current_quantity>0) completeProduct,
    CASE WHEN COUNT(DISTINCT locationId)=1 THEN MIN(locationId) END locationId,
    CASE WHEN COUNT(DISTINCT locationId)=1 AND COUNT(DISTINCT COALESCE(storagePlaceId,''))=1 THEN MIN(storagePlaceId) END storagePlaceId,
    json_group_array(DISTINCT locationName||CASE WHEN storagePlaceName IS NULL THEN '' ELSE ' · '||storagePlaceName END) locations,
    SUM(deviceManaged) deviceCount,SUM(deviceManaged=1 AND deviceStatus='in_use') inUseCount,SUM(deviceManaged=1 AND deviceStatus='idle') idleCount,
    MIN(warrantyUntil) earliestWarranty,MIN(effectiveExpiry) earliestExpiry,MAX(categoryKey='medicine') medicine FROM filtered WHERE ${groupEntries.map((_,i)=>`(productId=:g${i} AND unit=:u${i})`).join(' OR ')} GROUP BY productId,unit`)
    .all({...args,...Object.fromEntries(groupEntries.flatMap((e,i)=>[[`g${i}`,e.id],[`u${i}`,e.unit]]))}) as Array<Record<string,any>>:[];
  const byGroup=new Map(groups.map(g=>[JSON.stringify([g.productId,g.unit]),{...g,completeProduct:Boolean(g.completeProduct),locations:JSON.parse(g.locations),medicine:Boolean(g.medicine)}]));
  const depletedEntries=selected.filter(e=>e.kind==='depleted');
  const depleted=depletedEntries.length?db.prepare(sql+` SELECT id productId,categoryId,name,brand,specification,quantity,unit,threshold FROM low_products WHERE id IN (${depletedEntries.map((_,i)=>`:d${i}`).join(',')})`).all({...args,...Object.fromEntries(depletedEntries.map((e,i)=>[`d${i}`,e.id]))}) as Array<Record<string,any>>:[];
  const byDepleted=new Map(depleted.map(item=>[item.productId,item]));
  const items=selected.map(entry=>({kind:entry.kind,key:entry.kind+'-'+JSON.stringify([entry.id,entry.unit]),item:entry.kind==='subscription'?publicSubscription(findSubscription(user,entry.id)):entry.kind==='depleted'?byDepleted.get(entry.id):summary?byGroup.get(JSON.stringify([entry.id,entry.unit])):byBatch.get(entry.id)}));
  return {...pagination,physicalCount:counts.physicalCount,subscriptionCount:counts.subscriptionCount,items};
}
