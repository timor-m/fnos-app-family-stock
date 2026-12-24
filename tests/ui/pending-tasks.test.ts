import {expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import MessagesPage from '../../packages/ui/src/components/MessagesPage.vue';
import type {Dashboard,IntakeDraft,InventoryItem} from '../../packages/ui/src/types/api';
it('pending entry routes existing expiry, low stock, packaging and draft work',async()=>{
  const medicine={batchId:'medicine',name:'药品',locationName:'家中',medicine:{configured:false}} as InventoryItem;
  const dashboard={summary:{expiringCount:2,expiredCount:1,lowStockCount:3},medicineReview:[medicine]} as Dashboard;
  const wrapper=mount(MessagesPage,{props:{intakeDrafts:[],dashboard},global:{stubs:{Teleport:true}}});
  expect(wrapper.text()).toContain('库存提醒');expect(wrapper.text()).not.toContain('暂无待处理事项');
  const buttons=wrapper.findAll('.message-list > button, .message-action-row > button:first-child');
  await buttons[0].trigger('click');expect(wrapper.emitted('show-expiry')).toBeTruthy();
  await buttons[1].trigger('click');expect(wrapper.emitted('show-low-stock')).toBeTruthy();
  await buttons[2].trigger('click');expect(wrapper.emitted('open-medicine')?.[0]).toEqual([medicine]);wrapper.unmount();
});
it('empty pending entry does not invent reminders',()=>{
  const wrapper=mount(MessagesPage,{props:{intakeDrafts:[]},global:{stubs:{Teleport:true}}});
  expect(wrapper.text()).toContain('暂无待处理事项');
  expect(wrapper.findAll('.message-section')).toHaveLength(0);wrapper.unmount();
});

it('shows only the relevant draft sections and opens the selected draft',async()=>{
  const draft={id:'pending',status:'processing',processingStage:'waiting_runtime',userValues:{},imageCount:3,completedJobCount:0,updatedAt:'2026-11-30T01:54:00Z'} as IntakeDraft;
  const completed={...draft,id:'completed',status:'completed'};
  const wrapper=mount(MessagesPage,{props:{intakeDrafts:[draft,completed]},global:{stubs:{Teleport:true}}});
  expect(wrapper.findAll('.message-section')).toHaveLength(1);
  expect(wrapper.findAll('.message-section h3').some(h=>h.text().includes('库存提醒'))).toBe(false);
  expect(wrapper.text()).not.toContain('后台处理中');
  await wrapper.get('.message-list > button, .message-action-row > button:first-child').trigger('click');
  expect(wrapper.emitted('open-intake')?.[0]).toEqual(['pending']);
  wrapper.unmount();
});

it('filters message categories without losing server paging or triggering hidden intake loading',async()=>{
 const drafts=[{id:'review',status:'processing',processingStage:'waiting_runtime',userValues:{name:'待确认草稿'},imageCount:1,completedJobCount:0,updatedAt:'2026-12-03T00:00:00Z'},{id:'processing',status:'processing',processingStage:'ocr_processing',userValues:{name:'后台草稿'},imageCount:1,completedJobCount:0,updatedAt:'2026-12-03T00:00:00Z'}] as IntakeDraft[];
 const dashboard={summary:{expiringCount:2,expiredCount:1,lowStockCount:3},medicineReview:[],subscriptionReminders:[{id:'sub',name:'测试会员',currency:'CNY',amountCents:100,nextPaymentDate:'2026-12-04',daysRemaining:1}]} as Dashboard;
 const wrapper=mount(MessagesPage,{props:{intakeDrafts:drafts,intakeTotal:41,intakePage:2,dashboard,feedbackUpdates:[{number:'B1',title:'反馈回复',status:'pending',updatedAt:'2026-12-03T00:00:00Z'} as any]}});
 const choose=async(label:string)=>{await wrapper.get(`[aria-label="${label}"]`).trigger('click');};
 expect(wrapper.get('[aria-label="全部"]').text()).toContain('45');
 await choose('库存提醒');expect(wrapper.findAll('.message-section')).toHaveLength(1);expect(wrapper.get('.message-section h3').text()).toContain('库存提醒');expect(wrapper.find('[aria-label="待处理录入任务分页"]').exists()).toBe(false);
 await wrapper.findAll('.message-list > button, .message-action-row > button:first-child')[0].trigger('click');expect(wrapper.emitted('show-expiry')).toHaveLength(1);
 await choose('订阅续费');expect(wrapper.findAll('.message-list > button, .message-action-row > button:first-child')).toHaveLength(1);expect(wrapper.get('.message-list').text()).toContain('测试会员');await wrapper.get('.message-list > button, .message-action-row > button:first-child').trigger('click');expect(wrapper.emitted('show-subscriptions')).toHaveLength(1);
 await choose('反馈更新');expect(wrapper.get('.message-list').text()).toContain('反馈回复');await wrapper.get('.message-list > button, .message-action-row > button:first-child').trigger('click');expect(wrapper.emitted('open-feedback')).toEqual([['B1']]);
 await choose('录入任务');expect(wrapper.findAll('.message-section')).toHaveLength(2);expect(wrapper.get('.messages-summary').text()).toBe('41 条录入任务');expect(wrapper.props('intakePage')).toBe(2);expect(wrapper.find('[aria-label="待处理录入任务分页"]').exists()).toBe(true);expect(wrapper.emitted('update:intake-page')).toBeUndefined();
 await choose('全部');expect(wrapper.findAll('.message-section')).toHaveLength(5);wrapper.unmount();
});

it('shows category-specific empty states and keeps intake errors inside the intake filter',async()=>{
 const wrapper=mount(MessagesPage,{props:{intakeDrafts:[],intakeError:'录入读取失败'}});
 await wrapper.get('[aria-label="反馈更新"]').trigger('click');expect(wrapper.text()).toContain('暂无反馈更新');expect(wrapper.find('[role="alert"]').exists()).toBe(false);expect(wrapper.find('[aria-label="待处理录入任务分页"]').exists()).toBe(false);
 await wrapper.get('[aria-label="录入任务"]').trigger('click');expect(wrapper.get('[role="alert"]').text()).toContain('录入读取失败');expect(wrapper.text()).not.toContain('暂无录入任务');await wrapper.get('[role="alert"] button').trigger('click');expect(wrapper.emitted('retry-intakes')).toHaveLength(1);wrapper.unmount();
});
