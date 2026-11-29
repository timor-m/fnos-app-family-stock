import {createError} from 'h3';
import {emptyMedicineProfile,type MedicineProfile} from '../../shared/medicine.ts';
export function parseMedicineProfile(value:unknown):MedicineProfile {
  const profile=emptyMedicineProfile();
  if(value==null)return profile;
  if(typeof value!=='object'||Array.isArray(value))throw createError({statusCode:400,statusMessage:'药品资料格式无效'});
  for(const key of Object.keys(profile) as (keyof MedicineProfile)[]) {
    const raw=(value as Record<string,unknown>)[key];
    if(raw==null)continue;
    if(typeof raw!=='string'||raw.length>(key==='instructions'?10000:2000))throw createError({statusCode:400,statusMessage:'药品资料长度或格式无效'});
    profile[key]=raw.trim();
  }
  return profile;
}
