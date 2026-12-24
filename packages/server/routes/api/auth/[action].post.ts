import { createError, defineEventHandler, getRouterParam } from 'h3';
import { changeLocalPassword, localAuthRequired, loginLocalAccount, logoutLocalAccount, requireLocalBrowserRequest, setupLocalAccount,createLocalAccount,manageLocalAccount,updateLocalProfile,setLocalFamilyPermissions } from '../../../services/local-auth.service';
import { ok } from '../../../utils/api-response';
export default defineEventHandler(async event=>{
  if (!localAuthRequired()) throw createError({statusCode:404,statusMessage:'当前使用飞牛登录或开发模式'});
  requireLocalBrowserRequest(event);
  const action=getRouterParam(event,'action');
  const length=Number(event.req.headers.get('content-length')||0);
  if (length>16384) throw createError({statusCode:413,statusMessage:'账号请求过大'});
  const reader=event.req.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
  if(reader){try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();throw createError({statusCode:413,statusMessage:'账号请求过大'});}chunks.push(value);}}finally{reader.releaseLock();}}
  let body:Record<string,unknown>;
  try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{throw createError({statusCode:400,statusMessage:'请求格式无效'});}
  if (!body||typeof body!=='object'||Array.isArray(body)) throw createError({statusCode:400,statusMessage:'请求格式无效'});
  if(action==='accounts')return ok(await createLocalAccount(event,body));
  if(action==='account-action')return ok(await manageLocalAccount(event,body));
  if(action==='profile')return ok(updateLocalProfile(event,body));
  if(action==='family-permissions')return ok(setLocalFamilyPermissions(event,body));
  if (action==='setup') await setupLocalAccount(event,body);
  else if (action==='login') await loginLocalAccount(event,body);
  else if (action==='logout') logoutLocalAccount(event);
  else if (action==='password') await changeLocalPassword(event,body);
  else throw createError({statusCode:404,statusMessage:'登录接口不存在'});
  return ok({ok:true});
});
