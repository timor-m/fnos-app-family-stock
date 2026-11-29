import {defineEventHandler,getRouterParam} from 'h3';
import {backupAdmin} from '../../../utils/backup-admin';
import {deleteBackup} from '../../../services/backup.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>ok(deleteBackup(backupAdmin(event),getRouterParam(event,'id')||'')));
