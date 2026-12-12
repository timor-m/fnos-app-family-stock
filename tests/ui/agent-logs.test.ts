import {loadNext} from './helpers/load-next';
import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import {createMemoryHistory,createRouter} from 'vue-router';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
import {request} from '../../packages/ui/src/utils/api';
import AgentCallLogsPanel from '../../packages/ui/src/components/AgentCallLogsPanel.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();});
const entry={id:'log-1',tool:'search_inventory',status:'success',elapsedMs:12,operationId:null,createdAt:'2026-11-28T00:00:00Z',agentName:'家庭助手',familyName:'我的家庭'};
async function setup(){const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:AgentCallLogsPanel}]});await router.push('/');await router.isReady();const w=mount(AgentCallLogsPanel,{global:{plugins:[router]}});wrappers.push(w);await flushPromises();return w;}
it('paginates on the server and preserves current rows during refresh',async()=>{
 vi.mocked(request).mockResolvedValueOnce({items:[entry],total:21,limit:20,offset:0,hasMore:true});const w=await setup();
 expect(w.text()).toContain('搜索库存');expect(w.text()).toContain('家庭助手');
 vi.mocked(request).mockResolvedValueOnce({items:[{...entry,id:'log-2',agentName:'备用助手'}],total:21,limit:20,offset:20,hasMore:false});
 await loadNext(w);await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toContain('offset=20');expect(w.text()).toContain('备用助手');expect(w.text()).toContain('已全部加载');
 let resolve!:(value:unknown)=>void;vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 await w.findAll('button').find(b=>b.text()==='刷新')!.trigger('click');await flushPromises();
 expect(w.text()).toContain('备用助手');expect(w.findComponent({name:'PageSkeleton'}).exists()).toBe(false);
 vi.mocked(request).mockResolvedValueOnce({items:[entry],total:21,limit:20,offset:0,hasMore:true});
 resolve({items:[{...entry,id:'log-2',agentName:'备用助手'}],total:21,limit:20,offset:20,hasMore:false});await flushPromises();
});
it('searches connection names and resets pagination',async()=>{
 vi.mocked(request).mockResolvedValueOnce({items:[entry],total:30,limit:20,offset:0,hasMore:true});const w=await setup();
 await w.get('[aria-label="搜索连接名称"]').setValue('测试助手');
 vi.mocked(request).mockResolvedValueOnce({items:[],total:0,limit:20,offset:0,hasMore:false});await w.get('form').trigger('submit');await flushPromises();
 const url=String(vi.mocked(request).mock.calls[1][0]);expect(url).toContain('offset=0');expect(decodeURIComponent(url)).toContain('search=测试助手');expect(w.text()).toContain('没有匹配的调用记录');
});

it('labels subscription calls and filters their original MCP tool names',async()=>{
 vi.mocked(request).mockResolvedValueOnce({items:[{...entry,tool:'prepare_subscription_operation'}],total:1,limit:20,offset:0,hasMore:false});const w=await setup();
 expect(w.get('.log-main strong').text()).toBe('提出续费或取消订阅');
 const picker=w.findAllComponents(FormSelect).find(component=>component.props('ariaLabel')==='调用操作')!;
 expect(picker.props('options')).toEqual(expect.arrayContaining([{value:'search_subscriptions',label:'搜索订阅'},{value:'get_subscription',label:'查询订阅详情'},{value:'list_due_subscriptions',label:'查询续费提醒'},{value:'prepare_subscription',label:'提出订阅新增或编辑'},{value:'prepare_subscription_operation',label:'提出续费或取消订阅'}]));
 vi.mocked(request).mockResolvedValueOnce({items:[],total:0,limit:20,offset:0,hasMore:false});picker.vm.$emit('update:modelValue','search_subscriptions');await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toContain('tool=search_subscriptions');expect(w.text()).toContain('没有匹配的调用记录');
});

it('distinguishes rejected and conflicting operation decisions in the log viewer',async()=>{
 vi.mocked(request).mockResolvedValueOnce({items:[
  {...entry,id:'decision-1',tool:'decide_operation',status:'rejected',operationId:'op-1'},
  {...entry,id:'decision-2',tool:'decide_operation',status:'conflict',operationId:'op-2'}
 ],total:2,limit:20,offset:0,hasMore:false});const w=await setup();
 expect(w.text()).toContain('确认执行结果');expect(w.text()).toContain('已拒绝');expect(w.text()).toContain('版本冲突');
 const picker=w.findAllComponents(FormSelect).find(component=>component.props('ariaLabel')==='调用状态')!;
 expect(picker.props('options')).toEqual(expect.arrayContaining([{value:'rejected',label:'已拒绝'},{value:'conflict',label:'版本冲突'}]));
 vi.mocked(request).mockResolvedValueOnce({items:[],total:0,limit:20,offset:0,hasMore:false});picker.vm.$emit('update:modelValue','rejected');await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toContain('status=rejected');
});

it('refreshes the loaded range and clamps it when older logs expire',async()=>{
 let shrunk=false;
 vi.mocked(request).mockImplementation(async path=>{
  const offset=Number(new URL(String(path),'http://local/').searchParams.get('offset')||0);
  return {items:shrunk&&offset===40?[]:[{...entry,id:'log-'+offset,agentName:'助手 '+offset}],total:shrunk?40:41,offset,limit:20,hasMore:offset<40};
 });
 const w=await setup();await loadNext(w);await loadNext(w);
 expect(w.text()).toContain('助手 0');expect(w.text()).toContain('助手 20');expect(w.text()).toContain('助手 40');
 shrunk=true;await w.findAll('button').find(b=>b.text()==='刷新')!.trigger('click');await flushPromises();
 expect(w.text()).toContain('已全部加载');expect(w.text()).toContain('助手 0');expect(w.text()).toContain('助手 20');expect(w.text()).not.toContain('助手 40');
});
