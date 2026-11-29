import {defineEventHandler,getRequestURL} from 'h3';
import {getAppConfig} from '../utils/runtime-config';
import {trackDataRequest} from '../services/data-maintenance';
export default defineEventHandler(event=>{
  const path=getRequestURL(event).pathname;
  const base=getAppConfig().gatewayPrefix.replace(/\/$/,'');
  if(path.startsWith(`${base}/api/backups`)||path.startsWith('/api/backups'))return;
  if(path.includes('/api/')||path.endsWith('/mcp'))trackDataRequest(release=>{
    event.node.res.once('finish',release);event.node.res.once('close',release);
  });
});
