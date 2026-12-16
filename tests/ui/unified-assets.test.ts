import {loadNext} from './helpers/load-next';
import {afterEach,expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import InventoryPage from '../../packages/ui/src/components/InventoryPage.vue';
import ExpiryPage from '../../packages/ui/src/components/ExpiryPage.vue';
import StockCard from '../../packages/ui/src/components/StockCard.vue';
import SubscriptionCard from '../../packages/ui/src/components/SubscriptionCard.vue';
import type {AssetEntry,AssetPage,InventoryGroup,InventoryItem,LowStockItem,Subscription} from '../../packages/ui/src/types/api';

const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(wrapper=>wrapper.unmount());});
const subscription=(extra:Partial<Subscription>={}):Subscription=>({id:'video',familyId:'family-a',name:'视频会员',amountCents:2500,currency:'CNY',cycle:'monthly',nextPaymentDate:'2026-12-02',platformUrl:'https://example.invalid',cancelUrl:'',notes:'',status:'active',hasLogo:false,logoVersion:'',version:7,...extra});
const group=(extra:Partial<InventoryGroup>={}):InventoryGroup=>({productId:'milk',name:'牛奶',brand:null,specification:null,medicineGenericName:null,unit:'盒',quantity:2,batchCount:1,locations:['家中 · 食品柜'],earliestExpiry:'2026-12-10',medicine:false,...extra});
const batch=(extra:Partial<InventoryItem>={}):InventoryItem=>({batchId:'milk-batch',productId:'milk',name:'牛奶',categoryKey:'food',categoryName:'食品',quantity:2,unit:'盒',expirationDate:'2026-12-10',daysRemaining:8,locationName:'家中',...extra} as InventoryItem);
const stockEntry=(item:InventoryGroup|InventoryItem):AssetEntry=>({kind:'physical',key:'batchId' in item?item.batchId:item.productId,item});
const subEntry=(item:Subscription):AssetEntry=>({kind:'subscription',key:item.id,item});
const page=(items:AssetEntry[],extra:Partial<AssetPage>={}):AssetPage=>({items,total:items.length,page:1,pageSize:20,physicalCount:items.filter(item=>item.kind!=='subscription').length,subscriptionCount:items.filter(item=>item.kind==='subscription').length,...extra});
function inventory(pageData:AssetPage,className=''){const wrapper=mount(InventoryPage,{attrs:{class:className},props:{pageData,filtered:false,canManageSubscriptions:true}});wrappers.push(wrapper);return wrapper;}
function expiry(pageData:AssetPage){const wrapper=mount(ExpiryPage,{props:{pageData,filtered:false,canManageSubscriptions:true}});wrappers.push(wrapper);return wrapper;}

it('renders server inventory order and totals, then uses the parent response after type filtering',async()=>{
 const active=subscription(),physical=[group(),group({productId:'paper',name:'抽纸'})];
 const wrapper=inventory(page([subEntry(active),...physical.map(stockEntry)],{total:25,physicalCount:13,subscriptionCount:12}));
 expect(wrapper.findAll('.asset-card').map(card=>card.find('strong').text())).toEqual(['视频会员','牛奶','抽纸']);
 expect(wrapper.find('h2').exists()).toBe(false);expect(wrapper.get('[aria-label="全部"]').attributes('aria-pressed')).toBe('true');
 await wrapper.get('[aria-label="订阅"]').trigger('click');
 expect(wrapper.emitted('update:assetType')?.[0]).toEqual(['subscription']);
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(2);
 await wrapper.setProps({pageData:page([subEntry(active)],{total:12,physicalCount:13,subscriptionCount:12})});
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(0);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(1);expect(wrapper.find('h2').exists()).toBe(false);expect(wrapper.get('[aria-label="库存视图"]').classes()).toContain('is-placeholder');
 await wrapper.get('[aria-label="实物"]').trigger('click');
 expect(wrapper.emitted('update:assetType')?.[1]).toEqual(['physical']);
 await wrapper.setProps({pageData:page(physical.map(stockEntry),{total:13,physicalCount:13,subscriptionCount:12})});
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(2);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(0);expect(wrapper.find('h2').exists()).toBe(false);
});

it.each([{view:'inventory',create:inventory},{view:'expiry',create:expiry}])('keeps the $view list placeholder stable between loading and empty states',async({create})=>{
 const wrapper=create(page([]));await wrapper.setProps({pagePending:true});
 expect(wrapper.get('.asset-list-body').classes()).toContain('is-empty');expect(wrapper.get('.list-loading-overlay').classes()).not.toContain('is-floating');expect(wrapper.find('.empty-state').exists()).toBe(false);expect(wrapper.get('.pagination-infinite').text()).not.toContain('正在加载');
 await wrapper.setProps({pagePending:false});
 expect(wrapper.get('.asset-list-body').classes()).toContain('is-empty');expect(wrapper.find('.list-loading-overlay').exists()).toBe(false);expect(wrapper.find('.empty-state').exists()).toBe(true);
});

