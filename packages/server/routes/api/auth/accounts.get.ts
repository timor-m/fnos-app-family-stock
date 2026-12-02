import {defineEventHandler} from 'h3';
import {listLocalAccounts} from '../../../services/local-auth.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>ok(listLocalAccounts(event)));
