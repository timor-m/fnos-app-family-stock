#!/usr/bin/env node
// Offline recovery only: stop the container before running this command.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,existsSync} from 'node:fs';
import {randomBytes,scryptSync} from 'node:crypto';
import {join} from 'node:path';
const args=process.argv.slice(2),file=args[args.indexOf('--password-file')+1],username=args.includes('--username')?args[args.indexOf('--username')+1]:'admin';
if(!args.includes('--password-file')||!file||!username)throw Error('用法：--password-file 密码文件 --username 管理员用户名');
const password=readFileSync(file,'utf8').replace(/\r?\n$/,'');
if(password.length<8||password.length>128||password==='admin')throw Error('新密码需为 8–128 个字符且不能是临时密码');
const root=process.env.STORAGE_DIR||'/data',path=join(root,'auth','accounts.sqlite');
if(!existsSync(path))throw Error('本地账号尚未初始化或迁移，请先正常启动应用完成迁移，再停止服务重试');
const auth=new DatabaseSync(path),account=auth.prepare('SELECT user_id AS id FROM local_accounts WHERE username=? AND is_admin=1 AND disabled_at IS NULL').get(username);
if(!account){auth.close();throw Error('本地管理员不存在');}
const mainPath=join(root,'db','family-stock.sqlite');
if(existsSync(mainPath)){
  const db=new DatabaseSync(mainPath);
  try{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agent_grants'").get()){
      db.prepare('UPDATE agent_grants SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=?').run(new Date().toISOString(),account.id);
      db.prepare("UPDATE agent_operations SET status='rejected',decided_at=? WHERE status='pending' AND grant_id IN(SELECT id FROM agent_grants WHERE user_id=?)").run(new Date().toISOString(),account.id);
    }
  }finally{db.close();}
}
const salt=randomBytes(16).toString('hex'),hash=scryptSync(password,salt,64).toString('hex');
try{
  auth.exec('BEGIN IMMEDIATE');
  auth.prepare('UPDATE local_accounts SET password_hash=?,password_salt=?,must_change_password=1,updated_at=CURRENT_TIMESTAMP WHERE user_id=?').run(hash,salt,account.id);
  auth.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(account.id);auth.prepare('DELETE FROM login_attempts WHERE identity=?').run(username);
  auth.exec('COMMIT');console.log('管理员密码已重置，原会话和 Agent 授权已撤销，下次登录必须修改密码。');
}catch(error){auth.exec('ROLLBACK');throw error;}finally{auth.close();}
