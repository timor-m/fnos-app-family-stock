import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import SubscriptionsPage from '../../packages/ui/src/components/SubscriptionsPage.vue';
import SubscriptionCard from '../../packages/ui/src/components/SubscriptionCard.vue';
import {subscriptionDays} from '../../packages/ui/src/utils/subscriptions';
import MessagesPage from '../../packages/ui/src/components/MessagesPage.vue';
import {pendingActionCount} from '../../packages/ui/src/utils/inventory-presentation';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
import DateField from '../../packages/ui/src/components/form/DateField.vue';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(p:string)=>'/api/'+p}));
vi.mock('../../packages/ui/src/composables/useConfirm',()=>({useConfirm:()=>({askConfirm:vi.fn().mockResolvedValue(true)})}));
vi.mock('../../packages/ui/src/composables/useToast',()=>({useToast:()=>({showToast:vi.fn()})}));
import {request} from '../../packages/ui/src/utils/api';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();vi.restoreAllMocks();});
const list=(rows:any[])=>({items:rows.filter(row=>row.status==='active'),total:rows.filter(row=>row.status==='active').length,page:1,pageSize:20,monthlyTotals:Object.entries(rows.filter(row=>row.status==='active').reduce((s:Record<string,number>,row:any)=>{s[row.currency]=(s[row.currency]||0)+row.amountCents*({weekly:52/12,monthly:1,quarterly:1/3,yearly:1/12}[row.cycle as 'monthly']||1);return s;},{})).map(([currency,amountCents])=>({currency,amountCents}))});
const item=(extra={})=>({id:'sub-a',familyId:'family-a',name:'视频会员',amountCents:2990,currency:'CNY',cycle:'monthly',nextPaymentDate:'2026-12-31',platformUrl:'https://example.invalid',cancelUrl:'https://example.invalid/cancel',notes:'测试',status:'active',hasLogo:false,logoVersion:'',version:1,...extra});
async function setup(canManage=true,rows=[item()]){vi.mocked(request).mockResolvedValueOnce(list(rows));const w=mount(SubscriptionsPage,{props:{familyId:'family-a',canManage},global:{stubs:{Teleport:true,RouterLink:true,SubscriptionInsights:true}}});wrappers.push(w);await flushPromises();return w;}
async function fill(w:ReturnType<typeof mount>){await w.get('[aria-label="订阅名称"]').setValue('云服务');await w.get('[aria-label="每期费用"]').setValue('12.50');w.findComponent(DateField).vm.$emit('update:modelValue','2027-01-31');await flushPromises();}
async function logo(w:ReturnType<typeof mount>){vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:logo');vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});const file=new File(['logo'],'logo.png',{type:'image/png'}),input=w.get('input[type=file]');Object.defineProperty(input.element,'files',{value:[file],configurable:true});await input.trigger('change');return file;}
it('creates a family-scoped subscription and uploads the Logo against the saved version',async()=>{
 const w=await setup();await w.get('.subscription-heading button').trigger('click');await fill(w);const file=await logo(w);
 vi.mocked(request).mockResolvedValueOnce(item({id:'new',version:1})).mockResolvedValueOnce(item({id:'new',version:2,hasLogo:true})).mockResolvedValueOnce(list([item({id:'new',version:2,hasLogo:true})]));
 await w.get('.subscription-form').trigger('submit');await flushPromises();const calls=vi.mocked(request).mock.calls;
 expect(calls[1][0]).toBe('subscriptions');expect(JSON.parse(String(calls[1][1]?.body))).toMatchObject({familyId:'family-a',name:'云服务',amount:'12.50',nextPaymentDate:'2027-01-31',status:'active'});
 expect(calls[2][0]).toBe('subscriptions/new/logo?version=1');expect(calls[2][1]?.body).toBe(file);expect(w.find('[role=dialog]').exists()).toBe(false);expect(w.emitted('changed')).toHaveLength(1);
});
it('keeps the saved identity after an upload error so retries cannot duplicate the subscription',async()=>{
 const w=await setup();await w.get('.subscription-heading button').trigger('click');await fill(w);await logo(w);
 vi.mocked(request).mockResolvedValueOnce(item({id:'saved'})).mockRejectedValueOnce(new Error('Logo 上传失败'));
 await w.get('.subscription-form').trigger('submit');await flushPromises();expect(w.get('[role=alert]').text()).toContain('Logo 上传失败');expect(w.find('[role=dialog]').exists()).toBe(true);
 vi.mocked(request).mockResolvedValueOnce(item({id:'saved',version:2})).mockResolvedValueOnce(item({id:'saved',version:3,hasLogo:true})).mockResolvedValueOnce(list([item()]));
 await w.get('.subscription-form').trigger('submit');await flushPromises();expect(vi.mocked(request).mock.calls[3][0]).toBe('subscriptions/saved');expect(vi.mocked(request).mock.calls[3][1]?.method).toBe('PATCH');
 expect(vi.mocked(request).mock.calls.filter(([p,init])=>p==='subscriptions'&&init?.method==='POST')).toHaveLength(1);
});
it('shows read-only family members no mutation controls and keeps currency totals separate',async()=>{
 const w=await setup(false,[item(),item({id:'usd',currency:'USD',amountCents:12000,cycle:'yearly'}),item({id:'cancelled',status:'cancelled',amountCents:999999})]);
 expect(w.text()).toContain('CNY 29.90 / USD 10.00');expect(w.find('.subscription-create').exists()).toBe(false);expect(w.find('.subscription-actions').exists()).toBe(false);expect(w.text()).toContain('联系家庭管理员');
 expect(w.findAll('.subscription-card')).toHaveLength(2);vi.mocked(request).mockResolvedValueOnce(list([]));w.findComponent(FormSelect).vm.$emit('update:modelValue','cancelled');await flushPromises();expect(w.findAll('.subscription-card')).toHaveLength(0);
});
it('cannot let a delayed response reveal the previous family after switching',async()=>{
 let resolve!:(value:unknown)=>void;vi.mocked(request).mockReturnValueOnce(new Promise(r=>{resolve=r;}));
 const w=mount(SubscriptionsPage,{props:{familyId:'family-a',canManage:true},global:{stubs:{Teleport:true,RouterLink:true,SubscriptionInsights:true}}});wrappers.push(w);
 vi.mocked(request).mockResolvedValueOnce(list([item({id:'b',familyId:'family-b',name:'家庭乙'})]));await w.setProps({familyId:'family-b'});await flushPromises();resolve(list([item({name:'家庭甲私密'})]));await flushPromises();expect(w.text()).toContain('家庭乙');expect(w.text()).not.toContain('家庭甲私密');
});
it('renews with optimistic concurrency and refreshes the reminder list',async()=>{
 const w=await setup();vi.mocked(request).mockResolvedValueOnce(item({version:2})).mockResolvedValueOnce(list([item({version:2})]));await w.get('[aria-label="确认续费 视频会员"]').trigger('click');await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toBe('subscriptions/sub-a/renew');expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toEqual({version:1});expect(w.emitted('changed')).toHaveLength(1);
});
it('shows subscription reminders even when there are no inventory or feedback messages',async()=>{
 const dashboard={summary:{expiringCount:0,expiredCount:0,lowStockCount:0},subscriptionReminders:[{id:'sub',name:'即将续费的会员',amountCents:1990,currency:'CNY',nextPaymentDate:'2026-12-03',daysRemaining:1}]} as any;
 expect(pendingActionCount({...dashboard,expiring:[]},[])).toBe(1);
 const w=mount(MessagesPage,{props:{intakeDrafts:[],dashboard},global:{stubs:{Teleport:true,RouterLink:true,SubscriptionInsights:true}}});wrappers.push(w);expect(w.text()).toContain('即将续费的会员');expect(w.text()).not.toContain('暂无待处理事项');await w.get('.message-list button').trigger('click');expect(w.emitted('show-subscriptions')).toHaveLength(1);
});

it('saves a bundled service Logo through the existing upload path without guessing a subscription price',async()=>{
 const w=await setup();await w.get('.subscription-heading button').trigger('click');
 (w.get('.subscription-logo-presets').element as HTMLDetailsElement).open=true;
 vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:preset');vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
 const fetchLogo=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(new Blob(['bundled-png'],{type:'image/png'})));
 await w.get('[aria-label="选择 腾讯视频 Logo"]').trigger('click');await flushPromises();
 expect(fetchLogo.mock.calls[0][0]).toContain('tencent-video.png');
 expect((w.get('.subscription-logo-presets').element as HTMLDetailsElement).open).toBe(false);
 expect((w.get('[aria-label="订阅名称"]').element as HTMLInputElement).value).toBe('腾讯视频');
 expect((w.get('[aria-label="每期费用"]').element as HTMLInputElement).value).toBe('');
 await w.get('[aria-label="每期费用"]').setValue('25.00');w.findComponent(DateField).vm.$emit('update:modelValue','2026-12-31');await flushPromises();
 vi.mocked(request).mockResolvedValueOnce(item({id:'preset'})).mockResolvedValueOnce(item({id:'preset',version:2,hasLogo:true})).mockResolvedValueOnce(list([item()]));
 await w.get('.subscription-form').trigger('submit');await flushPromises();
 expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toMatchObject({name:'腾讯视频',platformUrl:'https://v.qq.com/',amount:'25.00'});
 const upload=vi.mocked(request).mock.calls[2];expect(upload[0]).toBe('subscriptions/preset/logo?version=1');
 expect(upload[1]?.body).toBeInstanceOf(File);expect((upload[1]?.body as File).name).toBe('tencent-video.png');expect((upload[1]?.body as File).type).toBe('image/png');
});

