import {loadNext} from './helpers/load-next';
import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import SubscriptionsPage from '../../packages/ui/src/components/SubscriptionsPage.vue';
import LocalAccountsManager from '../../packages/ui/src/components/LocalAccountsManager.vue';
import ListPagination from '../../packages/ui/src/components/ListPagination.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
vi.mock('../../packages/ui/src/composables/useConfirm',()=>({useConfirm:()=>({askConfirm:vi.fn().mockResolvedValue(true)})}));
vi.mock('../../packages/ui/src/composables/useToast',()=>({useToast:()=>({showToast:vi.fn()})}));
import {request} from '../../packages/ui/src/utils/api';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();});
const item=(id='first',name='第一页会员')=>({id,familyId:'family',name,amountCents:100,currency:'CNY',cycle:'monthly',nextPaymentDate:'2099-01-01',platformUrl:'',cancelUrl:'',notes:'',status:'active',hasLogo:false,logoVersion:'',version:1});
const subscriptions=(rows=[item()],extra={})=>({items:rows,total:21,page:1,pageSize:20,monthlyTotals:[{currency:'CNY',amountCents:2100}],...extra});
const account=(id='first',username='alice')=>({userId:id,username,displayName:username,isAdmin:false,disabled:false,mustChangePassword:false,families:[]});
const accounts=(rows=[account()],extra={})=>({accounts:rows,families:[],total:11,page:1,pageSize:10,...extra});
const options={global:{stubs:{Teleport:true,RouterLink:true,SubscriptionInsights:true}}};
function query(){return new URL('http://localhost/'+vi.mocked(request).mock.calls.at(-1)![0]).searchParams;}
it('loads subscription pages and keeps total monthly costs independent of the current page',async()=>{
 vi.mocked(request).mockResolvedValueOnce(subscriptions()).mockResolvedValueOnce(subscriptions([item()],{total:1,pageSize:50}));const w=mount(SubscriptionsPage,{...options,props:{familyId:'family',canManage:true}});wrappers.push(w);await flushPromises();
 expect(w.text()).toContain('¥21.00');expect(new URL('http://localhost/'+vi.mocked(request).mock.calls[0][0]).searchParams.get('pageSize')).toBe('20');
 vi.mocked(request).mockResolvedValueOnce(subscriptions([item('last','末页会员')],{page:2}));await loadNext(w);await flushPromises();
 expect(query().get('page')).toBe('2');expect(w.text()).toContain('末页会员');expect(w.text()).toContain('第一页会员');expect(w.text()).toContain('¥21.00');
 vi.mocked(request).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce(subscriptions([item()],{total:20,page:1})).mockResolvedValueOnce(subscriptions([item()],{total:1,pageSize:50}));await w.get('[aria-label="删除订阅 末页会员"]').trigger('click');await flushPromises();
 expect(w.findComponent(ListPagination).props('page')).toBe(1);expect(w.text()).toContain('第一页会员');
});
it('resets subscription status to page one and ignores an older page response',async()=>{
 vi.mocked(request).mockResolvedValueOnce(subscriptions()).mockResolvedValueOnce(subscriptions([item()],{total:1,pageSize:50}));const w=mount(SubscriptionsPage,{...options,props:{familyId:'family',canManage:true}});wrappers.push(w);await flushPromises();
 let resolve!:(value:unknown)=>void;vi.mocked(request).mockReturnValueOnce(new Promise(r=>{resolve=r;}));await loadNext(w);
 vi.mocked(request).mockResolvedValueOnce(subscriptions([item('match','搜索结果')],{total:1,page:1}));w.findComponent(FormSelect).vm.$emit('update:modelValue','all');await flushPromises();
 expect(query().get('page')).toBe('1');expect(query().get('status')).toBe('all');expect(w.find('[aria-label="搜索订阅"]').exists()).toBe(true);resolve(subscriptions([item('old','过期响应')],{page:2}));await flushPromises();
 expect(w.text()).toContain('搜索结果');expect(w.text()).not.toContain('过期响应');
 vi.mocked(request).mockResolvedValueOnce(subscriptions([],{total:0,page:1}));w.findComponent(FormSelect).vm.$emit('update:modelValue','cancelled');await flushPromises();expect(query().get('status')).toBe('cancelled');expect(query().get('page')).toBe('1');
});
it('opens an authorized external edit request even when its subscription is outside the current page',async()=>{
 vi.mocked(request).mockResolvedValueOnce(subscriptions()).mockResolvedValueOnce(subscriptions([item()],{total:1,pageSize:50})).mockResolvedValueOnce(item('off-page','另一页的会员'));
 const w=mount(SubscriptionsPage,{...options,props:{familyId:'family',canManage:true,editRequested:'off-page'}});wrappers.push(w);await flushPromises();
 expect(vi.mocked(request).mock.calls[2][0]).toBe('subscriptions/off-page');expect((w.get('[aria-label="订阅名称"]').element as HTMLInputElement).value).toBe('另一页的会员');expect(w.emitted('editHandled')).toHaveLength(1);
});
it('loads account pages on the server and applies the canonical page after deleting the last row',async()=>{
 vi.mocked(request).mockResolvedValueOnce(accounts());const w=mount(LocalAccountsManager,options);wrappers.push(w);await flushPromises();
 expect(query().get('pageSize')).toBe('10');vi.mocked(request).mockResolvedValueOnce(accounts([account('last','lastuser')],{page:2}));await loadNext(w);await flushPromises();expect(query().get('page')).toBe('2');
 await w.get('[aria-label="更多操作 lastuser"]').trigger('click');await w.get('[aria-label="删除账号 lastuser"]').trigger('click');await w.get('[aria-label="删除账号确认用户名"]').setValue('lastuser');
 vi.mocked(request).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce(accounts([account()],{total:10,page:1}));await w.get('.account-editor').trigger('submit');await flushPromises();
 expect(w.findComponent(ListPagination).props('page')).toBe(1);expect(w.text()).toContain('alice');expect(w.text()).not.toContain('lastuser');
});
it('filters account records before pagination and rejects delayed page results',async()=>{
 vi.mocked(request).mockResolvedValueOnce(accounts());const w=mount(LocalAccountsManager,options);wrappers.push(w);await flushPromises();
 let resolve!:(value:unknown)=>void;vi.mocked(request).mockReturnValueOnce(new Promise(r=>{resolve=r;}));await loadNext(w);
 vi.mocked(request).mockResolvedValueOnce(accounts([account('found','matched')],{total:1,page:1}));await w.get('[aria-label="搜索账号"]').setValue('matched');await flushPromises();expect(query().get('q')).toBe('matched');expect(query().get('page')).toBe('1');
 resolve(accounts([account('old','oldpage')],{page:2}));await flushPromises();expect(w.text()).toContain('matched');expect(w.text()).not.toContain('oldpage');
 vi.mocked(request).mockResolvedValueOnce(accounts([],{total:0,page:1}));w.findComponent(FormSelect).vm.$emit('update:modelValue','disabled');await flushPromises();expect(query().get('status')).toBe('disabled');expect(query().get('page')).toBe('1');
});

