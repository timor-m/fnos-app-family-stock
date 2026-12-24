export type DeviceStatus = 'in_use' | 'idle' | 'transferred' | 'retired';
export const deviceStatusLabels: Record<DeviceStatus,string> = {in_use:'在用',idle:'闲置',transferred:'已转出',retired:'已报废'};
export type AssetInput = {
  managed: boolean;
  model: string;
  serialNumber: string;
  startedAt: string;
  installationPosition: string;
  warrantyStart: string;
  warrantyUntil: string;
  warrantyProvider: string;
  warrantyNotes: string;
  status: 'in_use' | 'idle';
};
export const emptyAssetInput = ():AssetInput => ({managed:false,model:'',serialNumber:'',startedAt:'',installationPosition:'',warrantyStart:'',warrantyUntil:'',warrantyProvider:'',warrantyNotes:'',status:'in_use'});
export const assetToday = () => new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
export function validAssetDate(value:string) {return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;}
export function warrantyEnd(start:string,months:number) {
  if(!validAssetDate(start)||!Number.isInteger(months)||months<1||months>1200)return '';
  const date=new Date(start+'T00:00:00Z'), day=date.getUTCDate();
  date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
  const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
  date.setUTCDate(Math.min(day,last));return date.toISOString().slice(0,10);
}
export function warrantySummary(start:string|null,until:string|null,today=assetToday()) {
  if(!until)return {state:'unknown',label:'未填写保修',daysRemaining:null};
  const days=Math.round((Date.parse(until)-Date.parse(today))/86400000);
  if(start&&start>today)return {state:'not_started',label:'尚未起保',daysRemaining:days};
  return {state:days<0?'expired':days<=30?'expiring':'active',label:days<0?'已过保':days<=30?'即将过保':'保修中',daysRemaining:days};
}
export function ownershipCost(purchasedAt:string|null,price:number|null,endedAt:string|null,today=assetToday()) {
  if(!purchasedAt||purchasedAt>today)return {days:null,dailyCost:null};
  const end=endedAt&&endedAt<today?endedAt:today;
  if(end<purchasedAt)return {days:null,dailyCost:null};
  const days=Math.max(1,Math.floor((Date.parse(end)-Date.parse(purchasedAt))/86400000)+1);
  return {days,dailyCost:price===null?null:price/days};
}

export type AssetSummary = {
 batchId:string;originBatchId:string;managed:boolean;model:string;deviceNumber:string|null;serialNumber:string;startedAt:string|null;
 installationPosition:string;warrantyStart:string|null;warrantyUntil:string|null;warrantyProvider:string;warrantyNotes:string;deviceStatus:DeviceStatus;endedAt:string|null;
 nextMaintenance?:{id:string;name:string;nextDue:string;daysRemaining:number}|null;
 warranty:ReturnType<typeof warrantySummary>;
};
export type DeviceItem = Omit<AssetSummary,'managed'|'model'> & {managed:number;version:number;purchasedAt:string|null;unitPrice:number|null;channel:string|null;locationId:string;storagePlaceId:string|null;locationName:string;storagePlaceName:string|null;ownership:ReturnType<typeof ownershipCost>;elapsedUseDays:number|null};
export type DeviceDetail = {
 batch:{id:string;productId:string;familyId:string;name:string;brand:string|null;quantity:number;unit:string;categoryKey:string;locationId:string;storagePlaceId:string|null;purchasedAt:string|null;unitPrice:number|null;channel:string|null;status:string;version:number;coverImageId:string|null};
 maintenance:MaintenancePlan[];
 model:string;asset:Omit<AssetSummary,'managed'|'model'|'warranty'> & {managed:number}|null;items:DeviceItem[];
 events:Array<{id:string;batchId:string;action:string;detailJson:string;occurredAt:string;operatorName:string}>;
};
export type WarrantyReminder={batchId:string;deviceNumber:string|null;warrantyUntil:string;warrantyStart:string|null;productId:string;name:string;quantity:number;unit:string;locationName:string;storagePlaceName:string|null;daysRemaining:number;state:string;label:string};

// Calendar duration since activation; idle time is included, terminal devices freeze.
export function elapsedUseDays(startedAt:string|null,endedAt:string|null,today=assetToday()) {
 return ownershipCost(startedAt,null,endedAt,today).days;
}
export function nextMaintenanceDate(completedAt:string,interval:number,unit:'days'|'months') {
 if(!validAssetDate(completedAt)||!Number.isInteger(interval)||interval<1||interval>(unit==='months'?1200:36500))return '';
 if(unit==='months')return warrantyEnd(completedAt,interval);
 return new Date(Date.parse(completedAt)+interval*86400000).toISOString().slice(0,10);
}
export type MaintenancePlan={id:string;batchId:string;name:string;intervalValue:number;intervalUnit:'days'|'months';nextDue:string;lastCompletedAt:string|null;enabled:boolean;daysRemaining:number};
export type MaintenanceReminder=MaintenancePlan&{deviceNumber:string;productId:string;productName:string;familyName:string;locationName:string;storagePlaceName:string|null};
