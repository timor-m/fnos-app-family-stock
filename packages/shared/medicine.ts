export type MedicineProfile = {genericName:string; manufacturer:string; ingredients:string; instructions:string; storageCondition:string; notes:string};
export type MedicinePackage = {id:string; batchId:string; label:string; quantity:number; unit:string; sealState:'unknown'|'sealed'|'opened'; openedAt:string|null; openedDays:number|null; status:'active'|'used_up'|'discarded'; expiry:string|null; expiryState:'unknown'|'valid'|'expiring'|'expired'; parentId:string|null};
export function emptyMedicineProfile(): MedicineProfile {
  return {genericName:'', manufacturer:'', ingredients:'', instructions:'', storageCondition:'', notes:''};
}
export function isMedicineDate(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function packageExpiry(expiration:string|null, pack:Pick<MedicinePackage,'sealState'|'openedAt'|'openedDays'>, today:string) {
  if (!expiration || !isMedicineDate(expiration)) return {expiry:null,expiryState:'unknown' as const};
  if (expiration && expiration < today) return {expiry:expiration,expiryState:'expired' as const};
  let expiry = expiration;
  if (pack.sealState === 'opened') {
    if (!pack.openedAt || !isMedicineDate(pack.openedAt) || !pack.openedDays) return {expiry:null, expiryState:'unknown' as const};
    const date = new Date(`${pack.openedAt}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate()+pack.openedDays);
    const openingExpiry = date.toISOString().slice(0,10);
    expiry = expiry && expiry < openingExpiry ? expiry : openingExpiry;
  }
  // Packaging date still needs confirmation when an opening limit is known.
  if (!expiration || !expiry) return {expiry:null, expiryState:'unknown' as const};
  const days = Math.round((Date.parse(expiry)-Date.parse(today))/86400000);
  return {expiry,expiryState:days < 0 ? 'expired' as const : days <= 30 ? 'expiring' as const : 'valid' as const};
}
export type MedicineLifecycle = {
  batch:{id:string;productId:string;specification?:string|null;brand?:string|null;quantity:number;unit:string;expirationDate:string|null;batchNumber:string|null;status:string;locationId:string;locationName:string;storagePlaceName:string|null};
  lot:{batchId:string;originBatchId:string;batchNumber:string;unitsPerStock:number;baseUnit:string}|null;
  profile:MedicineProfile;
  packages:MedicinePackage[];
  events:Array<{id:string;packageLabel?:string|null;type:string;detail:Record<string,unknown>;occurredAt:string;operatorName:string}>;
  images:Array<{id:string;role:string}>;
};
export type MedicineSummary = {configured:boolean;quantity:number;unit:string;openedCount:number;sealedCount:number;unknownCount:number;unknownExpiryCount:number;earliestExpiry:string|null;availableStockQuantity:number};
