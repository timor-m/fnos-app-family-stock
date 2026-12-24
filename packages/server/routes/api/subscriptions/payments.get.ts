import {defineEventHandler,getQuery} from 'h3';
import {listSubscriptionPayments} from '../../../services/subscription-billing.service';
import {getRequestUser} from '../../../utils/request-user';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>{const query=getQuery(event);return ok(listSubscriptionPayments(getRequestUser(event),String(query.familyId||''),query));});
