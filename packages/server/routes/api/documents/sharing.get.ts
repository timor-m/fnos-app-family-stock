import {defineEventHandler} from 'h3';
import {agentManagementUser} from '../../../utils/agent-management';
import {ok} from '../../../utils/api-response';
import {documentShareCandidates} from '../../../services/document.service';
export default defineEventHandler(event=>ok(documentShareCandidates(agentManagementUser(event))));
