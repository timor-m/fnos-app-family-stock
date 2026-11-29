import {defineEventHandler,readBody} from 'h3';
import {backupAdmin} from '../../../utils/backup-admin';
import {assignRestoredFamily} from '../../../services/backup.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(async event=>{const admin=backupAdmin(event);return ok(assignRestoredFamily(admin,await readBody(event)||{}));});
