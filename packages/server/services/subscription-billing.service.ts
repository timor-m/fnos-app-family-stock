import {subscriptionPaymentSelect as paymentSelect} from './subscription.service';
import {createError} from 'h3';
import {getDatabase} from '../database/client';
import {requireFamilyAccess,requireFamilyRole} from '../utils/access-control';
import type {RequestUser} from '../utils/request-user';
import {pageWindow} from '../utils/pagination';
import {subscriptionCategories,subscriptionMonthlyCents,type SubscriptionPayment,type SubscriptionStatistics} from '../../shared/subscriptions';

function fail(message:string):never{throw createError({statusCode:400,statusMessage:message});}
function currencyValue(value:unknown){if(value===undefined||value==='')return '';if(typeof value!=='string'||! /^[A-Z]{3}$/.test(value))fail('币种无效');return value;}
function categoryValue(value:unknown){if(value===undefined||value===''||value==='all')return '';if(!subscriptionCategories.some(item=>item.value===value))fail('订阅分类无效');return String(value);}

export function listSubscriptionPayments(user:RequestUser,familyId:string,options:Record<string,unknown>={}){
 requireFamilyAccess(user,familyId);
 const params:Array<string|number>=[familyId],where=['family_id=?'];
 const currency=currencyValue(options.currency),category=categoryValue(options.categoryKey);
 if(currency){where.push('currency=?');params.push(currency);}
 if(category){where.push('category_key=?');params.push(category);}
 if(options.subscriptionId){if(typeof options.subscriptionId!=='string'||options.subscriptionId.length>128)fail('订阅编号无效');where.push('subscription_id=?');params.push(options.subscriptionId);}
 if(options.year!==undefined){const year=Number(options.year);if(!Number.isInteger(year)||year<1900||year>9997)fail('年份无效');where.push('paid_at>=? AND paid_at<?');params.push(`${year}-01-01`,`${year+1}-01-01`);}
 if(options.month!==undefined&&options.month!==''){
  if(typeof options.month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(options.month))fail('月份无效');
  where.push('substr(paid_at,1,7)=?');params.push(options.month);
 }
 const db=getDatabase(),filter=' WHERE '+where.join(' AND '),total=Number(db.prepare('SELECT COUNT(*) AS n FROM subscription_payments'+filter).get(...params)!.n);
 const {offset,...pagination}=pageWindow(total,options.page,options.pageSize);
 const items=db.prepare(paymentSelect+filter+' ORDER BY paid_at DESC,created_at DESC,id LIMIT ? OFFSET ?').all(...params,pagination.pageSize,offset) as SubscriptionPayment[];
 return {...pagination,items};
}
export function deleteSubscriptionPayment(user:RequestUser,id:string){
 const db=getDatabase(),row=db.prepare('SELECT family_id AS familyId FROM subscription_payments WHERE id=?').get(id) as {familyId:string}|undefined;
 if(!row)throw createError({statusCode:404,statusMessage:'付费记录不存在'});
 requireFamilyRole(user,row.familyId,['owner','admin']);db.prepare('DELETE FROM subscription_payments WHERE id=?').run(id);return {deleted:true};
}

