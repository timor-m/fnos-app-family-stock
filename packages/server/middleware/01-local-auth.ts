import { createError, defineEventHandler, getRequestURL, setHeader } from 'h3';
import { localAuthRequired, localSession, requireLocalBrowserRequest } from '../services/local-auth.service';
import { stripGatewayPrefix } from '../utils/ui-files';
import {getGatewayUser} from '../utils/gateway-user';

export default defineEventHandler(event=>{
  const path=stripGatewayPrefix(getRequestURL(event).pathname);
  // MCP keeps its own bearer-token authentication; no browser session is accepted there.
  if (!path.startsWith('/api/')) return;
  setHeader(event,'Cache-Control','private, no-store');
  if (path==='/api/auth/status'||path==='/api/health') return;
  if(!localAuthRequired()){
    if(process.env.FNOS_SOCKET_PATH)getGatewayUser(event);
    return;
  }
  if (!['GET','HEAD'].includes(event.method)) requireLocalBrowserRequest(event);
  if (['/api/auth/setup','/api/auth/login'].includes(path)) return;
  const session=localSession(event);
  if (!session) throw createError({statusCode:401,statusMessage:'请先登录家藏'});
  if(session.mustChangePassword&&!['/api/auth/password','/api/auth/logout','/api/session'].includes(path))throw createError({statusCode:403,statusMessage:'请先修改临时密码'});
});
