import {defineEventHandler,readBody,setResponseStatus} from 'h3';
import {backupAdmin} from '../../../utils/backup-admin';
import {restoreBackup} from '../../../services/backup.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(async event=>{const admin=backupAdmin(event);const job=restoreBackup(admin,await readBody(event)||{});setResponseStatus(event,202);return ok(job);});