it('preserves a custom name and URL when selecting a service Logo',async()=>{
 const w=await setup();await w.get('.subscription-heading button').trigger('click');
 await w.get('[aria-label="订阅名称"]').setValue('家庭共享视频年卡');await w.get('[aria-label="使用平台网址"]').setValue('https://example.invalid/my-plan');
 vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:preset');vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
 vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(new Blob(['bundled-png'],{type:'image/png'})));
 await w.get('[aria-label="选择 爱奇艺 Logo"]').trigger('click');await flushPromises();
 expect((w.get('[aria-label="订阅名称"]').element as HTMLInputElement).value).toBe('家庭共享视频年卡');
 expect((w.get('[aria-label="使用平台网址"]').element as HTMLInputElement).value).toBe('https://example.invalid/my-plan');
 expect(w.get('[aria-label="选择 爱奇艺 Logo"]').attributes('aria-pressed')).toBe('true');
});

it('ignores an unfinished Logo choice after switching families',async()=>{
 const w=await setup();await w.get('.subscription-heading button').trigger('click');
 let resolve!:(response:Response)=>void;vi.spyOn(globalThis,'fetch').mockReturnValue(new Promise(r=>{resolve=r;}));
 await w.get('[aria-label="选择 腾讯视频 Logo"]').trigger('click');
 vi.mocked(request).mockResolvedValueOnce(list([]));await w.setProps({familyId:'family-b'});await flushPromises();
 await w.get('.subscription-heading button').trigger('click');
 resolve(new Response(new Blob(['bundled-png'],{type:'image/png'})));await flushPromises();
 expect((w.get('[aria-label="订阅名称"]').element as HTMLInputElement).value).toBe('');expect(w.find('img[alt="Logo 预览"]').exists()).toBe(false);
});

