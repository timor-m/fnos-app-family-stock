import {createError,defineEventHandler,getQuery} from 'h3';
import {listSubscriptions,saveSubscription} from '../../../services/subscription.service';
import {getRequestUser} from '../../../utils/request-user';
import {subscriptionJson} from '../../../utils/subscription-request';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(async event=>{
 const user=getRequestUser(event);
 if(event.req.method==='GET')return ok(listSubscriptions(user,String(getQuery(event).familyId||'')));
 if(event.req.method==='POST')return ok(saveSubscription(user,await subscriptionJson(event)));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
