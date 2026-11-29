import {getDatabase} from '../database/client';
import {packageExpiry,type MedicinePackage,type MedicineSummary} from '../../shared/medicine';
export function getMedicineSummary(batchId:string,expiration:string|null):MedicineSummary {
  const db=getDatabase();
  const lot=db.prepare('SELECT units_per_stock AS ratio,base_unit AS unit FROM medicine_lots WHERE batch_id=?').get(batchId) as {ratio:number;unit:string}|undefined;
  const empty:MedicineSummary={configured:false,quantity:0,unit:'',openedCount:0,sealedCount:0,unknownCount:0,unknownExpiryCount:0,earliestExpiry:expiration,availableStockQuantity:0};
  if(!lot)return empty;
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  const packs=db.prepare("SELECT quantity,seal_state AS sealState,opened_at AS openedAt,opened_days AS openedDays FROM medicine_packages WHERE batch_id=? AND status='active'").all(batchId) as Array<Pick<MedicinePackage,'quantity'|'sealState'|'openedAt'|'openedDays'>>;
  const summary={...empty,configured:true,unit:lot.unit,earliestExpiry:null as string|null};
  for(const pack of packs) {
    const state=packageExpiry(expiration,pack,today);
    summary.quantity+=pack.quantity;
    if(pack.sealState==='opened')summary.openedCount++;
    else if(pack.sealState==='sealed')summary.sealedCount++;
    else summary.unknownCount++;
    if(state.expiryState==='unknown')summary.unknownExpiryCount++;
    if(state.expiry && (!summary.earliestExpiry||state.expiry<summary.earliestExpiry))summary.earliestExpiry=state.expiry;
    if(['valid','expiring'].includes(state.expiryState)&&pack.sealState!=='unknown')summary.availableStockQuantity+=pack.quantity/lot.ratio;
  }
  summary.quantity=Number(summary.quantity.toFixed(9));
  summary.availableStockQuantity=Number(summary.availableStockQuantity.toFixed(9));
  return summary;
}
export function medicineAvailableStock(productId:string) {
  const rows=getDatabase().prepare("SELECT id,expiration_date AS expiration FROM inventory_batches WHERE product_id=? AND status='active'").all(productId) as Array<{id:string;expiration:string|null}>;
  return Number(rows.reduce((sum,row)=>sum+getMedicineSummary(row.id,row.expiration).availableStockQuantity,0).toFixed(9));
}
