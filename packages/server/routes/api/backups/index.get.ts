import {defineEventHandler,setHeader} from 'h3';
import {backupAdmin} from '../../../utils/backup-admin';
import {listBackups} from '../../../services/backup.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>{setHeader(event,'cache-control','no-store');return ok(listBackups(backupAdmin(event)));});