it('appends mobile subscriptions and clears accumulated rows on refresh or status changes',async()=>{
 vi.spyOn(window,'matchMedia').mockReturnValue({matches:true} as MediaQueryList);
 vi.mocked(request).mockResolvedValueOnce(subscriptions()).mockResolvedValueOnce(subscriptions([item()],{total:1,pageSize:50}));
 const w=mount(SubscriptionsPage,{...options,props:{familyId:'family',canManage:true}});wrappers.push(w);await flushPromises();
 vi.mocked(request).mockResolvedValueOnce(subscriptions([item('last','末页会员')],{page:2}));
 w.findComponent(ListPagination).vm.$emit('update:page',2);await flushPromises();
 expect(w.text()).toContain('第一页会员');expect(w.text()).toContain('末页会员');
 vi.mocked(request).mockResolvedValueOnce(subscriptions()).mockResolvedValueOnce(subscriptions([item()],{total:1,pageSize:50}));
 await (w.vm as unknown as {refresh:()=>Promise<void>}).refresh();await flushPromises();
 expect(query().get('page')).toBe('1');expect(w.text()).not.toContain('末页会员');
 vi.mocked(request).mockResolvedValueOnce(subscriptions([item('match','搜索结果')],{total:1}));
 w.findComponent(FormSelect).vm.$emit('update:modelValue','all');await flushPromises();
 expect(query().get('page')).toBe('1');expect(w.text()).toContain('搜索结果');expect(w.text()).not.toContain('第一页会员');
});
