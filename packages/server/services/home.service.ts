import {createError} from 'h3';
import {defaultHome,parseHome,type HomeStats} from '../../shared/home';
import {getDatabase} from '../database/client';
import {requireFamilyAccess} from '../utils/access-control';
import type {RequestUser} from '../utils/request-user';

function key(user:RequestUser,familyId:string){
  return 'home:'+JSON.stringify([user.id,familyId]);
}

// The dashboard has already checked family membership.
export function readHome(user:RequestUser,familyId:string){
  const row=getDatabase().prepare('SELECT value_json FROM app_settings WHERE setting_key=?').get(key(user,familyId)) as {value_json:string}|undefined;
  if(!row)return defaultHome;
  try{return parseHome(JSON.parse(row.value_json))??defaultHome;}catch{return defaultHome;}
}

export function saveHome(user:RequestUser,familyId:string,value:unknown){
  const preferences=parseHome(value);
  if(typeof familyId!=='string'||!familyId||!preferences)throw createError({statusCode:400,statusMessage:'请检查首页设置'});
  requireFamilyAccess(user,familyId);
  getDatabase().prepare(`INSERT INTO app_settings(setting_key,value_json) VALUES(?,?)
    ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,updated_at=CURRENT_TIMESTAMP`)
    .run(key(user,familyId),JSON.stringify(preferences));
  return preferences;
}

export function homeStats(rows:ReadonlyArray<{categoryName:string;locationName:string;daysRemaining:number|null}>):HomeStats{
  function group(labelFor:(row:typeof rows[number])=>string){
    const counts=new Map<string,number>();
    for(const row of rows){
      const label=labelFor(row);
      counts.set(label,(counts.get(label)??0)+1);
    }
    return Array.from(counts,([label,count])=>({label,count}));
  }
  const largestFirst=(a:{count:number},b:{count:number})=>b.count-a.count;
  const bands=['已过期','今天至 7 天','8 至 30 天','超过 30 天','未标日期'];
  return {
    category:group(row=>row.categoryName||'未分类').sort(largestFirst),
    location:group(row=>row.locationName||'未指定').sort(largestFirst),
    expiry:group(({daysRemaining:d})=>bands[d===null?4:d<0?0:d<=7?1:d<=30?2:3])
      .sort((a,b)=>bands.indexOf(a.label)-bands.indexOf(b.label))
  };
}
