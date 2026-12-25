import {createError,defineEventHandler,getRouterParam} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {boundedRequestJson} from '../../../utils/request-body';
import {ok} from '../../../utils/api-response';
import {getDocument,saveDocument,deleteDocument,purgeDocument} from '../../../services/document.service';
export default defineEventHandler(async event=>{
 const user=agentManagementUser(event),id=getRouterParam(event,'id')||'';
 if(event.method==='GET')return ok(getDocument(user,id));
 const body=await boundedRequestJson(event);
 if(event.method==='PUT')return ok(saveDocument(user,body,id));
 if(event.method==='DELETE')return ok(body.permanent===true?purgeDocument(user,id,body.revision):deleteDocument(user,id,body.version));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
