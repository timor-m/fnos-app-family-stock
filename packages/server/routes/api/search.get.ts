import {defineEventHandler,getQuery} from 'h3';
import {listAssets} from '../../services/asset-list.service';
import {listSubscriptionsPage} from '../../services/subscription.service';
import {searchWardrobeItems} from '../../services/wardrobe.service';
import {getRequestUser} from '../../utils/request-user';
import {ok} from '../../utils/api-response';
export default defineEventHandler(event=>{
 const user=getRequestUser(event),query=getQuery(event),q=typeof query.q==='string'?query.q.trim().slice(0,200):'',familyId=typeof query.familyId==='string'?query.familyId:'';
 const empty={items:[],total:0,page:1,pageSize:10};
 if(!q)return ok({physical:empty,subscriptions:empty,wardrobe:empty});
 // Reuse the family access checks; wardrobe search enforces ownership or explicit family sharing.
 const physical=familyId?listAssets(user,familyId,{q,view:'batches',assetType:'physical',page:query.physicalPage,pageSize:10}):{...empty,physicalCount:0,subscriptionCount:0};
 const subscriptions=familyId?listSubscriptionsPage(user,familyId,{q,status:'all',page:query.subscriptionsPage,pageSize:10}):empty;
 return ok({physical,subscriptions,wardrobe:searchWardrobeItems(user,q,query.wardrobePage)});
});
