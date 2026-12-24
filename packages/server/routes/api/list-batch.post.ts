import {createError,defineEventHandler} from 'h3';
import {changeInventoryList} from '../../services/inventory.service';
import {changeWardrobeItems} from '../../services/wardrobe.service';
import {boundedRequestJson} from '../../utils/request-body';
import {getRequestUser} from '../../utils/request-user';
import {ok} from '../../utils/api-response';

export default defineEventHandler(async event=>{
  const user=getRequestUser(event);
  const body=await boundedRequestJson(event);
  const invalid=()=>createError({statusCode:400,statusMessage:'请选择 1 至 50 条不同的记录和有效操作'});
  if(!Array.isArray(body.items)||!body.items.length||body.items.length>50||typeof body.scope!=='string'||!body.scope)throw invalid();
  const ids=new Set<string>();
  const items=body.items.map(row=>{
    if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id))throw invalid();
    ids.add(row.id);
    return {id:row.id,version:row.version,quantity:row.quantity,unit:row.unit,batchCount:row.batchCount,locationId:row.locationId};
  });
  switch(body.action){
    case 'transfer': changeInventoryList(user,body.scope,items,body);break;
    case 'archive-products': changeInventoryList(user,body.scope,items);break;
    case 'archive-clothes': changeWardrobeItems(user,body.scope,items);break;
    case 'classify':
      if(typeof body.categoryKey!=='string'||!body.categoryKey)throw invalid();
      changeWardrobeItems(user,body.scope,items,body.categoryKey);break;
    default: throw invalid();
  }
  return ok({count:items.length});
});