it('keeps the mobile list selector path and a single dense card target stable',()=>{
 const wrapper=inventory(page([stockEntry(group())]),'dense-assets');
 expect(wrapper.get('.inventory-section.dense-assets>.asset-list-body>.asset-card-list>.asset-card:only-child').exists()).toBe(true);
});

it('uses full page metadata for pagination and disables page changes while a request is pending',async()=>{
 const wrapper=inventory(page([stockEntry(group())],{total:41,physicalCount:41,page:2}));
 expect(wrapper.find('h2').exists()).toBe(false);
 await loadNext(wrapper,'库存分页');
 expect(wrapper.emitted('update:page')).toEqual([[3]]);
 await wrapper.setProps({pagePending:true});
 expect(wrapper.find('button[aria-label="上一页"]').exists()).toBe(false);
 expect(wrapper.find('.load-more-sentinel').exists()).toBe(false);
});

it('shows subscription-only households without a physical placeholder or batch view toggle',()=>{
 const wrapper=inventory(page([subEntry(subscription())]));
 expect(wrapper.findComponent(SubscriptionCard).exists()).toBe(true);expect(wrapper.find('.empty-state').exists()).toBe(false);expect(wrapper.get('[aria-label="库存视图"]').classes()).toContain('is-placeholder');expect(wrapper.find('h2').exists()).toBe(false);
});

it('forwards subscription identities and versions and depleted-stock restock objects unchanged',async()=>{
 const item=subscription({id:'family-plan',version:17});
 const depleted={productId:'finished',name:'已用完物品',quantity:0,unit:'盒',threshold:1,categoryId:'category-food'} as LowStockItem;
 const wrapper=inventory(page([subEntry(item),{kind:'depleted',key:'finished',item:depleted}]));
 await wrapper.get('[aria-label="编辑订阅 视频会员"]').trigger('click');await wrapper.get('[aria-label="确认续费 视频会员"]').trigger('click');
 expect(wrapper.emitted('edit-subscription')?.[0]).toEqual([item]);expect(wrapper.emitted('renew-subscription')?.[0]).toEqual([item]);
 await wrapper.get('.depleted-stock-row button').trigger('click');expect(wrapper.emitted('restock')?.[0]).toEqual([depleted]);
 expect(wrapper.findComponent(SubscriptionCard).get('time').attributes('datetime')).toBe('2026-12-02');expect(wrapper.findComponent(SubscriptionCard).text()).toContain('下次续费');
});

it('keeps the server expiry order and complete counts without sorting a received page again',()=>{
 const renewal=subscription({id:'renewal',name:'续费事项',nextPaymentDate:'2026-12-02'}),physical=batch({batchId:'past-batch',name:'实物事项',expirationDate:'2026-12-01',daysRemaining:-1});
 const wrapper=expiry(page([subEntry(renewal),stockEntry(physical)],{total:35,physicalCount:20,subscriptionCount:15}));
 expect(wrapper.findAll('.asset-card').map(card=>card.find('strong').text())).toEqual(['续费事项','实物事项']);
 expect(wrapper.find('h2').exists()).toBe(false);
 expect(wrapper.findComponent(StockCard).get('time').attributes('datetime')).toBe('2026-12-01');
 expect(wrapper.findComponent(SubscriptionCard).get('time').attributes('datetime')).toBe('2026-12-02');
});

it('requests expiry pages and type filters while forwarding subscription actions unchanged',async()=>{
 const item=subscription({id:'renewal',version:23}),physical=batch();
 const wrapper=expiry(page([stockEntry(physical),subEntry(item)],{total:31,physicalCount:20,subscriptionCount:11}));
 await loadNext(wrapper,'临期分页');expect(wrapper.emitted('update:page')).toEqual([[2]]);
 await wrapper.get('[aria-label="订阅"]').trigger('click');expect(wrapper.emitted('update:assetType')?.[0]).toEqual(['subscription']);
 await wrapper.setProps({pageData:page([subEntry(item)],{total:11,physicalCount:20,subscriptionCount:11})});
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(0);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(1);expect(wrapper.find('.empty-state').exists()).toBe(false);
 await wrapper.get('[aria-label="确认续费 视频会员"]').trigger('click');await wrapper.get('[aria-label="编辑订阅 视频会员"]').trigger('click');
 expect(wrapper.emitted('renew-subscription')?.[0]).toEqual([item]);expect(wrapper.emitted('edit-subscription')?.[0]).toEqual([item]);
 await wrapper.get('[aria-label="实物"]').trigger('click');
 await wrapper.setProps({pageData:page([stockEntry(physical)],{total:20,physicalCount:20,subscriptionCount:11})});
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(1);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(0);
});
