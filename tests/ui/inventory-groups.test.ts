import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import InventoryPage from '../../packages/ui/src/components/InventoryPage.vue';
import InventoryTable from '../../packages/ui/src/components/InventoryTable.vue';
import type {InventoryGroup,InventoryItem} from '../../packages/ui/src/types/api';
it('shows complete summaries with distinct units and routes selection back to batch actions',async()=>{
 const groups=[{productId:'one',name:'物品',quantity:42,unit:'盒',batchCount:21,locations:['家中 · 药箱'],medicineGenericName:'通用名',medicine:true,earliestExpiry:'2099-01-01'},{productId:'two',name:'物品',quantity:1,unit:'瓶',batchCount:1,locations:['家中'],medicine:false}] as InventoryGroup[];
 const wrapper=mount(InventoryPage,{props:{items:[],groups,filtered:false,inventoryCount:22,visibleCount:20,hasMore:true,loadingMore:false}});
 expect(wrapper.text()).toContain('在库合计 42盒');expect(wrapper.text()).toContain('在库合计 1瓶');expect(wrapper.text()).toContain('包含待核对及过期余量');
 await wrapper.findAll('.inventory-group-row')[0].trigger('click');expect(wrapper.emitted('select-product')?.[0]).toEqual(['one','盒']);
 await wrapper.setProps({selectedProduct:'one',selectedUnit:'盒'});
 expect(wrapper.findAll('.inventory-group-row')).toHaveLength(0);
 expect(wrapper.findComponent(InventoryTable).exists()).toBe(true);
 await wrapper.get('.stock-filter').trigger('click');expect(wrapper.emitted('select-product')?.[1]).toEqual(['','']);
 expect(wrapper.findAll('.inventory-group-row')).toHaveLength(2);
 expect(wrapper.findComponent(InventoryTable).exists()).toBe(false);wrapper.unmount();
});
it('generic-name matches explain the name shown on the original inventory card',()=>{
 const item={batchId:'one',name:'品牌名',medicineGenericName:'通用名',categoryKey:'medicine',quantity:2,unit:'盒',locationName:'家中',expirationDate:'2099-01-01',daysRemaining:100} as InventoryItem;
 const wrapper=mount(InventoryTable,{props:{items:[item]}});expect(wrapper.text()).toContain('通用名：通用名');wrapper.unmount();
});
