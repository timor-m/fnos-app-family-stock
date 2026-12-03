import {apiUrl} from './api';
export const wardrobeImageUrl=(resource:'items'|'brands',id:string,version:number)=>apiUrl(`wardrobe/${resource}/${encodeURIComponent(id)}/image?v=${version}`);
export const wardrobeMoney=(cents:number|null)=>cents===null?'未记录价格':`¥${(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
