import {locationIds,locationPathSql} from './location-tree.service';
import {removeStoragePhotoFile} from './storage-place-photo.service';
import { createError } from "h3";
import { getDatabase } from "../database/client";
import { requireFamilyAccess, requireFamilyRole } from "../utils/access-control";
import { createId } from "../utils/identifier";
import type { RequestUser } from "../utils/request-user";
import {findLocalAccount,localAuthRequired} from './local-auth.service';

type CategoryRow = {
  id: string;
  key: string;
  name: string;
  icon: string;
  fieldsJson: string;
};

type FamilyRow = {
  id: string;
  name: string;
  role: string;
  memberCount: number;
};



type FamilyMemberRow = {
  userId: string;
  displayName: string;
  role: "owner" | "admin" | "member";
  joinedAt: string;
};

function requiredName(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: `${label}不能为空`
    });
  }

  const name = value.trim();
  if (name.length > 50) {
    throw createError({
      statusCode: 400,
      statusMessage: `${label}不能超过 50 个字符`
    });
  }
  return name;
}

function requiredUserId(value: unknown) {
  if (typeof value !== "string" || !value.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: "用户 ID 不能为空"
    });
  }

  const userId = value.trim();
  if (userId.length > 80) {
    throw createError({
      statusCode: 400,
      statusMessage: "用户 ID 不能超过 80 个字符"
    });
  }
  return userId;
}

function memberRole(value: unknown) {
  return value === "admin" ? "admin" : "member";
}

function throwConflict(error: unknown, message: string): never {
  if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) {
    throw createError({
      statusCode: 409,
      statusMessage: message
    });
  }
  throw error;
}

export function listCategories() {
  const rows = getDatabase().prepare(`
    SELECT
      id,
      system_key AS key,
      name,
      icon,
      fields_json AS fieldsJson
    FROM category_templates
    ORDER BY sort_order, name
  `).all() as CategoryRow[];

  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    icon: row.icon,
    fields: JSON.parse(row.fieldsJson)
  }));
}

export function listFamiliesForUser(user: RequestUser) {
  const db = getDatabase();
  const families = db.prepare(`
    SELECT
      f.id,
      f.name,
      fm.role,
      COUNT(all_members.user_id) AS memberCount
    FROM families f
    JOIN family_members fm
      ON fm.family_id = f.id AND fm.user_id = ?
    LEFT JOIN family_members all_members ON all_members.family_id = f.id
    GROUP BY f.id, f.name, fm.role
    ORDER BY f.created_at
  `).all(user.id) as FamilyRow[];

  const locations=db.prepare(`SELECT l.id,l.family_id AS familyId,l.name AS nodeName,${locationPathSql('l')} AS name,l.parent_id AS parentId,l.kind,l.is_default AS isDefault,l.photo_path AS photoPath,l.photo_version AS photoVersion
    FROM locations l JOIN family_members fm ON fm.family_id=l.family_id AND fm.user_id=? ORDER BY l.created_at,l.name`).all(user.id) as Array<any>;
  const legacy=db.prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='location.legacy-place-ids'").get() as {value:string}|undefined;
  const legacyIds=legacy?JSON.parse(legacy.value):{};
  return families.map(family=>({...family,legacyStoragePlaceIds:Object.fromEntries(Object.entries(legacyIds).filter(([,id])=>locations.some(l=>l.id===id&&l.familyId===family.id))),memberCount:Number(family.memberCount),locations:locations.filter(l=>l.familyId===family.id).map(l=>({id:l.id,name:l.name,nodeName:l.nodeName,parentId:l.parentId,kind:l.kind,isDefault:Boolean(l.isDefault),hasPhoto:Boolean(l.photoPath),photoVersion:l.photoVersion,storagePlaces:[]}))}));
}

export function listFamilyMembers(user: RequestUser, familyId: string) {
  requireFamilyRole(user, familyId);
  const rows = getDatabase().prepare(`
    SELECT
      u.id AS userId,
      u.display_name AS displayName,
      fm.role,
      fm.joined_at AS joinedAt
    FROM family_members fm
    JOIN users u ON u.id = fm.user_id
    WHERE fm.family_id = ?
    ORDER BY
      CASE fm.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END,
      fm.joined_at
  `).all(familyId) as FamilyMemberRow[];

  return rows.map((row) => ({
    userId: row.userId,
    displayName: row.displayName,
    role: row.role,
    joinedAt: row.joinedAt
  }));
}

