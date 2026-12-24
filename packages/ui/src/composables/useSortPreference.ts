import {computed,ref,watch,type Ref} from 'vue';
import type {AssetSort,ExpirySort} from '../types/api';
import type {WardrobeSort} from '../../../shared/wardrobe';

type SortByPage={inventory:AssetSort;expiry:ExpirySort;wardrobe:WardrobeSort};
const defaults:SortByPage={inventory:'name-asc',expiry:'date-asc',wardrobe:'created-desc'};
export const allowedSorts:Record<keyof SortByPage,readonly string[]>={
 inventory:['name-asc','name-desc','date-asc','date-desc','created-asc','created-desc'],
 expiry:['name-asc','name-desc','date-asc','date-desc'],
 wardrobe:['name-asc','name-desc','price-asc','price-desc','created-asc','created-desc']
};

export function useSortPreference<P extends keyof SortByPage>(page:P,owner:Readonly<Ref<string>>):Ref<SortByPage[P]>{
 const key=computed(()=>`family-stock:sort:${encodeURIComponent(owner.value)}:${page}`);
 function read():SortByPage[P]{
  try{const value=localStorage.getItem(key.value);if(value&&allowedSorts[page].includes(value))return value as SortByPage[P];}catch{/* Keep sorting usable when browser storage is unavailable. */}
  return defaults[page];
 }
 const sort=ref(read()) as Ref<SortByPage[P]>;
 watch(key,()=>{sort.value=read();},{flush:'sync'});
 watch(sort,value=>{try{localStorage.setItem(key.value,value);}catch{/* The selection still lasts for this session. */}},{flush:'sync'});
 return sort;
}
