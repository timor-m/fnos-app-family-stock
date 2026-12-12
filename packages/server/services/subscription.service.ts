import {imageDimensions} from '../utils/image-dimensions';
import {pageWindow} from '../utils/pagination';
import {createError} from 'h3';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile,unlink,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {unlinkSync} from 'node:fs';
import {Jimp,JimpMime} from 'jimp';
import {getDatabase} from '../database/client';
import {getAppConfig} from '../utils/runtime-config';
import {requireFamilyAccess,requireFamilyRole} from '../utils/access-control';
import type {RequestUser} from '../utils/request-user';
const fail=(message:string,statusCode=400):never=>{throw createError({statusCode,statusMessage:message});};
export type Subscription={id:string;familyId:string;name:string;amountCents:number;currency:string;cycle:string;nextPaymentDate:string;billingAnchorDay:number;platformUrl:string;cancelUrl:string;notes:string;status:string;logoPath:string|null;logoSha256:string|null;version:number};
const select=`SELECT id,family_id AS familyId,name,amount_cents AS amountCents,currency,cycle,next_payment_date AS nextPaymentDate,billing_anchor_day AS billingAnchorDay,platform_url AS platformUrl,cancel_url AS cancelUrl,notes,status,logo_path AS logoPath,logo_sha256 AS logoSha256,version FROM subscriptions`;
function text(value:unknown,max:number){if(typeof value!=='string'||value.length>max)fail('文字内容格式或长度无效');return value.trim();}
export function subscriptionDate(value:unknown){const date=text(value,10),parsed=new Date(date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||date<'1900-01-01'||date>'9998-12-31')fail('请填写有效的下次付费日期');return date;}
function url(value:unknown){const raw=text(value??'',2048);if(!raw)return '';let parsed:URL;try{parsed=new URL(raw);}catch{return fail('网址需以 http:// 或 https:// 开头');}if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)fail('网址需为不含账号密码的 HTTP 或 HTTPS 地址');return parsed.toString();}
export function parseSubscriptionInput(body:Record<string,unknown>){
 const name=text(body.name,80);if(!name)fail('请填写订阅名称');
 const amount=typeof body.amount==='string'?body.amount.trim():String(body.amount??'');
 if(!/^\d{1,9}(\.\d{1,2})?$/.test(amount))fail('费用需为非负金额，最多两位小数');
 const [whole,fraction='']=amount.split('.'),amountCents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 const currency=text(body.currency,3).toUpperCase();if(!/^[A-Z]{3}$/.test(currency))fail('币种需为三位代码，例如 CNY');
 if(!['weekly','monthly','quarterly','yearly'].includes(String(body.cycle)))fail('付费周期无效');
 if(!['active','cancelled'].includes(String(body.status)))fail('订阅状态无效');
 return {name,amountCents,currency,cycle:String(body.cycle),nextPaymentDate:subscriptionDate(body.nextPaymentDate),platformUrl:url(body.platformUrl),cancelUrl:url(body.cancelUrl),notes:text(body.notes??'',2000),status:String(body.status)};
}
export function findSubscription(user:RequestUser,id:string,write=false){
 const row=getDatabase().prepare(select+' WHERE id=?').get(id) as Subscription|undefined;if(!row)fail('订阅不存在',404);
 requireFamilyAccess(user,row.familyId);if(write)requireFamilyRole(user,row.familyId,['owner','admin']);return row;
}
export function publicSubscription(row: Subscription) {
  const {logoPath,logoSha256,billingAnchorDay,...result} = row;
  const renewalDate = row.status === 'active' ? paymentAfterCycle(row.nextPaymentDate,row.cycle,billingAnchorDay) : null;
  return {...result,renewalDate:renewalDate && renewalDate <= '9998-12-31' ? renewalDate : null,
    hasLogo:Boolean(logoPath),logoVersion:logoSha256?.slice(0,12)||''};
}
export function listSubscriptions(user:RequestUser,familyId:string){requireFamilyAccess(user,familyId);return (getDatabase().prepare(select+" WHERE family_id=? ORDER BY status,next_payment_date,name,id").all(familyId) as Subscription[]).map(publicSubscription);}
export function listSubscriptionsPage(user:RequestUser,familyId:string,options:{page?:unknown;pageSize?:unknown;q?:unknown;status?:unknown}={}){
 requireFamilyAccess(user,familyId);const db=getDatabase(),q=typeof options.q==='string'?options.q.trim().toLowerCase().slice(0,200):'';
 const status=typeof options.status==='string'?options.status:'all';if(!['all','active','cancelled'].includes(status))fail('订阅状态无效');
 const where=" WHERE family_id=? AND (?='all' OR status=?) AND (?='' OR instr(lower(name||' '||notes||' '||platform_url),?)>0)",params=[familyId,status,status,q,q];
 const total=Number((db.prepare('SELECT COUNT(*) AS total FROM subscriptions'+where).get(...params) as {total:number}).total);
 const {page,pageSize,offset}=pageWindow(total,options.page,options.pageSize);
 const items=(db.prepare(select+where+' ORDER BY status,next_payment_date,name,id LIMIT ? OFFSET ?').all(...params,pageSize,offset) as Subscription[]).map(publicSubscription);
 const monthlyTotals=db.prepare("SELECT currency,SUM(amount_cents*CASE cycle WHEN 'weekly' THEN 52.0/12 WHEN 'quarterly' THEN 1.0/3 WHEN 'yearly' THEN 1.0/12 ELSE 1 END) AS amountCents FROM subscriptions WHERE family_id=? AND status='active' GROUP BY currency ORDER BY currency").all(familyId) as Array<{currency:string;amountCents:number}>;
 return {items,total,page,pageSize,monthlyTotals};
}
export function saveSubscription(user:RequestUser,body:Record<string,unknown>,id?:string){
 const existing=id?findSubscription(user,id,true):null;
 const familyId=existing?.familyId||text(body.familyId,128);requireFamilyRole(user,familyId,['owner','admin']);
 const values=parseSubscriptionInput(body),db=getDatabase();id=existing?.id||'sub_'+randomUUID().replaceAll('-','');
 const anchor=existing&&existing.nextPaymentDate===values.nextPaymentDate?existing.billingAnchorDay:Number(values.nextPaymentDate.slice(8));
 if(existing){
  if(!Number.isInteger(body.version))fail('请刷新订阅后重试',409);
  const changed=db.prepare(`UPDATE subscriptions SET name=?,amount_cents=?,currency=?,cycle=?,next_payment_date=?,billing_anchor_day=?,platform_url=?,cancel_url=?,notes=?,status=?,logo_path=CASE WHEN ? THEN NULL ELSE logo_path END,logo_sha256=CASE WHEN ? THEN NULL ELSE logo_sha256 END,updated_by=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?`).run(values.name,values.amountCents,values.currency,values.cycle,values.nextPaymentDate,anchor,values.platformUrl,values.cancelUrl,values.notes,values.status,body.removeLogo===true?1:0,body.removeLogo===true?1:0,user.id,id,body.version as number);
  if(!changed.changes)fail('订阅已更新，请刷新后重试',409);
  if(body.removeLogo===true&&existing.logoPath)try{unlinkSync(logoPath(existing.logoPath));}catch{}
 }else db.prepare(`INSERT INTO subscriptions(id,family_id,name,amount_cents,currency,cycle,next_payment_date,billing_anchor_day,platform_url,cancel_url,notes,status,created_by,updated_by)VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,familyId,values.name,values.amountCents,values.currency,values.cycle,values.nextPaymentDate,anchor,values.platformUrl,values.cancelUrl,values.notes,values.status,user.id,user.id);
 return publicSubscription(findSubscription(user,id));
}
function paymentAfterCycle(date:string,cycle:string,anchorDay:number){
 const parsed=new Date(date+'T00:00:00Z');
 if(cycle==='weekly')parsed.setUTCDate(parsed.getUTCDate()+7);
 else{const months={monthly:1,quarterly:3,yearly:12}[cycle];if(!months)fail('付费周期无效');parsed.setUTCDate(1);parsed.setUTCMonth(parsed.getUTCMonth()+months);const last=new Date(Date.UTC(parsed.getUTCFullYear(),parsed.getUTCMonth()+1,0)).getUTCDate();parsed.setUTCDate(Math.min(anchorDay,last));}
 return parsed.toISOString().slice(0,10);
}
export function nextSubscriptionPayment(date:string,cycle:string,anchorDay:number){
 return subscriptionDate(paymentAfterCycle(date,cycle,anchorDay));
}
export function renewSubscription(user:RequestUser,id:string,body:Record<string,unknown>){
 const row=findSubscription(user,id,true);if(row.status!=='active')fail('已取消的订阅不能确认续费');
 const next=nextSubscriptionPayment(row.nextPaymentDate,row.cycle,row.billingAnchorDay);
 if(!Number.isInteger(body.version)||!getDatabase().prepare('UPDATE subscriptions SET next_payment_date=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?').run(next,user.id,id,body.version as number).changes)fail('订阅已更新，请刷新后重试',409);
 return publicSubscription(findSubscription(user,id));
}
function logoPath(path:string){if(!/^subscriptions\/[a-f0-9-]{36}\.png$/.test(path))fail('Logo 路径无效');return join(getAppConfig().storageDir,'images',path);}
export async function deleteSubscription(user:RequestUser,id:string,body:Record<string,unknown>){
 const row=findSubscription(user,id,true);if(!Number.isInteger(body.version)||!getDatabase().prepare('DELETE FROM subscriptions WHERE id=? AND version=?').run(id,body.version as number).changes)fail('订阅已更新，请刷新后重试',409);
 if(row.logoPath)await unlink(logoPath(row.logoPath)).catch(()=>{});return {deleted:true};
}
export async function saveSubscriptionLogo(user:RequestUser,id:string,data:Buffer,mime:string,version:number){
 const row=findSubscription(user,id,true);if(row.version!==version)fail('订阅已更新，请刷新后重试',409);
 if(!data.length||data.length>2*1024**2)fail('Logo 大小必须在 2 MB 以内',413);
 const [width,height]=imageDimensions(data,mime,'Logo 图片');if(width<1||height<1||width>4096||height>4096||width*height>8*1024**2)fail('Logo 尺寸过大，最长边不超过 4096 像素');
 let png:Buffer;try{const image=await Jimp.read(data);if(image.bitmap.width>256||image.bitmap.height>256)image.scaleToFit({w:256,h:256});png=await image.getBuffer(JimpMime.png);}catch{ return fail('Logo 图片无法解码'); }
 // Decoding yields: recheck permissions and version before writing, never trust earlier membership.
 findSubscription(user,id,true);const path='subscriptions/'+randomUUID()+'.png',full=logoPath(path);await mkdir(join(getAppConfig().storageDir,'images','subscriptions'),{recursive:true});await writeFile(full,png,{flag:'wx',mode:0o600});
 try{findSubscription(user,id,true);if(!getDatabase().prepare('UPDATE subscriptions SET logo_path=?,logo_sha256=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?').run(path,createHash('sha256').update(png).digest('hex'),user.id,id,version).changes)fail('订阅已更新，请刷新后重试',409);}catch(error){await unlink(full).catch(()=>{});throw error;}
 if(row.logoPath)await unlink(logoPath(row.logoPath)).catch(()=>{});return publicSubscription(findSubscription(user,id));
}
export async function readSubscriptionLogo(user:RequestUser,id:string){const row=findSubscription(user,id);if(!row.logoPath)fail('Logo 不存在',404);const data=await readFile(logoPath(row.logoPath)).catch(()=>fail('Logo 文件不存在',404));findSubscription(user,id);return data;}

/** Internal digest query; callers enforce family access or use administrator-configured push scope. */
export function subscriptionReminders(familyIds:string[],days=14){
 const filter=familyIds.length?`AND s.family_id IN (${familyIds.map(()=>'?').join(',')})`:'';
 return getDatabase().prepare(`SELECT s.id,s.name,f.name AS familyName,s.amount_cents AS amountCents,s.currency,s.next_payment_date AS nextPaymentDate,
  CAST(julianday(s.next_payment_date)-julianday(date('now','localtime')) AS INTEGER) AS daysRemaining
  FROM subscriptions s JOIN families f ON f.id=s.family_id WHERE s.status='active' ${filter}
  AND julianday(s.next_payment_date)-julianday(date('now','localtime'))<=? ORDER BY s.next_payment_date,s.name LIMIT 30`).all(...familyIds,days) as Array<{id:string;name:string;familyName:string;amountCents:number;currency:string;nextPaymentDate:string;daysRemaining:number}>;
}
