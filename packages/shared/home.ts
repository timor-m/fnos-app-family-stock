export const homeModules = {
  metrics:'库存概况', shortcuts:'快捷入口', wardrobe:'我的衣橱', documents:'家庭证照', subscriptions:'订阅概况',
  expiry:'临期关注', low:'低库存', maintenance:'设备维护', analysis:'统计分析', recent:'最近入库'
};
export const homeActions = {
  scan:'扫码入库', manual:'手动入库', photo:'拍照入库', receipt:'小票入库',
  inventory:'库存', expiry:'临期', wardrobe:'衣橱', subscriptions:'订阅', messages:'提醒'
};
export const charts = {category:'分类', location:'地点', expiry:'保质期'};
export type HomeModule = keyof typeof homeModules;
export type HomeAction = keyof typeof homeActions;
export type Chart = keyof typeof charts;
export type HomePreferences = {modules:HomeModule[]; actions:HomeAction[]; limit:number; chart:Chart};
export type HomeStats = Record<Exclude<Chart,'cost'>, Array<{label:string; count:number}>>;
export const defaultHome:HomePreferences = {
  modules:Object.keys(homeModules) as HomeModule[], actions:['scan','manual','inventory','messages'], limit:5, chart:'category'
};
export const limits = [3,5,8];
export function hasPermanentModule(modules:HomeModule[]){
  return modules.some(key=>!['wardrobe','subscriptions','maintenance'].includes(key));
}
function validKeys(value:unknown, choices:object, max=Object.keys(choices).length){
  return Array.isArray(value) && value.length>0 && value.length<=max && new Set(value).size===value.length
    && value.every(key=>typeof key==='string' && Object.prototype.hasOwnProperty.call(choices,key));
}
export function parseHome(value:unknown):HomePreferences|null{
  if(!value || typeof value!=='object')return null;
  const {modules,actions,limit,chart}=value as HomePreferences;
  if(!validKeys(modules,homeModules)||!hasPermanentModule(modules)||!validKeys(actions,homeActions,4)
    ||!limits.includes(limit)||!validKeys([chart],charts))return null;
  return {modules,actions,limit,chart};
}
