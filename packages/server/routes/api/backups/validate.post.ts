import {defineEventHandler,setResponseStatus} from 'h3';
import {backupAdmin} from '../../../utils/backup-admin';
import {uploadBackup} from '../../../services/backup.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(async event=>{const admin=backupAdmin(event);const job=await uploadBackup(admin,event.req.body);setResponseStatus(event,202);return ok(job);});
