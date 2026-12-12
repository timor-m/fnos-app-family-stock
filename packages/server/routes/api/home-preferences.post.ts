import {defineEventHandler} from 'h3';
import {saveHome} from '../../services/home.service';
import {boundedRequestJson} from '../../utils/request-body';
import {getRequestUser} from '../../utils/request-user';
import {ok} from '../../utils/api-response';

export default defineEventHandler(async event=>{
  const user=getRequestUser(event);
  const body=await boundedRequestJson(event);
  return ok(saveHome(user,body.familyId,body.preferences));
});