it('lets Tab proceed from a disclosure heading instead of looping back to the close button',async()=>{
 vi.mocked(request).mockResolvedValueOnce(list([]));
 const w=mount(SubscriptionsPage,{attachTo:document.body,props:{familyId:'family-a',canManage:true},global:{stubs:{Teleport:true,RouterLink:true,SubscriptionInsights:true}}});wrappers.push(w);await flushPromises();
 await w.get('.subscription-heading button').trigger('click');await flushPromises();
 (w.get('.subscription-logo-presets summary').element as HTMLElement).focus();
 const tab=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});window.dispatchEvent(tab);
 expect(tab.defaultPrevented).toBe(false);
});

it('filters bundled Logos without changing the subscription draft and explains missing matches',async()=>{
 const w=await setup();await w.get('.subscription-heading button').trigger('click');
 await w.get('[aria-label="订阅名称"]').setValue('家庭会员');await w.get('[aria-label="每期费用"]').setValue('18.00');
 await w.get('[aria-label="搜索内置 Logo"]').setValue('  IQIYI  ');
 expect(w.findAll('.subscription-preset-grid button')).toHaveLength(1);expect(w.get('.subscription-preset-grid button').attributes('aria-label')).toBe('选择 爱奇艺 Logo');
 await w.get('[aria-label="搜索内置 Logo"]').setValue('网盘');
 expect(w.find('[aria-label="选择 阿里云盘 Logo"]').exists()).toBe(true);expect(w.find('[aria-label="选择 坚果云 Logo"]').exists()).toBe(true);expect(w.find('[aria-label="选择 腾讯视频 Logo"]').exists()).toBe(false);
 await w.get('[aria-label="搜索内置 Logo"]').setValue('没有这个服务');
 expect(w.findAll('.subscription-preset-grid button')).toHaveLength(0);expect(w.get('.subscription-preset-empty').text()).toContain('上传自己的图片');
 expect((w.get('[aria-label="订阅名称"]').element as HTMLInputElement).value).toBe('家庭会员');expect((w.get('[aria-label="每期费用"]').element as HTMLInputElement).value).toBe('18.00');
});

