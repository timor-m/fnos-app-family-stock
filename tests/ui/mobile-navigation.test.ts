import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import {defaultNavigation,normalizeNavigation,readNavigation,saveNavigation,navigationStorageKey} from '../../packages/ui/src/utils/mobile-navigation';
import NavigationSettings from '../../packages/ui/src/components/NavigationSettings.vue';
import AppShell from '../../packages/ui/src/layouts/AppShell.vue';
import GlobalSearch from '../../packages/ui/src/components/GlobalSearch.vue';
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
 await w.get('[aria-label="移除概览"]').trigger('click');await w.get('[aria-label="添加费用统计"]').trigger('click');expect(w.props('modelValue')).toEqual(['inventory','wardrobe','expiry','expenses','locations']);
 expect(w.get('[aria-label="添加订阅与会员"]').attributes('disabled')).toBeDefined();expect(w.find('[aria-label="移除我的"]').exists()).toBe(false);
 expect(w.text()).not.toContain('录入任务');
 await w.get('[aria-label="上移临期"]').trigger('click');expect(w.props('modelValue')).toEqual(['inventory','expiry','wardrobe','expenses','locations']);
 await w.findAll('button').find(b=>b.text()==='恢复默认')!.trigger('click');expect(w.props('modelValue')).toEqual(defaultNavigation);
 await w.get('[aria-label="移除概览"]').trigger('click');expect(w.props('modelValue')).toEqual(['inventory','wardrobe','locations']);
 await w.findAll('button').find(b=>b.text()==='恢复默认')!.trigger('click');expect(w.props('modelValue')).toEqual(defaultNavigation);
});
it('renders configured destinations, keeps add separate and routes hidden pages without a false active tab',async()=>{
 const navigate=vi.fn();
 const w=mount(AppShell,{props:{activeView:'overview',families:[],selectedFamilyId:'',currentFamily:null,selectedLocationId:'',dashboard:null,serverOnline:true,showMobileFamilySwitcher:false},attrs:{onNavigate:navigate},global:{stubs:{GlobalSearch:true,FormSelect:true}}});wrappers.push(w);
 const nav=w.get('[aria-label="移动端导航"]');
 expect(nav.findAll(':scope > button').map(b=>b.text())).toEqual(['概览','库存','衣橱','我的']);
 await w.setProps({mobileNavigation:['wardrobe','expiry','subscriptions','inventory','locations'],activeView:'wardrobe'});
 await flushPromises();
 const configuredNav=w.get('[aria-label="移动端导航"]');
 expect(configuredNav.findAll(':scope > button').map(b=>b.text())).toEqual(['衣橱','临期','订阅','库存','我的']);
 await configuredNav.findAll('button').find(b=>b.text()==='临期')!.trigger('click');expect(navigate).toHaveBeenLastCalledWith('expiry');
 expect(configuredNav.findAll('.mobile-add')).toHaveLength(1);
 await w.setProps({activeView:'messages'});await flushPromises();expect(w.get('[aria-label="移动端导航"]').findAll('button.active')).toHaveLength(0);
});
it('shows the family selector instead of search on My and keeps search on inventory',async()=>{
 const w=mount(AppShell,{props:{activeView:'locations',families:[],selectedFamilyId:'family-a',currentFamily:null,selectedLocationId:'',dashboard:null,serverOnline:true,showMobileFamilySwitcher:true},global:{stubs:{GlobalSearch:true,FormSelect:true}}});wrappers.push(w);
 expect(w.findComponent(GlobalSearch).exists()).toBe(false);expect(w.findComponent('.mobile-family').props('ariaLabel')).toBe('选择当前家庭');
 await w.setProps({activeView:'inventory',showMobileFamilySwitcher:false});await flushPromises();expect(w.findComponent(GlobalSearch).exists()).toBe(true);expect(w.find('.mobile-family').exists()).toBe(false);
});
it('keeps settings and the permanent certificate entry independent of bottom navigation',async()=>{
 const {default:ProfilePage}=await import('../../packages/ui/src/components/ProfilePage.vue');
 const w=mount(ProfilePage,{props:{mobileNavigation:[...defaultNavigation],profileName:'测试',profileUid:'u',profileRoleLabel:'成员',session:null,currentFamily:null,families:[],familyMembers:{},canManageFamily:false,expandedProfileSection:null,expandedFamilyTreeId:'',selectedFamilyId:'',dashboard:null,refreshing:false,ocrStatus:null,aiStatus:null,systemStatus:null}});wrappers.push(w);
 const entries=()=>w.findAll('.settings-menu > template button, .settings-menu .profile-entry').map(b=>b.text());
 const initial=entries();
 expect(initial).toContain('导航设置自定义触屏底部入口与顺序');
 for(const label of ['衣橱','订阅与会员','录入任务','消息通知'])expect(initial).not.toContain(label);
 expect(initial).not.toContain('概览');expect(initial).not.toContain('库存');expect(initial).not.toContain('临期');
 expect(w.text()).not.toContain('全部功能');
 const familyEntries=w.findAll('[aria-label="家庭资料"] .profile-entry');
 expect(familyEntries.map(entry=>entry.get('strong').text())).toEqual(['家庭分组','家庭证照']);
 expect(w.get('[aria-label="我的配置"]').text()).not.toContain('家庭分组');
 await familyEntries[0].trigger('click');expect(w.emitted('toggle-profile-section')?.[0]).toEqual(['family']);
 await familyEntries[1].trigger('click');expect(w.emitted('open-documents')).toHaveLength(1);
 for(const navigation of [['wardrobe','inventory','locations'],['messages','wardrobe','expiry','subscriptions','locations'],['locations'],defaultNavigation]){
  await w.setProps({mobileNavigation:navigation});
  expect(entries()).toEqual(initial);
 }
});

it('offers certificates in custom navigation and routes the desktop and mobile entries',async()=>{
 const w=mount(AppShell,{props:{activeView:'documents',mobileNavigation:['documents','inventory','locations'],families:[],selectedFamilyId:'',currentFamily:null,selectedLocationId:'',dashboard:null,serverOnline:true,showMobileFamilySwitcher:false},global:{stubs:{GlobalSearch:true,FormSelect:true}}});wrappers.push(w);
 const desktop=w.get('[aria-label="主要导航"]');expect(desktop.findAll('button').map(b=>b.get('span').text())).toEqual(['概览','库存','临期','衣橱','家庭证照','订阅与会员','费用统计','我的']);
 const mobile=w.get('[aria-label="移动端导航"]');const entry=mobile.findAll('button').find(b=>b.text()==='家庭证照')!;expect(entry.classes()).toContain('active');await entry.trigger('click');expect(w.emitted('navigate')?.[0]).toEqual(['documents']);
});
