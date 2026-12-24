import {loadNext} from './helpers/load-next';
import { afterEach, expect, it, vi } from 'vitest';
import { flushPromises,mount } from '@vue/test-utils';
import { createMemoryHistory,createRouter } from 'vue-router';
import {defineComponent} from 'vue';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
import {request} from '../../packages/ui/src/utils/api';
import AgentAccessPanel from '../../packages/ui/src/components/AgentAccessPanel.vue';
import ConfirmDialog from '../../packages/ui/src/components/ConfirmDialog.vue';
import {useConfirm} from '../../packages/ui/src/composables/useConfirm';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();document.body.innerHTML='';});
const state=()=>({enabled:false,publicUrl:'https://nas.test/app/fnos-app-family-stock/mcp',canManage:true,grants:[],grantPagination:{page:1,pageSize:10,total:0},operationPagination:{page:1,pageSize:10,total:0},operations:[],logs:[]});
async function setup(){const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{template:'<div/>'}}]});await router.push('/');await router.isReady();const Host=defineComponent({components:{AgentAccessPanel,ConfirmDialog},setup(){return useConfirm();},template:`<AgentAccessPanel :families="[{id:'family-1',name:'家庭'}]" selected-family-id="family-1"/><ConfirmDialog :open="!!confirmState" :title="confirmState?.title||''" :message="confirmState?.message||''" @confirm="resolveConfirm(true)" @cancel="resolveConfirm(false)"/>`});const w=mount(Host,{attachTo:document.body,global:{plugins:[router]}});wrappers.push(w);await flushPromises();return w;}
it('creates a read-only family-bound grant immediately and only shows token in the issued dialog',async()=>{
 vi.mocked(request).mockResolvedValueOnce(state());const w=await setup();await w.findAll('button').find(b=>b.text()==='新增授权')!.trigger('click');await flushPromises();
 expect((document.querySelector('[aria-label="允许查询订阅与会员"]') as HTMLInputElement).checked).toBe(false);
 expect((document.querySelector('[aria-label="允许提出订阅变更"]') as HTMLInputElement).checked).toBe(false);
 const name=document.querySelector('input[placeholder="例如：飞书家庭助手"]') as HTMLInputElement;name.value='测试助手';name.dispatchEvent(new Event('input',{bubbles:true}));
 vi.mocked(request).mockResolvedValueOnce({token:'test-token-one-time',expiresAt:'2026-12-01T00:00:00Z'}).mockResolvedValueOnce(state());
 document.querySelector('.agent-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toBe('agent/grants');expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toEqual({name:'测试助手',familyId:'family-1',days:30,scopes:['inventory:read']});
 expect((document.querySelector('[aria-label="新建的授权 Token"]') as HTMLTextAreaElement).value).toBe('test-token-one-time');
 (document.querySelector('.modal-header [aria-label="关闭"]') as HTMLElement).click();await flushPromises();expect(document.querySelector('[aria-label="新建的授权 Token"]')).toBeNull();expect(document.body.textContent).not.toContain('test-token-one-time');
});

it('pairs new subscription proposal permission with read permission without changing defaults',async()=>{
 vi.mocked(request).mockResolvedValueOnce(state());const w=await setup();await w.findAll('button').find(b=>b.text()==='新增授权')!.trigger('click');await flushPromises();
 const read=document.querySelector('[aria-label="允许查询订阅与会员"]') as HTMLInputElement;
 const propose=document.querySelector('[aria-label="允许提出订阅变更"]') as HTMLInputElement;
 propose.checked=true;propose.dispatchEvent(new Event('change',{bubbles:true}));await flushPromises();expect(read.checked).toBe(true);
 read.checked=false;read.dispatchEvent(new Event('change',{bubbles:true}));await flushPromises();expect(propose.checked).toBe(false);
 propose.checked=true;propose.dispatchEvent(new Event('change',{bubbles:true}));await flushPromises();
 const name=document.querySelector('input[placeholder="例如：飞书家庭助手"]') as HTMLInputElement;name.value='订阅助手';name.dispatchEvent(new Event('input',{bubbles:true}));
 vi.mocked(request).mockResolvedValueOnce({token:'subscription-test-token',expiresAt:'2099-12-01T00:00:00Z'}).mockResolvedValueOnce(state());
 document.querySelector('.agent-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await flushPromises();
 expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toEqual({name:'订阅助手',familyId:'family-1',days:30,scopes:['inventory:read','subscription:read','subscription:propose']});
});

it('can grant subscription queries without allowing proposals and leaves old grants unchanged',async()=>{
 const saved={...state(),grants:[{id:'old',name:'旧库存助手',familyName:'家庭',scopes:['inventory:read'],tokenHint:'old123',expiresAt:'2099-12-01T00:00:00Z',revokedAt:null,lastUsedAt:null}]};
 vi.mocked(request).mockResolvedValueOnce(saved);const w=await setup();expect(w.findAll('.agent-row').map(row=>row.text()).join(' ')).toContain('家庭 · 查询库存');expect(request).toHaveBeenCalledTimes(1);
 await w.findAll('button').find(b=>b.text()==='新增授权')!.trigger('click');await flushPromises();
 const read=document.querySelector('[aria-label="允许查询订阅与会员"]') as HTMLInputElement;read.checked=true;read.dispatchEvent(new Event('change',{bubbles:true}));
 vi.mocked(request).mockResolvedValueOnce({token:'read-test-token',expiresAt:'2099-12-01T00:00:00Z'}).mockResolvedValueOnce(saved);
 document.querySelector('.agent-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await flushPromises();
 expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body)).scopes).toEqual(['inventory:read','subscription:read']);
 expect(w.findAll('.agent-row').map(row=>row.text()).join(' ')).not.toContain('查询订阅与会员');
});

