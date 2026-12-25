import {createError,defineEventHandler,getQuery,getHeader} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {boundedRequestBody} from '../../../utils/request-body';
import {ok} from '../../../utils/api-response';
import {uploadDocumentFile,discardDocumentUpload} from '../../../services/document.service';
export default defineEventHandler(async event=>{
 const user=agentManagementUser(event),q=getQuery(event);
 if(event.method==='DELETE')return ok(discardDocumentUpload(user,String(q.id||'')));
 if(event.method==='POST')return ok(await uploadDocumentFile(user,await boundedRequestBody(event,20*1024**2),(getHeader(event,'content-type')||'').split(';')[0].trim().toLowerCase(),q.name));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
