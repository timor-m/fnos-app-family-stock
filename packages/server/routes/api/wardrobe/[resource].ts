import {createError,defineEventHandler,getQuery,getRouterParam} from 'h3';
import {wardrobeResource,listWardrobe,listWardrobeProfiles,saveWardrobe} from '../../../services/wardrobe.service';
import {getRequestUser} from '../../../utils/request-user';
import {boundedRequestJson} from '../../../utils/request-body';
import {ok} from '../../../utils/api-response';
export default defineEventHandler(async event=>{
 const user=getRequestUser(event),resource=wardrobeResource(getRouterParam(event,'resource'));
 if(event.req.method==='GET'){
  if(resource==='profiles')return ok(listWardrobeProfiles(user));
  const q=getQuery(event),text=(key:string)=>typeof q[key]==='string'?q[key] as string:undefined;
  return ok(listWardrobe(user,resource,{profileId:text('profileId'),q:text('q'),sort:text('sort'),season:text('season'),category:text('category'),gender:text('gender'),brandId:text('brandId'),page:q.page,pageSize:q.pageSize}));
 }
 if(event.req.method==='POST')return ok(saveWardrobe(user,resource,await boundedRequestJson(event)));
 throw createError({statusCode:405,statusMessage:'请求方法无效'});
});
