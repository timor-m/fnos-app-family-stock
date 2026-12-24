import { DatabaseSync } from 'node:sqlite';
import { scryptSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createError } from 'h3';
import { getAppConfig } from '../utils/runtime-config';
export type LocalAccount={userId:string;username:string;displayName:string;isAdmin:number;passwordHash:string;salt:string;mustChangePassword:number;disabledAt:string|null};
export const accountSelect=`SELECT user_id AS userId,username,display_name AS displayName,is_admin AS isAdmin,password_hash AS passwordHash,password_salt AS salt,must_change_password AS mustChangePassword,disabled_at AS disabledAt FROM local_accounts`;
let connection:DatabaseSync|null=null;let currentPath='';
export function closeLocalAuthDatabase(){connection?.close();connection=null;currentPath='';}
// Deployment credentials survive inventory restores; stable user IDs link to family memberships.
export function localAuthDatabase():DatabaseSync{
  const directory=join(getAppConfig().storageDir,'auth');const path=join(directory,'accounts.sqlite');
  if(connection&&currentPath===path)return connection;
  closeLocalAuthDatabase();mkdirSync(directory,{recursive:true,mode:0o700});const db=new DatabaseSync(path);
  try{
    chmodSync(path,0o600);db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS auth_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS local_accounts(user_id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,display_name TEXT NOT NULL,
        is_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_admin IN(0,1)),password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,
        must_change_password INTEGER NOT NULL DEFAULT 1,disabled_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES local_accounts(user_id) ON DELETE CASCADE,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id);
      CREATE TABLE IF NOT EXISTS login_attempts(identity TEXT PRIMARY KEY,count INTEGER NOT NULL,until_at INTEGER NOT NULL);`);
    const legacyPath=join(directory,'account.json');
    if(!db.prepare("SELECT 1 FROM auth_meta WHERE key='initialized'").get()){
      let legacy:any=null;
      if(existsSync(legacyPath)){
        legacy=JSON.parse(readFileSync(legacyPath,'utf8'));
        if(typeof legacy.username!=='string'||!legacy.username||!/^[a-f0-9]{32}$/.test(legacy.salt)||!/^[a-f0-9]{128}$/.test(legacy.passwordHash)
          ||!Array.isArray(legacy.sessions)||legacy.sessions.some((s:any)=>!s||!/^[a-f0-9]{64}$/.test(s.hash)||!Number.isFinite(s.expires)))throw Error();
      }
      const salt=legacy?.salt||randomBytes(16).toString('hex');const hash=legacy?.passwordHash||scryptSync('admin',salt,64).toString('hex');
      db.exec('BEGIN IMMEDIATE');
      try{
        if(!db.prepare("SELECT 1 FROM auth_meta WHERE key='initialized'").get()){
          db.prepare('INSERT INTO local_accounts(user_id,username,display_name,is_admin,password_hash,password_salt,must_change_password)VALUES(?,?,?,?,?,?,?)')
            .run('local-owner',legacy?.username||'admin',legacy?.username||'管理员',1,hash,salt,legacy?0:1);
          for(const s of legacy?.sessions||[])if(s.expires>Date.now())db.prepare('INSERT OR IGNORE INTO auth_sessions VALUES(?,?,?,?)').run(s.hash,'local-owner',s.expires,Date.now());
          db.prepare("INSERT INTO auth_meta VALUES('initialized','1')").run();
        }
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
    }
    // Commit precedes rename: interrupted migrations cannot replay an old password/session.
    if(existsSync(legacyPath))renameSync(legacyPath,legacyPath+'.migrated');
    connection=db;currentPath=path;return db;
  }catch{db.close();throw createError({statusCode:503,statusMessage:'登录配置无法读取或迁移，请检查持久化数据目录'});}
}
