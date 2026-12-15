import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import AddItemModal from '../../packages/ui/src/components/AddItemModal.vue';
import AppShell from '../../packages/ui/src/layouts/AppShell.vue';
import SubscriptionsPage from '../../packages/ui/src/components/SubscriptionsPage.vue';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn().mockResolvedValue({items:[],total:0,page:1,pageSize:20,monthlyTotals:[]}),apiUrl:(p:string)=>'/api/'+p}));
import {request} from '../../packages/ui/src/utils/api';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockClear();});
it('groups physical goods and virtual memberships without mixing their forms',async()=>{
 const w=mount(AddItemModal,{props:{open:true,canManageSubscriptions:true,categoryNames:['药品','食品','工具']},global:{stubs:{Teleport:true,RouterLink:true}}});wrappers.push(w);
 expect(w.text()).toContain('实物物品');expect(w.text()).toContain('虚拟物品');expect(w.text()).toContain('药品 · 食品 · 工具');
 for(const [label,kind] of [['拍照录入','photo'],['文字录入','manual'],['订阅与会员','subscription']]){await w.findAll('button').find(b=>b.text().startsWith(label))!.trigger('click');expect(w.emitted('select')?.at(-1)).toEqual([kind]);}
});
it('does not offer ordinary family members a subscription mutation entry',()=>{
 const w=mount(AddItemModal,{props:{open:true,canManageSubscriptions:false,categoryNames:['药品']},global:{stubs:{Teleport:true,RouterLink:true}}});wrappers.push(w);expect(w.get('.add-subscription').attributes('disabled')).toBeDefined();expect(w.text()).toContain('家庭管理员新增');
});
it('opens the type chooser from the central button instead of immediately opening the camera',async()=>{
 const family={id:'f',name:'家庭',locations:[]} as any;
 const w=mount(AppShell,{props:{activeView:'overview',families:[family],selectedFamilyId:'f',currentFamily:family,selectedLocationId:'',dashboard:null,serverOnline:true,showMobileFamilySwitcher:false}});wrappers.push(w);
 await w.get('.mobile-add[aria-label="新增"]').trigger('click');expect(w.emitted('open-add')).toHaveLength(1);expect(w.emitted('open-photo-intake')).toBeUndefined();
 await w.setProps({currentFamily:null});expect(w.get('.mobile-add').attributes('disabled')).toBeDefined();
});
it('consumes a subscription create request once and respects read-only permissions',async()=>{
 const w=mount(SubscriptionsPage,{props:{familyId:'family',canManage:true,createRequested:true},global:{stubs:{Teleport:true,RouterLink:true}}});wrappers.push(w);await flushPromises();expect(w.find('[aria-label="订阅名称"]').exists()).toBe(true);expect(w.emitted('createHandled')).toHaveLength(1);
 await w.setProps({createRequested:false});expect(w.emitted('createHandled')).toHaveLength(1);
 const readonly=mount(SubscriptionsPage,{props:{familyId:'family',canManage:false,createRequested:true},global:{stubs:{Teleport:true,RouterLink:true}}});wrappers.push(readonly);await flushPromises();expect(readonly.find('[aria-label="订阅名称"]').exists()).toBe(false);expect(readonly.emitted('createHandled')).toHaveLength(1);
});
