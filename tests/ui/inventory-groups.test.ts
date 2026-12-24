import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import InventoryPage from '../../packages/ui/src/components/InventoryPage.vue';
import InventoryTable from '../../packages/ui/src/components/InventoryTable.vue';
import StockCard from '../../packages/ui/src/components/StockCard.vue';
import type {AssetPage,InventoryGroup,InventoryItem} from '../../packages/ui/src/types/api';
it('shows complete summaries with distinct units and routes selection back to batch actions',async()=>{
 const groups=[{productId:'one',name:'物品',quantity:42,unit:'盒',batchCount:21,locations:['家中 · 药箱'],medicineGenericName:'通用名',medicine:true,earliestExpiry:'2099-01-01'},{productId:'two',name:'物品',quantity:1,unit:'瓶',batchCount:1,locations:['家中'],medicine:false}] as InventoryGroup[];
 const summary:AssetPage={items:groups.map(item=>({kind:'physical',key:item.productId,item})),page:1,pageSize:20,total:22,physicalCount:22,subscriptionCount:0};
 const wrapper=mount(InventoryPage,{props:{pageData:summary,filtered:false}});
 expect(wrapper.find('h2').exists()).toBe(false);
 expect(wrapper.findAllComponents(StockCard).map(card=>card.get('button').attributes('aria-label'))).toEqual(['物品，在库合计 42盒，21 个批次，查看批次明细','物品，在库合计 1瓶，1 个批次，查看批次明细']);expect(wrapper.text()).toContain('包含待核对及过期余量');
 await wrapper.findAllComponents(StockCard)[0].get('button').trigger('click');expect(wrapper.emitted('select-product')?.[0]).toEqual(['one','盒']);
 const batch={batchId:'batch-one',productId:'one',name:'物品',categoryKey:'medicine',categoryName:'药品',quantity:2,unit:'盒',daysRemaining:100,expirationDate:'2099-01-01',locationName:'家中'} as InventoryItem;
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(2);
 await wrapper.setProps({assetType:'physical',selectedProduct:'one',selectedUnit:'盒',selectedProductName:'物品',pageData:{items:[{kind:'physical',key:batch.batchId,item:batch}],page:1,pageSize:20,total:21,physicalCount:21,subscriptionCount:0}});
 expect(wrapper.find('h2').exists()).toBe(false);
 expect(wrapper.get('[aria-label="返回物品汇总"]').text()).toBe('物品');
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(1);
 expect(wrapper.findComponent(StockCard).props('item')).toEqual(batch);
 await wrapper.get('[aria-label="药品详情 物品"]').trigger('click');expect(wrapper.emitted('operate')?.[0]).toEqual([batch]);
 await wrapper.get('.stock-filter').trigger('click');expect(wrapper.emitted('select-product')?.[1]).toEqual(['','']);
 expect(wrapper.findComponent(StockCard).props('item')).toEqual(batch);
 await wrapper.setProps({selectedProduct:'',selectedUnit:'',selectedProductName:'',pageData:summary});
 expect(wrapper.findAllComponents(StockCard)).toHaveLength(2);
 expect(wrapper.findAllComponents(StockCard).map(card=>card.props('item'))).toEqual(groups);wrapper.unmount();
});
it('generic-name matches explain the name shown on the original inventory card',()=>{
 const item={batchId:'one',name:'品牌名',medicineGenericName:'通用名',categoryKey:'medicine',quantity:2,unit:'盒',locationName:'家中',expirationDate:'2099-01-01',daysRemaining:100} as InventoryItem;
 const wrapper=mount(InventoryTable,{props:{items:[item]}});expect(wrapper.text()).toContain('通用名：通用名');wrapper.unmount();
});
it('shows explicit fallbacks for missing position, category and expiry',()=>{
 const item={batchId:'missing',name:'未补齐信息的物品',quantity:1,unit:'个',expirationDate:null,daysRemaining:null} as InventoryItem;
 const wrapper=mount(InventoryTable,{props:{items:[item]}});
 expect(wrapper.get('.location-cell').text()).toBe('未设置位置');
 expect(wrapper.get('.category-cell').text()).toBe('未设置品类');
 expect(wrapper.get('.expiry-cell').text()).toBe('未设置期限');
 expect(wrapper.text()).not.toContain('undefined');wrapper.unmount();
});

it('keeps missing location, category and expiry explicit on unified stock cards',()=>{
 const item={batchId:'unified-missing',name:'信息待补齐',quantity:1,unit:'个',expirationDate:null,daysRemaining:null} as InventoryItem;
 const wrapper=mount(StockCard,{props:{item}});
 expect(wrapper.get('.stock-location').text()).toContain('未设置位置');expect(wrapper.get('.stock-category').text()).toBe('未设置品类');expect(wrapper.get('.stock-date').text()).toContain('未记录');expect(wrapper.text()).not.toContain('undefined');wrapper.unmount();
});
