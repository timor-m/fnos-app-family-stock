import {createError} from 'h3';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,unlink} from 'node:fs/promises';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {Jimp,JimpMime} from 'jimp';
import {getDatabase} from '../database/client';
import {getAppConfig} from '../utils/runtime-config';
import {requireFamilyAccess,requireFamilyRole} from '../utils/access-control';
import {imageDimensions} from '../utils/image-dimensions';
import type {RequestUser} from '../utils/request-user';

type Place={familyId:string;photoPath:string|null;photoVersion:number};
function fail(message:string,statusCode=400):never{throw createError({statusCode,statusMessage:message});}
function findPlace(user:RequestUser,id:string,manage=false){
 const row=getDatabase().prepare(`SELECT l.family_id AS familyId,sp.photo_path AS photoPath,sp.photo_version AS photoVersion FROM storage_places sp JOIN locations l ON l.id=sp.location_id WHERE sp.id=?`).get(id) as Place|undefined;
 if(!row)fail('存放位置不存在',404);
 (manage?requireFamilyRole:requireFamilyAccess)(user,row.familyId);return row;
}
function pathOf(path:string){if(!/^storage-places\/[a-f0-9-]{36}\.jpg$/.test(path))fail('位置照片路径无效');return join(getAppConfig().storageDir,'images',path);}
export function removeStoragePhotoFile(path:string|null){if(path)try{unlinkSync(pathOf(path));}catch{}}
function checkVersion(row:Place,version:number){if(!Number.isInteger(version)||version<0||version!==row.photoVersion)fail('位置照片已更新，请刷新后重试',409);}
export async function saveStoragePlacePhoto(user:RequestUser,id:string,data:Buffer,mime:string,version:number){
 const row=findPlace(user,id,true);checkVersion(row,version);
 if(!data.length||data.length>8*1024**2)fail('请选择 8 MB 以内的照片',413);
 const [width,height]=imageDimensions(data,mime);
 if(width<1||height<1||width>8192||height>8192||width*height>16*1024**2)fail('照片尺寸过大，请使用 1600 万像素以内、最长边不超过 8192 像素的照片');
 let jpeg:Buffer;
 try{const image=await Jimp.read(data);if(image.bitmap.width>1600||image.bitmap.height>1600)image.scaleToFit({w:1600,h:1600});jpeg=await image.getBuffer(JimpMime.jpeg,{quality:82});}
 catch{fail('照片无法解码，请重新选择 JPG 或 PNG');}
 checkVersion(findPlace(user,id,true),version);
 const path=`storage-places/${randomUUID()}.jpg`,full=pathOf(path);
 await mkdir(join(getAppConfig().storageDir,'images','storage-places'),{recursive:true});await writeFile(full,jpeg,{flag:'wx',mode:0o600});
 try{
  findPlace(user,id,true);
  const changed=getDatabase().prepare('UPDATE storage_places SET photo_path=?,photo_sha256=?,photo_version=photo_version+1 WHERE id=? AND photo_version=?').run(path,createHash('sha256').update(jpeg).digest('hex'),id,version);
  if(!changed.changes)fail('位置照片已更新，请刷新后重试',409);
 }catch(error){await unlink(full).catch(()=>{});throw error;}
 removeStoragePhotoFile(row.photoPath);return {hasPhoto:true,photoVersion:version+1};
}
export function deleteStoragePlacePhoto(user:RequestUser,id:string,version:number){
 const row=findPlace(user,id,true);checkVersion(row,version);
 const changed=getDatabase().prepare('UPDATE storage_places SET photo_path=NULL,photo_sha256=NULL,photo_version=photo_version+1 WHERE id=? AND photo_version=?').run(id,version);
 if(!changed.changes)fail('位置照片已更新，请刷新后重试',409);
 removeStoragePhotoFile(row.photoPath);return {hasPhoto:false,photoVersion:version+1};
}
export async function readStoragePlacePhoto(user:RequestUser,id:string){
 const row=findPlace(user,id);if(!row.photoPath)fail('此存放位置还没有照片',404);
 const data=await readFile(pathOf(row.photoPath)).catch(()=>fail('位置照片文件不存在',404));findPlace(user,id);return data;
}
