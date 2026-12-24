import {loadNext} from './helpers/load-next';
import {afterEach,expect,it} from 'vitest';
import {mount,type VueWrapper} from '@vue/test-utils';
import HistoryPage from '../../packages/ui/src/components/HistoryPage.vue';
import IntakeTasksView from '../../packages/ui/src/components/IntakeTasksView.vue';
import MessagesPage from '../../packages/ui/src/components/MessagesPage.vue';
import type {Dashboard,IntakeDraft,InventoryItem,OcrStatus,SessionUser} from '../../packages/ui/src/types/api';
import type {FeedbackTicket} from '../../packages/ui/src/utils/feedback-service';

const wrappers:VueWrapper[]=[];
afterEach(()=>{wrappers.forEach(wrapper=>wrapper.unmount());wrappers.length=0;});
const draft=(id:string)=>({id,status:'draft',processingStage:'draft',userValues:{name:`录入${id}`},imageCount:1,completedJobCount:0,updatedAt:'2026-12-03T00:00:00Z'} as IntakeDraft);

it('shows full history totals and emits requested pages without using loaded row counts',async()=>{
  const wrapper=mount(HistoryPage,{props:{items:[],refreshing:false,page:2,total:43,pageSize:20}});wrappers.push(wrapper);
  expect(wrapper.text()).toContain('共 43 个已离库批次');
  await loadNext(wrapper);
  expect(wrapper.emitted('update:page')).toEqual([[3]]);
  await wrapper.setProps({refreshing:true});
  expect(wrapper.get('nav').attributes('aria-busy')).toBe('true');
});

it('keeps intake status filtering and server pagination as separate events',async()=>{
  const wrapper=mount(IntakeTasksView,{props:{intakeDrafts:[draft('second-page')],ocrStatus:null,session:null,refreshing:false,page:2,total:41,pageSize:20,status:'all'}});wrappers.push(wrapper);
  expect(wrapper.text()).toContain('共 41 条');
  await loadNext(wrapper);
  expect(wrapper.emitted('update:page')).toEqual([[3]]);
  await wrapper.findAll('.intake-task-filters button').find(button=>button.text()==='处理中')!.trigger('click');
  expect(wrapper.emitted('update:status')).toEqual([['processing']]);
  await wrapper.setProps({status:'completed',intakeDrafts:[],total:0});
  expect(wrapper.text()).toContain('暂无这类录入任务');
  const placeholder=wrapper.get('nav[aria-label="录入任务分页"]');
  expect(placeholder.text()).toBe('');
  expect(placeholder.find('button').exists()).toBe(false);
  expect(placeholder.attributes('aria-busy')).toBe('false');
});

