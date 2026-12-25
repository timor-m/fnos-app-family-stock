import {defineEventHandler,setResponseHeader} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {ok} from '../../../utils/api-response';
import {documentSummary} from '../../../services/document.service';
export default defineEventHandler(event=>{
 const user=agentManagementUser(event);
 setResponseHeader(event,'cache-control','private, no-store');
 return ok(documentSummary(user));
});
