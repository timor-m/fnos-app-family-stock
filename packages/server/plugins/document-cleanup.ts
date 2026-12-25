import {definePlugin} from 'nitro';
import {maintenanceOperation} from '../services/data-maintenance';
import {cleanupDocumentFiles} from '../services/document.service';
export default definePlugin(app=>{
 const timer=setInterval(()=>{
  if(maintenanceOperation())return;
  try{cleanupDocumentFiles();}catch{console.error('证照暂存文件清理失败，将在下次维护时重试');}
 },30*60*1000);
 timer.unref();
 app.hooks.hook('close',()=>{clearInterval(timer);});
});