const subscriptionBefore={categoryKey:'cloud',autoRenew:false,isTrial:true,trialEndsOn:'2026-12-10',reminderDays:14,id:'sub-test',name:'旧云盘',amountCents:1200,currency:'CNY',cycle:'monthly',nextPaymentDate:'2026-12-10',platformUrl:'https://old.example/',cancelUrl:'https://old.example/cancel',notes:'原有备注',status:'active',version:1};
const subscriptionAfter={...subscriptionBefore,categoryKey:'ai',autoRenew:true,isTrial:false,trialEndsOn:null,reminderDays:3,name:'新云盘',amountCents:2400,currency:'USD',cycle:'yearly',nextPaymentDate:'2027-01-10',platformUrl:'https://new.example/',cancelUrl:'https://new.example/cancel',notes:'更新后的备注'};
function subscriptionOperation(action='update') {return {operationId:'sub-operation',status:'pending',agentName:'订阅助手',familyId:'family-1',summary:{resourceType:'subscription',action,displayName:'新云盘',before:subscriptionBefore,after:subscriptionAfter},expiresAt:'2099-12-01T00:00:00Z',result:null};}

it('shows subscription changes with previous values and completed subscription results without batch labels',async()=>{
 const operation=subscriptionOperation();vi.mocked(request).mockResolvedValueOnce({...state(),operations:[operation,{...operation,operationId:'completed',status:'completed',result:{...subscriptionAfter,version:2}}]});const w=await setup();
 const rows=w.findAll('.operation-row');expect(rows[0].text()).toContain('新云盘 · 编辑订阅');
 const fields=rows[0].findAll('.subscription-summary > div');expect(fields.map(row=>row.get('dt').text())).toEqual(['分类','自动续费','免费试用','试用结束日期','提前提醒','订阅名称','每期费用','付费周期','下次付费日期','使用平台网址','退订网址','备注','状态']);
 for(const field of fields.slice(0,-1))expect(field.find('.operation-before').exists()).toBe(true);
 expect(rows[0].text()).toContain('CNY 12.00');expect(rows[0].text()).toContain('USD 24.00');expect(rows[0].text()).toContain('原有备注');expect(rows[0].text()).toContain('更新后的备注');
 expect(rows[1].get('.subscription-result').text()).toContain('新云盘');expect(rows[1].get('.subscription-result').text()).toContain('下次付费：2027-01-10');expect(rows[1].text()).not.toContain('批次');expect(rows[1].text()).not.toContain('已入库');
});

it('requires user confirmation for subscription renewals and explains no payment is made',async()=>{
 const operation=subscriptionOperation('renew');vi.mocked(request).mockResolvedValueOnce({...state(),operations:[operation]});const w=await setup();
 expect(w.get('.operation-note').text()).toContain('不会实际扣款');
 await w.get('.operation-row').findAll('button').find(b=>b.text()==='确认执行')!.trigger('click');await flushPromises();expect(request).toHaveBeenCalledTimes(1);
 const dialog=document.querySelector('[role=alertdialog]')!;expect(dialog.textContent).toContain('确认执行订阅变更');expect(dialog.textContent).toContain('USD 24.00');expect(dialog.textContent).toContain('不会实际扣款');
 vi.mocked(request).mockResolvedValueOnce({...operation,status:'completed'}).mockResolvedValueOnce({...state(),operations:[{...operation,status:'completed',result:{...subscriptionAfter,version:2}}]});
 (dialog.querySelector('button.confirm') as HTMLButtonElement).click();await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toBe('agent/operations/sub-operation');expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toEqual({approve:true});expect(w.text()).toContain('已完成');
});

