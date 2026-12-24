import {defineEventHandler,getQuery} from 'h3';
import {listAssets} from '../../services/asset-list.service';
import {getRequestUser} from '../../utils/request-user';
import {ok} from '../../utils/api-response';
export default defineEventHandler(event=>{
  const q=getQuery(event),text=(key:string)=>typeof q[key]==='string'?q[key] as string:undefined;
  return ok(listAssets(getRequestUser(event),text('familyId')||'default-family',{
    page:q.page,pageSize:q.pageSize,deviceStatus:text('deviceStatus'),scope:text('scope'),sort:text('sort'),view:text('view'),assetType:text('assetType'),q:text('q'),
    includeChildren:q.includeChildren!=='false',locationId:text('locationId'),storagePlaceId:text('storagePlaceId'),stock:text('stock'),productId:text('productId'),unit:text('unit')
  }));
});
