import {defineEventHandler,getRouterParam} from 'h3';
import {getAssetDetail} from '../../../../../services/asset.service';
import {getRequestUser} from '../../../../../utils/request-user';
import {ok} from '../../../../../utils/api-response';
export default defineEventHandler(event=>ok(getAssetDetail(getRequestUser(event),getRouterParam(event,'batchId')||'')));
