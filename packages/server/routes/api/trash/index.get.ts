import {defineEventHandler,getQuery} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {listTrash} from '../../../services/trash.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>ok(listTrash(agentManagementUser(event),getQuery(event))));
