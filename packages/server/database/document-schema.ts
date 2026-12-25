import type {DatabaseSync} from 'node:sqlite';
import {documentTypes} from '../../shared/documents';

export const documentTypeSql = documentTypes.map(type=>`'${type.value}'`).join(',');
export const documentSchemaSql = `
CREATE TABLE IF NOT EXISTS document_profiles (
 id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES users(id),
 name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS document_profiles_owner ON document_profiles(owner_user_id,sort_order,id);
CREATE TABLE IF NOT EXISTS documents (
 id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES document_profiles(id), name TEXT NOT NULL,
 type TEXT NOT NULL CHECK(type IN (${documentTypeSql})),
 expires_on TEXT, long_term INTEGER NOT NULL DEFAULT 0 CHECK(long_term IN (0,1)),
 storage_note TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
 cover_file_id TEXT, cover_page INTEGER NOT NULL DEFAULT 1 CHECK(cover_page BETWEEN 1 AND 500), version INTEGER NOT NULL DEFAULT 1,
 deleted_at TEXT, deleted_by TEXT REFERENCES users(id), trash_revision INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS documents_profile ON documents(profile_id,deleted_at,created_at,id);
CREATE TABLE IF NOT EXISTS document_files (
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
 name TEXT NOT NULL, page_name TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL,
 path TEXT NOT NULL UNIQUE, mime_type TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS document_files_document ON document_files(document_id,sort_order,id);
CREATE TABLE IF NOT EXISTS document_uploads (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
 path TEXT NOT NULL UNIQUE, mime_type TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS document_shares (
 document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
 granted_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(document_id,user_id)
);
CREATE INDEX IF NOT EXISTS document_shares_user ON document_shares(user_id,document_id);
CREATE TRIGGER IF NOT EXISTS document_member_departure AFTER DELETE ON family_members BEGIN
 DELETE FROM document_shares WHERE family_id=OLD.family_id AND
 (user_id=OLD.user_id OR granted_by=OLD.user_id);
END;
CREATE TABLE IF NOT EXISTS document_file_deletions (path TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS document_events (
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL, operator_user_id TEXT NOT NULL REFERENCES users(id),
 action TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`;

// Rebuild the CHECK constraint with foreign keys disabled, preserving referencing rows.
export function migrateDocumentTypes(db:DatabaseSync){
 const current=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='documents'").get() as {sql:string};
 if(documentTypes.every(type=>current.sql.includes(`'${type.value}'`)))return;
 const foreignKeys=Number(db.prepare('PRAGMA foreign_keys').get()!.foreign_keys);
 db.exec('PRAGMA foreign_keys=OFF');
 if(Number(db.prepare('PRAGMA foreign_keys').get()!.foreign_keys)!==0)throw new Error('证照类型升级不能在已有事务中执行');
 try{
  db.exec('SAVEPOINT document_types_upgrade');
  try{
   const definition=documentSchemaSql.match(/CREATE TABLE IF NOT EXISTS documents \([\s\S]*?\n\);/)![0];
   const columns=(db.prepare('PRAGMA table_info(documents)').all() as {name:string}[]).map(column=>'"'+column.name+'"').join(',');
   const indexes=db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='documents' AND type IN ('index','trigger') AND sql IS NOT NULL").all() as {sql:string}[];
   db.exec(definition.replace('IF NOT EXISTS documents','documents_upgrade'));
   db.exec(`INSERT INTO documents_upgrade(${columns}) SELECT ${columns} FROM documents; DROP TABLE documents; ALTER TABLE documents_upgrade RENAME TO documents;`);
   for(const index of indexes)db.exec(index.sql);
   for(const table of ['documents','document_files','document_shares'])if(db.prepare(`PRAGMA foreign_key_check(${table})`).get())throw new Error('证照类型升级后引用校验失败');
   db.exec('RELEASE document_types_upgrade');
  }catch(error){db.exec('ROLLBACK TO document_types_upgrade; RELEASE document_types_upgrade');throw error;}
 }finally{db.exec(`PRAGMA foreign_keys=${foreignKeys?'ON':'OFF'}`);}
}
