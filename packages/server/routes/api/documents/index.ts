import {createError,defineEventHandler,getQuery} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {boundedRequestJson} from '../../../utils/request-body';
import {ok} from '../../../utils/api-response';
import {listDocuments,saveDocument,cleanupDocumentFiles} from '../../../services/document.service';
export default defineEventHandler(async event=>{
 const user=agentManagementUser(event);
 if(event.method==='GET'){cleanupDocumentFiles();return ok(listDocuments(user,getQuery(event)));}
 if(event.method==='POST')return ok(saveDocument(user,await boundedRequestJson(event)));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
