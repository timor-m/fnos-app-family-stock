export const navigationItems = [
  {id:'overview',label:'概览'}, {id:'inventory',label:'库存'},
  {id:'expiry',label:'临期'}, {id:'wardrobe',label:'衣橱'},
  {id:'documents',label:'家庭证照'},
  {id:'subscriptions',label:'订阅与会员'}, {id:'expenses',label:'费用统计'},
  {id:'messages',label:'消息通知'}, {id:'locations',label:'我的'}
] as const;
export type NavigationId = typeof navigationItems[number]['id'];
export const defaultNavigation: NavigationId[] = ['overview','inventory','wardrobe','locations'];
export function normalizeNavigation(value: unknown): NavigationId[] {
  if (!Array.isArray(value)) return [...defaultNavigation];
  const selected = [...new Set(value.filter((id): id is NavigationId => navigationItems.some(item=>item.id===id)))].filter(id=>id!=='locations').slice(0,4);
  return selected.length || value.includes('locations') ? [...selected,'locations'] : [...defaultNavigation];
}
export function navigationStorageKey(uid:string){return `family-stock:mobile-navigation:${encodeURIComponent(uid)}`;}
export function readNavigation(uid:string):NavigationId[]{
  try{return normalizeNavigation(JSON.parse(localStorage.getItem(navigationStorageKey(uid))||'null'));}catch{return [...defaultNavigation];}
}
export function saveNavigation(uid:string,value:NavigationId[]){
  try{localStorage.setItem(navigationStorageKey(uid),JSON.stringify(normalizeNavigation(value)));return true;}catch{return false;}
}
