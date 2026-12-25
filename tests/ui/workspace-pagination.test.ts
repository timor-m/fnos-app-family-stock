import {loadNext} from './helpers/load-next';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import {createMemoryHistory,createRouter} from 'vue-router';
import {defineComponent} from 'vue';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
import {request} from '../../packages/ui/src/utils/api';
import {useAppContext} from '../../packages/ui/src/composables/useAppContext';
import WorkspacePage from '../../packages/ui/src/pages/WorkspacePage.vue';
import AppShell from '../../packages/ui/src/layouts/AppShell.vue';
import OverviewPage from '../../packages/ui/src/components/OverviewPage.vue';
import InventoryPage from '../../packages/ui/src/components/InventoryPage.vue';
import {filterPreferenceKey} from '../../packages/ui/src/utils/filter-preferences';
import InventoryDetailModal from '../../packages/ui/src/components/InventoryDetailModal.vue';
import ManualIntakeModal from '../../packages/ui/src/components/ManualIntakeModal.vue';
import InventoryOperationModal from '../../packages/ui/src/components/InventoryOperationModal.vue';
import StockCard from '../../packages/ui/src/components/StockCard.vue';
import {subscriptionConfirmation} from '../../packages/ui/src/utils/subscriptions';
import ExpiryPage from '../../packages/ui/src/components/ExpiryPage.vue';
import HistoryPage from '../../packages/ui/src/components/HistoryPage.vue';
import ProfilePage from '../../packages/ui/src/components/ProfilePage.vue';
import IntakeTasksView from '../../packages/ui/src/components/IntakeTasksView.vue';
import PhotoIntakeModal from '../../packages/ui/src/components/PhotoIntakeModal.vue';
import MessagesPage from '../../packages/ui/src/components/MessagesPage.vue';
import ExpensesPage from '../../packages/ui/src/components/ExpensesPage.vue';
import WardrobePage from '../../packages/ui/src/components/WardrobePage.vue';