type Scheduled={id:string;name:string;categoryKey:string;amountCents:number;currency:string;cycle:string;nextPaymentDate:string;billingAnchorDay:number;autoRenew:number;isTrial:number};
function monthDate(monthIndex:number,day:number){const year=Math.floor(monthIndex/12),month=monthIndex%12;const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();return `${year}-${String(month+1).padStart(2,'0')}-${String(Math.min(day,last)).padStart(2,'0')}`;}
function schedule(row:Scheduled,from:string,to:string){
 if(row.isTrial&&!row.autoRenew)return [];
 const dates:string[]=[];
 if(row.cycle==='weekly'){
  const start=Date.parse(row.nextPaymentDate+'T00:00:00Z'),first=start+Math.max(0,Math.ceil((Date.parse(from+'T00:00:00Z')-start)/(7*86400000)))*7*86400000;
  for(let time=first;time<=Date.parse(to+'T00:00:00Z');time+=7*86400000)dates.push(new Date(time).toISOString().slice(0,10));
 }else{
  const step={monthly:1,quarterly:3,yearly:12}[row.cycle];if(!step)fail('订阅周期无效');
  const base=Number(row.nextPaymentDate.slice(0,4))*12+Number(row.nextPaymentDate.slice(5,7))-1,fromMonth=Number(from.slice(0,4))*12+Number(from.slice(5,7))-1;
  let period=Math.max(0,Math.floor((fromMonth-base)/step));
  for(let date=period===0?row.nextPaymentDate:monthDate(base+period*step,row.billingAnchorDay);date<=to;date=monthDate(base+(++period)*step,row.billingAnchorDay))if(date>=from)dates.push(date);
 }
 return dates;
}
export function subscriptionStatistics(user:RequestUser,familyId:string,options:Record<string,unknown>={}):SubscriptionStatistics{
 requireFamilyAccess(user,familyId);const db=getDatabase(),today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),year=options.year===undefined?Number(today.slice(0,4)):Number(options.year);
 if(!Number.isInteger(year)||year<1900||year>9997)fail('年份无效');
 const active=db.prepare("SELECT id,name,category_key AS categoryKey,amount_cents AS amountCents,currency,cycle,next_payment_date AS nextPaymentDate,billing_anchor_day AS billingAnchorDay,auto_renew AS autoRenew,is_trial AS isTrial FROM subscriptions WHERE family_id=? AND status='active' AND cycle!='lifetime'").all(familyId) as Scheduled[];
 const currencies=(db.prepare('SELECT currency FROM subscriptions WHERE family_id=? UNION SELECT currency FROM subscription_payments WHERE family_id=? ORDER BY currency').all(familyId,familyId) as Array<{currency:string}>).map(row=>row.currency);
 if(!currencies.length)currencies.push('CNY');
 const currency=currencyValue(options.currency)||(currencies.includes('CNY')?'CNY':currencies[0]);
 const monthlyActual=Array.from({length:12},(_,index)=>({month:`${year}-${String(index+1).padStart(2,'0')}`,amountCents:0})),monthlyForecast=monthlyActual.map(row=>({...row}));
 const categoryMonths=subscriptionCategories.map(category=>({categoryKey:category.value,actual:Array(12).fill(0) as number[],forecast:Array(12).fill(0) as number[]}));
 const services=new Map<string,SubscriptionStatistics['services'][number]>();
 function service(id:string|null,name:string,categoryKey:string){const key=JSON.stringify([id,name,categoryKey]);if(!services.has(key))services.set(key,{subscriptionId:id,name,categoryKey,monthlyBudgetCents:0,actualCents:0,forecastCents:0});return services.get(key)!;}
 const forecast:SubscriptionStatistics['forecast']=[];
 for(const row of active.filter(row=>row.currency===currency)){
  const entry=service(row.id,row.name,row.categoryKey);entry.monthlyBudgetCents=subscriptionMonthlyCents(row.amountCents,row.cycle);
  const from=today>`${year}-01-01`?today:`${year}-01-01`;
  for(const date of schedule(row,from,`${year}-12-31`)){
   monthlyForecast[Number(date.slice(5,7))-1].amountCents+=row.amountCents;categoryMonths.find(category=>category.categoryKey===row.categoryKey)!.forecast[Number(date.slice(5,7))-1]+=row.amountCents;entry.forecastCents+=row.amountCents;
   forecast.push({subscriptionId:row.id,name:row.name,categoryKey:row.categoryKey,paymentDate:date,amountCents:row.amountCents,autoRenew:Boolean(row.autoRenew)});
  }
 }
 const payments=db.prepare(paymentSelect+' WHERE family_id=? AND currency=? AND paid_at>=? AND paid_at<?').all(familyId,currency,`${year}-01-01`,`${year+1}-01-01`) as SubscriptionPayment[];
 for(const payment of payments){categoryMonths.find(category=>category.categoryKey===payment.categoryKey)!.actual[Number(payment.paidAt.slice(5,7))-1]+=payment.amountCents;monthlyActual[Number(payment.paidAt.slice(5,7))-1].amountCents+=payment.amountCents;service(payment.subscriptionId,payment.subscriptionName,payment.categoryKey).actualCents+=payment.amountCents;}
 const values=[...services.values()];
 function categories(field:'monthlyBudgetCents'|'actualCents'|'forecastCents'){
  return subscriptionCategories.map(category=>{const rows=values.filter(row=>row.categoryKey===category.value&&row[field]>0);return {categoryKey:category.value,amountCents:rows.reduce((sum,row)=>sum+row[field],0),count:rows.length};}).filter(row=>row.amountCents>0).sort((a,b)=>b.amountCents-a.amountCents);
 }
 const monthlyBudgetCents=values.reduce((sum,row)=>sum+row.monthlyBudgetCents,0),actualTotalCents=values.reduce((sum,row)=>sum+row.actualCents,0),forecastTotalCents=values.reduce((sum,row)=>sum+row.forecastCents,0);
 if(![monthlyBudgetCents,actualTotalCents,forecastTotalCents].every(Number.isSafeInteger))fail('统计金额超出安全范围');
 return {year,today,currency,currencies,monthlyBudgetCents,actualTotalCents,forecastTotalCents,categories:categories('monthlyBudgetCents'),actualCategories:categories('actualCents'),forecastCategories:categories('forecastCents'),services:values,categoryMonths,monthlyActual,monthlyForecast,forecast:forecast.sort((a,b)=>a.paymentDate.localeCompare(b.paymentDate)||a.name.localeCompare(b.name))};
}
