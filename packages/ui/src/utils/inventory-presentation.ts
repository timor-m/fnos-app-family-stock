import type {Dashboard,IntakeDraft,InventoryItem} from '../types/api';
export function inventoryExpiry(item:InventoryItem){
  const date=item.categoryKey==='medicine'&&item.medicine?.configured?item.managementExpirationDate||null:item.expirationDate;
  const label=item.categoryKey!=='medicine'?'到期日期':date&&item.expirationDate&&date<item.expirationDate?'开封后期限':item.medicine?.configured?'最早已知期限':'包装有效期';
  return {date,label};
}
export function draftNeedsAction(item:IntakeDraft){return ['draft','uploading','needs_review','failed'].includes(item.status)||['waiting_runtime','needs_review','failed'].includes(item.processingStage||'');}
export function pendingActionCount(dashboard:Dashboard,drafts:IntakeDraft[],actionCount?:number){
  return (dashboard.subscriptionReminders?.length||0)+new Set([...dashboard.expiring,...dashboard.medicineReview||[]].map(item=>item.batchId)).size+dashboard.summary.lowStockCount+(actionCount??drafts.filter(item=>!['completed','cancelled'].includes(item.status)&&draftNeedsAction(item)).length);
}
