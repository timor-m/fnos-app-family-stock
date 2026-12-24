import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import ExpensesPage from '../../packages/ui/src/components/ExpensesPage.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
import {request} from '../../packages/ui/src/utils/api';
import type {ExpenseStats} from '../../packages/shared/expenses';

vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(wrapper=>wrapper.unmount());vi.mocked(request).mockReset();});
function statistics():ExpenseStats{return {currencies:['CNY'],types:[{id:'goods',label:'普通物品'}],categories:[],locations:[{id:'home',label:'家',nodeName:'家',parentId:null},{id:'kitchen',label:'家 / 厨房',nodeName:'厨房',parentId:'home'},{id:'fridge',label:'家 / 厨房 / 冰箱',nodeName:'冰箱',parentId:'kitchen'}],brands:[],total:[],byType:[],byCategory:[],byLocation:[],trend:[],entries:[],recordTotal:0,missingPriceCount:0};}
async function setup(data=statistics()){
 vi.mocked(request).mockResolvedValue(data);
 const wrapper=mount(ExpensesPage,{props:{familyId:'family',canManage:true,description:'物品购买与订阅费用按类型、地点和时间汇总'},global:{stubs:{Teleport:true}}});wrappers.push(wrapper);await flushPromises();return wrapper;
}
it('places icon and text reset alongside the subtitle above filters and restores default conditions',async()=>{
 const wrapper=await setup();const header=wrapper.get('.expense-heading');expect(header.get('p').text()).toContain('物品购买与订阅费用');const reset=header.get('button');expect(reset.text()).toBe('清除条件');expect(reset.find('svg').exists()).toBe(true);expect(reset.attributes('disabled')).toBeDefined();expect(wrapper.get('.expense-filters').text()).not.toContain('清除条件');
 wrapper.findAllComponents(FormSelect).find(select=>select.props('ariaLabel')==='统计时间')!.vm.$emit('update:modelValue','all');await flushPromises();expect(reset.attributes('disabled')).toBeUndefined();await reset.trigger('click');await flushPromises();const query=new URL(String(vi.mocked(request).mock.calls.at(-1)![0]),'http://local/').searchParams;expect(query.get('range')).toBe('month');expect(query.get('measure')).toBe('actual');expect(query.has('locationIds')).toBe(false);
});
it('hides empty breakdowns independently and keeps the record empty state',async()=>{
 const data=statistics(),wrapper=await setup(data);expect(wrapper.find('.expense-analysis').exists()).toBe(false);expect(wrapper.text()).toContain('当前条件暂无费用记录');
 vi.mocked(request).mockResolvedValue({...data,byType:[{id:'goods',label:'普通物品',amountCents:100,count:1,missingPriceCount:0}]});wrapper.findAllComponents(FormSelect).find(select=>select.props('ariaLabel')==='统计时间')!.vm.$emit('update:modelValue','all');await flushPromises();expect(wrapper.get('.expense-analysis').findAll('h3').map(heading=>heading.text())).toEqual(['按类型']);
 vi.mocked(request).mockResolvedValue({...data,byCategory:[{id:'food',label:'食品',amountCents:100,count:1,missingPriceCount:0}]});wrapper.findAllComponents(FormSelect).find(select=>select.props('ariaLabel')==='统计时间')!.vm.$emit('update:modelValue','year');await flushPromises();expect(wrapper.get('.expense-analysis').findAll('h3').map(heading=>heading.text())).toEqual(['按品类']);
});
it('selects a nested location using the actual expandable tree and clears it from the header',async()=>{
 const wrapper=await setup();await wrapper.get('.expense-filters>.secondary-action').trigger('click');await flushPromises();await wrapper.get('button[aria-label="费用地点"]').trigger('click');await flushPromises();expect(wrapper.get('[role=tree][aria-label="费用地点"]').exists()).toBe(true);expect(wrapper.get('[data-location-id="kitchen"]').attributes('aria-level')).toBe('2');expect(wrapper.find('[data-location-id="fridge"]').exists()).toBe(false);
 await wrapper.get('button[aria-label="展开 厨房"]').trigger('click');expect(wrapper.get('[data-location-id="fridge"]').attributes('aria-level')).toBe('3');await wrapper.get('[data-location-id="fridge"]').trigger('click');await flushPromises();expect(wrapper.get('button[aria-label="费用地点"]').text()).toContain('家 / 厨房 / 冰箱');expect(String(vi.mocked(request).mock.calls.at(-1)![0])).toContain('locationIds=fridge');
 await wrapper.get('.expense-heading button').trigger('click');await flushPromises();expect(wrapper.get('button[aria-label="费用地点"]').text()).toContain('全部地点');expect(String(vi.mocked(request).mock.calls.at(-1)![0])).not.toContain('locationIds=');
});
