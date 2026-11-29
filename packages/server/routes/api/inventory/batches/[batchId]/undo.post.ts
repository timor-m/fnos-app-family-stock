import {createError,defineEventHandler,getRouterParam,readBody} from 'h3';
import {undoStockConsumption} from '../../../../../services/inventory.service';
import {ok} from '../../../../../utils/api-response';
import {getRequestUser} from '../../../../../utils/request-user';
export default defineEventHandler(async event=>{
  const body=await readBody<Record<string,unknown>>(event);
  if(typeof body?.transactionId!=='string'||body.transactionId.length>100)throw createError({statusCode:400,statusMessage:'请选择要撤销的消耗记录'});
  return ok(undoStockConsumption(getRouterParam(event,'batchId')||'',body.transactionId,getRequestUser(event)));
});
