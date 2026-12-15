export const subscriptionCategories=[
 {value:'ai',label:'AI'},
 {value:'vpn',label:'VPN / 网络'},
 {value:'entertainment',label:'影视 / 音乐'},
 {value:'fitness',label:'健身 / 健康'},
 {value:'learning',label:'学习 / 自我成长'},
 {value:'shopping',label:'购物平台'},
 {value:'membership',label:'会员卡 / 权益'},
 {value:'cloud',label:'网盘 / 云服务'},
 {value:'software',label:'软件 / 工具'},
 {value:'other',label:'其他'}
] as const;
export type SubscriptionCategory=typeof subscriptionCategories[number]['value'];
export function subscriptionCategoryLabel(value:string){return subscriptionCategories.find(item=>item.value===value)?.label||'其他';}
export type SubscriptionPayment={id:string;subscriptionId:string|null;subscriptionName:string;categoryKey:string;amountCents:number;currency:string;paidAt:string;notes:string;source:string};
export type SubscriptionStatistics={
 year:number;today:string;currency:string;currencies:string[];monthlyBudgetCents:number;actualTotalCents:number;forecastTotalCents:number;
 categories:Array<{categoryKey:string;amountCents:number;count:number}>;
 actualCategories:Array<{categoryKey:string;amountCents:number;count:number}>;
 forecastCategories:Array<{categoryKey:string;amountCents:number;count:number}>;
 services:Array<{subscriptionId:string|null;name:string;categoryKey:string;monthlyBudgetCents:number;actualCents:number;forecastCents:number}>;
 categoryMonths:Array<{categoryKey:string;actual:number[];forecast:number[]}>;
 monthlyActual:Array<{month:string;amountCents:number}>;
 monthlyForecast:Array<{month:string;amountCents:number}>;
 forecast:Array<{subscriptionId:string;name:string;categoryKey:string;paymentDate:string;amountCents:number;autoRenew:boolean}>;
};
export function subscriptionMonthlyCents(amountCents:number,cycle:string){return cycle==='lifetime'?0:Math.round(amountCents*({weekly:52/12,monthly:1,quarterly:1/3,yearly:1/12}[cycle]||1));}
