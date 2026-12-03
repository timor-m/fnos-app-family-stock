import {defineEventHandler,getQuery,setResponseHeader} from 'h3';
import {listAgentOperationsPage} from '../../../services/agent-tools.service';
import {agentManagementUser} from '../../../utils/agent-management';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>{
 const query=getQuery(event);setResponseHeader(event,'cache-control','no-store');
 return ok(listAgentOperationsPage(agentManagementUser(event),{page:query.page,pageSize:query.pageSize,operationId:query.operationId}));
});
