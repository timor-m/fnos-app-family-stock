import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import MessagesModal from '../../packages/ui/src/components/MessagesModal.vue';
import type {Dashboard,InventoryItem} from '../../packages/ui/src/types/api';
it('pending entry routes existing expiry, low stock, packaging and draft work',async()=>{
  const medicine={batchId:'medicine',name:'药品',locationName:'家中',medicine:{configured:false}} as InventoryItem;
  const dashboard={summary:{expiringCount:2,expiredCount:1,lowStockCount:3},medicineReview:[medicine]} as Dashboard;
  const wrapper=mount(MessagesModal,{props:{open:true,intakeDrafts:[],dashboard},global:{stubs:{Teleport:true}}});
  expect(wrapper.text()).toContain('待处理');expect(wrapper.text()).not.toContain('暂无待处理事项');
  const buttons=wrapper.findAll('.message-list button');
  await buttons[0].trigger('click');expect(wrapper.emitted('show-expiry')).toBeTruthy();
  await buttons[1].trigger('click');expect(wrapper.emitted('show-low-stock')).toBeTruthy();
  await buttons[2].trigger('click');expect(wrapper.emitted('open-medicine')?.[0]).toEqual([medicine]);wrapper.unmount();
});
it('empty pending entry does not invent reminders',()=>{
  const wrapper=mount(MessagesModal,{props:{open:true,intakeDrafts:[]},global:{stubs:{Teleport:true}}});
  expect(wrapper.text()).toContain('暂无待处理事项');wrapper.unmount();
});
