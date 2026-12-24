import {defineEventHandler,getQuery} from 'h3';
import {listLocalAccounts,listLocalAccountsPage} from '../../../services/local-auth.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>{const query=getQuery(event);return ok(query.page!==undefined?listLocalAccountsPage(event,query):listLocalAccounts(event));});
