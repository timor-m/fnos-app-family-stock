import {createError} from 'h3';
import {randomUUID,createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,unlinkSync,readdirSync,statSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {Jimp,JimpMime} from 'jimp';
import {getDatabase} from '../database/client';
import {getAppConfig} from '../utils/runtime-config';
import {pageWindow} from '../utils/pagination';
import {imageDimensions} from '../utils/image-dimensions';
import type {RequestUser} from '../utils/request-user';
import {documentCategories,documentTypes,documentLimits,type DocumentProfile,type DocumentFile,type FamilyDocument,type DocumentDetail,type DocumentShareFamily,type DocumentSummary} from '../../shared/documents';

type Row = Record<string,any>;
const fail=(message:string,statusCode=400):never=>{throw createError({statusCode,statusMessage:message});};
function text(value:unknown,label:string,max=80,required=false):string {
 if(value==null&&!required)return '';
 if(typeof value!=='string'||value.trim().length>max||(required&&!value.trim()))fail(`请填写${max}字以内的${label}`);
 return value.trim();
}
function transaction<T>(work:()=>T):T {
 const db=getDatabase();db.exec('BEGIN IMMEDIATE');
 try {const result=work();db.exec('COMMIT');return result;} catch(error){db.exec('ROLLBACK');throw error;}
}
function version(row:Row,value:unknown){if(!Number.isInteger(value)||value!==row.version)fail('记录已更新，请重新打开后重试',409);}
const selected=`SELECT d.*,p.name profile_name,p.owner_user_id,u.display_name owner_name FROM documents d
 JOIN document_profiles p ON p.id=d.profile_id JOIN users u ON u.id=p.owner_user_id`;
const visible=`(p.owner_user_id=? OR EXISTS(SELECT 1 FROM document_shares s
 JOIN family_members recipient ON recipient.family_id=s.family_id AND recipient.user_id=s.user_id
 JOIN family_members owner ON owner.family_id=s.family_id AND owner.user_id=p.owner_user_id
 WHERE s.document_id=d.id AND s.user_id=? AND s.granted_by=p.owner_user_id))`;
function access(user:RequestUser,id:string,write=false,deleted=false):Row {
 const row=getDatabase().prepare(`${selected} WHERE d.id=? AND ${visible}${deleted?'':' AND d.deleted_at IS NULL'}`).get(id,user.id,user.id) as Row|undefined;
 if(!row||(write&&row.owner_user_id!==user.id))fail('证照不存在或无权访问',404);
 return row;
}
function profile(user:RequestUser,id:string):Row {
 const row=getDatabase().prepare('SELECT * FROM document_profiles WHERE id=? AND owner_user_id=?').get(id,user.id) as Row|undefined;
 if(!row)fail('人员档案不存在或无权访问',404);return row;
}
function event(user:RequestUser,id:string,action:string){getDatabase().prepare('INSERT INTO document_events(id,document_id,operator_user_id,action) VALUES(?,?,?,?)').run(randomUUID(),id,user.id,action);}
function publicFile(row:Row):DocumentFile{return {id:row.id,name:row.name,pageName:row.page_name||'',mimeType:row.mime_type,size:row.size};}
function publicDocument(user:RequestUser,row:Row):FamilyDocument {
 const cover=getDatabase().prepare(`SELECT * FROM document_files WHERE document_id=? ORDER BY CASE WHEN id=? THEN 0 WHEN mime_type!='application/pdf' THEN 1 ELSE 2 END,sort_order,id LIMIT 1`).get(row.id,row.cover_file_id||'') as Row|undefined;
 return {id:row.id,profileId:row.profile_id,profileName:row.profile_name,ownerName:row.owner_name,name:row.name,type:row.type,
 expiresOn:row.expires_on,longTerm:Boolean(row.long_term),storageNote:row.storage_note,notes:row.notes,version:row.version,
 coverFileId:cover?.id||null,coverPage:cover?.id===row.cover_file_id?row.cover_page:1,cover:cover?publicFile(cover):null,
 canEdit:row.owner_user_id===user.id,fileCount:Number(getDatabase().prepare('SELECT COUNT(*) n FROM document_files WHERE document_id=?').get(row.id)!.n),createdAt:row.created_at};
}
export function listDocumentProfiles(user:RequestUser):DocumentProfile[] {
 return (getDatabase().prepare(`SELECT p.*,(SELECT COUNT(*) FROM documents d WHERE d.profile_id=p.id) document_count FROM document_profiles p WHERE p.owner_user_id=? ORDER BY p.sort_order,p.created_at,p.id`).all(user.id) as Row[])
 .map(row=>({id:row.id,name:row.name,sortOrder:row.sort_order,version:row.version,documentCount:row.document_count}));
}
export function documentSummary(user:RequestUser):DocumentSummary {
 const today=new Date().toLocaleDateString('sv-SE'),cutoff=new Date(`${today}T00:00:00Z`);
 cutoff.setUTCDate(cutoff.getUTCDate()+30);
 const row=getDatabase().prepare(`SELECT COUNT(*) total,COUNT(DISTINCT d.profile_id) profileCount,
  COALESCE(SUM(CASE WHEN d.long_term=0 AND d.expires_on>=? AND d.expires_on<=? THEN 1 ELSE 0 END),0) expiringSoon,
  COALESCE(SUM(CASE WHEN d.long_term=0 AND d.expires_on<? THEN 1 ELSE 0 END),0) expired
  FROM documents d JOIN document_profiles p ON p.id=d.profile_id WHERE d.deleted_at IS NULL AND ${visible}`)
  .get(today,cutoff.toISOString().slice(0,10),today,user.id,user.id) as Record<keyof DocumentSummary,number>;
 return {total:Number(row.total),profileCount:Number(row.profileCount),expiringSoon:Number(row.expiringSoon),expired:Number(row.expired)};
}
export function saveDocumentProfile(user:RequestUser,body:Row,id?:string){
 const name=text(body.name,'人员名称',40,true),order=body.sortOrder??0;
 if(!Number.isInteger(order)||order<0||order>10000)fail('人员排序无效');
 if(id){const row=profile(user,id);version(row,body.version);getDatabase().prepare('UPDATE document_profiles SET name=?,sort_order=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(name,order,id);}
 else {id=randomUUID();getDatabase().prepare('INSERT INTO document_profiles(id,owner_user_id,name,sort_order) VALUES(?,?,?,?)').run(id,user.id,name,order);}
 return listDocumentProfiles(user).find(item=>item.id===id)!;
}
export function deleteDocumentProfile(user:RequestUser,id:string,revision:unknown){
 const row=profile(user,id);version(row,revision);
 if(getDatabase().prepare('SELECT 1 FROM documents WHERE profile_id=?').get(id))fail('请先移动或彻底删除此人员的证照，回收站中的记录也需处理',409);
 getDatabase().prepare('DELETE FROM document_profiles WHERE id=?').run(id);return {deleted:true};
}
export function listDocuments(user:RequestUser,query:Row={}){
 const args:any[]=[user.id,user.id],where=['d.deleted_at IS NULL',visible];
 if(query.ids!==undefined){
  const ids=typeof query.ids==='string'?query.ids.split(','):[];
  if(!ids.length||ids.length>50||ids.some(id=>!id||id.length>128))fail('证照编号无效');
  where.push(`d.id IN (${ids.map(()=>'?').join(',')})`);args.push(...ids);
 }
 const q=typeof query.q==='string'?query.q.trim().toLowerCase().slice(0,200):'';
 if(q){const categories=documentCategories.filter(c=>c.label.includes(q)).map(c=>c.value);const types=documentTypes.filter(t=>t.label.includes(q)||categories.includes(t.category)).map(t=>t.value);where.push(`(instr(lower(d.name||' '||p.name),?)>0${types.length?` OR d.type IN (${types.map(()=>'?').join(',')})`:''})`);args.push(q,...types);}
 if(query.profileId){where.push('d.profile_id=?');args.push(String(query.profileId));}
 if(query.category){
  if(!documentCategories.some(category=>category.value===query.category))fail('资料分类无效');
  const types=documentTypes.filter(type=>type.category===query.category).map(type=>type.value);
  where.push(`d.type IN (${types.map(()=>'?').join(',')})`);args.push(...types);
 }
 if(query.type){if(!documentTypes.some(t=>t.value===query.type))fail('证照类型无效');where.push('d.type=?');args.push(query.type);}
 if(query.scope==='owned'){where.push('p.owner_user_id=?');args.push(user.id);}else if(query.scope==='shared'){where.push('p.owner_user_id!=?');args.push(user.id);}else if(query.scope&&query.scope!=='all')fail('证照范围无效');
 const sort=query.sort||'created';if(!['created','name','expiry'].includes(sort))fail('证照排序无效');
 const order=sort==='name'?'d.name COLLATE NOCASE,d.id':sort==='expiry'?'d.expires_on IS NULL,d.expires_on,d.id':'d.created_at DESC,d.id DESC';
 const db=getDatabase(),predicate=where.join(' AND '),from='FROM documents d JOIN document_profiles p ON p.id=d.profile_id';
 const total=Number(db.prepare(`SELECT COUNT(*) n ${from} WHERE ${predicate}`).get(...args)!.n),{offset,...pagination}=pageWindow(total,query.page,query.pageSize);
 const items=(db.prepare(`${selected} WHERE ${predicate} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args,pagination.pageSize,offset) as Row[]).map(row=>publicDocument(user,row));
 const people=db.prepare(`SELECT p.id,p.name FROM document_profiles p WHERE p.owner_user_id=? OR EXISTS(
  SELECT 1 FROM documents d WHERE d.profile_id=p.id AND d.deleted_at IS NULL AND ${visible}) ORDER BY p.sort_order,p.name,p.id`).all(user.id,user.id,user.id) as {id:string;name:string}[];
 return {...pagination,items,people};
}
export function getDocument(user:RequestUser,id:string):DocumentDetail {
 const row=access(user,id),db=getDatabase();
 return {...publicDocument(user,row),files:(db.prepare('SELECT * FROM document_files WHERE document_id=? ORDER BY sort_order,id').all(id) as Row[]).map(publicFile),
 shares:row.owner_user_id===user.id?(db.prepare(`SELECT s.user_id userId,s.family_id familyId,u.display_name name FROM document_shares s JOIN users u ON u.id=s.user_id WHERE s.document_id=? ORDER BY s.created_at,s.user_id`).all(id) as any):[]};
}
function checkedPath(path:string){if(!/^[a-f0-9-]{36}\.(jpg|png|pdf)$/.test(path))fail('证照文件路径无效');return join(getAppConfig().storageDir,'documents',path);}
function removeFile(path:string){try{unlinkSync(checkedPath(path));return true;}catch(error){return (error as NodeJS.ErrnoException).code==='ENOENT';}}
function enqueueFiles(paths:string[]){for(const path of paths)getDatabase().prepare('INSERT OR IGNORE INTO document_file_deletions(path) VALUES(?)').run(path);}
// Called while processing a data request, so backup maintenance waits for cleanup too.
export function cleanupDocumentFiles(){
 const db=getDatabase();
 const expired=db.prepare("SELECT path FROM document_uploads WHERE created_at < datetime('now','-1 hour')").all() as Row[];
 transaction(()=>{enqueueFiles(expired.map(r=>r.path));db.prepare("DELETE FROM document_uploads WHERE created_at < datetime('now','-1 hour')").run();});
 for(const row of db.prepare('SELECT path FROM document_file_deletions').all() as Row[]){
  const referenced=db.prepare('SELECT 1 FROM document_files WHERE path=? UNION SELECT 1 FROM document_uploads WHERE path=?').get(row.path,row.path);
  if(referenced||removeFile(row.path))db.prepare('DELETE FROM document_file_deletions WHERE path=?').run(row.path);
 }
 const dir=join(getAppConfig().storageDir,'documents');if(!existsSync(dir))return;
 const references=new Set((db.prepare('SELECT path FROM document_files UNION SELECT path FROM document_uploads').all() as Row[]).map(r=>r.path));
 for(const path of readdirSync(dir))if(/^[a-f0-9-]{36}\.(jpg|png|pdf)$/.test(path)&&!references.has(path)&&Date.now()-statSync(join(dir,path)).mtimeMs>3600000)removeFile(path);
}
export async function uploadDocumentFile(user:RequestUser,data:Buffer,mime:string,name:unknown){
 cleanupDocumentFiles();
 const filename=text(name,'文件名',160,true).replace(/[\r\n\x00-\x1f\x7f/\\]/g,'_');
 const ext=mime==='image/jpeg'?'jpg':mime==='image/png'?'png':mime==='application/pdf'?'pdf':fail('请选择 JPG、PNG 或 PDF 文件');
 if(!new RegExp('\\.'+(ext==='jpg'?'jpe?g':ext)+'$','i').test(filename))fail('文件扩展名与类型不一致');
 if(!data.length||data.length>(ext==='pdf'?documentLimits.pdfBytes:documentLimits.imageBytes))fail(ext==='pdf'?'PDF 最大 20 MB':'图片最大 12 MB',413);
 if(ext==='pdf'){
  if(!data.subarray(0,8).toString('ascii').startsWith('%PDF-')||!data.subarray(-2048).toString('latin1').includes('%%EOF'))fail('PDF 文件格式无效');
 }else {
  const [w,h]=imageDimensions(data,mime);if(!w||!h||w>8192||h>8192||w*h>32*1024**2)fail('图片尺寸过大或格式无效');
  try{await Jimp.read(data);}catch{fail('图片无法解码');}
 }
 const db=getDatabase(),quota=db.prepare('SELECT COUNT(*) n,COALESCE(SUM(size),0) bytes FROM document_uploads WHERE user_id=?').get(user.id)!;
 if(Number(quota.n)>=40||Number(quota.bytes)+data.length>200*1024**2)fail('暂存附件过多，请保存当前证照或稍后重试',413);
 const id=randomUUID(),path=`${id}.${ext}`,full=checkedPath(path);mkdirSync(join(getAppConfig().storageDir,'documents'),{recursive:true,mode:0o700});writeFileSync(full,data,{flag:'wx',mode:0o600});
 try{db.prepare('INSERT INTO document_uploads(id,user_id,name,path,mime_type,size,sha256) VALUES(?,?,?,?,?,?,?)').run(id,user.id,filename,path,mime,data.length,createHash('sha256').update(data).digest('hex'));}
 catch(error){removeFile(path);throw error;}
 return {id,name:filename,pageName:'',mimeType:mime,size:data.length};
}
export function discardDocumentUpload(user:RequestUser,id:string){
 const db=getDatabase(),row=db.prepare('SELECT path FROM document_uploads WHERE id=? AND user_id=?').get(id,user.id) as Row|undefined;
 if(row)transaction(()=>{enqueueFiles([row.path]);db.prepare('DELETE FROM document_uploads WHERE id=?').run(id);});try{cleanupDocumentFiles();}catch{}return {deleted:true};
}
export function saveDocument(user:RequestUser,body:Row,id?:string){
 const db=getDatabase();
 const result=transaction(()=>{
  const previous=id?access(user,id,true):null;if(previous)version(previous,body.version);
  const profileId=text(body.profileId,'人员档案',128,true);profile(user,profileId);
  const name=text(body.name,'证照标题',80,true),type=body.type;
  if(!documentTypes.some(t=>t.value===type))fail('请选择证照类型');
  if(body.longTerm!==undefined&&typeof body.longTerm!=='boolean')fail('长期有效设置无效');
  const expires=text(body.expiresOn,'到期日期',10)||null;
  if(expires&&(!/^\d{4}-\d{2}-\d{2}$/.test(expires)||!Number.isFinite(Date.parse(expires))||new Date(expires).toISOString().slice(0,10)!==expires))fail('到期日期无效');
  if(expires&&body.longTerm)fail('长期有效与到期日期只能选择一个');
  if(!Array.isArray(body.files)||!body.files.length||body.files.length>documentLimits.files)fail('每份证照需有 1–20 个附件');
  const ids=new Set<string>();
  const files=body.files.map((entry:Row)=>{
   if(!entry||typeof entry!=='object'||typeof entry.id!=='string'||ids.has(entry.id))fail('附件参数无效或重复');ids.add(entry.id);
   const existing=id?db.prepare('SELECT * FROM document_files WHERE id=? AND document_id=?').get(entry.id,id) as Row|undefined:undefined;
   const staged=existing?null:db.prepare("SELECT * FROM document_uploads WHERE id=? AND user_id=? AND created_at>=datetime('now','-1 hour')").get(entry.id,user.id) as Row|undefined;
   const file=existing||staged;if(!file)fail('附件已过期或无权使用，请重新上传');
   return {...file,page_name:text(entry.pageName,'页面名称',40),staged:Boolean(staged)};
  });
  let coverId=body.coverFileId===undefined?previous?.cover_file_id||null:body.coverFileId;
  if(coverId!==null&&(typeof coverId!=='string'||!ids.has(coverId))){if(body.coverFileId!==undefined)fail('封面必须来自当前证照的附件');coverId=null;}
  const coverPage=coverId?(body.coverPage??(coverId===previous?.cover_file_id?previous.cover_page:1)):1;
  if(!Number.isInteger(coverPage)||coverPage<1||coverPage>500)fail('封面页码无效');
  if(coverId&&files.find((f:Row)=>f.id===coverId)?.mime_type!=='application/pdf'&&coverPage!==1)fail('图片封面页码必须为 1');
  if(files.reduce((sum:number,file:Row)=>sum+file.size,0)>documentLimits.totalBytes)fail('每份证照附件合计最大 100 MB',413);
  const documentId=id||randomUUID(),storage=text(body.storageNote,'原件存放说明',200),notes=text(body.notes,'备注',1000);
  if(previous)db.prepare('UPDATE documents SET profile_id=?,name=?,type=?,expires_on=?,long_term=?,storage_note=?,notes=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(profileId,name,type,expires,body.longTerm?1:0,storage,notes,documentId);
  else db.prepare('INSERT INTO documents(id,profile_id,name,type,expires_on,long_term,storage_note,notes) VALUES(?,?,?,?,?,?,?,?)').run(documentId,profileId,name,type,expires,body.longTerm?1:0,storage,notes);
  const old=db.prepare('SELECT id,path FROM document_files WHERE document_id=?').all(documentId) as Row[];
  enqueueFiles(old.filter(file=>!ids.has(file.id)).map(file=>file.path));
  db.prepare('DELETE FROM document_files WHERE document_id=?').run(documentId);
  files.forEach((file:Row,index:number)=>{
   db.prepare('INSERT INTO document_files(id,document_id,name,page_name,sort_order,path,mime_type,size,sha256) VALUES(?,?,?,?,?,?,?,?,?)').run(file.id,documentId,file.name,file.page_name,index,file.path,file.mime_type,file.size,file.sha256);
   if(file.staged)db.prepare('DELETE FROM document_uploads WHERE id=?').run(file.id);
  });
  db.prepare('UPDATE documents SET cover_file_id=?,cover_page=? WHERE id=?').run(coverId,coverPage,documentId);
  event(user,documentId,previous?'update':'create');return getDocument(user,documentId);
 });
 try{cleanupDocumentFiles();}catch{}return result;
}
export function documentShareCandidates(user:RequestUser):DocumentShareFamily[]{
 const db=getDatabase();return (db.prepare('SELECT f.id,f.name FROM families f JOIN family_members m ON m.family_id=f.id WHERE m.user_id=? ORDER BY f.name').all(user.id) as Row[]).map(f=>({id:f.id,name:f.name,members:db.prepare('SELECT m.user_id userId,u.display_name name FROM family_members m JOIN users u ON u.id=m.user_id WHERE m.family_id=? AND m.user_id!=? ORDER BY u.display_name,m.user_id').all(f.id,user.id) as any}));
}
export function shareDocument(user:RequestUser,id:string,body:Row){
 return transaction(()=>{
  const row=access(user,id,true);version(row,body.version);const db=getDatabase();
  if(!Array.isArray(body.shares)||body.shares.length>100)fail('共享成员无效');
  const seen=new Set<string>();
  for(const entry of body.shares){
   if(!entry||typeof entry.userId!=='string'||typeof entry.familyId!=='string'||entry.userId===user.id||seen.has(entry.userId))fail('共享成员无效或重复');seen.add(entry.userId);
   for(const uid of [entry.userId,user.id])if(!db.prepare('SELECT 1 FROM family_members WHERE family_id=? AND user_id=?').get(entry.familyId,uid))fail('请选择同一家庭的当前成员');
  }
  db.prepare('DELETE FROM document_shares WHERE document_id=?').run(id);
  for(const entry of body.shares)db.prepare('INSERT INTO document_shares(document_id,user_id,family_id,granted_by) VALUES(?,?,?,?)').run(id,entry.userId,entry.familyId,user.id);
  db.prepare('UPDATE documents SET version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(id);event(user,id,'share');return getDocument(user,id);
 });
}
function authorizedDocumentFile(user:RequestUser,id:string):Row{
 const db=getDatabase(),file=db.prepare(`SELECT f.* FROM document_files f
 JOIN documents d ON d.id=f.document_id JOIN document_profiles p ON p.id=d.profile_id
 WHERE f.id=? AND d.deleted_at IS NULL AND ${visible}`).get(id,user.id,user.id) as Row|undefined;
 if(!file)fail('证照附件不存在或无权访问',404);return file;
}
export function readDocumentFile(user:RequestUser,id:string){
 const file=authorizedDocumentFile(user,id);
 let data:Buffer;try{data=readFileSync(checkedPath(file.path));}catch{fail('证照文件缺失，请从备份恢复',404);}
 return {...publicFile(file),data};
}
// Derived thumbnails stay in bounded memory; every hit still checks current access.
const thumbnails=new Map<string,Buffer>(),thumbnailJobs=new Map<string,Promise<Buffer>>();
let thumbnailBytes=0,thumbnailQueue:Promise<unknown>=Promise.resolve();
export async function readDocumentThumbnail(user:RequestUser,id:string,staged=false){
 const authorize=()=>staged?authorizedDocumentUpload(user,id):authorizedDocumentFile(user,id);
 const file=authorize();if(file.mime_type==='application/pdf')fail('PDF 封面由浏览器生成');
 const key=file.sha256;let data=thumbnails.get(key);
 if(!data){
  let job=thumbnailJobs.get(key);
  if(!job){job=thumbnailQueue.then(async()=>{
   let source:Buffer;try{source=readFileSync(checkedPath(file.path));}catch{fail('证照文件缺失，请从备份恢复',404);}
   const image=await Jimp.read(source);
   if(image.bitmap.width>960||image.bitmap.height>960)image.scaleToFit({w:960,h:960});
   image.background=0xffffffff;
   const buffer=await image.getBuffer(JimpMime.jpeg,{quality:80});
   while(thumbnails.size&&(thumbnailBytes+buffer.length>32*1024**2||thumbnails.size>=128)){
    const oldest=thumbnails.keys().next().value!;thumbnailBytes-=thumbnails.get(oldest)!.length;thumbnails.delete(oldest);
   }
   thumbnails.set(key,buffer);thumbnailBytes+=buffer.length;return buffer;
  });thumbnailQueue=job.catch(()=>{});thumbnailJobs.set(key,job);}
  try{data=await job;}finally{if(thumbnailJobs.get(key)===job)thumbnailJobs.delete(key);}
 }
 authorize();
 return {data,mimeType:'image/jpeg'};
}
function authorizedDocumentUpload(user:RequestUser,id:string):Row{
 const file=getDatabase().prepare("SELECT * FROM document_uploads WHERE id=? AND user_id=? AND created_at>=datetime('now','-1 hour')").get(id,user.id) as Row|undefined;
 if(!file)fail('暂存附件不存在或已过期',404);return file;
}
export function readDocumentUpload(user:RequestUser,id:string){
 const file=authorizedDocumentUpload(user,id);
 let data:Buffer;try{data=readFileSync(checkedPath(file.path));}catch{fail('暂存附件缺失，请重新上传',404);}
 return {...publicFile(file),data};
}
export function deleteDocument(user:RequestUser,id:string,revision:unknown){
 return transaction(()=>{const row=access(user,id,true);version(row,revision);const db=getDatabase();
 db.prepare('DELETE FROM document_shares WHERE document_id=?').run(id);
 db.prepare('UPDATE documents SET deleted_at=CURRENT_TIMESTAMP,deleted_by=?,trash_revision=trash_revision+1,version=version+1 WHERE id=?').run(user.id,id);event(user,id,'delete');
 return {deleted:true,trash:{kind:'documents' as const,id,revision:row.trash_revision+1}};});
}
export function restoreDocument(user:RequestUser,body:Row){
 return transaction(()=>{const row=access(user,String(body.id),true,true);if(!row.deleted_at||row.trash_revision!==body.revision)fail('记录已变动，请刷新回收站',409);
 const name=body.name===undefined?row.name:text(body.name,'恢复名称',80,true),db=getDatabase();
 db.prepare('DELETE FROM document_shares WHERE document_id=?').run(row.id);
 db.prepare('UPDATE documents SET name=?,deleted_at=NULL,deleted_by=NULL,trash_revision=trash_revision+1,version=version+1 WHERE id=?').run(name,row.id);event(user,row.id,'restore');return {restored:true,kind:'documents' as const,id:row.id};});
}
export function purgeDocument(user:RequestUser,id:string,revision:unknown){
 transaction(()=>{const row=access(user,id,true,true);if(!row.deleted_at||row.trash_revision!==revision)fail('记录已变动，请刷新回收站',409);
 const db=getDatabase();enqueueFiles((db.prepare('SELECT path FROM document_files WHERE document_id=?').all(id) as Row[]).map(file=>file.path));
 db.prepare('DELETE FROM documents WHERE id=?').run(id);event(user,id,'purge');});try{cleanupDocumentFiles();}catch{}return {deleted:true};
}
