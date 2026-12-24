import {createError,defineEventHandler,readBody} from 'h3';
import {saveOcrInstallSettings} from '../../../services/ocr-install-settings.service';
import {ocrRuntimeInstaller} from '../../../services/ocr-runtime-installer.service';
import {requireAppAdmin} from '../../../utils/access-control';
import {getRequestUser} from '../../../utils/request-user';
import {ok} from '../../../utils/api-response';

export default defineEventHandler(async event=>{
  requireAppAdmin(getRequestUser(event));
  const body=await readBody(event);
  if(!body||typeof body!=='object'||Array.isArray(body))throw createError({statusCode:400,statusMessage:'镜像源配置格式无效'});
  if(ocrRuntimeInstaller.getStatus().running)throw createError({statusCode:409,statusMessage:'OCR 正在安装，完成后可更换镜像源'});
  return ok(saveOcrInstallSettings(body));
});
