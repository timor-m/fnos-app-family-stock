import {createError,defineEventHandler,getRouterParam,getQuery,getHeader,setResponseHeader} from 'h3';
import {renewSubscription,recordSubscriptionPayment,readSubscriptionLogo,saveSubscriptionLogo} from '../../../../services/subscription.service';
import {getRequestUser} from '../../../../utils/request-user';
import {subscriptionBody,subscriptionJson} from '../../../../utils/subscription-request';
import {ok} from '../../../../utils/api-response';
export default defineEventHandler(async event=>{
 const user=getRequestUser(event),id=getRouterParam(event,'id')||'',action=getRouterParam(event,'action');
 if(action==='payments'&&event.req.method==='POST')return ok(recordSubscriptionPayment(user,id,await subscriptionJson(event)));
 if(action==='renew'&&event.req.method==='POST')return ok(renewSubscription(user,id,await subscriptionJson(event)));
 if(action==='logo'&&event.req.method==='GET'){
  const png=await readSubscriptionLogo(user,id);setResponseHeader(event,'content-type','image/png');setResponseHeader(event,'cache-control','private, no-store');setResponseHeader(event,'x-content-type-options','nosniff');return png;
 }
 if(action==='logo'&&event.req.method==='POST')return ok(await saveSubscriptionLogo(user,id,await subscriptionBody(event,2*1024**2),getHeader(event,'content-type')||'',Number(getQuery(event).version)));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
