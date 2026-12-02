import {defineEventHandler} from 'h3';
import {localAccountDirectory} from '../../../services/local-auth.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>ok(localAccountDirectory(event)));
