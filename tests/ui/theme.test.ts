import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mount} from '@vue/test-utils';
import ProfilePage from '../../packages/ui/src/components/ProfilePage.vue';
import {initializeTheme,useTheme} from '../../packages/ui/src/composables/useTheme';
import {defaultNavigation} from '../../packages/ui/src/utils/mobile-navigation';
const wrappers:ReturnType<typeof mount>[]=[];
beforeEach(()=>{localStorage.clear();initializeTheme();});
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.restoreAllMocks();vi.unstubAllGlobals();localStorage.clear();initializeTheme();document.head.querySelector('meta[name="theme-color"]')?.remove();});
function profile(){const w=mount(ProfilePage,{props:{mobileNavigation:[...defaultNavigation],profileName:'成员',profileUid:'member',profileRoleLabel:'普通成员',session:{authenticated:true,uid:'member',username:'成员',isAdmin:false},currentFamily:null,families:[],familyMembers:{},canManageFamily:false,expandedProfileSection:null,expandedFamilyTreeId:'',selectedFamilyId:'',dashboard:null,refreshing:false,ocrStatus:null,aiStatus:null,systemStatus:null}});wrappers.push(w);return w;}
it('lets ordinary members switch themes from the profile card and keeps the theme after remounting',async()=>{
 const w=profile();const entries=w.findAll('.profile-entry').map(e=>e.text());
 const toggle=w.get('.profile-card [aria-label="切换为暗黑模式"]');expect(toggle.attributes('aria-pressed')).toBe('false');
 await toggle.trigger('click');expect(document.documentElement.dataset.theme).toBe('dark');expect(localStorage.getItem('family-stock:theme')).toBe('dark');
 expect(w.get('[aria-label="切换为明亮模式"]').attributes('aria-pressed')).toBe('true');expect(w.findAll('.profile-entry').map(e=>e.text())).toEqual(entries);
 w.unmount();const next=profile();expect(next.get('[aria-label="切换为明亮模式"]').exists()).toBe(true);
 await next.get('[aria-label="切换为明亮模式"]').trigger('click');expect(document.documentElement.dataset.theme).toBe('light');expect(localStorage.getItem('family-stock:theme')).toBe('light');
 await next.setProps({expandedProfileSection:'navigation'});expect(next.find('.profile-theme-toggle').exists()).toBe(false);
});
it('restores saved preferences on startup and updates the browser theme color',()=>{
 const meta=document.createElement('meta');meta.name='theme-color';document.head.append(meta);
 localStorage.setItem('family-stock:theme','dark');initializeTheme();expect(useTheme().theme.value).toBe('dark');expect(meta.content).toBe('#151b18');
 localStorage.setItem('family-stock:theme','invalid');initializeTheme();expect(useTheme().theme.value).toBe('light');expect(meta.content).toBe('#f3f4f0');
});
it('still switches when storage is blocked and safely starts in light mode if preferences cannot be read',()=>{
 vi.stubGlobal('localStorage',{setItem(){throw Error('blocked');},getItem(){throw Error('blocked');}});
 expect(()=>useTheme().toggleTheme()).not.toThrow();expect(document.documentElement.dataset.theme).toBe('dark');
 expect(()=>initializeTheme()).not.toThrow();expect(document.documentElement.dataset.theme).toBe('light');
});