it('distinguishes cancelling a subscription record from service cancellation and preserves stock results',async()=>{
 const operation=subscriptionOperation('cancel');operation.summary.after={...subscriptionAfter,status:'cancelled'};
 const stock={operationId:'stock',status:'completed',agentName:'库存助手',familyId:'family-1',summary:{displayName:'牛奶',operationType:'consume',quantity:1,unit:'盒',locationName:'家中',beforeQuantity:6,afterQuantity:5},expiresAt:'2099-12-01T00:00:00Z',result:{currentQuantity:5,batchId:'batch-milk'}};
 vi.mocked(request).mockResolvedValueOnce({...state(),operations:[operation,stock]});const w=await setup();expect(w.get('.operation-note').text()).toContain('不会替你在服务商退订');
 expect(w.findAll('.operation-row')[0].text()).toContain('使用中');expect(w.findAll('.operation-row')[0].text()).toContain('已取消');expect(w.findAll('.operation-row')[1].text()).toContain('执行后剩余：5 · 批次 batch-milk');
});
it('keeps grant form content after create failure and does not create a phantom grant',async()=>{
 vi.mocked(request).mockResolvedValueOnce(state());const w=await setup();await w.findAll('button').find(b=>b.text()==='新增授权')!.trigger('click');await flushPromises();
 const name=document.querySelector('input[placeholder="例如：飞书家庭助手"]') as HTMLInputElement;name.value='保存失败的助手';name.dispatchEvent(new Event('input',{bubbles:true}));
 vi.mocked(request).mockRejectedValueOnce(new Error('保存失败'));document.querySelector('.agent-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await flushPromises();
 expect(name.value).toBe('保存失败的助手');expect(document.body.textContent).toContain('保存失败');expect(document.querySelector('[aria-label="新建的授权 Token"]')).toBeNull();expect(request).toHaveBeenCalledTimes(2);
});

it('shows local independent port controls and submits the chosen port without requiring fnOS',async()=>{
 const saved={...state(),publicUrl:'',consoleUrl:'http://localhost/app/fnos-app-family-stock',listenMode:'local',listenPort:3335,listener:{available:true,listening:false,host:null,port:null,error:''}};
 vi.mocked(request).mockResolvedValueOnce(saved);const w=await setup();
 expect(w.text()).toContain('独立端口');expect(w.text()).toContain('仅本机');
 await w.get('input[type="number"]').setValue('34567');
 await w.findAll('button').find(b=>b.text()==='使用同机地址')!.trigger('click');
 await w.get('.agent-check input').setValue(true);
 vi.mocked(request).mockResolvedValueOnce({}).mockResolvedValueOnce({...saved,enabled:true,publicUrl:'http://127.0.0.1:34567/mcp',listenPort:34567,listener:{...saved.listener,listening:true,host:'127.0.0.1',port:34567}});
 await w.get('.agent-band form').trigger('submit');await flushPromises();
 expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toMatchObject({enabled:true,listenMode:'local',listenPort:34567,publicUrl:'http://127.0.0.1:34567/mcp'});
 expect(w.text()).toContain('已监听 127.0.0.1:34567');
});

const grant=(id:string)=>({id,name:'助手 '+id,familyName:'家庭',scopes:['inventory:read'],tokenHint:'hint-'+id,expiresAt:'2099-12-01T00:00:00Z',revokedAt:null,lastUsedAt:null});
it('pages grants independently without discarding unsaved connection settings',async()=>{
 vi.mocked(request).mockResolvedValueOnce({...state(),grants:[grant('one')],grantPagination:{page:1,pageSize:10,total:21}});
 const w=await setup();
 const input=w.get('input[placeholder="http://设备局域网IP:3335/mcp"]');await input.setValue('https://unsaved.example/mcp');
 vi.mocked(request).mockResolvedValueOnce({items:[grant('two')],total:21,page:2,pageSize:10});
 await loadNext(w,'授权分页');await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toBe('agent/grants?page=2&pageSize=10');
 expect(w.findAll('.agent-row').map(row=>row.text()).join(' ')).toContain('助手 two');expect((input.element as HTMLInputElement).value).toBe('https://unsaved.example/mcp');
 expect(vi.mocked(request).mock.calls.filter(([path])=>path.startsWith('agent/settings'))).toHaveLength(1);
 expect(w.get('[aria-label="授权分页"]').text()).toContain('向下滚动加载更多');
});

it('ignores a late grant page after a newer settings refresh',async()=>{
 vi.mocked(request).mockResolvedValueOnce({...state(),grants:[grant('one')],grantPagination:{page:1,pageSize:10,total:21}});
 const w=await setup();let resolve!:(value:unknown)=>void;
 vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>resolve=r));
 await loadNext(w,'授权分页');
 vi.mocked(request).mockResolvedValueOnce({...state(),grants:[grant('latest')],grantPagination:{page:1,pageSize:10,total:1}});
 await w.get('[aria-label="刷新 Agent 接入状态"]').trigger('click');await flushPromises();
 resolve({items:[grant('stale')],total:21,page:2,pageSize:10});await flushPromises();
 expect(w.findAll('.agent-row').map(row=>row.text()).join(' ')).toContain('助手 latest');expect(w.text()).not.toContain('助手 stale');
 expect(w.get('[aria-label="授权分页"]').text()).toContain('共 1 条');
});

