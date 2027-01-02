import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {migrateDatabase} from '../database/client';
import type {RequestUser} from '../utils/request-user';
export type RestoreMode='same'|'migration';
function quoted(value:string){return '"'+value.replaceAll('"','""')+'"';}
export function prepareRestoredDatabase(path:string,mode:RestoreMode,admin:RequestUser,restoreId:string){
  const db=new DatabaseSync(path);
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=OFF');
    migrateDatabase(db);
    db.exec('BEGIN IMMEDIATE');
    if(mode==='migration'){
      const users=db.prepare('SELECT id,display_name AS name FROM users').all() as Array<{id:string;name:string}>;
      const aliases=new Map((db.prepare('SELECT historical_id,source_id FROM restored_users').all() as Array<{historical_id:string;source_id:string}>).map(row=>[row.historical_id,row.source_id]));
      const families=db.prepare('SELECT id,owner_user_id AS owner FROM families').all() as Array<{id:string;owner:string}>;
      const documentProfileIds=(db.prepare('SELECT id FROM document_profiles').all() as Array<{id:string}>).map(row=>row.id);
      const wardrobeProfileIds=(db.prepare('SELECT id FROM wardrobe_profiles').all() as Array<{id:string}>).map(row=>row.id);
      const memberships=db.prepare('SELECT family_id AS familyId,user_id AS userId,role FROM family_members').all() as Array<{familyId:string;userId:string;role:string}>;
      for(const family of families)if(!memberships.some(row=>row.familyId===family.id&&row.userId===family.owner))memberships.push({familyId:family.id,userId:family.owner,role:'owner'});
      const mapping=new Map(users.map(row=>[row.id,`historical-${restoreId}-${createHash('sha256').update(row.id).digest('hex').slice(0,24)}`]));
      const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Array<{name:string}>;
      const references=tables.flatMap(table=>(db.prepare(`PRAGMA foreign_key_list(${quoted(table.name)})`).all() as Array<{table:string;from:string}>).filter(fk=>fk.table==='users').map(fk=>({table:table.name,column:fk.from})));
      for(const user of users){
        const next=mapping.get(user.id)!;
        for(const ref of references)db.prepare(`UPDATE ${quoted(ref.table)} SET ${quoted(ref.column)}=? WHERE ${quoted(ref.column)}=?`).run(next,user.id);
        db.prepare('UPDATE users SET id=? WHERE id=?').run(next,user.id);
        db.prepare(`INSERT INTO restored_users(historical_id,source_id,display_name,restore_id) VALUES(?,?,?,?) ON CONFLICT(historical_id) DO UPDATE SET source_id=excluded.source_id,restore_id=excluded.restore_id`)
          .run(next,aliases.get(user.id)||user.id,user.name,restoreId);
      }
      for(const row of memberships)db.prepare('INSERT INTO restored_memberships(restore_id,family_id,historical_id,role) VALUES(?,?,?,?)').run(restoreId,row.familyId,mapping.get(row.userId)!,row.role);
      db.prepare('DELETE FROM family_members').run();
      // Imported accounts and memberships require fresh consent before sharing personal archives.
      db.prepare('DELETE FROM wardrobe_profile_shares').run();
      db.prepare('DELETE FROM document_shares').run();
      db.prepare('DELETE FROM document_uploads').run();
      db.prepare('INSERT INTO users(id,display_name) VALUES(?,?)').run(admin.id,admin.displayName);
      db.prepare('UPDATE families SET owner_user_id=?').run(admin.id);
      for(const family of families)db.prepare("INSERT INTO family_members(family_id,user_id,role) VALUES(?,?,'owner')").run(family.id,admin.id);
      db.prepare(`INSERT INTO app_settings(setting_key,value_json) VALUES('restore.access-managed',?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json`)
        .run(JSON.stringify({restoreId,restoredAt:new Date().toISOString(),restoredBy:admin.id,familyIds:families.map(row=>row.id),wardrobeProfileIds,documentProfileIds}));
      db.prepare("DELETE FROM app_settings WHERE setting_key='x-client-id' OR setting_key GLOB 'gateway.seen:*'").run();
    }else{
      db.prepare('INSERT INTO users(id,display_name) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name').run(admin.id,admin.displayName);
      db.prepare("INSERT OR IGNORE INTO family_members(family_id,user_id,role) SELECT id,?,'admin' FROM families").run(admin.id);
    }
    // Rolled-back tokens and queued actions must never spring back into use after a restore.
    db.prepare("UPDATE agent_grants SET revoked_at=COALESCE(revoked_at,?)").run(new Date().toISOString());
    db.prepare("UPDATE agent_operations SET status='rejected',decided_at=? WHERE status='pending'").run(new Date().toISOString());
    for(const key of ['agent.access','push_notification_settings','ai.extraction']){
      const row=db.prepare('SELECT value_json AS value FROM app_settings WHERE setting_key=?').get(key) as {value:string}|undefined;
      const settings=JSON.parse(row?.value||'{}');settings.enabled=false;
      if(key==='agent.access'){settings.publicUrl='';settings.consoleUrl='';}
      db.prepare('INSERT INTO app_settings(setting_key,value_json) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json').run(key,JSON.stringify(settings));
    }
    db.prepare("UPDATE processing_jobs SET status='cancelled',stage='restored',locked_at=NULL,lease_expires_at=NULL,finished_at=CURRENT_TIMESTAMP WHERE status IN ('queued','processing')").run();
    db.prepare("UPDATE ai_extraction_runs SET status='cancelled',finished_at=CURRENT_TIMESTAMP WHERE status IN ('queued','processing')").run();
    db.prepare("UPDATE intake_drafts SET status='needs_review',processing_stage='restored_needs_review',review_required=1 WHERE status IN ('uploading','queued','ocr_processing','rule_parsing','ai_processing')").run();
    if(db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('恢复后的账号关联校验失败');
    db.exec('COMMIT');
    if((db.prepare('PRAGMA integrity_check').get() as {integrity_check:string}).integrity_check!=='ok')throw new Error('恢复后的数据库完整性校验失败');
  }catch(error){try{db.exec('ROLLBACK');}catch{}throw error;}
  finally{db.close();}
}
