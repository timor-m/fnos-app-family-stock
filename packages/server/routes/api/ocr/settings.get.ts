import {defineEventHandler} from 'h3';
import {getOcrInstallSettings} from '../../../services/ocr-install-settings.service';
import {requireAppAdmin} from '../../../utils/access-control';
import {getRequestUser} from '../../../utils/request-user';
import {ok} from '../../../utils/api-response';

export default defineEventHandler(event=>{
  requireAppAdmin(getRequestUser(event));
  return ok(getOcrInstallSettings());
});
