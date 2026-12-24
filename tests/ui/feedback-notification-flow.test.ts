import { afterEach, expect, it, vi } from 'vitest';
import { mount, shallowMount, flushPromises } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import WorkspacePage from '../../packages/ui/src/pages/WorkspacePage.vue';
import FeedbackPanel from '../../packages/ui/src/components/FeedbackPanel.vue';
import MessagesPage from '../../packages/ui/src/components/MessagesPage.vue';
import { useFeedbackNotifications } from '../../packages/ui/src/composables/useFeedbackNotifications';

vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
import { request } from '../../packages/ui/src/utils/api';

const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).reverse().forEach(w=>w.unmount());vi.mocked(request).mockReset();document.body.innerHTML='';localStorage.clear();});

it('checks once at startup, shows a red dot and opens the notified detail; only a successful read clears it',async()=>{
  const ticket={number:'B0099',title:'提交反馈问题',category:'problem',status:'in_progress',version:2,updatedAt:'2026-11-30T00:00:00Z',createdAt:'2026-11-29T00:00:00Z',fixedVersion:null,description:'问题描述',events:[]};
  let failDetail=true;
  vi.mocked(request).mockImplementation(async(path)=>{
    if(path==='families'||path==='categories')return [];
    if(path==='session')return {uid:'local-owner',username:'测试用户',isAdmin:true,authenticated:false};
    if(path.startsWith('feedback/tickets/B0099')) {
      if(failDetail)throw Error('详情暂时不可用');
      return ticket;
    }
    if(path.startsWith('feedback/tickets?'))return {items:[ticket],total:1};
    return {};
  });
  const router=createRouter({history:createMemoryHistory(),routes:[
    {path:'/',component:WorkspacePage,meta:{view:'overview'}},
    {path:'/messages',component:WorkspacePage,meta:{view:'messages'}},
    {path:'/me/feedback',component:WorkspacePage,meta:{view:'locations',profileSection:'feedback'}},
  ]});
  await router.push('/');await router.isReady();
  const workspace=shallowMount({template:'<RouterView />'},{global:{plugins:[router],stubs:{RouterView:false,WorkspacePage:false,AppShell:false,MessagesPage:false,ModalFrame:false,Teleport:true,X:true}}});wrappers.push(workspace);
  await flushPromises();
  expect(vi.mocked(request).mock.calls.filter(([path])=>path==='feedback/tickets?page=1&pageSize=50')).toHaveLength(1);
  expect(workspace.get('[aria-label="查看消息通知"]').find('.notification-dot').exists()).toBe(true);
  await workspace.get('[aria-label="查看消息通知"]').trigger('click');await flushPromises();expect(router.currentRoute.value.path).toBe('/messages');
  expect(workspace.findComponent(MessagesPage).text()).toContain('提交反馈问题');
  await workspace.findComponent(MessagesPage).get('.message-list button').trigger('click');await flushPromises();
  expect(router.currentRoute.value.fullPath).toBe('/me/feedback?feedback=B0099');
  expect(workspace.findComponent(MessagesPage).exists()).toBe(false);

  const failed=mount(FeedbackPanel,{global:{plugins:[router],stubs:{Teleport:true}}});wrappers.push(failed);await flushPromises();
  expect(useFeedbackNotifications().unreadFeedback.value.map(item=>item.number)).toContain('B0099');
  expect(localStorage.getItem('family-stock.feedback-seen')).toBeNull();
  failed.unmount();wrappers.pop();

  failDetail=false;
  const detail=mount(FeedbackPanel,{global:{plugins:[router],stubs:{Teleport:true}}});wrappers.push(detail);await flushPromises();
  expect(detail.find('.feedback-detail').exists()).toBe(true);
  expect(detail.text()).toContain('提交反馈问题');
  expect(useFeedbackNotifications().unreadFeedback.value).toHaveLength(0);
  expect(JSON.parse(localStorage.getItem('family-stock.feedback-seen')!).B0099).toBe(2);
  detail.unmount();wrappers.pop();
  await router.push('/');await flushPromises();
  expect(workspace.get('[aria-label="查看消息通知"]').find('.notification-dot').exists()).toBe(false);
});