it('opens an incoming edit request once after the requested subscription has loaded',async()=>{
 let resolve!:(rows:unknown)=>void;vi.mocked(request).mockReturnValueOnce(new Promise(r=>{resolve=r;}));
 const w=mount(SubscriptionsPage,{props:{familyId:'family-a',canManage:true,editRequested:'sub-a'},global:{stubs:{Teleport:true,RouterLink:true,SubscriptionInsights:true}}});wrappers.push(w);
 expect(w.find('.subscription-form').exists()).toBe(false);
 resolve(list([item()]));await flushPromises();
 expect((w.get('[aria-label="订阅名称"]').element as HTMLInputElement).value).toBe('视频会员');expect(w.emitted('editHandled')).toHaveLength(1);
 await w.get('[aria-label="关闭"]').trigger('click');await flushPromises();expect(w.find('.subscription-form').exists()).toBe(false);
 vi.mocked(request).mockResolvedValueOnce(list([item({version:2})]));await (w.vm as unknown as {refresh:()=>Promise<void>}).refresh();await flushPromises();
 expect(w.find('.subscription-form').exists()).toBe(false);expect(w.emitted('editHandled')).toHaveLength(1);
 await w.setProps({editRequested:undefined});await w.setProps({editRequested:'sub-a'});await flushPromises();expect(w.emitted('editHandled')).toHaveLength(2);
});

it('does not open an external edit request for a read-only member or a different family',async()=>{
 const w=await setup(false);await w.setProps({editRequested:'sub-a'});await flushPromises();expect(w.find('.subscription-form').exists()).toBe(false);
 vi.mocked(request).mockResolvedValueOnce(list([item({id:'other',familyId:'family-b',name:'另一家庭的订阅'})]));await w.setProps({familyId:'family-b',canManage:true});await flushPromises();
 expect(w.find('.subscription-form').exists()).toBe(false);expect(w.emitted('editHandled')).toBeUndefined();
});

it('shares renewal labels and dispatches card actions with the original subscription',async()=>{
 const row=item();const w=mount(SubscriptionCard,{props:{item:row,canManage:true}});wrappers.push(w);
 expect(w.text()).toContain('下次续费');expect(w.get('time').attributes('datetime')).toBe('2026-12-31');
 await w.get('[aria-label="编辑订阅 视频会员"]').trigger('click');await w.get('[aria-label="确认续费 视频会员"]').trigger('click');expect(w.emitted('edit')?.[0]).toEqual([row]);expect(w.emitted('renew')?.[0]).toEqual([row]);
 await w.setProps({item:item({status:'cancelled'})});expect(w.find('[aria-label="确认续费 视频会员"]').exists()).toBe(false);expect(w.text()).toContain('已取消');
});

it('calculates subscription renewal boundaries from calendar dates without a browser timezone shift',()=>{
 expect(subscriptionDays('2027-01-01','2026-12-31')).toBe(1);expect(subscriptionDays('2026-12-30','2026-12-31')).toBe(-1);expect(subscriptionDays('2026-12-31','2026-12-31')).toBe(0);expect(subscriptionDays('invalid','2026-12-31')).toBeNull();
});

it('keeps the subscription summary compact with the status filter alongside and no repeated introduction',async()=>{
 const w=await setup();const header=w.get('.subscription-heading');
 expect(header.get('.subscription-total').text()).toContain('月均费用');
 expect(header.findComponent(FormSelect).props('ariaLabel')).toBe('订阅状态');
 expect(header.findAll('p')).toHaveLength(1);
 expect(header.text()).not.toContain('续费提醒沿用');expect(header.text()).not.toContain('记录会员');
});

it('opens subscription actions without inline expansion and restores focus on Escape',async()=>{
 const w=mount(SubscriptionCard,{attachTo:document.body,props:{item:item(),canManage:true}});
 wrappers.push(w);
 const trigger=w.get('.more-trigger'),panel=w.get('.card-popover');
 expect(panel.isVisible()).toBe(false);
 await trigger.trigger('click');
 expect(trigger.attributes('aria-expanded')).toBe('true');
 expect(document.activeElement).toBe(panel.get('button').element);
 await panel.trigger('keydown',{key:'Escape'});
 expect(panel.isVisible()).toBe(false);
 expect(document.activeElement).toBe(trigger.element);
 await trigger.trigger('click');
 document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));
 await flushPromises();
 expect(panel.isVisible()).toBe(false);
 await trigger.trigger('click');
 await panel.get('.remove-record').trigger('click');
 expect(panel.isVisible()).toBe(false);
 expect(w.emitted('delete')).toHaveLength(1);
});
