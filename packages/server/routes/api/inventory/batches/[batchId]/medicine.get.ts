import {defineEventHandler,getRouterParam} from 'h3';
import {getMedicineLifecycle} from '../../../../../services/medicine-lifecycle.service';
import {getRequestUser} from '../../../../../utils/request-user';
import {ok} from '../../../../../utils/api-response';
export default defineEventHandler(event=>ok(getMedicineLifecycle(getRequestUser(event),getRouterParam(event,'batchId')||'')));
