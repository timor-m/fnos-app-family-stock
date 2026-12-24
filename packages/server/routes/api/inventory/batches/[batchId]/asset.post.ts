import {defineEventHandler,getRouterParam,readBody} from 'h3';
import {actOnAsset} from '../../../../../services/asset.service';
import {agentManagementUser} from '../../../../../utils/agent-management';
import {ok} from '../../../../../utils/api-response';
export default defineEventHandler(async event=>ok(actOnAsset(agentManagementUser(event),getRouterParam(event,'batchId')||'',await readBody(event)||{})));
