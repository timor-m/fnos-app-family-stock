import {agentManagementUser} from '../../../../utils/agent-management';
import {createError,defineEventHandler,getRouterParam} from 'h3';
import {wardrobeResource,getWardrobeRecord,saveWardrobe,deleteWardrobe} from '../../../../services/wardrobe.service';
import {getRequestUser} from '../../../../utils/request-user';
import {boundedRequestJson} from '../../../../utils/request-body';
import {ok} from '../../../../utils/api-response';
export default defineEventHandler(async event=>{
 const user=event.req.method==='GET'?getRequestUser(event):agentManagementUser(event),resource=wardrobeResource(getRouterParam(event,'resource')),id=getRouterParam(event,'id')||'';
 if(event.req.method==='GET')return ok(getWardrobeRecord(user,resource,id));
 if(event.req.method==='PUT')return ok(saveWardrobe(user,resource,await boundedRequestJson(event),id));
 if(event.req.method==='DELETE')return ok(deleteWardrobe(user,resource,id,(await boundedRequestJson(event)).version));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
