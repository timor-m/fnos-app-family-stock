import {defineEventHandler,getQuery,setHeader} from 'h3';
import {backupAdmin} from '../../../utils/backup-admin';
import {listBackups} from '../../../services/backup.service';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(event=>{
  setHeader(event,'cache-control','no-store');const query=getQuery(event);
  const paginated=query.page!==undefined||query.jobsPage!==undefined;
  return ok(listBackups(backupAdmin(event),paginated?{page:query.page,pageSize:query.pageSize,jobsPage:query.jobsPage,jobsPageSize:query.jobsPageSize}:undefined));
});
