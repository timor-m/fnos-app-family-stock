import {defineEventHandler} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {boundedRequestJson} from '../../../utils/request-body';
import {restoreTrash} from '../../../services/trash.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(async event=>ok(restoreTrash(agentManagementUser(event),await boundedRequestJson(event))));
