import {defineEventHandler,getRouterParam,readBody} from 'h3';
import {actOnMedicine} from '../../../../../services/medicine-lifecycle.service';
import {getRequestUser} from '../../../../../utils/request-user';
import {ok} from '../../../../../utils/api-response';
export default defineEventHandler(async event=>ok(actOnMedicine(getRequestUser(event),getRouterParam(event,'batchId')||'',await readBody(event)||{})));
