export type WardrobeSort='name-asc'|'name-desc'|'price-asc'|'price-desc'|'created-asc'|'created-desc';
export const wardrobeSeasons=[{value:'spring',label:'春季'},{value:'summer',label:'夏季'},{value:'autumn',label:'秋季'},{value:'winter',label:'冬季'}] as const;
export type WardrobeSeason=typeof wardrobeSeasons[number]['value'];
export const wardrobeGenders=[{value:'unisex',label:'中性 / 不限'},{value:'female',label:'女装'},{value:'male',label:'男装'}] as const;
export type WardrobeGender=typeof wardrobeGenders[number]['value'];
export const wardrobeCategories=[
 {key:'tops',name:'上装',children:[{key:'tshirt',name:'T 恤'},{key:'shirt',name:'衬衫'},{key:'knitwear',name:'针织衫'},{key:'sweatshirt',name:'卫衣'},{key:'vest',name:'背心'}]},
 {key:'outerwear',name:'外套',children:[{key:'jacket',name:'夹克'},{key:'blazer',name:'西装'},{key:'coat',name:'大衣'},{key:'down',name:'羽绒服'},{key:'windbreaker',name:'风衣 / 冲锋衣'}]},
 {key:'bottoms',name:'下装',children:[{key:'jeans',name:'牛仔裤'},{key:'trousers',name:'长裤'},{key:'shorts',name:'短裤'},{key:'skirt',name:'半身裙'}]},
 {key:'dresses',name:'连衣裙与套装',children:[{key:'dress',name:'连衣裙'},{key:'suit',name:'套装'},{key:'jumpsuit',name:'连体衣'}]},
 {key:'shoes',name:'鞋靴',children:[{key:'sneakers',name:'运动鞋'},{key:'leather-shoes',name:'皮鞋'},{key:'boots',name:'靴子'},{key:'sandals',name:'凉鞋'},{key:'slippers',name:'拖鞋'}]},
 {key:'accessories',name:'配饰',children:[{key:'cap',name:'棒球帽'},{key:'hat',name:'礼帽 / 渔夫帽'},{key:'beanie',name:'针织帽'},{key:'belt',name:'腰带'},{key:'scarf',name:'围巾'},{key:'watch',name:'手表'},{key:'jewellery',name:'首饰'},{key:'glasses',name:'眼镜'}]},
 {key:'bags',name:'包袋',children:[{key:'handbag',name:'手提包'},{key:'backpack',name:'双肩包'},{key:'shoulder-bag',name:'单肩 / 斜挎包'},{key:'wallet',name:'钱包'}]},
 {key:'homewear',name:'贴身与居家',children:[{key:'underwear',name:'内衣'},{key:'socks',name:'袜子'},{key:'pyjamas',name:'睡衣 / 家居服'},{key:'swimwear',name:'泳装'}]},
 {key:'other',name:'其他',children:[{key:'other-clothing',name:'其他衣物与藏品'}]}
] as const;
export function wardrobeCategory(key:string){for(const parent of wardrobeCategories){const child=parent.children.find(child=>child.key===key);if(child)return {parentKey:parent.key,parentName:parent.name,...child};}return null;}
export function currentWardrobeSeason(date=new Date()):WardrobeSeason{const month=Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',month:'numeric'}).format(date));return month>=3&&month<=5?'spring':month>=6&&month<=8?'summer':month>=9&&month<=11?'autumn':'winter';}
export type WardrobeSharing={mode:'private'|'view'|'collaborate';familyId:string|null;familyName:string|null};
export type WardrobeProfile={access?:'owner'|'view'|'collaborate';ownerName?:string;sharing?:WardrobeSharing;id:string;name:string;gender:WardrobeGender;version:number;itemCount:number;brandCount:number;outfitCount:number;totalPriceCents:number};
export type WardrobeBrand={kind:'brand';id:string;profileId:string;name:string;version:number;hasImage:boolean;itemCount:number;totalPriceCents:number};
export type WardrobeItem={kind:'item';id:string;profileId:string;name:string;version:number;hasImage:boolean;brandId:string|null;brandName:string|null;categoryKey:string;gender:WardrobeGender;seasons:WardrobeSeason[];priceCents:number|null;size:string;locationId:string|null;locationName:string|null;storageNote:string;notes:string;tags:string[];outfitCount:number};
export type WardrobeOutfit={kind:'outfit';id:string;profileId:string;name:string;version:number;notes:string;seasons:WardrobeSeason[];items:WardrobeItem[];totalPriceCents:number};
export type WardrobeEntry=WardrobeItem|WardrobeBrand|WardrobeOutfit;
