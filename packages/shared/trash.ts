export const trashKinds=['inventory','profiles','items','brands','outfits'] as const;
export type TrashKind=typeof trashKinds[number];
export const trashLabels:Record<TrashKind,string>={inventory:'家庭物品',profiles:'衣橱档案',items:'衣物',brands:'衣橱品牌',outfits:'搭配'};
export type TrashEntry={id:string;kind:TrashKind;name:string;deletedAt:string;deletedByName:string|null;revision:number;sourceName:string;categoryName:string;batchCount:number;barcodeConflict:boolean};
export type TrashReceipt={kind:TrashKind;id:string;revision:number};
