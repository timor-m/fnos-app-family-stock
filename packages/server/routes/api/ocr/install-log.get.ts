import {defineEventHandler,setHeader} from 'h3';
import {requireAppAdmin} from '../../../utils/access-control';
import {agentManagementUser} from '../../../utils/agent-management';
import {ocrRuntimeInstaller} from '../../../services/ocr-runtime-installer.service';
export default defineEventHandler(event=>{
 requireAppAdmin(agentManagementUser(event));
 setHeader(event,'Cache-Control','no-store');
 setHeader(event,'Content-Type','text/plain; charset=utf-8');
 setHeader(event,'Content-Disposition','attachment; filename="ocr-install.log"');
 return ocrRuntimeInstaller.readLog();
});
