import {validateLocationTree} from '../database/location-migration';
import {validAssetDate} from '../../shared/assets';
import {documentTypeSql} from '../database/document-schema';
import {createHash,randomBytes} from 'node:crypto';
import {createReadStream,createWriteStream,existsSync,readFileSync,mkdirSync,writeFileSync,chmodSync,lstatSync,readdirSync,statSync,statfsSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {DatabaseSync} from 'node:sqlite';
import {create,entries} from 'tar';
import metadata from '../../../package.json' with {type:'json'};
import {schemaVersion,legacySchemaSql} from '../database/schema';
import {migrateDatabase} from '../database/client';
import {createDecipheriv} from 'node:crypto';

export const backupLimits={compressed:2*1024**3,expanded:10*1024**3,files:50000,manifest:8*1024**2};
export function backupDeployment(){return process.env.APP_DEPLOYMENT==='docker'?'docker':process.env.FNOS_SOCKET_PATH?'fnos':'standalone';}
export type BackupManifest={sourceDeployment?:'docker'|'fnos'|'standalone';format:'family-stock-backup';formatVersion:1;appName:string;appVersion:string;schemaVersion:number;createdAt:string;sourceId:string;files:Array<{path:string;size:number;sha256:string}>;counts:Record<string,number>};
const fail=(message:string):never=>{throw new Error(message);};
export function safeArchivePath(value:string){
  if(typeof value!=='string'||!value||value.length>300||value.includes('\\')||value.startsWith('/')||value.split('/').some(part=>!part||part==='.'||part==='..'||!/^[A-Za-z0-9._-]+$/.test(part)))return false;
  return value==='manifest.json'||value==='db/family-stock.sqlite'||/^(images|secrets|documents)\/.+/.test(value);
}
export async function fileHash(path:string){const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex');}
export function backupOrigin(root:string){
  const path=join(root,'secrets','backup-origin.key');mkdirSync(dirname(path),{recursive:true,mode:0o700});
  if(!existsSync(path))writeFileSync(path,randomBytes(32),{flag:'wx',mode:0o600});
  const key=readFileSync(path);if(key.length!==32)fail('备份安装标识损坏，请保留数据并检查密钥目录');
  return createHash('sha256').update(key).digest('hex');
}
export function regularFiles(root:string,prefix:string):string[]{
  const directory=join(root,prefix);if(!existsSync(directory))return [];
  const result:string[]=[];
  for(const name of readdirSync(directory)){
    const file=join(directory,name);const stat=lstatSync(file);
    if(stat.isSymbolicLink())fail('备份目录包含符号链接，请先检查数据目录');
    const path=`${prefix}/${name}`;
    if(stat.isDirectory())result.push(...regularFiles(root,path));
    else if(stat.isFile()){if(!safeArchivePath(path))fail('备份目录包含不支持的文件名');result.push(path);}
    else fail('备份目录包含不支持的特殊文件');
    if(result.length>backupLimits.files)fail('备份文件数量超过上限');
  }
  return result;
}
export function ensureDiskSpace(root:string,bytes:number){const stat=statfsSync(root);if(stat.bavail*stat.bsize<bytes+16*1024**2)fail('可用磁盘空间不足，请清理后重试');}
function validateEncryptedSettings(db:DatabaseSync,root:string){
  const rows=db.prepare('SELECT value_json FROM app_settings').all() as Array<{value_json:string}>;
  let key:Buffer|undefined;
  function check(value:unknown,field=""):void{
    if(typeof value==='string'&&value!==''&&/Encrypted$/i.test(field)){
      const [version,iv,tag,cipher,...extra]=value.split(':');
      if(version!=='v1'||extra.length||!iv||!tag||!cipher)fail('备份中的加密配置格式无效');
      key??=readFileSync(join(root,'secrets','ai-settings.key'));
      if(key.length!==32)fail('备份加密密钥无效');
      const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));decipher.setAuthTag(Buffer.from(tag,'base64url'));
      decipher.update(Buffer.from(cipher,'base64url'));decipher.final();
    }else if(value&&typeof value==='object')for(const [key,child] of Object.entries(value))check(child,key);
  }
  for(const row of rows)check(JSON.parse(row.value_json));
}
function validateDatabaseSchema(db:DatabaseSync){
  const trusted=new DatabaseSync(':memory:');
  try{
    migrateDatabase(trusted);
    const legacy=Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='storage_places'").get());
    if(legacy){trusted.exec(legacySchemaSql.match(/CREATE TABLE IF NOT EXISTS storage_places \([\s\S]*?\n\);/)![0]);trusted.exec('ALTER TABLE inventory_batches ADD COLUMN storage_place_id TEXT REFERENCES storage_places(id)');}
    const expected=new Map((trusted.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").all() as Array<{type:string;name:string;sql:string}>).map(row=>[row.name,row]));
    const normalize=(sql:string)=>(sql||'').replace(/IF NOT EXISTS/gi,'').replace(/\s+/g,' ').trim().toLowerCase();
    for(const row of db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").all() as Array<{type:string;name:string;sql:string}>){
      const known=expected.get(row.name);
      if(!known||known.type!==row.type||row.type==='view'||/CREATE\s+VIRTUAL/i.test(row.sql))fail('备份包含不支持的数据库结构，请核对应用版本');
      if(['trigger','index'].includes(row.type)&&normalize(row.sql)!==normalize(known.sql))fail('备份数据库触发器或索引不符合应用定义');
      if(row.type==='table'){
        const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"';
        const columns=new Map((trusted.prepare(`PRAGMA table_info(${quote(row.name)})`).all() as Array<{name:string;type:string;pk:number}>).map(column=>[column.name,column]));
        for(const column of db.prepare(`PRAGMA table_info(${quote(row.name)})`).all() as Array<{name:string;type:string;pk:number}>){
          const wanted=columns.get(column.name);if(!wanted||wanted.type.toLowerCase()!==column.type.toLowerCase()||wanted.pk!==column.pk)fail('备份数据库字段不兼容，请核对应用版本');
        }
      }
    }
  }finally{trusted.close();}
}
export function inspectBackupDatabase(root:string,expectedVersion?:number){
  const db=new DatabaseSync(join(root,'db','family-stock.sqlite'),{readOnly:true});
  try{
    db.exec('PRAGMA trusted_schema=OFF');
    validateDatabaseSchema(db);
    if((db.prepare('PRAGMA integrity_check').get() as {integrity_check:string}).integrity_check!=='ok')fail('数据库完整性校验未通过');
    if(db.prepare('PRAGMA foreign_key_check').all().length)fail('数据库关联校验未通过');
    if((db.prepare('PRAGMA table_info(locations)').all() as Array<{name:string}>).some(c=>c.name==='parent_id'))validateLocationTree(db);
    const version=(db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as {version:number}).version;
    if(!Number.isInteger(version)||version<5||version>schemaVersion||expectedVersion!==undefined&&version!==expectedVersion)fail('备份数据库版本不兼容，请使用支持此备份的应用版本');
    const hasSubscriptions=Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='subscriptions'").get());
    const counts:Record<string,number>={};
    for(const table of ['users','families','products','inventory_batches','inventory_transactions','media_assets',...(hasSubscriptions?['subscriptions']:[])])counts[table]=(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {count:number}).count;
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='subscription_payments'").get()){
      counts.subscription_payments=Number(db.prepare('SELECT COUNT(*) AS n FROM subscription_payments').get()!.n);
      if(db.prepare(`SELECT 1 FROM subscription_payments p LEFT JOIN subscriptions s ON s.id=p.subscription_id WHERE (s.id IS NOT NULL AND p.family_id!=s.family_id) OR p.amount_cents<0 OR p.amount_cents!=CAST(p.amount_cents AS INTEGER) OR length(p.currency)!=3 OR p.paid_at NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' OR date(p.paid_at,'+0 days') IS NULL OR date(p.paid_at,'+0 days')!=p.paid_at LIMIT 1`).get())fail('订阅付费记录校验失败');
    }
    const media=db.prepare('SELECT storage_path AS original,thumbnail_path AS thumb,sha256,mime_type AS mimeType FROM media_assets').all() as Array<{original:string;thumb:string|null;sha256:string;mimeType:string}>;
    for(const row of media){
      if(!['image/jpeg','image/png','image/webp'].includes(row.mimeType))fail('备份包含不支持的图片类型');
      for(const path of [row.original,row.thumb]){
        if(path==null)continue;
        if(!/\.(jpg|jpeg|png|webp)$/i.test(path)||!safeArchivePath(`images/${path}`)||!existsSync(join(root,'images',path)))fail('备份图片引用缺失或路径无效');
      }
    }
    const logos=hasSubscriptions?db.prepare('SELECT logo_path AS path,logo_sha256 AS sha256 FROM subscriptions WHERE logo_path IS NOT NULL OR logo_sha256 IS NOT NULL').all() as Array<{path:string;sha256:string}>:[];
    for(const logo of logos)if(typeof logo.path!=='string'||!/^subscriptions\/[a-f0-9-]{36}\.png$/.test(logo.path)||typeof logo.sha256!=='string'||!/^[a-f0-9]{64}$/.test(logo.sha256)||!existsSync(join(root,'images',logo.path)))fail('订阅 Logo 引用缺失或无效');
    const photoTable=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='storage_places'").get()?'storage_places':'locations';
    const hasPlacePhotos=(db.prepare(`PRAGMA table_info(${photoTable})`).all() as Array<{name:string}>).some(column=>column.name==='photo_path');
    const placePhotos=hasPlacePhotos?db.prepare(`SELECT photo_path AS path,photo_sha256 AS sha256 FROM ${photoTable} WHERE photo_path IS NOT NULL OR photo_sha256 IS NOT NULL`).all() as Array<{path:string;sha256:string}>:[];
    for(const photo of placePhotos)if(typeof photo.path!=='string'||!/^storage-places\/[a-f0-9-]{36}\.jpg$/.test(photo.path)||typeof photo.sha256!=='string'||!/^[a-f0-9]{64}$/.test(photo.sha256)||!existsSync(join(root,'images',photo.path)))fail('存放位置照片引用缺失或无效');
    for(const table of ['wardrobe_profiles','wardrobe_outfits'])if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))counts[table]=(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {count:number}).count;
    for(const table of ['product_assets','inventory_assets','asset_events']) {
      const exists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
      if(version>=13&&!exists)fail('备份缺少设备管理数据表');
      if(exists)counts[table]=(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {count:number}).count;
    }
    if(version>=13 && db.prepare(`SELECT 1 FROM inventory_assets a JOIN inventory_batches b ON b.id=a.batch_id JOIN inventory_batches origin ON origin.id=a.origin_batch_id
      WHERE b.product_id!=origin.product_id OR (a.managed=1 AND (a.device_number IS NULL OR
      (a.device_status IN ('in_use','idle') AND (b.current_quantity!=1 OR b.status!='active' OR a.ended_at IS NOT NULL)) OR
      (a.device_status IN ('transferred','retired') AND (b.current_quantity!=0 OR b.status='active' OR a.ended_at IS NULL)))) LIMIT 1`).get())fail('设备状态与库存数量不一致');
    const maintenanceTable=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='asset_maintenance'").get();
    if(version>=14&&!maintenanceTable)fail('备份缺少设备维护数据表');
    if(version>=19&&!(db.prepare('PRAGMA table_info(products)').all() as Array<{name:string}>).some(column=>column.name==='tracking_mode'))fail('备份缺少物品记录方式字段');
    if(version>=14&&!(db.prepare('PRAGMA table_info(inventory_assets)').all() as Array<{name:string}>).some(column=>column.name==='installation_position'))fail('备份缺少设备安装位置字段');
    if(maintenanceTable){
      counts.asset_maintenance=(db.prepare('SELECT COUNT(*) n FROM asset_maintenance').get() as {n:number}).n;
      const plans=db.prepare('SELECT m.*,a.managed FROM asset_maintenance m JOIN inventory_assets a ON a.batch_id=m.batch_id').all() as Array<{managed:number;next_due:string;last_completed_at:string|null;interval_value:number;interval_unit:string}>;
      for(const plan of plans)if(plan.managed!==1||!validAssetDate(plan.next_due)||(plan.last_completed_at&&(!validAssetDate(plan.last_completed_at)||plan.next_due<=plan.last_completed_at))||!Number.isInteger(plan.interval_value)||plan.interval_value<1||!['days','months'].includes(plan.interval_unit)||plan.interval_value>(plan.interval_unit==='months'?1200:36500))fail('设备维护计划日期或周期无效');
    }
    if(version>=15){
      if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='recycle_events'").get())fail('备份缺少回收站审计表');
      counts.recycle_events=(db.prepare('SELECT COUNT(*) n FROM recycle_events').get() as {n:number}).n;
      counts.recycled_records=0;
      for(const table of ['products','wardrobe_profiles','wardrobe_items','wardrobe_brands','wardrobe_outfits']){
        const fields=(db.prepare(`PRAGMA table_info(${table})`).all() as Array<{name:string}>).map(column=>column.name);
        if(['deleted_at','deleted_by','trash_revision',...(table==='products'?[]:['deleted_name'])].some(field=>!fields.includes(field)))fail('备份缺少回收站恢复字段');
        if(db.prepare(`SELECT 1 FROM ${table} WHERE trash_revision<0 OR typeof(trash_revision)!='integer' LIMIT 1`).get())fail('回收站修订信息无效');
        if(table!=='products'&&db.prepare(`SELECT 1 FROM ${table} WHERE deleted_at IS NOT NULL AND (deleted_name IS NULL OR length(trim(deleted_name))=0) LIMIT 1`).get())fail('回收站原始名称缺失');
        counts.recycled_records+=(db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE deleted_at IS NOT NULL`).get() as {n:number}).n;
      }
    }
    const wardrobeImages:Array<{path:string;sha256:string}>=[];
    for(const resource of ['items','brands']){
      const table='wardrobe_'+resource;if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))continue;
      counts[table]=(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {count:number}).count;
      const images=db.prepare(`SELECT image_path AS path,image_sha256 AS sha256 FROM ${table} WHERE image_path IS NOT NULL OR image_sha256 IS NOT NULL`).all() as Array<{path:string;sha256:string}>;
      for(const image of images){if(typeof image.path!=='string'||!new RegExp('^wardrobe/'+resource+'/[a-f0-9-]{36}\\.'+(resource==='items'?'jpg':'png')+'$').test(image.path)||typeof image.sha256!=='string'||!/^[a-f0-9]{64}$/.test(image.sha256)||!existsSync(join(root,'images',image.path)))fail('衣橱图片引用缺失或无效');wardrobeImages.push(image);}
    }
    const documentFiles:Array<{path:string;sha256:string;size:number}>=[];
    if(version>=21&&db.prepare(`SELECT 1 FROM documents d WHERE d.cover_page NOT BETWEEN 1 AND 500 OR (d.cover_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM document_files f WHERE f.id=d.cover_file_id AND f.document_id=d.id AND (f.mime_type='application/pdf' OR d.cover_page=1))) LIMIT 1`).get())fail('证照封面引用无效');
    if(version>=20){
      for(const table of ['document_profiles','documents','document_files','document_uploads','document_shares','document_file_deletions','document_events']){
        if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))fail('备份缺少证照数据表');
        counts[table]=Number(db.prepare(`SELECT COUNT(*) n FROM ${table}`).get()!.n);
      }
      if(db.prepare(`SELECT 1 FROM documents d WHERE NOT EXISTS(SELECT 1 FROM document_files f WHERE f.document_id=d.id) OR d.type NOT IN (${documentTypeSql}) OR d.long_term NOT IN (0,1) OR (d.long_term=1 AND d.expires_on IS NOT NULL) OR (d.expires_on IS NOT NULL AND (d.expires_on NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' OR date(d.expires_on,'+0 days') IS NULL OR date(d.expires_on,'+0 days')!=d.expires_on)) OR (SELECT COUNT(*) FROM document_files f WHERE f.document_id=d.id)>20 OR (SELECT SUM(size) FROM document_files f WHERE f.document_id=d.id)>104857600 LIMIT 1`).get())fail('证照记录或附件数量无效');
      if(db.prepare(`SELECT 1 FROM document_shares s JOIN documents d ON d.id=s.document_id JOIN document_profiles p ON p.id=d.profile_id WHERE s.granted_by!=p.owner_user_id OR s.user_id=p.owner_user_id OR d.deleted_at IS NOT NULL LIMIT 1`).get())fail('证照共享归属无效');
      for(const table of ['document_files','document_uploads'])for(const row of db.prepare(`SELECT path,sha256,size,mime_type FROM ${table}`).all() as Array<{path:string;sha256:string;size:number;mime_type:string}>){
        const ext=row.mime_type==='image/jpeg'?'jpg':row.mime_type==='image/png'?'png':row.mime_type==='application/pdf'?'pdf':'';
        if(!ext||typeof row.path!=='string'||!new RegExp('^[a-f0-9-]{36}\\.'+ext+'$').test(row.path)||!Number.isSafeInteger(row.size)||row.size<1||row.size>(ext==='pdf'?20:12)*1024**2||typeof row.sha256!=='string'||!/^[a-f0-9]{64}$/.test(row.sha256)||!existsSync(join(root,'documents',row.path))||statSync(join(root,'documents',row.path)).size!==row.size)fail('证照附件引用缺失或无效');
        documentFiles.push(row);
      }
      counts.recycled_records=(counts.recycled_records||0)+Number(db.prepare('SELECT COUNT(*) n FROM documents WHERE deleted_at IS NOT NULL').get()!.n);
    }
    validateEncryptedSettings(db,root);
    return {version,counts,media,logos,placePhotos,wardrobeImages,documentFiles};
  }finally{db.close();}
}
export async function makeArchive(stage:string,file:string,sourceId:string){
  const paths=['db/family-stock.sqlite',...regularFiles(stage,'images'),...regularFiles(stage,'secrets'),...regularFiles(stage,'documents')].sort();
  const total=paths.reduce((sum,path)=>sum+statSync(join(stage,path)).size,0);
  if(paths.length>backupLimits.files||total>backupLimits.expanded)fail('数据超过本版备份容量上限（展开 10 GB / 50000 文件）');
  ensureDiskSpace(dirname(file),total);
  const inspected=inspectBackupDatabase(stage);
  const files=[];
  for(const path of paths)files.push({path,size:statSync(join(stage,path)).size,sha256:await fileHash(join(stage,path))});
  const manifest:BackupManifest={sourceDeployment:backupDeployment(),format:'family-stock-backup',formatVersion:1,appName:metadata.name,appVersion:metadata.version,schemaVersion:inspected.version,createdAt:new Date().toISOString(),sourceId,files,counts:inspected.counts};
  writeFileSync(join(stage,'manifest.json'),JSON.stringify(manifest),{mode:0o600});
  await create({cwd:stage,file,gzip:true,portable:true,noMtime:true,strict:true},['manifest.json',...paths]);
  chmodSync(file,0o600);
  if(statSync(file).size>backupLimits.compressed)fail('压缩备份超过 2 GB，本版暂不支持导入');
  return manifest;
}
export async function validateArchive(file:string,destination:string){
  if(statSync(file).size>backupLimits.compressed)fail('备份包超过 2 GB 上限');
  mkdirSync(destination,{recursive:true,mode:0o700});
  const seen=new Map<string,{size:number;sha256:string}>();let total=0;let entryCount=0;
  const source=Readable.toWeb(createReadStream(file));
  for await(const entry of entries(source,{strict:true,maxMetaEntrySize:65536,maxDecompressionRatio:1000})){
    if(++entryCount>backupLimits.files+1000)fail('备份文件数量超过上限');
    const name=entry.path.replace(/\/$/,'');
    if(entry.type==='Directory'){
      if(!['db','images','secrets','documents'].includes(name)&&!safeArchivePath(name))fail('备份包包含不允许的目录');
      continue;
    }
    if(entry.type!=='File'||!safeArchivePath(entry.path)||seen.has(entry.path))fail('备份包包含重复文件、链接或不安全路径');
    if(!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>backupLimits.compressed||(entry.path==='manifest.json'&&entry.size>backupLimits.manifest))fail('备份文件大小无效');
    total+=entry.size;if(total>backupLimits.expanded)fail('备份展开容量超过 10 GB 上限');
    ensureDiskSpace(destination,entry.size);
    const path=resolve(destination,entry.path);if(!path.startsWith(resolve(destination)+'/'))fail('备份路径越界');
    mkdirSync(dirname(path),{recursive:true,mode:0o700});
    let length=0;const hash=createHash('sha256');
    await pipeline(Readable.fromWeb(entry.body),new Transform({transform(chunk,_,callback){length+=chunk.length;if(length>entry.size)return callback(new Error('备份文件数据长度异常'));hash.update(chunk);callback(null,chunk);}}),createWriteStream(path,{flags:'wx',mode:0o600}));
    if(length!==entry.size)fail('备份文件被截断');
    seen.set(entry.path,{size:length,sha256:hash.digest('hex')});
  }
  if(!seen.has('manifest.json'))fail('缺少备份清单');
  const manifest=JSON.parse(readFileSync(join(destination,'manifest.json'),'utf8')) as BackupManifest;
  if(manifest.format!=='family-stock-backup'||manifest.formatVersion!==1||manifest.appName!==metadata.name||!Array.isArray(manifest.files)||!/^[a-f0-9]{64}$/.test(manifest.sourceId))fail('不是受支持的家藏备份包');
  if(manifest.sourceDeployment!==undefined&&!['docker','fnos','standalone'].includes(manifest.sourceDeployment))fail('备份运行环境信息无效');
  if(typeof manifest.appVersion!=='string'||manifest.appVersion.length>100||typeof manifest.createdAt!=='string'||manifest.createdAt.length>40||!Number.isFinite(Date.parse(manifest.createdAt)))fail('备份版本或时间信息无效');
  if(manifest.files.length!==seen.size-1||manifest.files.length>backupLimits.files)fail('备份清单与实际文件不一致');
  const claimed=new Set<string>();
  for(const record of manifest.files){
    if(!safeArchivePath(record.path)||record.path==='manifest.json'||claimed.has(record.path))fail('备份清单包含不安全或重复路径');claimed.add(record.path);
    const actual=seen.get(record.path);if(!actual||actual.size!==record.size||actual.sha256!==record.sha256)fail('备份校验失败：文件缺失、损坏或被修改');
  }
  if(!claimed.has('db/family-stock.sqlite')||!claimed.has('secrets/backup-origin.key'))fail('备份缺少数据库或安装标识');
  const originKey=readFileSync(join(destination,'secrets','backup-origin.key'));if(originKey.length!==32)fail('备份安装标识损坏');
  const sourceId=createHash('sha256').update(originKey).digest('hex');
  if(sourceId!==manifest.sourceId)fail('备份安装标识不一致');
  const inspected=inspectBackupDatabase(destination,manifest.schemaVersion);
  for(const row of inspected.media){if(await fileHash(join(destination,'images',row.original))!==row.sha256)fail('物品原图与数据库校验值不一致');}
  for(const logo of inspected.logos)if(await fileHash(join(destination,'images',logo.path))!==logo.sha256)fail('订阅 Logo 与数据库校验值不一致');
  for(const photo of inspected.placePhotos)if(await fileHash(join(destination,'images',photo.path))!==photo.sha256)fail('存放位置照片与数据库校验值不一致');
  for(const image of inspected.wardrobeImages)if(await fileHash(join(destination,'images',image.path))!==image.sha256)fail('衣橱图片与数据库校验值不一致');
  for(const file of inspected.documentFiles)if(await fileHash(join(destination,'documents',file.path))!==file.sha256)fail('证照附件与数据库校验值不一致');
  if(JSON.stringify(inspected.counts)!==JSON.stringify(manifest.counts))fail('备份数据数量与清单不一致');
  for(const name of ['images','secrets','documents'])mkdirSync(join(destination,name),{recursive:true,mode:0o700});
  return manifest;
}
