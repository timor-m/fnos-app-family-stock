import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mount} from '@vue/test-utils';
import InventoryPage from '../../packages/ui/src/components/InventoryPage.vue';
import ExpiryPage from '../../packages/ui/src/components/ExpiryPage.vue';
import StockCard from '../../packages/ui/src/components/StockCard.vue';
import SubscriptionCard from '../../packages/ui/src/components/SubscriptionCard.vue';
import type {InventoryGroup,InventoryItem,Subscription} from '../../packages/ui/src/types/api';

const wrappers:ReturnType<typeof mount>[]=[];
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-02T04:00:00Z'));});
afterEach(()=>{wrappers.splice(0).forEach(wrapper=>wrapper.unmount());vi.useRealTimers();});
const subscription=(extra:Partial<Subscription>={}):Subscription=>({id:'video',familyId:'family-a',name:'视频会员',amountCents:2500,currency:'CNY',cycle:'monthly',nextPaymentDate:'2026-12-02',platformUrl:'https://example.invalid',cancelUrl:'',notes:'',status:'active',hasLogo:false,logoVersion:'',version:7,...extra});
const group=(extra:Partial<InventoryGroup>={}):InventoryGroup=>({productId:'milk',name:'牛奶',brand:null,specification:null,medicineGenericName:null,unit:'盒',quantity:2,batchCount:1,locations:['家中 · 食品柜'],earliestExpiry:'2026-12-10',medicine:false,...extra});
const batch=(extra:Partial<InventoryItem>={}):InventoryItem=>({batchId:'milk-batch',productId:'milk',name:'牛奶',categoryKey:'food',categoryName:'食品',quantity:2,unit:'盒',expirationDate:'2026-12-10',daysRemaining:8,locationName:'家中',...extra} as InventoryItem);
function inventory(subscriptions:Subscription[],groups=[group()]){
 const wrapper=mount(InventoryPage,{props:{items:[batch()],groups,subscriptions,filtered:false,inventoryCount:groups.length,visibleCount:groups.length,hasMore:false,loadingMore:false,canManageSubscriptions:true}});wrappers.push(wrapper);return wrapper;
}
function expiry(items:InventoryItem[],subscriptions:Subscription[]){
 const wrapper=mount(ExpiryPage,{props:{items,subscriptions,filtered:false,canManageSubscriptions:true}});wrappers.push(wrapper);return wrapper;
}

it('shows physical summaries and active subscriptions together by default and switches type filters',async()=>{
 const active=subscription(),cancelled=subscription({id:'cancelled',name:'已取消服务',status:'cancelled'});
 const wrapper=inventory([active,cancelled],[group(),group({productId:'paper',name:'抽纸'})]);
 expect(wrapper.get('[aria-label="全部"]').attributes('aria-pressed')).toBe('true');expect(wrapper.findAllComponents(StockCard)).toHaveLength(2);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(1);expect(wrapper.text()).not.toContain('已取消服务');expect(wrapper.get('h2').text()).toBe('共 3 项');
 await wrapper.get('[aria-label="订阅"]').trigger('click');
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(0);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(1);expect(wrapper.find('[aria-label="库存视图"]').exists()).toBe(false);expect(wrapper.find('.empty-state').exists()).toBe(false);expect(wrapper.emitted('update:assetType')?.[0]).toEqual(['subscription']);
 await wrapper.get('[aria-label="实物"]').trigger('click');
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(2);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(0);expect(wrapper.get('h2').text()).toBe('共 2 项');
 await wrapper.get('[aria-label="全部"]').trigger('click');expect(wrapper.findAll('.asset-card')).toHaveLength(3);
});

it('shows only-subscription households without empty physical placeholders or a batch view toggle',()=>{
 const wrapper=inventory([subscription()],[]);
 expect(wrapper.findComponent(SubscriptionCard).exists()).toBe(true);expect(wrapper.find('.empty-state').exists()).toBe(false);expect(wrapper.find('[aria-label="库存视图"]').exists()).toBe(false);expect(wrapper.get('h2').text()).toBe('共 1 项');
});

it('forwards original subscription versions and identities for edits and renewals from inventory',async()=>{
 const item=subscription({id:'family-plan',version:17}),wrapper=inventory([item]);
 await wrapper.get('[aria-label="编辑订阅 视频会员"]').trigger('click');await wrapper.get('[aria-label="确认续费 视频会员"]').trigger('click');
 expect(wrapper.emitted('edit-subscription')?.[0]).toEqual([item]);expect(wrapper.emitted('renew-subscription')?.[0]).toEqual([item]);
 expect(wrapper.findComponent(SubscriptionCard).get('time').attributes('datetime')).toBe('2026-12-02');expect(wrapper.findComponent(SubscriptionCard).text()).toContain('下次续费');
});

it('mixes physical expiry and subscription renewal chronologically with an inclusive thirty-day window',()=>{
 const subscriptions=[subscription({id:'past',name:'逾期订阅',nextPaymentDate:'2026-11-30'}),subscription({id:'today',name:'今日订阅'}),subscription({id:'day-30',name:'边界订阅',nextPaymentDate:'2027-01-01'}),subscription({id:'day-31',name:'远期订阅',nextPaymentDate:'2027-01-02'}),subscription({id:'cancelled',name:'取消订阅',status:'cancelled'})];
 const wrapper=expiry([batch({batchId:'past-batch',name:'过期实物',expirationDate:'2026-12-01',daysRemaining:-1}),batch({name:'未来实物'})],subscriptions);
 expect(wrapper.findAll('.asset-card').map(card=>card.find('strong').text())).toEqual(['逾期订阅','过期实物','今日订阅','未来实物','边界订阅']);
 expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(3);expect(wrapper.text()).not.toContain('远期订阅');expect(wrapper.text()).not.toContain('取消订阅');expect(wrapper.text()).toContain('今天续费');
 const stock=wrapper.findAllComponents(StockCard)[0];expect(stock.get('time').attributes('datetime')).toBe('2026-12-01');expect(stock.get('.stock-date').text()).toContain('到期日期');
 const renewal=wrapper.findAllComponents(SubscriptionCard)[0];expect(renewal.get('time').attributes('datetime')).toBe('2026-11-30');expect(renewal.get('.subscription-date').text()).toContain('下次续费');
});

it('filters expiry type without losing renewal actions or showing an empty physical queue',async()=>{
 const item=subscription({id:'renewal',version:23}),wrapper=expiry([batch()],[item]);
 await wrapper.get('[aria-label="订阅"]').trigger('click');expect(wrapper.findAllComponents(StockCard)).toHaveLength(0);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(1);expect(wrapper.find('.empty-state').exists()).toBe(false);
 await wrapper.get('[aria-label="确认续费 视频会员"]').trigger('click');await wrapper.get('[aria-label="编辑订阅 视频会员"]').trigger('click');expect(wrapper.emitted('renew-subscription')?.[0]).toEqual([item]);expect(wrapper.emitted('edit-subscription')?.[0]).toEqual([item]);
 await wrapper.get('[aria-label="实物"]').trigger('click');expect(wrapper.findAllComponents(StockCard)).toHaveLength(1);expect(wrapper.findAllComponents(SubscriptionCard)).toHaveLength(0);
 await wrapper.get('[aria-label="全部"]').trigger('click');expect(wrapper.findAll('.asset-card')).toHaveLength(2);
});