it('paginates each reminder section independently and keeps pending tasks on their server page',async()=>{
  const updates=Array.from({length:12},(_,index)=>({number:`B${index}`,title:`反馈${index}`,status:'pending',updatedAt:'2026-12-03T00:00:00Z'} as FeedbackTicket));
  const medicine=Array.from({length:12},(_,index)=>({batchId:`medicine-${index}`,name:`药品${index}`,quantity:1,unit:'盒',locationName:'家中',categoryKey:'medicine',expirationDate:'2027-01-01',medicine:{configured:false}} as InventoryItem));
  const reminders=Array.from({length:12},(_,index)=>({id:`sub-${index}`,name:`订阅${index}`,currency:'CNY',amountCents:100,nextPaymentDate:'2026-12-03',daysRemaining:0}));
  const dashboard={summary:{expiringCount:0,expiredCount:0,lowStockCount:0},medicineReview:medicine,subscriptionReminders:reminders} as Dashboard;
  const wrapper=mount(MessagesPage,{props:{intakeDrafts:[draft('pending')],intakePage:2,intakeTotal:41,intakePageSize:20,feedbackUpdates:updates,dashboard},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);
  expect(wrapper.text()).toContain('41 条录入任务');
  expect(wrapper.text()).toContain('反馈0');expect(wrapper.text()).not.toContain('反馈11');
  const feedbackNav=wrapper.get('nav[aria-label="反馈更新分页"]');
  await loadNext(wrapper,'反馈更新分页');
  expect(wrapper.text()).toContain('反馈11');expect(wrapper.text()).toContain('反馈0');
  expect(wrapper.text()).toContain('订阅0');expect(wrapper.text()).not.toContain('订阅11');
  await loadNext(wrapper,'订阅提醒分页');
  expect(wrapper.text()).toContain('订阅11');expect(wrapper.text()).toContain('药品0');expect(wrapper.text()).not.toContain('药品11');
  await loadNext(wrapper,'药品核对分页');
  expect(wrapper.text()).toContain('药品11');
  await loadNext(wrapper,'待处理录入任务分页');
  expect(wrapper.emitted('update:intake-page')).toEqual([[3]]);
  await wrapper.get('.message-view-all').trigger('click');
  expect(wrapper.emitted('show-subscriptions')).toEqual([[]]);
  await wrapper.setProps({feedbackUpdates:updates.slice(0,1)});
  expect(wrapper.text()).toContain('反馈0');expect(wrapper.find('nav[aria-label="反馈更新分页"]').exists()).toBe(false);
  await wrapper.setProps({intakePending:true});
  expect(wrapper.get('nav[aria-label="待处理录入任务分页"]').attributes('aria-busy')).toBe('true');
});


it('shows failed pending-task loading with a retry action instead of an empty success state',async()=>{
  const wrapper=mount(MessagesPage,{props:{intakeDrafts:[],intakeTotal:0,intakeError:'待处理任务加载失败'},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);
  expect(wrapper.get('[role="alert"]').text()).toContain('待处理任务加载失败');
  expect(wrapper.text()).not.toContain('暂无待处理事项');
  await wrapper.get('[role="alert"] button').trigger('click');
  expect(wrapper.emitted('retry-intakes')).toEqual([[]]);
  await wrapper.setProps({intakePending:true});
  expect(wrapper.get('[role="alert"] button').attributes('disabled')).toBeDefined();
  await wrapper.setProps({intakePending:false,intakeError:''});
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(wrapper.text()).toContain('暂无待处理事项');
});

it('keeps intake-list errors visible and retries the current filter instead of showing an empty result',async()=>{
  const wrapper=mount(IntakeTasksView,{props:{intakeDrafts:[],ocrStatus:null,session:null,refreshing:false,status:'completed',intakeError:'录入任务加载失败'}});wrappers.push(wrapper);
  expect(wrapper.get('[role="alert"]').text()).toContain('录入任务加载失败');
  expect(wrapper.text()).not.toContain('暂无这类录入任务');
  await wrapper.get('[role="alert"] button').trigger('click');
  expect(wrapper.emitted('retry-intakes')).toEqual([[]]);
  await wrapper.setProps({refreshing:true});
  expect(wrapper.get('[role="alert"] button').attributes('disabled')).toBeDefined();
});


it('keeps drafts accessible without OCR and limits runtime settings to admins',async()=>{
  const wrapper=mount(IntakeTasksView,{props:{
    intakeDrafts:[draft('offline')], refreshing:false,
    ocrStatus:{worker:{ready:false}} as OcrStatus,
    session:{isAdmin:false,authenticated:true} as SessionUser
  }});
  wrappers.push(wrapper);
  expect(wrapper.text()).toContain('录入offline');
  expect(wrapper.get('.ocr-hint').text()).toContain('请联系管理员');
  await wrapper.get('.ocr-hint button').trigger('click');
  expect(wrapper.emitted('open-manual')).toHaveLength(1);
  await wrapper.setProps({session:{isAdmin:true} as SessionUser});
  await wrapper.get('.ocr-hint button:last-of-type').trigger('click');
  expect(wrapper.emitted('open-runtime')).toHaveLength(1);
});
