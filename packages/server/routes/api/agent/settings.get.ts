import { defineEventHandler,getQuery } from 'h3';
import {agentListenerStatus} from '../../../services/agent-listener.service';
import { agentSettings, listAgentGrants,listAgentGrantsPage } from '../../../services/agent-access.service';
import { listAgentOperations,listAgentOperationsPage } from '../../../services/agent-tools.service';
import { agentManagementUser } from '../../../utils/agent-management';
import { ok } from '../../../utils/api-response';
export default defineEventHandler(event=>{
 const user=agentManagementUser(event),query=getQuery(event);
 const page=query.grantsPage===undefined?null:listAgentGrantsPage(user,{page:query.grantsPage,pageSize:query.grantsPageSize});
 const operations=query.operationsPage===undefined?null:listAgentOperationsPage(user,{page:query.operationsPage,pageSize:query.operationsPageSize,operationId:query.operationId});
 return ok({...agentSettings(),listener:agentListenerStatus(),grants:page?.items??listAgentGrants(user),
  ...(page?{grantPagination:{total:page.total,page:page.page,pageSize:page.pageSize}}:{}),
  operations:operations?.items??listAgentOperations(user),
  ...(operations?{operationPagination:{total:operations.total,page:operations.page,pageSize:operations.pageSize}}:{}),
  canManage:user.isGatewayAdmin||(!user.isGatewayAuthenticated&&user.id==='local-owner')});
});
