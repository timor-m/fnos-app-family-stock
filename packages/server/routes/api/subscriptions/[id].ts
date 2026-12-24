import {createError,defineEventHandler,getRouterParam} from 'h3';
import {deleteSubscription,saveSubscription,findSubscription,publicSubscription} from '../../../services/subscription.service';
import {getRequestUser} from '../../../utils/request-user';
import {subscriptionJson} from '../../../utils/subscription-request';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(async event=>{
 const user=getRequestUser(event),id=getRouterParam(event,'id')||'';
 if(event.req.method==='GET')return ok(publicSubscription(findSubscription(user,id)));
 if(event.req.method==='PATCH')return ok(saveSubscription(user,await subscriptionJson(event),id));
 if(event.req.method==='DELETE')return ok(await deleteSubscription(user,id,await subscriptionJson(event)));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
