import {createError,defineEventHandler,getRouterParam,getQuery,getHeader,setResponseHeader} from 'h3';
import {saveWardrobeImage,readWardrobeImage,deleteWardrobeImage} from '../../../../../services/wardrobe.service';
import {getRequestUser} from '../../../../../utils/request-user';
import {boundedRequestBody} from '../../../../../utils/request-body';
import {requireLocalBrowserRequest} from '../../../../../services/local-auth.service';
import {ok} from '../../../../../utils/api-response';
export default defineEventHandler(async event=>{
 const user=getRequestUser(event),resource=getRouterParam(event,'resource'),id=getRouterParam(event,'id')||'';
 if(resource!=='items'&&resource!=='brands')throw createError({statusCode:404,statusMessage:'图片接口不存在'});
 if(event.req.method==='GET'){const image=await readWardrobeImage(user,resource,id);setResponseHeader(event,'content-type',image.mime);setResponseHeader(event,'cache-control','private, no-store');setResponseHeader(event,'x-content-type-options','nosniff');return image.data;}
 const version=typeof getQuery(event).version==='string'?Number(getQuery(event).version):NaN;
 if(event.req.method==='POST')return ok(await saveWardrobeImage(user,resource,id,await boundedRequestBody(event,(resource==='brands'?2:8)*1024**2),(getHeader(event,'content-type')||'').split(';')[0].trim().toLowerCase(),version));
 if(event.req.method==='DELETE'){requireLocalBrowserRequest(event);return ok(deleteWardrobeImage(user,resource,id,version));}
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
