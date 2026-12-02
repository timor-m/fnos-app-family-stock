// Screenshot-only mock API + real UI. No real data, feedback gateway, or device actions.
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const appName='fnos-app-family-stock',apiPort=4889,webPort=4890;
const day='2026-12-02',familyId='demo-family',locationId='demo-home';
const families=[{id:familyId,name:'栖山小家',role:'owner',memberCount:4,locations:[{id:locationId,name:'家中',kind:'home',isDefault:true,storagePlaces:[{id:'pantry',name:'食品柜'},{id:'cabinet',name:'日用收纳柜'},{id:'toolbox',name:'工具箱'}]},{id:'demo-study',name:'书房',kind:'room',isDefault:false,storagePlaces:[{id:'desk',name:'书桌抽屉'}]}]}];
const categories=[['food','食品','box','袋',true],['daily','日用品','package','瓶',true],['consumable','耗材','layers','个',false],['tool','工具','wrench','件',false]].map(([key,name,icon,unit,expirationEnabled])=>({id:'category-'+key,key,name,icon,fields:{enabled:['brand','specification','ingredients','productionDate','shelfLife','expirationDate','unitPrice','channel','lowStockThreshold'],required:['name','quantity','unit','locationId'],defaultUnit:unit,expirationEnabled}}));
const products=[
 ['原味燕麦片','青禾食集','500 g','food',2,'袋','pantry','2026-12-08',1],
 ['全脂纯牛奶','牧野','250 mL × 12','food',2,'箱','pantry','2026-12-12',1],
 ['低盐酱油','禾味','500 mL','food',3,'瓶','pantry','2027-06-12',1],
 ['厨房清洁剂','净屿','500 mL','daily',2,'瓶','cabinet','2026-12-20',1],
 ['棉柔抽纸','云朵','120 抽 × 6','daily',2,'提','cabinet',null,3],
 ['洗衣凝珠','白栀','30 颗','daily',3,'盒','cabinet','2027-10-01',1],
 ['空气净化器滤芯','清风','HEPA H13','consumable',2,'个','cabinet',null,1],
 ['碱性电池','长明','AA 5号','consumable',4,'节','toolbox','2029-01-01',4],
 ['食品保鲜袋','日常','中号 100只','consumable',3,'盒','pantry',null,1],
 ['精密螺丝刀套装','匠物','24 合 1','tool',1,'套','toolbox',null,null],
 ['家用卷尺','匠物','5 m','tool',1,'件','toolbox',null,null],
 ['防水收纳袋','日常','A4 大号','consumable',6,'个','desk',null,2]
];
const all=products.map(([name,brand,specification,categoryKey,quantity,unit,storagePlaceId,expirationDate,lowStockThreshold],i)=>({batchId:'batch-'+i,productId:'product-'+i,name,brand,specification,ingredients:categoryKey==='food'?'谷物与常规食品原料':null,coverImageId:'cover-'+i,coverImageUrl:'/app/'+appName+'/api/media/cover-'+i,categoryName:categories.find(c=>c.key===categoryKey).name,categoryKey,categoryId:'category-'+categoryKey,quantity,unit,locationId:i===11?'demo-study':locationId,locationName:i===11?'书房':'家中',storagePlaceId,storagePlaceName:{pantry:'食品柜',cabinet:'日用收纳柜',toolbox:'工具箱',desk:'书桌抽屉'}[storagePlaceId],purchasedAt:'2026-11-28',productionDate:'2026-06-01',shelfLifeValue:12,shelfLifeUnit:'month',expirationDate,unitPrice:19+i*3,channel:'家庭采购',lowStockThreshold,daysRemaining:expirationDate?Math.round((Date.parse(expirationDate)-Date.parse(day))/86400000):null,stockedByUserId:'demo-lin',stockedByName:'林予安',stockedAt:'2026-12-01T10:20:00+08:00',createdAt:'2026-12-01T10:20:00+08:00'}));
const expiring=all.filter(x=>x.daysRemaining!==null&&x.daysRemaining<=30);
const lowStock=all.filter(x=>x.lowStockThreshold!==null&&x.quantity<=x.lowStockThreshold).map(x=>({productId:x.productId,categoryId:x.categoryId,name:x.name,brand:x.brand,specification:x.specification,quantity:x.quantity,unit:x.unit,threshold:x.lowStockThreshold}));
const draft={id:'demo-draft',version:1,status:'needs_review',processingStage:'needs_review',locationId,categoryId:'category-food',userValues:{name:'原味燕麦片',brand:'青禾食集',specification:'500 g',ingredients:'全谷物燕麦片',categoryId:'category-food',locationId,storagePlaceId:'pantry',quantity:2,unit:'袋',productionDate:'2026-12-01',expirationDate:'2027-12-01',shelfLife:{value:12,unit:'month'},channel:'家庭采购'},media:[{id:'oat-photo',imageRole:'product',mimeType:'image/svg+xml'}],jobs:[{id:'demo-ocr',imageId:'oat-photo',jobType:'ocr',status:'completed',stage:'completed',attempts:1,errorMessage:null},{id:'demo-ai',imageId:'oat-photo',jobType:'ai',status:'completed',stage:'completed',attempts:1,errorMessage:null}],ocrResults:[{id:'demo-ocr-result',imageId:'oat-photo',engine:'rapidocr',modelVersion:'PP-OCRv4',lines:['青禾食集','原味燕麦片','全谷物 · 无额外添加蔗糖','净含量 500 g','生产日期 2026-12-01','保质期 12个月'].map((text,i)=>({id:'line-'+i,text,confidence:0.99}))}],candidates:Object.entries({name:'原味燕麦片',brand:'青禾食集',specification:'500 g',ingredients:'全谷物燕麦片',productionDate:'2026-12-01',expirationDate:'2027-12-01'}).map(([fieldKey,value],i)=>({id:'candidate-'+i,basedOnVersion:1,fieldKey,value,source:'ai',confidence:0.98,evidence:{imageId:'oat-photo',lineIds:['line-'+i],sourceText:String(value),ocrConfidence:0.99}}))};
const intakes=[{id:draft.id,categoryName:'食品',status:draft.status,processingStage:draft.status,userValues:draft.userValues,imageCount:1,completedJobCount:1,failedJobCount:0,updatedAt:'2026-12-02 02:30:00'}];
const subscriptions=[['家庭云盘',3900,'monthly','2026-12-07','家庭照片与文档备份'],['影音家庭年卡',19800,'yearly','2026-12-14','家庭共享观看'],['家庭宽带',60000,'yearly','2027-01-15','千兆家庭宽带'],['听书会员',1800,'monthly','2026-12-20','通勤与睡前阅读'],['学习课程',8800,'yearly','2027-02-01','家庭学习计划']].map(([name,amountCents,cycle,nextPaymentDate,notes],i)=>({id:'subscription-'+i,familyId,name,amountCents,currency:'CNY',cycle,nextPaymentDate,platformUrl:'',cancelUrl:'',notes,status:'active',hasLogo:false,logoVersion:'1',version:1}));
function productSvg(index){const item=all[index]||all[0];const colors=['#7c9b70','#7499a7','#bc9b67','#8ea8a2','#c5b79d','#abb497'];const c=colors[index%colors.length];return '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800"><rect width="640" height="800" fill="#f6f3ed"/><ellipse cx="320" cy="697" rx="175" ry="24" fill="#e4e1d9"/><path d="M177 140 Q320 115 463 140 L486 675 Q320 704 154 675Z" fill="'+c+'"/><rect x="173" y="242" width="294" height="292" rx="8" fill="#fcfaf3"/><g font-family="sans-serif" text-anchor="middle"><text x="320" y="300" font-size="28" fill="'+c+'">'+item.brand+'</text><text x="320" y="370" font-size="36" fill="#344a3c">'+item.name+'</text><text x="320" y="420" font-size="23" fill="#7d8175">'+item.specification+'</text><path d="M267 460h106" stroke="'+c+'" stroke-width="2"/><text x="320" y="505" font-size="18" fill="#7d8175">品质生活 · 有序收藏</text><text x="320" y="625" font-size="19" fill="#ffffff">演示包装 · 虚构商品</text></g></svg>';}
function route(path,url){
 if(path==='auth/status')return{required:false,configured:true,authenticated:true,mustChangePassword:false};
 if(path==='session')return{authMode:'gateway',authenticated:true,uid:'demo-lin',username:'林予安',isAdmin:true};
 if(path==='families')return families;if(path==='categories')return categories;
 if(path==='dashboard'){let inventory=all;if(url.searchParams.get('stock')==='low')inventory=inventory.filter(x=>lowStock.some(l=>l.productId===x.productId));if(url.searchParams.get('locationId'))inventory=inventory.filter(x=>x.locationId===url.searchParams.get('locationId'));return{subscriptions,summary:{productCount:all.length,activeBatchCount:all.length,totalQuantity:all.reduce((s,x)=>s+x.quantity,0),expiringCount:expiring.length,expiredCount:0,lowStockCount:lowStock.length,pendingCount:1},expiring,lowStock,recent:all.slice(0,5),inventory,inventoryCount:inventory.length,inventoryOffset:0,inventoryLimit:20,inventoryHasMore:false,locationBatchCounts:{[locationId]:11,'demo-study':1},inventoryGroups:all.map(x=>({productId:x.productId,name:x.name,brand:x.brand,specification:x.specification,medicineGenericName:null,unit:x.unit,quantity:x.quantity,batchCount:1,locations:[x.locationName+' · '+x.storagePlaceName],earliestExpiry:x.expirationDate,medicine:false})),depletedLowStock:[],medicineReview:[],subscriptionReminders:subscriptions.slice(0,2).map(s=>({id:s.id,name:s.name,amountCents:s.amountCents,currency:s.currency,nextPaymentDate:s.nextPaymentDate,daysRemaining:Math.round((Date.parse(s.nextPaymentDate)-Date.parse(day))/86400000)}))};}
 if(path==='intakes')return intakes;if(path==='intakes/demo-draft')return draft;
 if(path.startsWith('media/'))return{svg:productSvg(path.endsWith('oat-photo')?0:Number(path.split('-').at(-1)))};
 if(path==='subscriptions')return subscriptions;
 if(path==='ocr/status')return{worker:{state:'ready',ready:true,running:true,engine:'RapidOCR',modelVersion:'PP-OCRv4',errorMessage:null},queue:{queued:0,processing:0,failed:0}};
 if(path==='ai/status')return{settings:{enabled:true,provider:'OpenAI-compatible',model:'Qwen',apiKeyConfigured:true},queue:{queued:0,processing:0,failed:0,runnerStarted:true}};
 if(path==='system')return{appName,appTitle:'家藏',accessMode:'gateway',gatewayPrefix:'/app/'+appName,appPort:null,runtime:'fnOS',nodeVersion:'v22',nodePlatform:'linux',nodeArch:'x64',processUptimeSec:7200,database:{path:'演示数据库',exists:true,initialized:true,schemaVersion:12},ai:{enabled:true,provider:'OpenAI-compatible',configured:true,model:'Qwen'}};
 if(path.endsWith('/members'))return[{userId:'demo-lin',displayName:'林予安',role:'owner',joinedAt:'2026-01-01'}, {userId:'demo-zhou',displayName:'周沐青',role:'member',joinedAt:'2026-01-01'}];
 if(path==='inventory/history')return[];
 if(path.startsWith('feedback/'))return{items:[],total:0};
}

