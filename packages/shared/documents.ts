export const documentCategories = [
 {value:'credential',label:'证件'}, {value:'contract',label:'合同'},
 {value:'receipt',label:'票据'}, {value:'photo',label:'照片'},
 {value:'certificate',label:'证书'}, {value:'insurance',label:'保险'},
 {value:'property',label:'房屋资料'}
] as const;
export type DocumentCategory = typeof documentCategories[number]['value'];
export const documentTypes = [
 {value:'identity',label:'身份证',category:'credential'},
 {value:'bank',label:'银行卡',category:'credential'},
 {value:'social_security',label:'社保卡',category:'credential'},
 {value:'household',label:'户口本',category:'credential'},
 {value:'marriage',label:'结婚证',category:'credential'},
 {value:'passport',label:'护照',category:'credential'},
 {value:'driving',label:'驾驶证',category:'credential'},
 {value:'birth',label:'出生证明',category:'credential'},
 {value:'other',label:'其他证件',category:'credential'},
 {value:'contract',label:'合同',category:'contract'},
 {value:'receipt',label:'票据',category:'receipt'},
 {value:'photo',label:'照片',category:'photo'},
 {value:'certificate',label:'证书',category:'certificate'},
 {value:'insurance',label:'保险',category:'insurance'},
 {value:'property',label:'房屋资料',category:'property'}
] as const satisfies readonly {value:string;label:string;category:DocumentCategory}[];
export type DocumentType = typeof documentTypes[number]['value'];
export const documentLimits = {files:20,imageBytes:12*1024**2,pdfBytes:20*1024**2,totalBytes:100*1024**2};
export type DocumentProfile = {id:string;name:string;sortOrder:number;version:number;documentCount:number};
export type DocumentFile = {id:string;name:string;pageName:string;mimeType:string;size:number};
export type FamilyDocument = {
 id:string;profileId:string;profileName:string;ownerName:string;name:string;type:DocumentType;
 expiresOn:string|null;longTerm:boolean;storageNote:string;notes:string;version:number;
 canEdit:boolean;fileCount:number;createdAt:string;
 coverFileId:string|null;coverPage:number;cover:DocumentFile|null;
};
export type DocumentShare = {userId:string;familyId:string;name:string};
export type DocumentDetail = FamilyDocument & {files:DocumentFile[];shares:DocumentShare[]};
export type DocumentUpload = DocumentFile;
export type DocumentSummary = {total:number;profileCount:number;expiringSoon:number;expired:number};
export type DocumentShareFamily = {id:string;name:string;members:{userId:string;name:string}[]};
