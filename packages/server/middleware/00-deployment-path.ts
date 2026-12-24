import {defineEventHandler,getRequestURL,sendRedirect} from 'h3';
import templateConfig from '../../../template.config.json' with {type:'json'};
import {moveLocalSessionCookie} from '../services/local-auth.service';

export default defineEventHandler(event=>{
  if(process.env.APP_DEPLOYMENT!=='docker')return;
  const url=getRequestURL(event),previousPath=templateConfig.gatewayPrefix;
  if(url.pathname!==previousPath&&!url.pathname.startsWith(previousPath+'/'))return;
  moveLocalSessionCookie(event,previousPath+'/');
  const target='/'+url.pathname.slice(previousPath.length).replace(/^\/+/, '')+url.search;
  return sendRedirect(event,target,308);
});