export function createFamily(user: RequestUser, nameValue: unknown) {
  const name = requiredName(nameValue, "家庭名称");
  const db = getDatabase();
  const familyId = createId("family");
  const locationId = createId("location");

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      INSERT INTO families (id, name, owner_user_id)
      VALUES (?, ?, ?)
    `).run(familyId, name, user.id);
    db.prepare(`
      INSERT INTO family_members (family_id, user_id, role)
      VALUES (?, ?, 'owner')
    `).run(familyId, user.id);
    db.prepare(`
      INSERT INTO locations (id, family_id, name, kind, is_default)
      VALUES (?, ?, '家中', 'home', 1)
    `).run(locationId, familyId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throwConflict(error, "该家庭已经存在");
  }

  return {
    familyId,
    locationId
  };
}

const gatewayAccounts = `
  SELECT u.id AS userId, u.display_name AS displayName
  FROM users u JOIN app_settings s ON s.setting_key = 'gateway.seen:' || u.id
`;

export function listMemberCandidates(user: RequestUser, familyId: string) {
  requireFamilyRole(user, familyId);
  if (!user.isGatewayAuthenticated || localAuthRequired()) {
    throw createError({statusCode:403, statusMessage:"仅飞牛登录可查看飞牛账号"});
  }
  const rows = getDatabase().prepare(`${gatewayAccounts}
    WHERE NOT EXISTS (SELECT 1 FROM family_members m WHERE m.family_id = ? AND m.user_id = u.id)
    ORDER BY u.display_name COLLATE NOCASE, u.id
  `).all(familyId) as Array<{userId:string;displayName:string}>;
  return rows.map(({userId,displayName}) => ({
    userId,
    displayName: displayName.replace(/(1[3-9]\d)\d{4}(\d{4})/g, "$1****$2")
      .replace(/^(.).*@(.+)$/, "$1***@$2")
  }));
}

export function addFamilyMember(user: RequestUser, familyId: string, body: Record<string, unknown>) {
  requireFamilyRole(user, familyId);
  const userId = requiredUserId(body.userId);
  let displayName = userId;
  const role = memberRole(body.role);
  const db = getDatabase();

  const local = localAuthRequired();
  if(local){
    const account=findLocalAccount(userId);
    if(!account||account.disabledAt)throw createError({statusCode:400,statusMessage:'请选择已启用的本地账号'});
    displayName=account.displayName;
  } else if (user.isGatewayAuthenticated) {
    const account = db.prepare(`${gatewayAccounts} WHERE u.id = ?`).get(userId) as {displayName:string} | undefined;
    if (!account) throw createError({
      statusCode:400,
      statusMessage:"未找到这个飞牛 UID。请让对方在同一台 NAS 打开家藏，从「我的」复制 UID，请勿填写手机号或昵称。"
    });
    displayName = account.displayName;
  } else if (typeof body.displayName === "string" && body.displayName.trim()) {
    displayName = requiredName(body.displayName, "成员昵称");
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    if (local || !user.isGatewayAuthenticated) db.prepare(`
      INSERT INTO users (id, display_name)
      VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET
        display_name = excluded.display_name,
        updated_at = CURRENT_TIMESTAMP
    `).run(userId, displayName);
    db.prepare(`
      INSERT INTO family_members (family_id, user_id, role)
      VALUES (?, ?, ?)
    `).run(familyId, userId, role);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throwConflict(error, "该成员已在当前家庭分组中");
  }

  return { familyId, userId, displayName, role };
}

export function removeFamilyMember(user: RequestUser, familyId: string, userIdValue: string) {
  requireFamilyRole(user, familyId);
  const userId = requiredUserId(userIdValue);
  const db = getDatabase();
  const member = db.prepare(`
    SELECT role
    FROM family_members
    WHERE family_id = ? AND user_id = ?
  `).get(familyId, userId) as { role: string } | undefined;

  if (!member) {
    throw createError({
      statusCode: 404,
      statusMessage: "成员不存在"
    });
  }
  if (member.role === "owner") {
    throw createError({
      statusCode: 409,
      statusMessage: "不能移除家庭所有者"
    });
  }

  db.prepare("DELETE FROM family_members WHERE family_id = ? AND user_id = ?").run(familyId, userId);
  return { familyId, userId };
}

export function renameFamily(user: RequestUser, familyId: string, nameValue: unknown) {
  requireFamilyRole(user, familyId);
  const name = requiredName(nameValue, "家庭名称");
  getDatabase().prepare(`
    UPDATE families
    SET name = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(name, familyId);
  return { familyId, name };
}

