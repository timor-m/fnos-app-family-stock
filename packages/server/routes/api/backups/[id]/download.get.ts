import {defineEventHandler,getRouterParam,setHeader,sendStream} from 'h3';
import {createReadStream,statSync} from 'node:fs';
import {backupAdmin} from '../../../../utils/backup-admin';
import {backupDownload} from '../../../../services/backup.service';
export default defineEventHandler(event=>{const file=backupDownload(backupAdmin(event),getRouterParam(event,'id')||'');setHeader(event,'content-type','application/gzip');setHeader(event,'content-length',statSync(file.path).size);setHeader(event,'content-disposition',`attachment; filename="${file.filename}"`);setHeader(event,'cache-control','no-store');return sendStream(event,createReadStream(file.path));});
