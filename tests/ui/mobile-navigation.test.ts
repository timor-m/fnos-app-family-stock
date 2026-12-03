import {afterEach,expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import {defaultNavigation,normalizeNavigation,readNavigation,saveNavigation,navigationStorageKey} from '../../packages/ui/src/utils/mobile-navigation';
import NavigationSettings from '../../packages/ui/src/components/NavigationSettings.vue';
import AppShell from '../../packages/ui/src/layouts/AppShell.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());localStorage.clear();});
it('uses the original four destinations and isolates saved ordering by account',()=>{
 expect(readNavigation('a')).toEqual(['overview','inventory','wardrobe','locations']);
 saveNavigation('a',['wardrobe','expiry','inventory','locations']);
 expect(readNavigation('a')).toEqual(['wardrobe','expiry','inventory','locations']);
 expect(readNavigation('b')).toEqual(defaultNavigation);
 expect(normalizeNavigation(['locations'])).toEqual(['locations']);
 saveNavigation('legacy',['overview','intakes','locations'] as any);expect(readNavigation('legacy')).toEqual(['overview','locations']);
 localStorage.setItem(navigationStorageKey('legacy'),JSON.stringify(['intakes','wardrobe','locations']));expect(readNavigation('legacy')).toEqual(['wardrobe','locations']);
 localStorage.setItem(navigationStorageKey('b'),'broken');expect(readNavigation('b')).toEqual(defaultNavigation);
 expect(normalizeNavigation(['bad','wardrobe','wardrobe','locations','expiry','inventory','overview','messages'])).toEqual(['wardrobe','expiry','inventory','overview','locations']);
});
it('supports selection, sorting, a five-entry cap and restoring defaults',async()=>{
 const w=mount(NavigationSettings,{props:{modelValue:[...defaultNavigation],'onUpdate:modelValue':(value:any)=>w.setProps({modelValue:value})}});wrappers.push(w);
 await w.get('[aria-label="添加临期"]').trigger('click');expect(w.props('modelValue')).toEqual(['overview','inventory','wardrobe','expiry','locations']);
 expect(w.get('[aria-label="添加订阅与会员"]').attributes('disabled')).toBeDefined();expect(w.find('[aria-label="移除我的"]').exists()).toBe(false);
 expect(w.text()).not.toContain('录入任务');
 await w.get('[aria-label="上移临期"]').trigger('click');expect(w.props('modelValue')).toEqual(['overview','inventory','expiry','wardrobe','locations']);
 await w.get('[aria-label="移除概览"]').trigger('click');expect(w.props('modelValue')).toEqual(['inventory','expiry','wardrobe','locations']);
 await w.findAll('button').find(b=>b.text()==='恢复默认')!.trigger('click');expect(w.props('modelValue')).toEqual(defaultNavigation);
});
it('renders configured destinations, keeps add separate and routes hidden pages without a false active tab',async()=>{
 const w=mount(AppShell,{props:{activeView:'overview',families:[],selectedFamilyId:'',currentFamily:null,selectedLocationId:'',dashboard:null,serverOnline:true,showMobileFamilySwitcher:false},global:{stubs:{GlobalSearch:true,FormSelect:true}}});wrappers.push(w);
 const nav=w.get('[aria-label="移动端导航"]');
 expect(nav.findAll(':scope > button').map(b=>b.text())).toEqual(['概览','库存','衣橱','我的']);
 await w.setProps({mobileNavigation:['wardrobe','expiry','subscriptions','inventory','locations'],activeView:'wardrobe'});
 expect(nav.findAll(':scope > button').map(b=>b.text())).toEqual(['衣橱','临期','订阅','库存','我的']);
 await nav.findAll('button').find(b=>b.text()==='临期')!.trigger('click');expect(w.emitted('navigate')?.at(-1)).toEqual(['expiry']);
 expect(nav.findAll('.mobile-add')).toHaveLength(1);
 await w.setProps({activeView:'messages'});expect(nav.findAll('button.active')).toHaveLength(0);
});
it('shows the family selector instead of search on My and keeps search on inventory',async()=>{
 const w=mount(AppShell,{props:{activeView:'locations',families:[],selectedFamilyId:'family-a',currentFamily:null,selectedLocationId:'',dashboard:null,serverOnline:true,showMobileFamilySwitcher:true},global:{stubs:{GlobalSearch:true,FormSelect:true}}});wrappers.push(w);
 expect(w.find('global-search-stub').exists()).toBe(false);expect(w.findComponent('.mobile-family').props('ariaLabel')).toBe('选择当前家庭');
 await w.setProps({activeView:'inventory',showMobileFamilySwitcher:false});expect(w.find('global-search-stub').exists()).toBe(true);expect(w.find('.mobile-family').exists()).toBe(false);
});
it('keeps My limited to settings regardless of selected bottom navigation',async()=>{
 const {default:ProfilePage}=await import('../../packages/ui/src/components/ProfilePage.vue');
 const w=mount(ProfilePage,{props:{mobileNavigation:[...defaultNavigation],profileName:'测试',profileUid:'u',profileRoleLabel:'成员',session:null,currentFamily:null,families:[],familyMembers:{},canManageFamily:false,expandedProfileSection:null,expandedFamilyTreeId:'',selectedFamilyId:'',dashboard:null,refreshing:false,ocrStatus:null,aiStatus:null,systemStatus:null}});wrappers.push(w);
 const entries=()=>w.findAll('.settings-menu > template button, .settings-menu .profile-entry').map(b=>b.text());
 const initial=entries();
 expect(initial).toContain('导航设置自定义触屏底部入口与顺序');
 for(const label of ['衣橱','订阅与会员','录入任务','消息通知'])expect(initial).not.toContain(label);
 expect(initial).not.toContain('概览');expect(initial).not.toContain('库存');expect(initial).not.toContain('临期');
 expect(w.text()).not.toContain('全部功能');
 for(const navigation of [['wardrobe','inventory','locations'],['messages','wardrobe','expiry','subscriptions','locations'],['locations'],defaultNavigation]){
  await w.setProps({mobileNavigation:navigation});
  expect(entries()).toEqual(initial);
 }
});
