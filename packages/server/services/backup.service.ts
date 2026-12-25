import {cp} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {preserveFeedbackInstallation} from './feedback-installation.service';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,cpSync,statSync,readdirSync,appendFileSync,chmodSync,createWriteStream} from 'node:fs';
import {join} from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {getAppConfig} from '../utils/runtime-config';
import {getDatabase,closeDatabaseForRestore} from '../database/client';
import {schemaVersion} from '../database/schema';
import {writeDurableJson,installRestoredDirectories,commitRestoredDirectories,rollbackInterruptedRestore} from '../database/restore-journal';
import {beginDataMaintenance,endDataMaintenance,maintenanceOperation,dataRequestsInFlight} from './data-maintenance';
import {aiJobRunner} from './ai-job-runner.service';
import {ocrJobRunner} from './ocr-job-runner.service';
import {pushNotificationRunner} from './push-notification.service';
import {closeAgentListener,syncAgentListener} from './agent-listener.service';
import {backupLimits,backupOrigin,backupDeployment,fileHash,makeArchive,validateArchive,inspectBackupDatabase,regularFiles,ensureDiskSpace,type BackupManifest} from './backup-archive';
import {prepareRestoredDatabase,type RestoreMode} from './backup-migration';
import {requireAppAdmin} from '../utils/access-control';
import type {RequestUser} from '../utils/request-user';
import {createError} from 'h3';
import {localAuthRequired,findLocalAccount} from './local-auth.service';
import {pageWindow} from '../utils/pagination';

