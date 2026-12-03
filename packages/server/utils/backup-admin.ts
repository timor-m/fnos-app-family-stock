import {createError,getHeader,getRequestURL,type H3Event} from 'h3';
import {getGatewayUser} from './gateway-user';
import {getAppConfig} from './runtime-config';
import {requireAppAdmin} from './access-control';
import type {RequestUser} from './request-user';
import {isConfiguredAppOrigin} from './app-origins';
export function backupAdmin(event:H3Event):RequestUser {
  if(getHeader(event,'authorization'))throw createError({statusCode:403,statusMessage:'备份恢复只允许设备管理员通过应用页面操作'});
  const identity=getGatewayUser(event);
  if(process.env.FNOS_SOCKET_PATH&&!identity.authenticated)throw createError({statusCode:401,statusMessage:'请先通过飞牛登录'});
  const user={id:identity.uid||'local-owner',displayName:identity.username||'家庭管理员',isGatewayAuthenticated:identity.authenticated,isGatewayAdmin:identity.isAdmin};
  requireAppAdmin(user);
  if(!['GET','HEAD'].includes(event.method)){
    const origin=getHeader(event,'origin');
    const devOrigin=process.env.NODE_ENV!=='production'?new URL(process.env.VITE_DEV_SERVER_URL||`http://127.0.0.1:${Number(process.env.WEB_PORT||Number(getAppConfig().appPort)+1)}`).origin:null;
    const valid=Boolean(origin&&URL.canParse(origin)&&new URL(origin).origin===origin&&['http:','https:'].includes(new URL(origin).protocol));
    const allowed=process.env.FNOS_SOCKET_PATH?valid:origin===getRequestURL(event).origin||origin===devOrigin||isConfiguredAppOrigin(origin);
    if(!allowed||getHeader(event,'x-family-stock-request')!=='1'||getHeader(event,'sec-fetch-site')==='cross-site')throw createError({statusCode:403,statusMessage:'请从家藏页面提交操作'});
  }
  // Never writes the live database: job polling remains safe while database directories are swapped.
  return user;
}