const prefix='/app/'+appName;
const root=fileURLToPath(new URL('../',import.meta.url));
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const path=url.pathname.startsWith(prefix+'/api/')?url.pathname.slice((prefix+'/api/').length):url.pathname.replace(/^\/api\//,'');
 try{
  const result=route(path,url);
  if(result===undefined){console.log('Unmapped mock API:',req.method,path);res.writeHead(501,{'content-type':'application/json'});res.end(JSON.stringify({ok:false,error:{message:'截图预览未模拟此接口'}}));return;}
  if(result?.svg){res.writeHead(200,{'content-type':'image/svg+xml','cache-control':'no-store'});res.end(result.svg);return;}
  res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({ok:true,data:result}));
 }catch(err){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({ok:false,error:{message:String(err)}}));}
});
await new Promise(resolve=>server.listen(apiPort,'127.0.0.1',resolve));
process.env.APP_PORT=String(apiPort);process.env.WEB_PORT=String(webPort);
const {createServer:createVite}=await import('vite');
const vite=await createVite({configFile:join(root,'packages/ui/vite.config.ts'),server:{host:'127.0.0.1',port:webPort,proxy:{[prefix+'/api']:{target:'http://127.0.0.1:'+apiPort}}}});
await vite.listen();console.log('ISOLATED MOCK PREVIEW: http://127.0.0.1:'+webPort+prefix+'/');
async function stop(){await vite.close();server.close();process.exit(0)}
process.on('SIGINT',stop);process.on('SIGTERM',stop);

