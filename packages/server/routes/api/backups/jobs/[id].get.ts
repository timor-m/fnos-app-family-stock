import {defineEventHandler,getRouterParam,setHeader} from 'h3';
import {backupAdmin} from '../../../../utils/backup-admin';
import {backupJob} from '../../../../services/backup.service';
import {ok} from '../../../../utils/api-response';
export default defineEventHandler(event=>{setHeader(event,'cache-control','no-store');return ok(backupJob(backupAdmin(event),getRouterParam(event,'id')||''));});