type Job={id:string;kind:'export'|'validate'|'restore';status:'running'|'complete'|'failed';phase:string;createdAt:string;result?:Record<string,unknown>;error?:string};
let running:Job|null=null;
const root=()=>getAppConfig().storageDir;
const directory=()=>{const path=join(root(),'backups');mkdirSync(path,{recursive:true,mode:0o700});for(const name of ['jobs','exports','work','uploads'])mkdirSync(join(path,name),{recursive:true,mode:0o700});return path;};
const fail=(message:string,statusCode=400):never=>{throw createError({statusCode,statusMessage:message});};
function validId(id:unknown):string{if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))return fail('任务标识无效');return id;}
function jobFile(id:string){return join(directory(),'jobs',validId(id)+'.json');}
function saveJob(job:Job){writeDurableJson(jobFile(job.id),job);}
function audit(event:string,admin:RequestUser,details:Record<string,unknown>={}){appendFileSync(join(directory(),'audit.jsonl'),JSON.stringify({at:new Date().toISOString(),event,adminId:admin.id,...details})+'\n',{mode:0o600});}
function publicManifest(manifest:BackupManifest){const {files,...summary}=manifest;return {...summary,fileCount:files.length,totalBytes:files.reduce((sum,file)=>sum+file.size,0)};}
function cleanup(path:string){try{rmSync(path,{recursive:true,force:true});}catch{}}
function publicError(error:unknown){const message=error instanceof Error?error.message:'';return /[\u4e00-\u9fff]/.test(message)?message.slice(0,200):'备份处理失败，请检查文件完整性、密钥及磁盘空间后重试';}
function startJob(kind:Job['kind'],admin:RequestUser,work:(job:Job)=>Promise<Record<string,unknown>>,id=randomUUID()){
  requireAppAdmin(admin);if(running||maintenanceOperation())fail('已有数据维护任务或尚未完成回滚，请等待完成或重启应用重试回滚',409);
  const job:Job={id,kind,status:'running',phase:'准备任务',createdAt:new Date().toISOString()};saveJob(job);audit('job-started',admin,{id:job.id,kind});running=job;
  setTimeout(()=>void(async()=>{
    try{job.result=await work(job);job.status='complete';job.phase='完成';audit('job-completed',admin,{id:job.id,kind});}
    catch(error){job.status='failed';job.error=publicError(error);job.phase='失败';try{audit('job-failed',admin,{id:job.id,kind,error:job.error});}catch{}}
    finally{try{saveJob(job);}catch{console.error('备份任务状态保存失败');}running=null;}
  })(),0);
  return job;
}
function phase(job:Job,value:string){job.phase=value;saveJob(job);}
async function quiesce(job:Job){
  beginDataMaintenance(job.id);phase(job,'暂停访问，等待正在进行的操作完成');
  const deadline=Date.now()+150000;
  while(dataRequestsInFlight()||aiJobRunner.isWorking()||ocrJobRunner.isWorking()||pushNotificationRunner.isWorking()){
    if(Date.now()>deadline)fail('仍有任务在运行，未修改当前数据，请稍后重试',409);
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  await closeAgentListener();
}
async function release(){endDataMaintenance();await syncAgentListener().catch(()=>{});}
async function snapshot(id:string,admin:RequestUser,kind:string){
  const base=directory();const stage=join(base,'work',id,'snapshot');const file=join(base,'exports',id+'.tar.gz');
  mkdirSync(join(stage,'db'),{recursive:true,mode:0o700});
  try{
    const sourceId=backupOrigin(root());
    const paths=[...regularFiles(root(),'images'),...regularFiles(root(),'secrets'),...regularFiles(root(),'documents')];
    const bytes=paths.reduce((sum,path)=>sum+statSync(join(root(),path)).size,0)+statSync(join(root(),'db','family-stock.sqlite')).size;
    if(paths.length+1>backupLimits.files||bytes>backupLimits.expanded)fail('数据超过本版备份容量上限（展开 10 GB / 50000 文件）');
    ensureDiskSpace(base,bytes*2);
    getDatabase().prepare('VACUUM INTO ?').run(join(stage,'db','family-stock.sqlite'));
    for(const name of ['images','secrets','documents']){
      if(existsSync(join(root(),name)))await cp(join(root(),name),join(stage,name),{recursive:true,errorOnExist:true,force:false,dereference:false});
      else mkdirSync(join(stage,name),{recursive:true});
    }
    const manifest=await makeArchive(stage,file+'.partial',sourceId);renameSync(file+'.partial',file);
    writeDurableJson(join(base,'exports',id+'.json'),{id,createdAt:manifest.createdAt,bytes:statSync(file).size,kind,manifest});
    audit('snapshot-created',admin,{id,kind,counts:manifest.counts});return {id,manifest};
  }catch(error){rmSync(file+'.partial',{force:true});rmSync(file,{force:true});rmSync(join(base,'exports',id+'.json'),{force:true});throw error;}
  finally{cleanup(stage);}
}
export function exportBackup(admin:RequestUser){return startJob('export',admin,async job=>{
  try{await quiesce(job);phase(job,'生成一致性快照并打包数据库、图片与密钥');const result=await snapshot(job.id,admin,'manual');return {backupId:result.id,manifest:publicManifest(result.manifest)};}
  finally{await release();}
});}
export function backupJob(admin:RequestUser,id:string){
  requireAppAdmin(admin);const path=jobFile(id);if(!existsSync(path))return fail('任务不存在',404);
  const job=JSON.parse(readFileSync(path,'utf8')) as Job;
  const receipt=join(directory(),'work',job.id,'committed.json');
  if(existsSync(receipt)){job.status='complete';job.phase='完成';delete job.error;job.result=JSON.parse(readFileSync(receipt,'utf8')).result;saveJob(job);}
  if(job.status==='running'&&running?.id!==job.id){job.status='failed';job.error='服务已重启；未完成的恢复会自动回滚，请重新校验后操作';job.phase='已中断';saveJob(job);}
  return job;
}
export async function uploadBackup(admin:RequestUser,body:ReadableStream<Uint8Array>|null){
  requireAppAdmin(admin);if(!body)fail('请选择备份包');if(running||maintenanceOperation())fail('已有数据维护任务或尚未完成回滚，请等待完成或重启应用重试回滚',409);
  // Reserve the global slot while streaming the upload; the request is bounded without buffering its body.
  const uploadId=randomUUID();const upload=join(directory(),'uploads',uploadId);mkdirSync(upload,{recursive:true,mode:0o700});
  const placeholder:Job={id:uploadId,kind:'validate',status:'running',phase:'接收备份文件',createdAt:new Date().toISOString()};running=placeholder;saveJob(placeholder);
  let length=0;
  try{await pipeline(Readable.fromWeb(body),new Transform({transform(chunk,_,callback){length+=chunk.length;callback(length>backupLimits.compressed?new Error('备份包超过 2 GB 上限'):null,chunk);}}),createWriteStream(join(upload,'archive.tar.gz'),{flags:'wx',mode:0o600}));}
  catch(error){running=null;rmSync(upload,{recursive:true,force:true});placeholder.status='failed';placeholder.error=publicError(error);saveJob(placeholder);throw createError({statusCode:400,statusMessage:placeholder.error});}
  running=null;
  const job=startJob('validate',admin,async job=>{
    phase(job,'检查压缩包、文件校验值、数据库关联、图片与密钥');
    const stage=join(directory(),'work',job.id,'validated');
    try{
      const manifest=await validateArchive(join(upload,'archive.tar.gz'),stage);
      const digest=await fileHash(join(upload,'archive.tar.gz'));
      const validation={uploadId,manifest,digest,validatedAt:new Date().toISOString()};
      writeDurableJson(join(directory(),'uploads',uploadId,'validation.json'),validation);
      return {validationId:uploadId,manifest:publicManifest(manifest),sameInstallation:manifest.sourceId===backupOrigin(root())&&(!manifest.sourceDeployment||manifest.sourceDeployment===backupDeployment()),expiresAt:new Date(Date.now()+3600000).toISOString()};
    }catch(error){cleanup(upload);throw error;}finally{cleanup(stage);}
  },uploadId);
  return job;
}
export function restoreBackup(admin:RequestUser,body:Record<string,unknown>){
  requireAppAdmin(admin);if(running||maintenanceOperation())fail('请等待当前数据维护完成',409);
  const validationId=validId(body.validationId);const mode=body.mode as RestoreMode;
  if(!['same','migration'].includes(mode)||body.confirmation!=='恢复数据')fail('请核对恢复方式并输入“恢复数据”确认');
  const upload=join(directory(),'uploads',validationId);const recordPath=join(upload,'validation.json');
  if(!existsSync(recordPath))fail('请先上传并校验备份包');
  const validation=JSON.parse(readFileSync(recordPath,'utf8')) as {manifest:BackupManifest;digest:string;validatedAt:string};
  if(Date.now()-Date.parse(validation.validatedAt)>3600000)fail('校验已过期，请重新上传备份包');
  if(mode==='same'&&(validation.manifest.sourceId!==backupOrigin(root())||validation.manifest.sourceDeployment&&validation.manifest.sourceDeployment!==backupDeployment()))fail('此备份来自其他安装，请选择换系统 / 设备恢复');
  return startJob('restore',admin,async job=>{
    const work=join(directory(),'work',job.id);const stage=join(work,'restored');let closed=false;let installed=false;let safeToResume=true;let rollbackId:string|undefined;
    try{
      phase(job,'再次校验备份，准备独立恢复目录');
      if(await fileHash(join(upload,'archive.tar.gz'))!==validation.digest)fail('上传文件已改变，请重新校验');
      await validateArchive(join(upload,'archive.tar.gz'),stage);
      const origin=readFileSync(join(root(),'secrets','backup-origin.key'));
      prepareRestoredDatabase(join(stage,'db','family-stock.sqlite'),mode,admin,job.id);
      const restored=new DatabaseSync(join(stage,'db','family-stock.sqlite'));
      try{preserveFeedbackInstallation(restored,getDatabase());}finally{restored.close();}
      if(mode==='migration')writeFileSync(join(stage,'secrets','backup-origin.key'),origin,{mode:0o600});
      inspectBackupDatabase(stage,schemaVersion);
      await quiesce(job);
      phase(job,'自动备份当前数据，建立回滚点');
      rollbackId=randomUUID();await snapshot(rollbackId,admin,'before-restore');
      phase(job,'替换数据并核验恢复结果');
      closeDatabaseForRestore();closed=true;
      installRestoredDirectories(root(),job.id,stage);installed=true;
      inspectBackupDatabase(root(),schemaVersion);
      getDatabase();closed=false;
      audit('restore-installed',admin,{id:job.id,mode,rollbackId});
      const result={mode,rollbackBackupId:rollbackId,reassignmentRequired:mode==='migration',connectionsDisabled:true};
      commitRestoredDirectories(root(),result);installed=false;
      cleanup(join(work,'previous'));cleanup(upload);
      return result;
    }catch(error){
      // Recovery runs even when only some directories were moved before the failure.
      let rolledBack=false;
      try{
        if(installed||existsSync(join(directory(),'restore-journal.json'))){closeDatabaseForRestore();rollbackInterruptedRestore(root());closed=true;rolledBack=true;}
        if(closed)getDatabase();
      }catch{safeToResume=false;throw new Error('恢复失败且自动回滚未完成。应用已保持维护状态，请保留数据目录，检查磁盘权限和空间后重启应用重试回滚');}
      if(rolledBack)throw new Error('恢复未完成，已回滚至恢复前的数据；自动备份已保留，可核对后重试');
      throw error;
    }finally{if(safeToResume){cleanup(stage);await release();}}
  });
}
export function backupDownload(admin:RequestUser,id:string){
  requireAppAdmin(admin);validId(id);const path=join(directory(),'exports',id+'.tar.gz');
  if(!existsSync(path)||!existsSync(join(directory(),'exports',id+'.json')))return fail('备份包不存在或尚未完成',404);
  return {path,filename:`family-stock-${id}.tar.gz`};
}
export function listBackups(admin:RequestUser,options?:{page?:unknown;pageSize?:unknown;jobsPage?:unknown;jobsPageSize?:unknown}){
  requireAppAdmin(admin);const base=directory();
  const allBackups=readdirSync(join(base,'exports')).filter(name=>/^[a-f0-9-]{36}\.json$/.test(name)).map(name=>JSON.parse(readFileSync(join(base,'exports',name),'utf8')) as {id:string;createdAt:string;bytes:number;kind:string;manifest:BackupManifest}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
  const allJobs=readdirSync(join(base,'jobs')).filter(name=>/^[a-f0-9-]{36}\.json$/.test(name)).map(name=>backupJob(admin,name.slice(0,-5))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
  const backupPage=pageWindow(allBackups.length,options?.page,options?.pageSize);
  const jobsPage=pageWindow(allJobs.length,options?.jobsPage,options?.jobsPageSize);
  const metadata=({total,page,pageSize}:ReturnType<typeof pageWindow>)=>({total,page,pageSize});
  const pagination=options?{backups:metadata(backupPage),jobs:metadata(jobsPage)}:undefined;
  const backups=(options?allBackups.slice(backupPage.offset,backupPage.offset+backupPage.pageSize):allBackups).map(backup=>({...backup,manifest:publicManifest(backup.manifest)}));
  const recentJobs=options?allJobs.slice(jobsPage.offset,jobsPage.offset+jobsPage.pageSize):allJobs.slice(0,10);
  if(maintenanceOperation())return {backups,running,recentJobs,pagination,recovery:null,maintenance:maintenanceOperation(),limits:backupLimits};
  const db=getDatabase();
  if(!running){
    for(const id of readdirSync(join(base,'uploads')))if(/^[a-f0-9-]{36}$/.test(id)&&Date.now()-statSync(join(base,'uploads',id)).mtimeMs>3600000)cleanup(join(base,'uploads',id));
    for(const id of readdirSync(join(base,'work')))if(/^[a-f0-9-]{36}$/.test(id)){
      const work=join(base,'work',id);
      if(existsSync(join(work,'committed.json')))cleanup(join(work,'previous'));
      if(Date.now()-statSync(work).mtimeMs>86400000)for(const name of ['snapshot','validated','restored'])cleanup(join(work,name));
    }
  }
  const marker=db.prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='restore.access-managed'").get() as {value:string}|undefined;
  const recovery=marker?JSON.parse(marker.value):null;
  if(recovery){
    recovery.families=(db.prepare('SELECT id,name,owner_user_id AS ownerId FROM families').all() as Array<{id:string;name:string;ownerId:string}>).filter(family=>recovery.familyIds.includes(family.id)).map(family=>({...family,
      historicalMembers:db.prepare(`SELECT r.historical_id AS historicalId,r.role,u.source_id AS sourceId,u.display_name AS name FROM restored_memberships r JOIN restored_users u ON u.historical_id=r.historical_id WHERE r.restore_id=? AND r.family_id=?`).all(recovery.restoreId,family.id),
      members:db.prepare('SELECT m.user_id AS userId,m.role,u.display_name AS name FROM family_members m JOIN users u ON u.id=m.user_id WHERE m.family_id=?').all(family.id)}));
    recovery.users=db.prepare('SELECT id,display_name AS name FROM users WHERE id NOT IN (SELECT historical_id FROM restored_users)').all();
    const documentIds:Array<string>=recovery.documentProfileIds||[];
    recovery.documentProfiles=(db.prepare(`SELECT p.id,p.name,u.display_name AS ownerName,EXISTS(SELECT 1 FROM restored_users r WHERE r.historical_id=p.owner_user_id) AS pending FROM document_profiles p JOIN users u ON u.id=p.owner_user_id`).all() as Array<{id:string;name:string;ownerName:string;pending:number}>).filter(item=>documentIds.includes(item.id)).map(item=>({...item,pending:Boolean(item.pending)}));
    const wardrobeIds:Array<string>=recovery.wardrobeProfileIds||[];
    recovery.wardrobes=(db.prepare(`SELECT p.id,COALESCE(p.deleted_name,p.name)||CASE WHEN p.deleted_at IS NOT NULL THEN '（回收站）' ELSE '' END AS name,u.display_name AS ownerName,EXISTS(SELECT 1 FROM restored_users r WHERE r.historical_id=p.owner_user_id) AS pending FROM wardrobe_profiles p JOIN users u ON u.id=p.owner_user_id`).all() as Array<{id:string;name:string;ownerName:string;pending:number}>).filter(item=>wardrobeIds.includes(item.id)).map(item=>({...item,pending:Boolean(item.pending)}));
  }
  return {backups,running,recovery,recentJobs,pagination,localAccounts:localAuthRequired(),limits:backupLimits};
}
function restoreAssignmentUser(body:Record<string,unknown>){
 const userId=typeof body.userId==='string'?body.userId.trim():'';let displayName=typeof body.displayName==='string'?body.displayName.trim():'';
 if(localAuthRequired()){const account=findLocalAccount(userId);if(!account||account.disabledAt)fail('请选择已启用的本地账号');displayName=account.displayName;}
 if(!/^[A-Za-z0-9._@-]{1,128}$/.test(userId)||userId.startsWith('historical-')||displayName.length>80)fail('请填写有效的新系统用户 ID 和角色');
 if(getDatabase().prepare('SELECT 1 FROM restored_users WHERE historical_id=?').get(userId))fail('历史身份不能恢复为登录账号，请分配新系统账号');
 return {userId,displayName:displayName||userId};
}
export function assignRestoredFamily(admin:RequestUser,body:Record<string,unknown>){
  requireAppAdmin(admin);if(running||maintenanceOperation())fail('请等待当前维护任务完成',409);
  const db=getDatabase();const marker=db.prepare("SELECT value_json AS value FROM app_settings WHERE setting_key='restore.access-managed'").get() as {value:string}|undefined;
  const recovery=marker?JSON.parse(marker.value):null;
  if(body.documentProfileId){
    if(!recovery||!Array.isArray(recovery.documentProfileIds)||!recovery.documentProfileIds.includes(body.documentProfileId))fail('此证照档案不属于待分配的迁移数据');
    const {userId,displayName}=restoreAssignmentUser(body);db.exec('BEGIN IMMEDIATE');
    try{
      const profile=db.prepare('SELECT p.id FROM document_profiles p JOIN restored_users r ON r.historical_id=p.owner_user_id WHERE p.id=?').get(String(body.documentProfileId));
      if(!profile)fail('证照档案已分配，请由当前所有者管理',409);
      db.prepare('INSERT INTO users(id,display_name)VALUES(?,?) ON CONFLICT(id) DO NOTHING').run(userId,displayName);
      db.prepare('UPDATE document_profiles SET owner_user_id=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(userId,String(body.documentProfileId));
      audit('document-profile-assigned',admin,{documentProfileId:body.documentProfileId,userId});db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return {assigned:true};
  }
  if(body.wardrobeProfileId){
    if(!recovery||!Array.isArray(recovery.wardrobeProfileIds)||!recovery.wardrobeProfileIds.includes(body.wardrobeProfileId))fail('此衣橱不属于待分配的迁移数据');
    const {userId,displayName}=restoreAssignmentUser(body);db.exec('BEGIN IMMEDIATE');
    try{
      const profile=db.prepare('SELECT p.id FROM wardrobe_profiles p JOIN restored_users r ON r.historical_id=p.owner_user_id WHERE p.id=?').get(String(body.wardrobeProfileId));
      if(!profile)fail('衣橱已分配，请由当前所有者管理',409);
      db.prepare('INSERT INTO users(id,display_name)VALUES(?,?) ON CONFLICT(id) DO NOTHING').run(userId,displayName);
      db.prepare('UPDATE wardrobe_profiles SET owner_user_id=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(userId,String(body.wardrobeProfileId));
      audit('wardrobe-assigned',admin,{wardrobeProfileId:body.wardrobeProfileId,userId});db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');if(String(error).includes('UNIQUE constraint failed'))fail('目标账号已有同名衣橱，请先为其现有档案改名',409);throw error;}
    return {assigned:true};
  }
  if(!recovery||!recovery.familyIds.includes(body.familyId))fail('此家庭不属于待分配的迁移数据');
  const {userId,displayName}=restoreAssignmentUser(body),role=body.role;
  if(!['owner','admin','member'].includes(String(role)))fail('请填写有效的新系统用户 ID 和角色');
  db.exec('BEGIN IMMEDIATE');
  try{
    db.prepare('INSERT INTO users(id,display_name) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name').run(admin.id,admin.displayName);
    const family=db.prepare('SELECT owner_user_id AS owner FROM families WHERE id=?').get(String(body.familyId)) as {owner:string};
    if(userId===family.owner&&role!=='owner')fail('请先移交所有权，再调整原所有者权限');
    db.prepare('INSERT INTO users(id,display_name) VALUES(?,?) ON CONFLICT(id) DO NOTHING').run(userId,displayName||userId);
    if(role==='owner'){
      db.prepare("UPDATE family_members SET role='admin' WHERE family_id=? AND role='owner'").run(String(body.familyId));
      db.prepare('UPDATE families SET owner_user_id=? WHERE id=?').run(userId,String(body.familyId));
    }
    db.prepare('INSERT INTO family_members(family_id,user_id,role) VALUES(?,?,?) ON CONFLICT(family_id,user_id) DO UPDATE SET role=excluded.role').run(String(body.familyId),userId,String(role));
    db.prepare('INSERT INTO restore_assignments(family_id,user_id,role,assigned_by) VALUES(?,?,?,?) ON CONFLICT(family_id,user_id) DO UPDATE SET role=excluded.role,assigned_by=excluded.assigned_by,assigned_at=CURRENT_TIMESTAMP').run(String(body.familyId),userId,String(role),admin.id);
    audit('family-assigned',admin,{familyId:body.familyId,userId,role});db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return {assigned:true};
}

export function deleteBackup(admin:RequestUser,id:string){
  requireAppAdmin(admin);if(running||maintenanceOperation())fail('请等待维护任务完成',409);
  const file=backupDownload(admin,id);rmSync(file.path);rmSync(join(directory(),'exports',validId(id)+'.json'));
  audit('snapshot-deleted',admin,{id});return {deleted:true};
}
