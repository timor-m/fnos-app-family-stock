export function filterPreferenceKey(owner:string,page:string,family=''){
 return `family-stock:filters:${encodeURIComponent(owner)}:${page}${family?':'+encodeURIComponent(family):''}`;
}
export function readFilterPreference(key:string):Record<string,unknown>{
 try{const value=JSON.parse(localStorage.getItem(key)||'{}');if(value&&typeof value==='object'&&!Array.isArray(value))return value;}catch{/* Invalid or unavailable storage falls back to unfiltered lists. */}
 return {};
}
export function writeFilterPreference(key:string,value:object){
 try{localStorage.setItem(key,JSON.stringify(value));}catch{/* Keep filters usable when storage is unavailable. */}
}
