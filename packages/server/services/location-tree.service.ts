import {createError} from 'h3';
import {getDatabase} from '../database/client';

export const locationPathSql=(alias:string)=>`(WITH RECURSIVE ancestors(id,parent_id,path) AS (
 SELECT id,parent_id,name FROM locations WHERE id=${alias}.id
 UNION ALL SELECT l.id,l.parent_id,l.name||' / '||a.path FROM locations l JOIN ancestors a ON a.parent_id=l.id
) SELECT path FROM ancestors WHERE parent_id IS NULL)`;

export function locationIds(id:string,includeChildren=true):string[]{
 if(!includeChildren)return [id];
 return (getDatabase().prepare(`WITH RECURSIVE tree(id) AS (SELECT id FROM locations WHERE id=? UNION ALL SELECT l.id FROM locations l JOIN tree t ON l.parent_id=t.id) SELECT id FROM tree`).all(id) as Array<{id:string}>).map(row=>row.id);
}

export function legacyPlaceId(id:string){
 const legacy=getDatabase().prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='location.legacy-place-ids'").get() as {value:string}|undefined;
 return (legacy?JSON.parse(legacy.value)[id]:null)||id;
}

export function resolveLocation(locationId:string,storagePlaceId?:string|null){
 if(!storagePlaceId)return locationId;
 const db=getDatabase();
 storagePlaceId=legacyPlaceId(storagePlaceId);
 const node=db.prepare('SELECT family_id AS familyId FROM locations WHERE id=?').get(locationId) as {familyId:string}|undefined;
 const place=db.prepare('SELECT family_id AS familyId FROM locations WHERE id=?').get(storagePlaceId) as {familyId:string}|undefined;
 if(!node||!place||node.familyId!==place.familyId||!locationIds(locationId).includes(storagePlaceId))throw createError({statusCode:400,statusMessage:'存放位置不属于所选上级位置，请重新选择'});
 return storagePlaceId;
}
