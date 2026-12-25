import {createError,defineEventHandler,getQuery} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {boundedRequestJson} from '../../../utils/request-body';
import {ok} from '../../../utils/api-response';
import {listDocumentProfiles,saveDocumentProfile,deleteDocumentProfile} from '../../../services/document.service';
export default defineEventHandler(async event=>{
 const user=agentManagementUser(event),id=String(getQuery(event).id||'');
 if(event.method==='GET')return ok(listDocumentProfiles(user));
 const body=await boundedRequestJson(event);
 if(event.method==='POST')return ok(saveDocumentProfile(user,body));
 if(event.method==='PUT')return ok(saveDocumentProfile(user,body,id));
 if(event.method==='DELETE')return ok(deleteDocumentProfile(user,id,body.version));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
