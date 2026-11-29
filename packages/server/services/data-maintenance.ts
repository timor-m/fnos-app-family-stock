import {createError} from 'h3';
let operation:string|null=null;
let activeRequests=0;
export function maintenanceOperation(){return operation;}
export function assertDataAvailable(){if(operation)throw createError({statusCode:503,statusMessage:'数据备份或恢复中，请稍后重试'});}
export function beginDataMaintenance(id:string){if(operation)throw createError({statusCode:409,statusMessage:'已有数据维护任务，请等待完成'});operation=id;}
export function endDataMaintenance(){operation=null;}
export function trackDataRequest(done:(release:()=>void)=>void){
  assertDataAvailable();activeRequests++;let released=false;
  done(()=>{if(!released){released=true;activeRequests--;}});
}
export function dataRequestsInFlight(){return activeRequests;}
