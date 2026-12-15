import {locationPathSql,locationIds} from './location-tree.service';
import {getDatabase} from '../database/client';
import {assetToday,type MaintenancePlan,type MaintenanceReminder} from '../../shared/assets';
import type {RequestUser} from '../utils/request-user';

const columns=`m.id,m.batch_id AS batchId,m.name,m.interval_value AS intervalValue,m.interval_unit AS intervalUnit,m.next_due AS nextDue,m.last_completed_at AS lastCompletedAt,m.enabled`;
function hydrate<T extends {enabled:unknown;nextDue:string}>(row:T){return {...row,enabled:Boolean(row.enabled),daysRemaining:Math.round((Date.parse(row.nextDue)-Date.parse(assetToday()))/86400000)};}
export function listMaintenance(batchId:string):MaintenancePlan[]{
 return getDatabase().prepare(`SELECT ${columns} FROM asset_maintenance m WHERE m.batch_id=? ORDER BY m.enabled DESC,m.next_due,m.id`).all(batchId).map(row=>hydrate(row as any));
}
function reminders(where:string,args:string[]):MaintenanceReminder[]{
 return getDatabase().prepare(`SELECT ${columns},a.device_number AS deviceNumber,p.id AS productId,p.name AS productName,f.name AS familyName,${locationPathSql('l')} AS locationName,NULL AS storagePlaceName
 FROM asset_maintenance m JOIN inventory_assets a ON a.batch_id=m.batch_id JOIN inventory_batches b ON b.id=a.batch_id
 JOIN products p ON p.id=b.product_id JOIN families f ON f.id=p.family_id JOIN locations l ON l.id=b.location_id
 WHERE a.managed=1 AND m.enabled=1 AND p.deleted_at IS NULL AND b.status='active' AND b.current_quantity>0 AND a.device_status IN ('in_use','idle')
 AND m.next_due<=date(?,'+7 days') ${where} ORDER BY m.next_due,m.id`).all(assetToday(),...args).map(row=>hydrate(row as any));
}
export function maintenanceReminders(user:RequestUser,familyId:string,locationId?:string){
 return reminders(`AND p.family_id=? AND EXISTS(SELECT 1 FROM family_members fm WHERE fm.family_id=p.family_id AND fm.user_id=?)${locationId?' AND b.location_id IN (SELECT value FROM json_each(?))':''}`,[familyId,user.id,...(locationId?[JSON.stringify(locationIds(locationId))]:[])]);
}
function sentDates():Record<string,string>{
 const row=getDatabase().prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='asset.maintenance-push'").get() as {value:string}|undefined;
 return JSON.parse(row?.value||'{}');
}
export function pendingMaintenancePushes(familyIds:string[]){
 const sent=sentDates();
 return reminders(familyIds.length?`AND p.family_id IN (${familyIds.map(()=>'?').join(',')})`:'',familyIds).filter(item=>sent[item.id]!==JSON.stringify([item.nextDue,item.lastCompletedAt])).slice(0,8);
}
export function markMaintenancePushesSent(items:Array<{id:string;nextDue:string;lastCompletedAt?:string|null}>){
 if(!items.length)return;
 const sent=sentDates();for(const item of items)sent[item.id]=JSON.stringify([item.nextDue,item.lastCompletedAt||null]);
 getDatabase().prepare("INSERT INTO app_settings(setting_key,value_json) VALUES('asset.maintenance-push',?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json").run(JSON.stringify(sent));
}
