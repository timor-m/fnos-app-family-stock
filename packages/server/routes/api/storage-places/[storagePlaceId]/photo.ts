import {createError,defineEventHandler,getRouterParam,getQuery,getHeader,setResponseHeader} from 'h3';
import {saveStoragePlacePhoto,readStoragePlacePhoto,deleteStoragePlacePhoto} from '../../../../services/storage-place-photo.service';
import {getRequestUser} from '../../../../utils/request-user';
import {boundedRequestBody} from '../../../../utils/request-body';
import {requireLocalBrowserRequest} from '../../../../services/local-auth.service';
import {ok} from '../../../../utils/api-response';
export default defineEventHandler(async event=>{
 const user=getRequestUser(event),id=getRouterParam(event,'storagePlaceId')||'';
 if(event.req.method==='GET'){
  const photo=await readStoragePlacePhoto(user,id);
  setResponseHeader(event,'content-type','image/jpeg');setResponseHeader(event,'cache-control','private, no-store');setResponseHeader(event,'x-content-type-options','nosniff');return photo;
 }
 requireLocalBrowserRequest(event);
 const version=typeof getQuery(event).version==='string'?Number(getQuery(event).version):NaN;
 if(event.req.method==='POST')return ok(await saveStoragePlacePhoto(user,id,await boundedRequestBody(event,8*1024**2),(getHeader(event,'content-type')||'').split(';')[0].trim().toLowerCase(),version));
 if(event.req.method==='DELETE')return ok(deleteStoragePlacePhoto(user,id,version));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