function locationFor(user:RequestUser,id:string){
 const row=getDatabase().prepare('SELECT * FROM locations WHERE id=?').get(id) as Record<string,any>|undefined;
 if(!row)throw createError({statusCode:404,statusMessage:'位置不存在'});
 requireFamilyRole(user,row.family_id);return row;
}
function checkParent(familyId:string,parentId:string|null,id?:string){
 if(!parentId)return;
 const parent=getDatabase().prepare('SELECT family_id AS familyId FROM locations WHERE id=?').get(parentId) as {familyId:string}|undefined;
 if(!parent||parent.familyId!==familyId)throw createError({statusCode:400,statusMessage:'上级位置不属于当前家庭'});
 if(id&&locationIds(id).includes(parentId))throw createError({statusCode:400,statusMessage:'不能将自己或下级设为上级位置'});
}
function insertLocation(familyId:string,body:Record<string,unknown>){
 if(body.parentId!=null&&typeof body.parentId!=='string')throw createError({statusCode:400,statusMessage:'上级位置格式无效'});
 const name=requiredName(body.name,'位置名称'),parentId=typeof body.parentId==='string'&&body.parentId?body.parentId:null;
 checkParent(familyId,parentId);
 const id=createId('location'),db=getDatabase();
 try{db.prepare('INSERT INTO locations(id,family_id,name,parent_id,kind,is_default) VALUES(?,?,?,?,?,?)').run(id,familyId,name,parentId,typeof body.kind==='string'?body.kind:'home',db.prepare('SELECT 1 FROM locations WHERE family_id=?').get(familyId)?0:1);}
 catch(error){throwConflict(error,'同一上级下已存在同名位置');}
 return {locationId:id,familyId,name,parentId};
}
export function createLocation(user:RequestUser,familyId:string,body:Record<string,unknown>){requireFamilyRole(user,familyId);return insertLocation(familyId,body);}
export function renameLocation(user:RequestUser,id:string,nameValue:unknown,parentValue?:unknown){
 const row=locationFor(user,id),name=requiredName(nameValue,'位置名称');
 if(parentValue!=null&&typeof parentValue!=='string')throw createError({statusCode:400,statusMessage:'上级位置格式无效'});
 const parentId=parentValue===undefined?row.parent_id:typeof parentValue==='string'&&parentValue?parentValue:null;
 checkParent(row.family_id,parentId,id);
 try{getDatabase().prepare('UPDATE locations SET name=?,parent_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(name,parentId,id);}
 catch(error){throwConflict(error,'同一上级下已存在同名位置');}
 return {locationId:id,name,parentId};
}
export function deleteLocation(user:RequestUser,id:string){
 const row=locationFor(user,id),db=getDatabase();
 if(db.prepare('SELECT 1 FROM locations WHERE parent_id=?').get(id))throw createError({statusCode:409,statusMessage:'请先移动或删除下级位置'});
 if((db.prepare('SELECT COUNT(*) AS n FROM locations WHERE family_id=?').get(row.family_id) as {n:number}).n<=1)throw createError({statusCode:409,statusMessage:'家庭至少需要保留一个位置'});
 if(db.prepare('SELECT 1 FROM inventory_batches WHERE location_id=?').get(id)||db.prepare('SELECT 1 FROM inventory_transactions WHERE from_location_id=? OR to_location_id=?').get(id,id)||db.prepare('SELECT 1 FROM intake_drafts WHERE location_id=?').get(id)||db.prepare('SELECT 1 FROM wardrobe_items WHERE location_id=?').get(id))throw createError({statusCode:409,statusMessage:'该位置仍有关联库存、衣物、回收站、草稿或历史记录，暂不能删除'});
 db.exec('BEGIN IMMEDIATE');
 try{
 db.prepare('DELETE FROM locations WHERE id=?').run(id);
 if(row.is_default)db.prepare('UPDATE locations SET is_default=1 WHERE id=(SELECT id FROM locations WHERE family_id=? ORDER BY created_at,id LIMIT 1)').run(row.family_id);
 db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
 removeStoragePhotoFile(row.photo_path);return {locationId:id};
}
export function createStoragePlace(user:RequestUser,parentId:string,name:unknown){
 const db=getDatabase(),parent=db.prepare('SELECT family_id AS familyId FROM locations WHERE id=?').get(parentId) as {familyId:string}|undefined;
 if(!parent)throw createError({statusCode:404,statusMessage:'上级位置不存在'});
 requireFamilyAccess(user,parent.familyId);
 const result=insertLocation(parent.familyId,{name,parentId});
 return {storagePlaceId:result.locationId,locationId:parentId,name:result.name};
}
export function renameStoragePlace(user:RequestUser,id:string,name:unknown){return renameLocation(user,id,name);}
export function deleteStoragePlace(user:RequestUser,id:string){return deleteLocation(user,id);}
