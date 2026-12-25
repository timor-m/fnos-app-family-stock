import {pageWindow} from '../utils/pagination';
import {createHash,randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto';
import {createError,deleteCookie,getCookie,getHeader,getRequestURL,setCookie,type H3Event} from 'h3';
import {getAppConfig} from '../utils/runtime-config';
import {getDatabase} from '../database/client';
import {accountSelect,localAuthDatabase,type LocalAccount} from './local-auth.database';
import {resolveFeedbackAppsIdentity} from './feedback-installation.service';
import {isConfiguredAppOrigin} from '../utils/app-origins';
export {closeLocalAuthDatabase} from './local-auth.database';
const cookieName='family_stock_session',sessionSeconds=7*86400;
const fail=(message:string,statusCode=400):never=>{throw createError({statusCode,statusMessage:message});};
export function localAuthRequired(){if(process.env.APP_DEPLOYMENT==='docker')return true;if(process.env.FNOS_SOCKET_PATH)return false;return process.env.STANDALONE_AUTH==='true'||process.env.NODE_ENV==='production';}
export function requireLocalBrowserRequest(event:H3Event){
  const origin=getHeader(event,'origin');const localOrigin=getRequestURL(event).origin;
  const devOrigin=process.env.NODE_ENV!=='production'?process.env.VITE_DEV_SERVER_URL:null;
  // fnOS authenticates the user on its socket and can rewrite the upstream host.
  const viaGateway = Boolean(process.env.FNOS_SOCKET_PATH && !localAuthRequired() && getHeader(event, 'x-trim-userid')?.trim());
  if(!origin||!URL.canParse(origin)||!['http:','https:'].includes(new URL(origin).protocol)||new URL(origin).origin!==origin
    ||getHeader(event,'x-family-stock-request')!=='1'||!(viaGateway||[localOrigin,devOrigin].includes(origin)||isConfiguredAppOrigin(origin))
    ||getHeader(event,'sec-fetch-site')==='cross-site')fail('请从家藏页面提交操作',403);
}
function cookieOptions(event:H3Event){
  const origin=getHeader(event,'origin');
  const secure=process.env.AUTH_COOKIE_SECURE==='true'||getRequestURL(event).protocol==='https:'
    ||Boolean(isConfiguredAppOrigin(origin)&&origin?.startsWith('https://'));
  return {httpOnly:true,sameSite:'strict' as const,path:getAppConfig().gatewayPrefix+'/',secure,maxAge:sessionSeconds};
}
const hashToken=(token:string)=>createHash('sha256').update(token).digest('hex');
function derivePassword(password:string,salt:string):Promise<Buffer>{return new Promise((resolve,reject)=>scrypt(password,salt,64,{N:16384,r:8,p:1},(err,key)=>err?reject(err):resolve(key)));}
function validUsername(value:unknown){if(typeof value!=='string'||!/^[A-Za-z0-9._-]{3,64}$/.test(value.trim()))fail('用户名需为 3–64 位字母、数字、点、下划线或短横线');return value.trim();}
function validDisplayName(value:unknown){if(typeof value!=='string'||!value.trim()||value.trim().length>40)fail('显示名称需为 1–40 个字符');return value.trim();}
function validPassword(value:unknown){if(typeof value!=='string'||value.length<8)fail('密码至少需要 8 个字符');return value;}
export function findLocalAccount(userId:string){return localAuthDatabase().prepare(accountSelect+' WHERE user_id=?').get(userId) as LocalAccount|undefined;}
export function localSession(event:H3Event){
  const token=getCookie(event,cookieName);if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
  const row=localAuthDatabase().prepare(`SELECT a.user_id AS userId,a.username,a.display_name AS displayName,a.is_admin AS isAdmin,a.must_change_password AS mustChangePassword FROM auth_sessions s JOIN local_accounts a ON a.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND a.disabled_at IS NULL`)
    .get(hashToken(token),Date.now()) as {userId:string;username:string;displayName:string;isAdmin:number;mustChangePassword:number}|undefined;
  return row?{...row,isAdmin:Boolean(row.isAdmin),mustChangePassword:Boolean(row.mustChangePassword)}:null;
}
function issueSession(event:H3Event,userId:string){
  const db=localAuthDatabase(),token=randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM auth_sessions WHERE expires_at<=?').run(Date.now());
  db.prepare('DELETE FROM auth_sessions WHERE user_id=? AND token_hash NOT IN(SELECT token_hash FROM auth_sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 19)').run(userId,userId);
  db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(hashToken(token),userId,Date.now()+sessionSeconds*1000,Date.now());setCookie(event,cookieName,token,cookieOptions(event));
}
export function moveLocalSessionCookie(event:H3Event,previousPath:string){
  const cookies=(getHeader(event,'cookie')||'').split(';').filter(value=>value.trim().startsWith(cookieName+'='));
  if(cookies.length===1&&localSession(event)){
    const options=cookieOptions(event);
    setCookie(event,cookieName,getCookie(event,cookieName)!,{...options,secure:options.secure||Boolean(process.env.APP_ORIGIN?.startsWith('https://'))});
  }
  deleteCookie(event,cookieName,{path:previousPath});
}
export function localAuthStatus(event:H3Event){
  if(!localAuthRequired())return {required:false,configured:false,authenticated:false,username:null};
  localAuthDatabase();const s=localSession(event);
  return {required:true,configured:true,authenticated:Boolean(s),username:s?.username||null,userId:s?.userId||null,displayName:s?.displayName||null,isAdmin:s?.isAdmin||false,mustChangePassword:s?.mustChangePassword||false,
    feedbackScope:s?createHash('sha256').update(resolveFeedbackAppsIdentity().localKey+'\0'+s.userId).digest('hex'):null};
}
export async function setupLocalAccount(_event:H3Event,_body:Record<string,unknown>){localAuthDatabase();fail('管理员已设置，请使用现有账号登录；新安装默认 admin/admin',409);}
export async function loginLocalAccount(event:H3Event,body:Record<string,unknown>){
  const db=localAuthDatabase(),username=typeof body.username==='string'?body.username.trim().slice(0,256):'',now=Date.now();
  const attempt=db.prepare('SELECT count,until_at AS untilAt FROM login_attempts WHERE identity=?').get(username) as {count:number;untilAt:number}|undefined;
  if(attempt&&attempt.untilAt>now&&attempt.count>=10)fail('登录尝试过多，请 15 分钟后再试',429);
  db.prepare('DELETE FROM login_attempts WHERE until_at<=?').run(now);db.prepare('INSERT INTO login_attempts VALUES(?,1,?) ON CONFLICT(identity) DO UPDATE SET count=count+1').run(username,now+15*60_000);
  const account=db.prepare(accountSelect+' WHERE username=? AND disabled_at IS NULL').get(username) as LocalAccount|undefined;
  const actual=await derivePassword(typeof body.password==='string'?body.password:'',account?.salt||'0'.repeat(32));
  const current=account&&findLocalAccount(account.userId);
  if(!account||!current||current.disabledAt||current.passwordHash!==account.passwordHash||!timingSafeEqual(actual,Buffer.from(account.passwordHash,'hex')))fail('用户名或密码错误',401);
  db.prepare('DELETE FROM login_attempts WHERE identity=?').run(username);issueSession(event,account.userId);
}
export function logoutLocalAccount(event:H3Event){const token=getCookie(event,cookieName);if(token)localAuthDatabase().prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(hashToken(token));deleteCookie(event,cookieName,{path:cookieOptions(event).path});}
export async function changeLocalPassword(event:H3Event,body:Record<string,unknown>){
  const session=localSession(event);if(!session)fail('请先登录',401);const account=findLocalAccount(session.userId)!;
  const password=typeof body.currentPassword==='string'?body.currentPassword:'';
  if(!timingSafeEqual(await derivePassword(password,account.salt),Buffer.from(account.passwordHash,'hex')))fail('当前密码错误');
  const next=validPassword(body.password);if(next==='admin'||next===password)fail('新密码不能使用临时密码或与当前密码相同');
  const salt=randomBytes(16).toString('hex'),hash=(await derivePassword(next,salt)).toString('hex'),db=localAuthDatabase();
  if(!localSession(event))fail('登录已失效，请重新登录',401);
  db.exec('BEGIN IMMEDIATE');try{
    if(!db.prepare('UPDATE local_accounts SET password_hash=?,password_salt=?,must_change_password=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND password_hash=? AND disabled_at IS NULL').run(hash,salt,account.userId,account.passwordHash).changes)fail('账号已更新，请重新登录',409);
    db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(account.userId);db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}issueSession(event,account.userId);
}
function localAdministrator(event:H3Event){
  if(!localAuthRequired())fail('仅独立登录模式支持账号管理',404);
  const user=localSession(event);if(!user)fail('请先登录',401);if(!user.isAdmin||user.mustChangePassword)fail('仅管理员可以管理本地账号',403);return user;
}
function requireAccount(userId:unknown){if(typeof userId!=='string')fail('请选择账号');const account=findLocalAccount(userId);if(!account)fail('本地账号不存在',404);return account;}
function revokeAccess(userId:string){
  localAuthDatabase().prepare('DELETE FROM auth_sessions WHERE user_id=?').run(userId);
  const db=getDatabase();db.prepare('UPDATE agent_grants SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=?').run(new Date().toISOString(),userId);
  db.prepare("UPDATE agent_operations SET status='rejected',decided_at=? WHERE status='pending' AND grant_id IN(SELECT id FROM agent_grants WHERE user_id=?)").run(new Date().toISOString(),userId);
}
function assertCanLoseAccess(userId:string){if(getDatabase().prepare('SELECT 1 FROM families WHERE owner_user_id=?').get(userId))fail('该账号仍是家庭所有者，请先转交家庭所有权',409);}
export function listLocalAccounts(event:H3Event){
  localAdministrator(event);const main=getDatabase();const accounts=localAuthDatabase().prepare(accountSelect+' ORDER BY is_admin DESC,created_at,user_id').all() as LocalAccount[];
  return {accounts:accounts.map(a=>({userId:a.userId,username:a.username,displayName:a.displayName,isAdmin:Boolean(a.isAdmin),disabled:Boolean(a.disabledAt),mustChangePassword:Boolean(a.mustChangePassword),families:main.prepare('SELECT family_id AS familyId,role FROM family_members WHERE user_id=?').all(a.userId)})),families:main.prepare('SELECT id,name,owner_user_id AS ownerUserId FROM families ORDER BY created_at,id').all()};
}
export function listLocalAccountsPage(event:H3Event,options:{page?:unknown;pageSize?:unknown;q?:unknown;status?:unknown}={}){
 localAdministrator(event);const db=localAuthDatabase(),main=getDatabase(),q=typeof options.q==='string'?options.q.trim().toLowerCase().slice(0,200):'';
 const status=typeof options.status==='string'?options.status:'all';if(!['all','active','disabled'].includes(status))fail('账号状态无效');
 const where=" WHERE (?='all' OR (?='disabled' AND disabled_at IS NOT NULL) OR (?='active' AND disabled_at IS NULL)) AND (?='' OR instr(lower(username||' '||display_name),?)>0)",params=[status,status,status,q,q];
 const total=Number((db.prepare('SELECT COUNT(*) AS total FROM local_accounts'+where).get(...params) as {total:number}).total);
 const {page,pageSize,offset}=pageWindow(total,options.page,options.pageSize??10,10);
 const accounts=db.prepare('SELECT user_id AS userId,username,display_name AS displayName,is_admin AS isAdmin,must_change_password AS mustChangePassword,disabled_at AS disabledAt FROM local_accounts'+where+' ORDER BY is_admin DESC,created_at,user_id LIMIT ? OFFSET ?').all(...params,pageSize,offset) as Array<Pick<LocalAccount,'userId'|'username'|'displayName'|'isAdmin'|'mustChangePassword'|'disabledAt'>>;
 return {accounts:accounts.map(a=>({userId:a.userId,username:a.username,displayName:a.displayName,isAdmin:Boolean(a.isAdmin),disabled:Boolean(a.disabledAt),mustChangePassword:Boolean(a.mustChangePassword),families:main.prepare('SELECT family_id AS familyId,role FROM family_members WHERE user_id=?').all(a.userId)})),families:main.prepare('SELECT id,name,owner_user_id AS ownerUserId FROM families ORDER BY created_at,id').all(),total,page,pageSize};
}
export function localAccountDirectory(event:H3Event){
  if(!localAuthRequired())fail('仅独立登录模式支持账号管理',404);
  const user=localSession(event);if(!user||user.mustChangePassword)fail('请先登录并修改临时密码',403);
  if(!user.isAdmin&&!getDatabase().prepare("SELECT 1 FROM family_members WHERE user_id=? AND role IN('owner','admin')").get(user.userId))fail('仅家庭管理员可以选择本地账号',403);
  return localAuthDatabase().prepare('SELECT user_id AS userId,username,display_name AS displayName FROM local_accounts WHERE disabled_at IS NULL ORDER BY username').all();
}
export async function createLocalAccount(event:H3Event,body:Record<string,unknown>){
  localAdministrator(event);const username=validUsername(body.username),displayName=validDisplayName(body.displayName),salt=randomBytes(16).toString('hex');
  const hash=(await derivePassword('admin',salt)).toString('hex'),db=localAuthDatabase();
  localAdministrator(event);
  if(db.prepare('SELECT 1 FROM local_accounts WHERE username=?').get(username))fail('用户名已存在',409);
  const userId='local_'+randomUUID().replaceAll('-','');
  if(body.families!==undefined)validateFamilyPermissions(userId,body.families);
  const main=getDatabase();main.exec('BEGIN IMMEDIATE');try{db.exec('BEGIN IMMEDIATE');
    main.prepare('INSERT INTO users(id,display_name)VALUES(?,?)').run(userId,displayName);
    db.prepare('INSERT INTO local_accounts(user_id,username,display_name,password_hash,password_salt)VALUES(?,?,?,?,?)').run(userId,username,displayName,hash,salt);
    if(body.families!==undefined)applyFamilyPermissions(userId,body.families as FamilyPermission[]);
    main.exec('COMMIT');db.exec('COMMIT');
  }catch(error){if(main.isTransaction)main.exec('ROLLBACK');if(db.isTransaction)db.exec('ROLLBACK');throw error;}return {userId,username,displayName,temporaryPassword:'admin',mustChangePassword:true};
}
export async function manageLocalAccount(event:H3Event,body:Record<string,unknown>){
  localAdministrator(event);const account=requireAccount(body.userId),db=localAuthDatabase();
  if(body.action==='reset'){
    const salt=randomBytes(16).toString('hex'),hash=(await derivePassword('admin',salt)).toString('hex');localAdministrator(event);
    const current=requireAccount(account.userId);if(current.disabledAt)fail('请先启用账号');revokeAccess(account.userId);
    db.prepare('UPDATE local_accounts SET password_hash=?,password_salt=?,must_change_password=1,updated_at=CURRENT_TIMESTAMP WHERE user_id=?').run(hash,salt,account.userId);
    db.prepare('DELETE FROM login_attempts WHERE identity=?').run(account.username);return {temporaryPassword:'admin',mustChangePassword:true};
  }
  if(['disable','enable','delete'].includes(String(body.action))){
    if(account.isAdmin)fail('管理员账号不能停用或删除');if(body.action!=='enable')assertCanLoseAccess(account.userId);
    if(body.action==='delete'){
      if(body.confirmation!==account.username)fail('请输入完整用户名确认删除');revokeAccess(account.userId);
      getDatabase().prepare('DELETE FROM family_members WHERE user_id=?').run(account.userId);db.prepare('DELETE FROM local_accounts WHERE user_id=?').run(account.userId);
    }else{if(body.action==='disable')revokeAccess(account.userId);db.prepare('UPDATE local_accounts SET disabled_at=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?').run(body.action==='disable'?new Date().toISOString():null,account.userId);}
    return {ok:true};
  }
  if(body.action==='profile'){
    if(body.families===undefined)return updateLocalProfile(event,body);
    if(account.disabledAt)fail('请先启用账号');
    validateFamilyPermissions(account.userId,body.families);
    const main=getDatabase();main.exec('BEGIN IMMEDIATE');try{db.exec('BEGIN IMMEDIATE');
      const result=updateLocalProfile(event,body);applyFamilyPermissions(account.userId,body.families as FamilyPermission[]);main.exec('COMMIT');db.exec('COMMIT');return result;
    }catch(error){if(main.isTransaction)main.exec('ROLLBACK');if(db.isTransaction)db.exec('ROLLBACK');throw error;}
  }fail('账号操作无效');
}
export function updateLocalProfile(event:H3Event,body:Record<string,unknown>){
  const actor=localSession(event);if(!actor||actor.mustChangePassword)fail('请先登录并修改临时密码',403);
  const account=requireAccount(body.userId||actor.userId);if(account.userId!==actor.userId&&!actor.isAdmin)fail('不能修改其他账号',403);
  const username=validUsername(body.username),displayName=validDisplayName(body.displayName),db=localAuthDatabase();
  if(db.prepare('SELECT 1 FROM local_accounts WHERE username=? AND user_id<>?').get(username,account.userId))fail('用户名已存在',409);
  db.prepare('UPDATE local_accounts SET username=?,display_name=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?').run(username,displayName,account.userId);
  getDatabase().prepare('INSERT INTO users(id,display_name)VALUES(?,?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name').run(account.userId,displayName);return {userId:account.userId,username,displayName};
}
type FamilyPermission={familyId:string;role:string};
function validateFamilyPermissions(userId:string,value:unknown):asserts value is FamilyPermission[]{
  if(!Array.isArray(value)||value.length>100)fail('家庭权限格式无效');
  const entries=value as FamilyPermission[],ids=new Set<string>(),db=getDatabase();
  for(const e of entries){if(!e||typeof e.familyId!=='string'||ids.has(e.familyId)||!['owner','admin','member'].includes(e.role))fail('家庭或角色无效');if(!db.prepare('SELECT 1 FROM families WHERE id=?').get(e.familyId))fail('家庭不存在',404);ids.add(e.familyId);}
  const owned=db.prepare('SELECT id FROM families WHERE owner_user_id=?').all(userId) as Array<{id:string}>;
  if(owned.some(f=>!entries.some(e=>e.familyId===f.id&&e.role==='owner')))fail('请先在其他账号中接管家庭所有权，再移除原所有者',409);
}
function applyFamilyPermissions(userId:string,entries:FamilyPermission[]){
  const db=getDatabase(),retained=new Set(entries.map(entry=>entry.familyId));
  // Only actual departures revoke per-document shares. Editing a role or nickname keeps membership.
  for(const row of db.prepare('SELECT family_id FROM family_members WHERE user_id=?').all(userId) as Array<{family_id:string}>){
    if(!retained.has(row.family_id))db.prepare('DELETE FROM family_members WHERE user_id=? AND family_id=?').run(userId,row.family_id);
  }
  for(const e of entries){if(e.role==='owner'){db.prepare("UPDATE family_members SET role='admin' WHERE family_id=? AND role='owner'").run(e.familyId);db.prepare('UPDATE families SET owner_user_id=? WHERE id=?').run(userId,e.familyId);}db.prepare('INSERT INTO family_members(family_id,user_id,role)VALUES(?,?,?) ON CONFLICT(family_id,user_id) DO UPDATE SET role=excluded.role').run(e.familyId,userId,e.role);}
  db.prepare('UPDATE agent_grants SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=? AND family_id NOT IN(SELECT family_id FROM family_members WHERE user_id=?)').run(new Date().toISOString(),userId,userId);
}
export function setLocalFamilyPermissions(event:H3Event,body:Record<string,unknown>){
  localAdministrator(event);const account=requireAccount(body.userId);if(account.disabledAt)fail('请先启用账号');validateFamilyPermissions(account.userId,body.families);
  const db=getDatabase();db.exec('BEGIN IMMEDIATE');try{
    db.prepare('INSERT INTO users(id,display_name)VALUES(?,?) ON CONFLICT(id) DO NOTHING').run(account.userId,account.displayName);
    applyFamilyPermissions(account.userId,body.families);db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}return {ok:true};
}
