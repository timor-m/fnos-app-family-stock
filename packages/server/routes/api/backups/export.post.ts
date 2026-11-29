import {defineEventHandler,setResponseStatus} from 'h3';
import {backupAdmin} from '../../../utils/backup-admin';
import {exportBackup} from '../../../services/backup.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>{const job=exportBackup(backupAdmin(event));setResponseStatus(event,202);return ok(job);});