const wrappers:ReturnType<typeof mount>[]=[];
const at='2026-12-03T04:00:00Z';
const family=(id:string)=>({id,name:id,role:'owner',memberCount:1,locations:[{id:id+'-room',name:'厨房',kind:'home',isDefault:true,parentId:null,storagePlaces:[]},{id:id+'-shelf',name:'厨房 / 食品柜',nodeName:'食品柜',parentId:id+'-room',kind:'home',isDefault:false,storagePlaces:[]}]});
const dashboard=()=>({summary:{productCount:41,activeBatchCount:41,totalQuantity:41,expiringCount:2,expiredCount:1,lowStockCount:0,pendingCount:41},inventory:[],inventoryGroups:[],inventoryCount:41,inventoryHasMore:false,inventoryOffset:0,inventoryLimit:20,expiring:[],lowStock:[],recent:[],subscriptions:[],subscriptionReminders:[],medicineReview:[],depletedLowStock:[],locationBatchCounts:{}});
const group=(name:string)=>({productId:name,name,brand:null,specification:null,medicineGenericName:null,unit:'件',quantity:2,batchCount:1,locations:['厨房'],earliestExpiry:'2099-01-01',medicine:false});
const batch=(name:string)=>({...group(name),batchId:name,categoryKey:'food',categoryName:'食品',categoryId:'category-food',expirationDate:'2099-01-01',daysRemaining:10,locationId:'room',locationName:'厨房',storagePlaceName:null,coverImageUrl:null});
const subscription=(name:string,familyId:string)=>({id:name,familyId,name,amountCents:1290,currency:'CNY',cycle:'monthly',nextPaymentDate:'2099-01-01',platformUrl:'',cancelUrl:'',notes:'',status:'active',hasLogo:false,logoVersion:'',version:1});
const history=(name:string)=>({transactionId:name,transactionType:'consume',initialQuantity:2,currentQuantity:0,unit:'件',reason:null,finalizedAt:at,operatorName:'测试用户',operatorUserId:'local-owner',batchId:name,batchStatus:'depleted',productId:name,name,brand:null,categoryKey:'food',categoryName:'食品',fromLocationId:'room',fromLocationName:'厨房',toLocationId:null,toLocationName:null,expirationDate:null,channel:null,unitPrice:null});
function assetResponse(params:URLSearchParams){
  const page=Number(params.get('page')||1),familyId=params.get('familyId')||'family-a',scope=params.get('scope')||'inventory',type=params.get('assetType')||'all';
  const name=`${familyId} ${scope} page ${page} ${params.get('q')||''}`.trim(),isSubscription=type==='subscription';
  return {page,pageSize:20,total:isSubscription?22:type==='physical'?41:63,physicalCount:41,subscriptionCount:22,items:[{kind:isSubscription?'subscription':'physical',key:name,item:isSubscription?subscription(name,familyId):scope==='expiry'?batch(name):group(name)}]};
}
function historyResponse(params:URLSearchParams){const page=Number(params.get('page')||1),name=`${params.get('familyId')} history page ${page} ${params.get('q')||''}`.trim();return {page,pageSize:20,total:41,items:[history(name)]};}
type Override=(path:string,params:URLSearchParams)=>unknown;
function mockApi(override?:Override){
  vi.mocked(request).mockImplementation(async path=>{
    const url=new URL(String(path),'http://local/'),params=url.searchParams,custom=override?.(url.pathname.slice(1),params);if(custom!==undefined)return await custom;
    switch(url.pathname.slice(1)){
      case 'families':return [family('family-a'),family('family-b')];
      case 'categories':return [{id:'category-food',key:'food',name:'食品',icon:'package',fields:{enabled:[],required:[],defaultUnit:'件',expirationEnabled:true}}];
      case 'session':return {authenticated:false,uid:'local-owner',username:'测试用户',isAdmin:true};
      case 'wardrobe/profiles':return [{id:'mine',name:'我的衣橱',itemCount:9,outfitCount:2,brandCount:3,totalPriceCents:414190,version:1,gender:'unisex'}];
      case 'wardrobe/items':return {items:[{kind:'item',id:'cached-coat',profileId:'mine',name:'缓存衣物',version:1,hasImage:false,brandId:null,brandName:null,categoryKey:'coat',gender:'unisex',seasons:['spring','summer','autumn','winter'],priceCents:100,size:'',locationId:null,locationName:null,storageNote:'',notes:'',tags:[],outfitCount:0}],total:1,page:1,pageSize:20};
      case 'documents/summary':return {total:3,profileCount:2,expiringSoon:1,expired:0};
      case 'dashboard':return dashboard();
      case 'assets':return assetResponse(params);
      case 'inventory/history':return historyResponse(params);
      case 'intakes':{const page=Number(params.get('page')||1),name=`${params.get('familyId')} task page ${page}`;return {page,pageSize:20,total:41,items:[{id:name,categoryName:'食品',status:'needs_review',processingStage:null,userValues:{name},imageCount:1,completedJobCount:1,failedJobCount:0,updatedAt:at}],meta:{pendingCount:41,actionCount:41,processingCount:0}};}
      case 'ocr/status':return {worker:{state:'ready',ready:true,running:false,engine:'RapidOCR',modelVersion:'PP-OCRv4',errorMessage:null},queue:{queued:0,processing:0,failed:0}};
      case 'ai/status':return {settings:{enabled:false,provider:'custom',model:'',apiKeyConfigured:false},queue:{queued:0,processing:0,failed:0,runnerStarted:false}};
      case 'system':return {appName:'家藏',database:{schemaVersion:9},ai:{enabled:false}};
      case 'feedback/tickets':return {items:[],total:0};
      case 'expenses':return {currencies:[],types:[],categories:[],locations:[],brands:[],total:[],byType:[],byCategory:[],byLocation:[],trend:[],entries:[],recordTotal:0,missingPriceCount:0};
      default:throw Error('Unexpected API request: '+path);
    }
  });
}
const shell=defineComponent({name:'AppShell',props:['selectedFamilyId','selectedLocationId'],emits:['update:selectedFamilyId','update:selectedLocationId','navigate'],template:'<main><slot /></main>'});
async function setup(path:string,realNavigation=false,realWardrobe=false){
  const router=createRouter({history:createMemoryHistory(),routes:[
    ...['overview','inventory','history','expiry','expenses','intakes','wardrobe','messages'].map(view=>({path:'/'+view,component:WorkspacePage,meta:{view}})),
    {path:'/me',component:WorkspacePage,meta:{view:'locations'}},
    {path:'/me/account',component:WorkspacePage,meta:{view:'locations',profileSection:'account'}},
    {path:'/me/navigation',component:WorkspacePage,meta:{view:'locations',profileSection:'navigation'}}
  ]});
  await router.push(path);await router.isReady();
  const wrapper=mount({template:'<RouterView />'},{global:{plugins:[router],stubs:{AppShell:realNavigation?false:shell,ProfilePage:realNavigation?false:true,PhotoIntakeModal:true,InventoryEditModal:true,MedicineLifecycleModal:true,InventoryOperationModal:true,ManagementModal:true,ManualIntakeModal:true,MemberDialog:true,LocalAccountPanel:true,MessagesPage:true,AddItemModal:true,SubscriptionsPage:true,ConfirmDialog:true,BackupSettingsPanel:true,WardrobePage:realWardrobe?false:true}}});
  wrappers.push(wrapper);await flushPromises();await flushPromises();return {wrapper,router};
}
const calls=(path:string)=>vi.mocked(request).mock.calls.filter(([url])=>String(url).split('?')[0]===path);
const lastParams=(path:string)=>new URL(String(calls(path).at(-1)![0]),'http://local/').searchParams;
async function next(wrapper:ReturnType<typeof mount>,label:string){await loadNext(wrapper,label);await flushPromises();}
beforeEach(()=>{vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval','Date']});vi.setSystemTime(new Date(at));window.dispatchEvent(new Event('family-stock-session-changing'));const app=useAppContext();app.refreshing.value=false;app.historyPending.value=false;app.historyLoaded.value=false;vi.spyOn(window,'scrollTo').mockImplementation(()=>{});Object.defineProperty(document,'hidden',{configurable:true,value:false});});
afterEach(()=>{localStorage.clear();wrappers.splice(0).reverse().forEach(wrapper=>wrapper.unmount());window.dispatchEvent(new Event('family-stock-session-changing'));vi.mocked(request).mockReset();vi.restoreAllMocks();vi.useRealTimers();document.body.innerHTML='';});

it('renders only the routed page, including overview and expiry without the profile fallback',async()=>{
  mockApi();const {wrapper,router}=await setup('/overview');
  expect(wrapper.findComponent(OverviewPage).exists()).toBe(true);expect(wrapper.findComponent(ProfilePage).exists()).toBe(false);expect(wrapper.findComponent(InventoryPage).exists()).toBe(false);
  await router.push('/expiry');await flushPromises();
  expect(wrapper.findComponent(ExpiryPage).exists()).toBe(true);expect(wrapper.findComponent(OverviewPage).exists()).toBe(false);expect(wrapper.findComponent(ProfilePage).exists()).toBe(false);expect(lastParams('assets').get('scope')).toBe('expiry');
  await router.push('/me');await flushPromises();
  expect(wrapper.findComponent(ProfilePage).exists()).toBe(true);expect(wrapper.findComponent(ExpiryPage).exists()).toBe(false);
});

it('opens expense statistics from the overview on the first click',async()=>{
 mockApi();const {wrapper,router}=await setup('/overview');
 await wrapper.get('.expense-link').trigger('click');await flushPromises();
 expect(router.currentRoute.value.path).toBe('/expenses');
 expect(wrapper.findComponent(ExpensesPage).exists()).toBe(true);expect(wrapper.findComponent(OverviewPage).exists()).toBe(false);
 expect(calls('expenses')).toHaveLength(1);
});

it('keeps the current inventory and filter controls visible while a filtered request is pending',async()=>{
 let resolve!:(value:unknown)=>void;
 mockApi((path,params)=>path==='assets'&&params.get('assetType')==='physical'?new Promise(done=>{resolve=done;}):undefined);
 const {wrapper}=await setup('/inventory');
 expect(wrapper.text()).toContain('family-a inventory page 1');
 await wrapper.get('[aria-label="实物"]').trigger('click');await flushPromises();
 expect(wrapper.text()).toContain('family-a inventory page 1');expect(wrapper.get('.inventory-view-switch').exists()).toBe(true);expect(wrapper.get('.asset-card-list').attributes('aria-busy')).toBe('true');expect(wrapper.get('.list-loading-overlay').text()).toContain('正在加载');
 resolve(assetResponse(new URLSearchParams({familyId:'family-a',scope:'inventory',assetType:'physical'})));await flushPromises();
 expect(wrapper.text()).toContain('family-a inventory page 1');expect(wrapper.get('.asset-card-list').attributes('aria-busy')).toBe('false');expect(wrapper.find('.list-loading-overlay').exists()).toBe(false);
});

it('restores wardrobe content on return while profiles refresh in the background',async()=>{
 let resolve!:(value:unknown)=>void;
 mockApi(path=>path==='wardrobe/profiles'&&calls('wardrobe/profiles').length>1?new Promise(done=>{resolve=done;}):undefined);
 const {wrapper,router}=await setup('/wardrobe',false,true);expect(wrapper.text()).toContain('缓存衣物');
 await router.push('/me');await flushPromises();expect(wrapper.findComponent(WardrobePage).exists()).toBe(false);
 await router.push('/wardrobe');await flushPromises();expect(wrapper.text()).toContain('缓存衣物');
 resolve([{id:'mine',name:'我的衣橱',itemCount:9,outfitCount:2,brandCount:3,totalPriceCents:414190,version:1,gender:'unisex'}]);await flushPromises();expect(calls('wardrobe/profiles')).toHaveLength(2);
});

it('shows the personal wardrobe summary on overview even without a family and navigates directly',async()=>{
 mockApi(path=>path==='families'?[]:undefined);const {wrapper,router}=await setup('/overview');
 expect(wrapper.get('[aria-label="衣橱概览"]').text()).toContain('9 件衣物 · 2 套搭配 · 1 个档案');
 await wrapper.get('.wardrobe-overview-link').trigger('click');await flushPromises();
 expect(router.currentRoute.value.path).toBe('/wardrobe');expect(wrapper.find('wardrobe-page-stub').exists()).toBe(true);
});

it('loads inventory pages through assets only and resets type and location filters to page one',async()=>{
  mockApi();const {wrapper}=await setup('/inventory');const dashboards=calls('dashboard').length;expect(wrapper.get('.page-heading p').text()).toContain('共 63 项');expect(wrapper.find('.inventory-count').exists()).toBe(false);
  await next(wrapper,'库存分页');expect(lastParams('assets').get('page')).toBe('2');expect(calls('dashboard')).toHaveLength(dashboards);expect(wrapper.text()).toContain('family-a inventory page 2');
  await wrapper.get('[aria-label="订阅"]').trigger('click');await flushPromises();expect(lastParams('assets').get('page')).toBe('1');expect(lastParams('assets').get('assetType')).toBe('subscription');expect(wrapper.get('.page-heading p').text()).toContain('共 22 项');
  expect(wrapper.find('input[type=search]').exists()).toBe(false);
  await next(wrapper,'库存分页');wrapper.findComponent(AppShell).vm.$emit('update:selectedLocationId','family-a-room');await flushPromises();
  expect(lastParams('assets').get('page')).toBe('1');expect(lastParams('assets').get('locationId')).toBe('family-a-room');
});

it('resets inventory and expiry filters and saved conditions while retaining their sort orders',async()=>{
 localStorage.setItem(filterPreferenceKey('local-owner','inventory','family-a'),JSON.stringify({assetType:'physical',view:'batches',locationId:'family-a-room',storagePlaceId:'family-a-shelf',stock:'low'}));localStorage.setItem('family-stock:sort:local-owner:inventory','created-desc');
 localStorage.setItem(filterPreferenceKey('local-owner','expiry','family-a'),JSON.stringify({assetType:'subscription',locationId:'family-a-room'}));localStorage.setItem('family-stock:sort:local-owner:expiry','date-desc');
 mockApi();const {wrapper:w,router}=await setup('/inventory');expect(w.get('[aria-label="重置筛选"]').attributes('disabled')).toBeUndefined();
 const before=calls('assets').length;await w.get('[aria-label="重置筛选"]').trigger('click');await flushPromises();expect(calls('assets')).toHaveLength(before+1);expect(lastParams('assets').get('sort')).toBe('created-desc');expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').get('view')).toBe('summary');expect(lastParams('assets').has('locationId')).toBe(false);expect(lastParams('assets').has('storagePlaceId')).toBe(false);expect(lastParams('assets').has('stock')).toBe(false);expect(w.get('[aria-label="重置筛选"]').attributes('disabled')).toBeDefined();
 expect(JSON.parse(localStorage.getItem(filterPreferenceKey('local-owner','inventory','family-a'))!).assetType).toBe('all');
 await router.push('/expiry');await flushPromises();await w.get('[aria-label="重置筛选"]').trigger('click');await flushPromises();expect(lastParams('assets').get('sort')).toBe('date-desc');expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').has('locationId')).toBe(false);
 await router.push('/inventory');await flushPromises();expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').get('view')).toBe('summary');
});

it('defaults inventory to all assets on entry while restoring its other filters and the expiry type',async()=>{
 mockApi();let mounted=await setup('/inventory'),w=mounted.wrapper;
 expect(w.get('[aria-label="全部"]').attributes('aria-pressed')).toBe('true');
 w.findComponent(InventoryPage).vm.$emit('update:assetType','physical');w.findComponent(InventoryPage).vm.$emit('update:view','batches');await flushPromises();
 w.findComponent(InventoryPage).vm.$emit('select-location','family-a-room');await flushPromises();w.findComponent(InventoryPage).vm.$emit('select-storage-place','family-a-shelf');await flushPromises();useAppContext().inventoryStock.value='low';await flushPromises();
 await mounted.router.push('/expiry');await flushPromises();expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').has('locationId')).toBe(false);
 w.findComponent(ExpiryPage).vm.$emit('update:assetType','subscription');await flushPromises();
 await mounted.router.push('/inventory');await flushPromises();expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').get('view')).toBe('batches');expect(lastParams('assets').get('locationId')).toBe('family-a-shelf');expect(lastParams('assets').get('storagePlaceId')).toBeNull();expect(lastParams('assets').get('stock')).toBe('low');
 w.unmount();wrappers.splice(wrappers.indexOf(w),1);window.dispatchEvent(new Event('family-stock-session-changing'));mounted=await setup('/inventory');w=mounted.wrapper;
 expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').get('locationId')).toBe('family-a-shelf');expect(lastParams('assets').get('page')).toBe('1');expect(w.get('[aria-label="全部"]').attributes('aria-pressed')).toBe('true');
 await mounted.router.push('/expiry');await flushPromises();expect(lastParams('assets').get('assetType')).toBe('subscription');expect(lastParams('assets').has('stock')).toBe(false);
});
it('restores the selected family and keeps filters scoped to family and account',async()=>{
 localStorage.setItem(filterPreferenceKey('local-owner','family'),JSON.stringify({familyId:'family-b'}));localStorage.setItem(filterPreferenceKey('local-owner','inventory','family-b'),JSON.stringify({assetType:'subscription',locationId:'family-b-room'}));
 mockApi();const {wrapper:w}=await setup('/inventory');expect(lastParams('assets').get('familyId')).toBe('family-b');expect(lastParams('assets').get('assetType')).toBe('all');
 w.findComponent(AppShell).vm.$emit('update:selectedFamilyId','family-a');await flushPromises();expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').has('locationId')).toBe(false);
 w.findComponent(AppShell).vm.$emit('update:selectedFamilyId','family-b');await flushPromises();expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').get('locationId')).toBe('family-b-room');
 w.unmount();wrappers.splice(wrappers.indexOf(w),1);window.dispatchEvent(new Event('family-stock-session-changing'));mockApi(path=>path==='session'?{authenticated:true,uid:'other-account',username:'other',isAdmin:true}:undefined);await setup('/inventory');expect(lastParams('assets').get('familyId')).toBe('family-a');expect(lastParams('assets').get('assetType')).toBe('all');
});
it('drops deleted or invalid saved family, location and place filters',async()=>{
 localStorage.setItem(filterPreferenceKey('local-owner','family'),JSON.stringify({familyId:'deleted-family'}));localStorage.setItem(filterPreferenceKey('local-owner','inventory','family-a'),JSON.stringify({assetType:'bad',locationId:'deleted-room',storagePlaceId:'family-a-shelf',view:'bad',stock:'bad'}));
 mockApi();await setup('/inventory');expect(lastParams('assets').get('familyId')).toBe('family-a');expect(lastParams('assets').get('assetType')).toBe('all');expect(lastParams('assets').get('view')).toBe('summary');expect(lastParams('assets').has('locationId')).toBe(false);expect(lastParams('assets').has('storagePlaceId')).toBe(false);
});

it('resets inventory sorting across summary and batch views without accepting a stale previous page',async()=>{
 let resolveOld!:(value:unknown)=>void;
 mockApi((path,params)=>path==='assets'&&params.get('scope')==='inventory'&&params.get('sort')==='name-asc'&&params.get('page')==='2'?new Promise(resolve=>{resolveOld=resolve;}):undefined);
 const {wrapper}=await setup('/inventory');await next(wrapper,'库存分页');expect(resolveOld).toBeTypeOf('function');vi.mocked(window.scrollTo).mockClear();
 wrapper.findComponent(InventoryPage).vm.$emit('update:sort','created-desc');await flushPromises();expect(lastParams('assets').get('sort')).toBe('created-desc');expect(lastParams('assets').get('page')).toBe('1');expect(window.scrollTo).toHaveBeenCalledWith({top:0});
 resolveOld(assetResponse(new URLSearchParams({familyId:'family-a',scope:'inventory',page:'2'})));await flushPromises();expect(wrapper.text()).not.toContain('family-a inventory page 2');
 wrapper.findComponent(InventoryPage).vm.$emit('update:view','batches');await flushPromises();expect(lastParams('assets').get('sort')).toBe('created-desc');expect(lastParams('assets').get('view')).toBe('batches');
 wrapper.findComponent(InventoryPage).vm.$emit('update:sort','date-asc');await flushPromises();await wrapper.get('[aria-label="订阅"]').trigger('click');await flushPromises();expect(lastParams('assets').get('sort')).toBe('date-asc');expect(lastParams('assets').get('assetType')).toBe('subscription');
});

it('resets expiry ordering to page one, scrolls to the top and rejects the previous sort response',async()=>{
 let resolveOld!:(value:unknown)=>void;
 mockApi((path,params)=>path==='assets'&&params.get('scope')==='expiry'&&params.get('sort')==='date-asc'&&params.get('page')==='2'?new Promise(resolve=>{resolveOld=resolve;}):undefined);
 const {wrapper}=await setup('/expiry');expect(lastParams('assets').get('sort')).toBe('date-asc');
 await next(wrapper,'临期分页');expect(resolveOld).toBeTypeOf('function');vi.mocked(window.scrollTo).mockClear();
 wrapper.findComponent(ExpiryPage).vm.$emit('update:sort','date-desc');await flushPromises();
 expect(lastParams('assets').get('sort')).toBe('date-desc');expect(lastParams('assets').get('page')).toBe('1');expect(window.scrollTo).toHaveBeenCalledWith({top:0});
 resolveOld(assetResponse(new URLSearchParams({familyId:'family-a',scope:'expiry',page:'2'})));await flushPromises();expect(wrapper.text()).not.toContain('family-a expiry page 2');
 wrapper.findComponent(ExpiryPage).vm.$emit('update:sort','name-asc');await flushPromises();expect(lastParams('assets').get('sort')).toBe('name-asc');
 await wrapper.get('[aria-label="订阅"]').trigger('click');await flushPromises();expect(lastParams('assets').get('sort')).toBe('name-asc');expect(lastParams('assets').get('assetType')).toBe('subscription');
 wrapper.findComponent(AppShell).vm.$emit('navigate','inventory');await flushPromises();expect(lastParams('assets').get('sort')).toBe('name-asc');
});

it('pages history and rejects an old family response after switching families',async()=>{
  let resolveOld!:(value:unknown)=>void;
  mockApi((path,params)=>path==='inventory/history'&&params.get('familyId')==='family-a'&&params.get('page')==='3'?new Promise(resolve=>{resolveOld=resolve;}):undefined);
  const {wrapper}=await setup('/history');await next(wrapper,'历史物品分页');expect(lastParams('inventory/history').get('page')).toBe('2');expect(wrapper.text()).toContain('family-a history page 2');
  await next(wrapper,'历史物品分页');expect(resolveOld).toBeTypeOf('function');
  wrapper.findComponent(AppShell).vm.$emit('update:selectedFamilyId','family-b');await flushPromises();await flushPromises();
  expect(lastParams('inventory/history').get('familyId')).toBe('family-b');expect(lastParams('inventory/history').get('page')).toBe('1');expect(wrapper.text()).toContain('family-b history page 1');
  resolveOld(historyResponse(new URLSearchParams({familyId:'family-a',page:'3'})));await flushPromises();
  expect(wrapper.text()).toContain('family-b history page 1');expect(wrapper.text()).not.toContain('family-a history page 3');expect(wrapper.findComponent(HistoryPage).props('page')).toBe(1);
});

it('keeps the intake page while polling and follows the server clamp after completing a task',async()=>{
  let completed=false;
  mockApi((path,params)=>path==='intakes'&&completed?{items:[],total:20,page:1,pageSize:20,meta:{pendingCount:0,actionCount:0,processingCount:0}}:undefined);
  const {wrapper}=await setup('/intakes');await next(wrapper,'录入任务分页');expect(lastParams('intakes').get('page')).toBe('2');
  const dashboards=calls('dashboard').length;await vi.advanceTimersByTimeAsync(8000);await flushPromises();
  expect(lastParams('intakes').get('page')).toBe('1');expect(wrapper.findComponent(IntakeTasksView).props('page')).toBe(2);expect(calls('dashboard')).toHaveLength(dashboards);
  completed=true;wrapper.findComponent(PhotoIntakeModal).vm.$emit('completed');await flushPromises();
  expect(wrapper.findComponent(IntakeTasksView).props('page')).toBe(1);expect(useAppContext().dashboard.value?.summary.pendingCount).toBe(0);
});

it('loads the messages page through its own paginated pending query',async()=>{
  mockApi();const {wrapper,router}=await setup('/overview');
  wrapper.findComponent(AppShell).vm.$emit('open-messages');await flushPromises();expect(router.currentRoute.value.path).toBe('/messages');
  expect(lastParams('intakes').get('status')).toBe('pending');expect(lastParams('intakes').get('page')).toBe('1');
  const dashboards=calls('dashboard').length;wrapper.findComponent(MessagesPage).vm.$emit('update:intake-page',2);await flushPromises();
  expect(lastParams('intakes').get('status')).toBe('pending');expect(lastParams('intakes').get('page')).toBe('2');expect(wrapper.findComponent(MessagesPage).props('intakePage')).toBe(2);expect(calls('dashboard')).toHaveLength(dashboards);
  await wrapper.get('[aria-label="返回上一页"]').trigger('click');await flushPromises();expect(router.currentRoute.value.path).toBe('/overview');
});

it.each([375,1280].flatMap(width=>['inventory','expiry','history','intakes'].map(view=>({width,view}))))('appends $view rows at $width px without jumping, then resets on refresh',async({width,view})=>{
 vi.spyOn(window,'matchMedia').mockReturnValue({matches:width<=760} as MediaQueryList);mockApi();
 const {wrapper}=await setup('/'+view);
 const {default:ListPagination}=await import('../../packages/ui/src/components/ListPagination.vue');
 vi.mocked(window.scrollTo).mockClear();
 wrapper.findComponent(ListPagination).vm.$emit('update:page',2);await flushPromises();
 expect(wrapper.text()).toContain('page 1');expect(wrapper.text()).toContain('page 2');expect(window.scrollTo).not.toHaveBeenCalled();
 const content=wrapper.get('.content');
 await content.trigger('touchstart',{touches:[{clientY:10}]});
 await content.trigger('touchmove',{touches:[{clientY:150}]});
 await content.trigger('touchend');await flushPromises();await flushPromises();
 expect(wrapper.text()).toContain('page 1');expect(wrapper.text()).not.toContain('page 2');
 const endpoint=view==='history'?'inventory/history':view==='intakes'?'intakes':'assets';
 expect(lastParams(endpoint).get('page')).toBe('1');
});

it('refreshes all appended mobile task pages when polling instead of dropping earlier tasks',async()=>{
 vi.spyOn(window,'matchMedia').mockReturnValue({matches:true} as MediaQueryList);mockApi();
 const {wrapper}=await setup('/intakes');const {default:ListPagination}=await import('../../packages/ui/src/components/ListPagination.vue');
 wrapper.findComponent(ListPagination).vm.$emit('update:page',2);await flushPromises();
 const before=calls('intakes').length;await vi.advanceTimersByTimeAsync(8000);await flushPromises();
 expect(calls('intakes').slice(before).map(([url])=>new URL(String(url),'http://local').searchParams.get('page'))).toEqual(['2','1']);
 expect(wrapper.text()).toContain('task page 1');expect(wrapper.text()).toContain('task page 2');
});

it('retries a failed photo on the newly created place without creating duplicate locations',async()=>{
 let failPhoto=true;
 mockApi((path)=>{
  if(path==='families/family-a/locations')return {locationId:'created-drawer'};
  if(path==='locations/created-drawer')return {locationId:'created-drawer'};
  if(path==='storage-places/created-drawer/photo')return failPhoto?Promise.reject(Error('上传失败')):{photoVersion:1};
 });
 const {wrapper}=await setup('/me');
 wrapper.findComponent(ProfilePage).vm.$emit('open-management','create-storage-place',{id:'family-a-room',name:'',parentName:'厨房'});await flushPromises();
 const modal=wrapper.findComponent({name:'ManagementModal'});modal.vm.$emit('update:name','抽屉');modal.vm.$emit('update:photoFile',new File(['photo'],'drawer.jpg',{type:'image/jpeg'}));await flushPromises();modal.vm.$emit('submit');await flushPromises();await flushPromises();
 expect(modal.props('open')).toBe(true);expect(modal.props('error')).toContain('位置名称已保存，照片未保存');expect(calls('families/family-a/locations')).toHaveLength(1);
 failPhoto=false;modal.vm.$emit('submit');await flushPromises();await flushPromises();expect(calls('families/family-a/locations')).toHaveLength(1);expect(calls('storage-places/created-drawer/photo')).toHaveLength(2);expect(modal.props('open')).toBe(false);
});

it('creates a location in the family being managed even when the inventory family differs',async()=>{
 mockApi(path=>path==='families/family-b/locations'?{locationId:'new-room'}:undefined);
 const {wrapper}=await setup('/me');
 wrapper.findComponent(ProfilePage).vm.$emit('open-management','create-location',{id:'',name:'',familyId:'family-b'});await flushPromises();
 const modal=wrapper.findComponent({name:'ManagementModal'});expect(modal.props('currentFamilyName')).toBe('family-b');
 expect(useAppContext().selectedFamilyId.value).toBe('family-a');
 modal.vm.$emit('update:name','新家');modal.vm.$emit('submit');await flushPromises();
 expect(calls('families/family-b/locations')).toHaveLength(1);expect(calls('families/family-a/locations')).toHaveLength(0);
});

it('loads members using the managed family role instead of the inventory family role',async()=>{
 mockApi(path=>path==='session'?{authenticated:true,uid:'role-test',username:'用户',isAdmin:false}:path==='families'?[{...family('family-a'),role:'member'},family('family-b')]:path==='families/family-b/members'?[]:undefined);
 const {wrapper}=await setup('/me');expect(useAppContext().canManageFamily.value).toBe(false);
 wrapper.findComponent(ProfilePage).vm.$emit('toggle-family-tree','family-b');await flushPromises();
 expect(calls('families/family-b/members')).toHaveLength(1);
});

it('keeps the desktop family selector visible on the wardrobe page',async()=>{
 mockApi();const {wrapper}=await setup('/wardrobe',true);
 expect(wrapper.get('.family-field').text()).toContain('当前家庭');expect(wrapper.get('.family-field [aria-label="选择家庭"]').exists()).toBe(true);
});

it('renders the private wardrobe without requiring a family or showing family pages',async()=>{
 mockApi(path=>path==='families'?[]:undefined);const {wrapper}=await setup('/wardrobe');
 expect(wrapper.find('wardrobe-page-stub').exists()).toBe(true);expect(wrapper.text()).not.toContain('请先创建家庭');
 expect(wrapper.findComponent(ProfilePage).exists()).toBe(false);expect(wrapper.findComponent(InventoryPage).exists()).toBe(false);
});

it('opens the messages route directly without family membership or a modal wrapper',async()=>{
 mockApi(path=>path==='families'?[]:undefined);const {wrapper}=await setup('/messages');
 expect(wrapper.findComponent(MessagesPage).exists()).toBe(true);expect(wrapper.findComponent(ProfilePage).exists()).toBe(false);expect(wrapper.findComponent(OverviewPage).exists()).toBe(false);
 expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
});

it('keeps navigation settings available without a family and reloads preferences when the account changes',async()=>{
 mockApi(path=>path==='families'?[]:undefined);
 const {wrapper}=await setup('/me');const profile=wrapper.findComponent(ProfilePage);
 expect(profile.exists()).toBe(true);
 expect(profile.props('mobileNavigation')).toEqual(['overview','inventory','wardrobe','locations']);
 profile.vm.$emit('update:mobileNavigation',['wardrobe','expiry','locations']);await flushPromises();
 expect(profile.props('mobileNavigation')).toEqual(['wardrobe','expiry','locations']);
 const app=useAppContext();app.session.value={authenticated:true,uid:'another-user',username:'another',isAdmin:false};await flushPromises();
 expect(profile.props('mobileNavigation')).toEqual(['overview','inventory','wardrobe','locations']);
 app.session.value={authenticated:false,uid:'local-owner',username:'owner',isAdmin:true};await flushPromises();
 expect(profile.props('mobileNavigation')).toEqual(['wardrobe','expiry','locations']);
});

it('changes only bottom navigation through real settings and preserves My, desktop navigation, family and saved ordering',async()=>{
 mockApi();let {wrapper,router}=await setup('/me',true);
 const myEntries=()=>wrapper.findAll('.settings-menu .profile-entry strong').map(item=>item.text());
 const originalEntries=myEntries();
 expect(originalEntries).not.toEqual([]);
 for(const label of ['概览','库存','衣橱','临期','订阅与会员','录入任务','消息通知'])expect(originalEntries).not.toContain(label);
 const desktop=wrapper.get('.main-nav').text();
 const familyId=useAppContext().selectedFamilyId.value;
 await wrapper.findAll('.profile-entry').find(button=>button.text().includes('导航设置'))!.trigger('click');await flushPromises();
 expect(router.currentRoute.value.path).toBe('/me/navigation');
 await wrapper.get('[aria-label="添加临期"]').trigger('click');await flushPromises();
 expect(wrapper.findAll('.mobile-nav > button').map(button=>button.text())).toEqual(['概览','库存','衣橱','临期','我的']);
 await wrapper.get('[aria-label="上移临期"]').trigger('click');await flushPromises();
 await wrapper.get('[aria-label="移除概览"]').trigger('click');await flushPromises();
 expect(wrapper.findAll('.mobile-nav > button').map(button=>button.text())).toEqual(['库存','临期','衣橱','我的']);
 expect(wrapper.get('.main-nav').text()).toBe(desktop);expect(useAppContext().selectedFamilyId.value).toBe(familyId);
 await wrapper.findAll('.mobile-nav > button').find(button=>button.text()==='我的')!.trigger('click');await flushPromises();
 expect(router.currentRoute.value.path).toBe('/me');expect(myEntries()).toEqual(originalEntries);
 wrapper.unmount();({wrapper,router}=await setup('/me/navigation',true));
 expect(wrapper.findAll('.mobile-nav > button').map(button=>button.text())).toEqual(['库存','临期','衣橱','我的']);
 await wrapper.findAll('button').find(button=>button.text()==='恢复默认')!.trigger('click');await flushPromises();
 expect(wrapper.findAll('.mobile-nav > button').map(button=>button.text())).toEqual(['概览','库存','衣橱','我的']);
 await router.push('/me');await flushPromises();expect(myEntries()).toEqual(originalEntries);
});

it('moves one heading between the mobile bar and desktop content on resize',async()=>{
  const media = Object.assign(new EventTarget(), {matches:true});
  vi.spyOn(window,'matchMedia').mockReturnValue(media as unknown as MediaQueryList);
  mockApi();
  const {wrapper,router}=await setup('/inventory',true);
  expect(wrapper.get('.mobile-brand h1').text()).toBe('库存');
  expect(wrapper.find('.page-heading h1').exists()).toBe(false);
  expect(wrapper.get('.inventory-tools').text()).toContain('历史物品');
  const toggle=wrapper.get('.inventory-filter-toggle');
  expect(toggle.attributes('aria-expanded')).toBe('false');
  await toggle.trigger('click');
  expect(wrapper.find('.inventory-device-status').exists()).toBe(true);
  await toggle.trigger('click');
  expect(wrapper.get('.inventory-device-status').classes()).toContain('is-placeholder');
  for (const [path,title] of [['/expiry','临期'],['/wardrobe','衣橱'],['/me/navigation','导航设置']]) {
    await router.push(path);
    await flushPromises();
    expect(wrapper.get('.mobile-brand h1').text()).toBe(title);
  }
  await router.push('/messages');
  await flushPromises();
  expect(wrapper.get('.mobile-brand h1').text()).toBe('消息通知');
  expect(wrapper.find('.page-heading').exists()).toBe(false);
  expect(wrapper.find('.topbar [aria-label="提醒显示设置"]').exists()).toBe(true);
  media.matches=false;
  media.dispatchEvent(new Event('change'));
  await flushPromises();
  expect(wrapper.find('.mobile-brand h1').exists()).toBe(false);
  expect(wrapper.get('.page-heading h1').text()).toBe('消息通知');
  expect(wrapper.findAll('[aria-label="提醒显示设置"]')).toHaveLength(1);
});


it('opens reminders independently of saved filters and restores them on normal navigation',async()=>{
  const key=filterPreferenceKey('local-owner','inventory','family-a');
  localStorage.setItem(key,JSON.stringify({deviceStatus:'in_use',view:'batches'}));
  localStorage.setItem(filterPreferenceKey('local-owner','expiry','family-a'),JSON.stringify({assetType:'subscription'}));
  mockApi();
  const {wrapper,router}=await setup('/overview');
  wrapper.getComponent(OverviewPage).vm.$emit('show-low-stock');
  await flushPromises();
  expect(lastParams('assets').get('stock')).toBe('low');
  expect(lastParams('assets').has('deviceStatus')).toBe(false);
  expect(lastParams('assets').get('view')).toBe('summary');
  expect(JSON.parse(localStorage.getItem(key)!).deviceStatus).toBe('in_use');
  await router.push('/messages');await flushPromises();
  wrapper.getComponent(MessagesPage).vm.$emit('show-expiry');
  await flushPromises();
  expect(lastParams('assets').get('scope')).toBe('expiry');
  expect(lastParams('assets').get('assetType')).toBe('all');
  expect(lastParams('assets').has('stock')).toBe(false);
  await router.push('/inventory');await flushPromises();
  expect(lastParams('assets').get('deviceStatus')).toBe('in_use');
  await router.push('/expiry');await flushPromises();
  expect(lastParams('assets').get('assetType')).toBe('subscription');
});

it('redirects direct account links for platform sessions only',async()=>{
  mockApi();
  const {router}=await setup('/me/account');
  await flushPromises();
  expect(router.currentRoute.value.path).toBe('/me');
});

it('offers undo for the last unit and submits the matching consumption transaction',async()=>{
  mockApi(path=>{
    if(path.endsWith('/operations'))return {transactionIds:['last-unit']};
    if(path.endsWith('/undo'))return {currentQuantity:1};
  });
  const {wrapper}=await setup('/expiry');
  wrapper.getComponent(ExpiryPage).vm.$emit('quick-consume',{...batch('milk'),quantity:1},'all');
  await flushPromises();
  const undo=wrapper.get('.toast-action-btn');
  expect(undo.text()).toBe('撤销');
  await undo.trigger('click');
  await flushPromises();
  expect(request).toHaveBeenCalledWith('inventory/batches/milk/undo',{method:'POST',body:JSON.stringify({transactionId:'last-unit'})});
});

it('keeps separate drafts when reselecting or switching inventory actions',async()=>{
  mockApi();
  const {wrapper}=await setup('/expiry');
  const item={...batch('牛奶'),quantity:3};
  wrapper.getComponent(ExpiryPage).vm.$emit('operate',item);
  await flushPromises();
  wrapper.getComponent(InventoryDetailModal).vm.$emit('operate',item);
  await flushPromises();
  const modal=wrapper.getComponent(InventoryOperationModal);
  Object.assign(modal.props('form'),{quantity:3,reason:'周末使用'});
  for(const type of ['consume','discard','consume']){
    modal.vm.$emit('select-operation',type);
    await flushPromises();
    expect(modal.props('form')).toMatchObject(type==='consume'?{quantity:3,reason:'周末使用'}:{quantity:1,reason:''});
  }
});

it('distinguishes expired batches from warranty dates on group cards',async()=>{
  const item={...group('牛奶'),earliestExpiry:'2000-01-01'};
  const card=mount(StockCard,{props:{item}});
  expect(card.text()).toContain('已过期');
  await card.setProps({item:{...item,batchCount:2}});
  expect(card.text()).toContain('含过期批次');
  await card.setProps({item:{...item,deviceCount:1,earliestWarranty:'2000-01-01'}});
  expect(card.text()).not.toContain('过期');
  card.unmount();
});

it('shows the server renewal date and distinguishes record deletion from platform cancellation',()=>{
  const item={...subscription('云盘','family-a'),nextPaymentDate:'2027-02-28',renewalDate:'2027-03-31'};
  const {message}=subscriptionConfirmation(item,'renew');
  expect(message).toContain('CNY 12.90');
  expect(message).toContain('2027-02-28 更新为 2027-03-31');
  expect(subscriptionConfirmation(item,'delete').message).toContain('不会取消平台自动续费');
});

it('reloads the previous inventory range before returning to its scroll position',async()=>{
  mockApi();
  const {wrapper,router}=await setup('/inventory');
  await next(wrapper,'库存分页');
  vi.stubGlobal('scrollY',850);
  try {
    await router.push('/messages');
    await flushPromises();
    vi.mocked(window.scrollTo).mockClear();
    await router.push('/inventory');
    await flushPromises();
    expect(wrapper.text()).toContain('family-a inventory page 2');
    expect(window.scrollTo).toHaveBeenCalledWith({top:850});
  } finally {vi.unstubAllGlobals();}
});

it('starts a clean next item after restock and remembers only the opted-in family defaults',async()=>{
  mockApi(path=>path==='inventory/intakes'?{batchId:'new',productId:'milk'}:undefined);
  const {wrapper}=await setup('/inventory');
  const inventory=wrapper.getComponent(InventoryPage);
  const modal=()=>wrapper.getComponent(ManualIntakeModal);
  inventory.vm.$emit('restock-stock',{...group('milk'),lowStockThreshold:3,categoryId:'category-food',unit:'瓶',locationId:'family-a-room',storagePlaceId:'family-a-shelf'});
  await flushPromises();
  expect(modal().props('form')).toMatchObject({productId:'milk',lowStockThreshold:'3',unit:'瓶',locationId:'family-a-shelf',storagePlaceId:''});
  Object.assign(modal().props('form'),{quantity:5,lowStockThreshold:'0',brand:'品牌',unitPrice:'18',expirationDate:'2099-05-05'});
  modal().vm.$emit('update:remember',true);
  modal().vm.$emit('submit',true);
  await flushPromises();
  expect(calls('inventory/intakes')).toHaveLength(1);
  expect(JSON.parse(String(calls('inventory/intakes')[0][1]?.body))).toMatchObject({restockMode:'auto',updateThreshold:true,lowStockThreshold:'0'});
  expect(modal().props('open')).toBe(true);
  expect(modal().props('form')).toMatchObject({name:'',productId:'',categoryId:'category-food',locationId:'family-a-shelf',storagePlaceId:'',quantity:1,unit:'件',unitPrice:'',brand:'',expirationDate:''});
  modal().vm.$emit('close');
  await flushPromises();
  inventory.vm.$emit('open-intake');
  await flushPromises();
  expect(modal().props('form').locationId).toBe('family-a-shelf');
  wrapper.findComponent(AppShell).vm.$emit('update:selectedFamilyId','family-b');
  await flushPromises();
  wrapper.getComponent(InventoryPage).vm.$emit('open-intake');
  await flushPromises();
  expect(modal().props('remember')).toBe(false);
  expect(modal().props('form')).toMatchObject({locationId:'family-b-room',storagePlaceId:''});
});

it('retains the current draft when save-and-continue fails',async()=>{
  mockApi(path=>path==='inventory/intakes'?Promise.reject(new Error('保存失败，请重试')):undefined);
  const {wrapper}=await setup('/inventory');
  wrapper.getComponent(InventoryPage).vm.$emit('open-intake');
  await flushPromises();
  const modal=wrapper.getComponent(ManualIntakeModal);
  Object.assign(modal.props('form'),{name:'麦片',quantity:3});
  modal.vm.$emit('submit',true);
  await flushPromises();
  expect(modal.props('error')).toContain('保存失败');
  expect(modal.props('form')).toMatchObject({name:'麦片',quantity:3});
  expect(modal.props('previousName')).toBe('');
});
