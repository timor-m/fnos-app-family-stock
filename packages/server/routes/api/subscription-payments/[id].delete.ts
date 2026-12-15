import {defineEventHandler,getRouterParam} from 'h3';
import {deleteSubscriptionPayment} from '../../../services/subscription-billing.service';
import {getRequestUser} from '../../../utils/request-user';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>ok(deleteSubscriptionPayment(getRequestUser(event),getRouterParam(event,'id')||'')));
