import {afterEach,expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import ProfilePage from '../../packages/ui/src/components/ProfilePage.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>wrappers.splice(0).forEach(w=>w.unmount()));
const family=(id:string,role='owner')=>({id,name:id,role,memberCount:2,locations:[{id:id+'-room',name:id+'家中',nodeName:id+'家中',parentId:null,kind:'home',isDefault:true,storagePlaces:[]},{id:id+'-shelf',parentId:id+'-room',name:id+'家中 / '+id+'柜子',nodeName:id+'柜子',kind:'home',isDefault:false,storagePlaces:[]}]});
function setup(role='owner'){
 const a=family('家庭A'),b=family('家庭B',role);
 const w=mount(ProfilePage,{props:{mobileNavigation:[],profileName:'用户',profileUid:'user',profileRoleLabel:'成员',session:{authenticated:true,uid:'user',username:'用户',isAdmin:false},currentFamily:a,families:[a,b],familyMembers:{},canManageFamily:true,expandedProfileSection:'family',expandedFamilyTreeId:b.id,selectedFamilyId:a.id,dashboard:null,refreshing:false,ocrStatus:null,aiStatus:null,systemStatus:null} as any});wrappers.push(w);return w;
}
it('merges settings entries and places locations under the expanded family',async()=>{
 const w=setup();await w.setProps({expandedProfileSection:null});
 expect(w.findAll('.profile-entry strong').map(e=>e.text())).toContain('家庭分组');expect(w.text()).not.toContain('房屋地点与存放位置');
 await w.setProps({expandedProfileSection:'family'});
 await w.findAll('[role=tab]').find(b=>b.text().startsWith('地点与位置'))!.trigger('click');
 expect(w.get('.family-locations').text()).toContain('家庭B家中');expect(w.get('.family-locations').text()).not.toContain('家庭A家中');
 await w.findAll('button').find(b=>b.text()==='新增位置')!.trigger('click');
 expect(w.emitted('open-management')?.[0]).toEqual(['create-location',{id:'',name:'',parentName:undefined,familyId:'家庭B'}]);
 await w.get('[aria-label="编辑 家庭B柜子"]').trigger('click');expect((w.emitted('open-management')?.[1]?.[1] as any).familyId).toBe('家庭B');
});
it('keeps family members able to view places without management controls',async()=>{
 const w=setup('member');await w.findAll('[role=tab]').find(b=>b.text().startsWith('地点与位置'))!.trigger('click');
 expect(w.text()).toContain('家庭B家中');expect(w.get('.family-locations').findAll('[aria-label^="编辑"]')).toHaveLength(0);expect(w.get('.family-locations').findAll('[aria-label^="删除"]')).toHaveLength(0);
});

it('collapses child locations while retaining the parent',async()=>{const w=setup();await w.findAll('[role=tab]').find(b=>b.text().startsWith('地点与位置'))!.trigger('click');expect(w.text()).toContain('家庭B柜子');await w.get('[aria-label="收起 家庭B家中"]').trigger('click');expect(w.text()).not.toContain('家庭B柜子');await w.get('[aria-label="展开 家庭B家中"]').trigger('click');expect(w.text()).toContain('家庭B柜子');});