it('loads authorization and operation pages independently while preserving unsaved settings',async()=>{
 const operation=subscriptionOperation();operation.status='rejected';
 vi.mocked(request).mockResolvedValueOnce({...state(),grants:[grant('one')],grantPagination:{page:1,pageSize:10,total:21},operations:[operation],operationPagination:{page:1,pageSize:10,total:22}});
 const w=await setup(),input=w.get('input[placeholder="http://设备局域网IP:3335/mcp"]');await input.setValue('https://unsaved.example/mcp');
 let grantsDone!:(value:unknown)=>void,operationsDone!:(value:unknown)=>void;
 vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>grantsDone=r)).mockImplementationOnce(()=>new Promise(r=>operationsDone=r));
 await loadNext(w,'授权分页');
 await loadNext(w,'Agent 操作分页');
 operationsDone({items:[{...operation,operationId:'new-result',agentName:'第二页助手'}],total:22,page:2,pageSize:10});await flushPromises();
 grantsDone({items:[grant('two')],total:21,page:2,pageSize:10});await flushPromises();
 expect(vi.mocked(request).mock.calls.slice(1).map(([path])=>path)).toEqual(['agent/grants?page=2&pageSize=10','agent/operations?page=2&pageSize=10']);
 expect(w.findAll('.agent-row').map(row=>row.text()).join(' ')).toContain('助手 two');expect(w.findAll('.operation-row').map(row=>row.text()).join(' ')).toContain('第二页助手');
 expect(w.get('[aria-label="授权分页"]').text()).toContain('向下滚动加载更多');expect(w.get('[aria-label="Agent 操作分页"]').text()).toContain('向下滚动加载更多');
 expect((input.element as HTMLInputElement).value).toBe('https://unsaved.example/mcp');
 expect(w.get('[aria-label="授权分页"]').attributes('aria-busy')).toBe('false');
});

it('retries the failed operation page without clearing the prior page',async()=>{
 const operation=subscriptionOperation();operation.status='rejected';
 vi.mocked(request).mockResolvedValueOnce({...state(),operations:[operation],operationPagination:{page:1,pageSize:10,total:22}});
 const w=await setup();vi.mocked(request).mockRejectedValueOnce(new Error('操作列表暂时不可用'));
 await loadNext(w,'Agent 操作分页');await flushPromises();
 expect(w.get('[role="alert"]').text()).toContain('操作列表暂时不可用');expect(w.findAll('.operation-row').map(row=>row.text()).join(' ')).toContain('新云盘');
 vi.mocked(request).mockResolvedValueOnce({items:[],total:0,page:1,pageSize:10});await w.get('[role="alert"] button').trigger('click');await flushPromises();
 expect(vi.mocked(request).mock.calls[2][0]).toBe('agent/operations?page=2&pageSize=10');expect(w.find('[role="alert"]').exists()).toBe(false);
 expect(w.find('.operation-row').exists()).toBe(false);expect(w.text()).toContain('暂无待处理操作');
});
