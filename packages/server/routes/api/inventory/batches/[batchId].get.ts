import {createError,defineEventHandler,getRouterParam} from 'h3';
import {getDatabase} from '../../../../database/client';
import {inventorySelect,hydrateInventory,type InventoryRow} from '../../../../services/inventory-read.service';
import {getRequestUser} from '../../../../utils/request-user';
import {ok} from '../../../../utils/api-response';
export default defineEventHandler(event=>{
 const user=getRequestUser(event),id=getRouterParam(event,'batchId')||'';
 const rows=getDatabase().prepare(`${inventorySelect} JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=? WHERE b.id=? AND p.deleted_at IS NULL`).all(user.id,id) as InventoryRow[];
 if(!rows.length)throw createError({statusCode:404,statusMessage:'库存物品不存在'});
 return ok(hydrateInventory(rows)[0]);
});
