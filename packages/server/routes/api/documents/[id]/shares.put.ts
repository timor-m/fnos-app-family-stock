import {defineEventHandler,getRouterParam} from 'h3';
import {agentManagementUser} from '../../../../utils/agent-management';
import {boundedRequestJson} from '../../../../utils/request-body';
import {ok} from '../../../../utils/api-response';
import {shareDocument} from '../../../../services/document.service';
export default defineEventHandler(async event=>ok(shareDocument(agentManagementUser(event),getRouterParam(event,'id')||'',await boundedRequestJson(event))));
