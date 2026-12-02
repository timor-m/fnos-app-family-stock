import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import MessagesModal from '../../packages/ui/src/components/MessagesModal.vue';
import type { FeedbackTicket } from '../../packages/ui/src/utils/feedback-service';

vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
import { request } from '../../packages/ui/src/utils/api';
const ticket=(number:string,version=2)=>({number,version,title:number,category:'problem',status:'in_progress',updatedAt:'2026-11-30T00:00:00Z'}) as FeedbackTicket;

beforeEach(()=>{vi.resetModules();vi.mocked(request).mockReset();localStorage.clear();});
afterEach(()=>vi.restoreAllMocks());

it('loads every startup page, excluding initial and previously read versions',async()=>{
  localStorage.setItem('family-stock.feedback-seen',JSON.stringify({B0002:3}));
  const {useFeedbackNotifications}=await import('../../packages/ui/src/composables/useFeedbackNotifications');
  const state=useFeedbackNotifications();
  vi.mocked(request).mockResolvedValueOnce({items:[ticket('B0001',1),ticket('B0002',3)],total:3}).mockResolvedValueOnce({items:[ticket('B0003',2)],total:3});
  await state.loadFeedbackNotifications();
  expect(vi.mocked(request).mock.calls.map(([path])=>path)).toEqual(['feedback/tickets?page=1&pageSize=50','feedback/tickets?page=2&pageSize=50']);
  expect(state.unreadFeedback.value.map(item=>item.number)).toEqual(['B0003']);
});

it('shares and persists read state while retaining newer replies and other tickets',async()=>{
  const {useFeedbackNotifications}=await import('../../packages/ui/src/composables/useFeedbackNotifications');
  const header=useFeedbackNotifications(),panel=useFeedbackNotifications();
  header.updateFeedbackTickets([ticket('B0001',3),ticket('B0002',2)]);
  panel.rememberFeedback(ticket('B0001',2));
  expect(header.unreadFeedback.value).toHaveLength(2);
  panel.rememberFeedback(ticket('B0001',3));
  expect(header.unreadFeedback.value.map(item=>item.number)).toEqual(['B0002']);
  panel.rememberFeedback(ticket('B0001',2));
  expect(JSON.parse(localStorage.getItem('family-stock.feedback-seen')!).B0001).toBe(3);
  header.updateFeedbackTickets([ticket('B0001',4)]);
  expect(header.unreadFeedback.value).toHaveLength(2);
  header.updateFeedbackTickets([ticket('B0001',2)]);
  expect(header.unreadFeedback.value.find(item=>item.number==='B0001')?.version).toBe(4);
});

it('keeps read state in memory when browser storage is unavailable',async()=>{
  const {useFeedbackNotifications}=await import('../../packages/ui/src/composables/useFeedbackNotifications');
  const state=useFeedbackNotifications();state.updateFeedbackTickets([ticket('B0001')]);
  vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('storage unavailable');});
  expect(()=>state.rememberFeedback(ticket('B0001'))).not.toThrow();
  expect(state.unreadFeedback.value).toHaveLength(0);
});

it('preserves existing reminders when startup feedback retrieval fails',async()=>{
  const {useFeedbackNotifications}=await import('../../packages/ui/src/composables/useFeedbackNotifications');
  const state=useFeedbackNotifications();state.updateFeedbackTickets([ticket('B0001')]);
  vi.mocked(request).mockRejectedValueOnce(Error('offline'));
  await expect(state.loadFeedbackNotifications()).rejects.toThrow('offline');
  expect(state.unreadFeedback.value).toHaveLength(1);
});

it('shows feedback-only reminders and routes to a ticket without marking it read',async()=>{
  const wrapper=mount(MessagesModal,{props:{open:true,intakeDrafts:[],feedbackUpdates:[ticket('B0001')]},global:{stubs:{Teleport:true}}});
  expect(wrapper.text()).toContain('1 条反馈更新');
  expect(wrapper.text()).not.toContain('暂无待处理事项');
  await wrapper.get('.message-list button').trigger('click');
  expect(wrapper.emitted('open-feedback')?.[0]).toEqual(['B0001']);
  expect(wrapper.props('feedbackUpdates')).toHaveLength(1);
  await wrapper.setProps({feedbackUpdates:[]});
  expect(wrapper.text()).toContain('暂无待处理事项');wrapper.unmount();
});

it('isolates feedback read markers by account without changing installation identity',async()=>{
 const {useFeedbackNotifications}=await import('../../packages/ui/src/composables/useFeedbackNotifications');const state=useFeedbackNotifications();
 const switchTo=(scope:string)=>{window.dispatchEvent(new Event('family-stock-session-changing'));window.dispatchEvent(new CustomEvent('family-stock-session-changed',{detail:{feedbackScope:scope}}));};
 switchTo('a'.repeat(64));state.updateFeedbackTickets([ticket('B0001',3)]);state.rememberFeedback(ticket('B0001',3));expect(state.unreadFeedback.value).toHaveLength(0);
 switchTo('b'.repeat(64));expect(state.unreadFeedback.value).toHaveLength(0);state.updateFeedbackTickets([ticket('B0001',3)]);expect(state.unreadFeedback.value).toHaveLength(1);
 switchTo('a'.repeat(64));state.updateFeedbackTickets([ticket('B0001',3)]);expect(state.unreadFeedback.value).toHaveLength(0);
 expect(localStorage.getItem('family-stock.feedback-seen.'+'a'.repeat(64))).toContain('B0001');
});
