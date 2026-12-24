export type LocationNode={id:string;name:string;nodeName?:string;parentId?:string|null;hasPhoto?:boolean;photoVersion?:number};

export function orderedLocations<T extends LocationNode>(locations:T[]){
 const result:Array<{location:T;depth:number}>=[],seen=new Set<string>();
 const visit=(parentId:string|null,depth:number)=>{
  for(const location of locations.filter(l=>(l.parentId||null)===parentId)){
   if(seen.has(location.id))continue;
   seen.add(location.id);result.push({location,depth});visit(location.id,depth+1);
  }
 };
 visit(null,0);return result;
}
export function locationBranchIds(locations:LocationNode[],id:string){
 const ids=new Set([id]);let changed=true;
 while(changed){changed=false;for(const location of locations)if(location.parentId&&ids.has(location.parentId)&&!ids.has(location.id)){ids.add(location.id);changed=true;}}
 return [...ids];
}
