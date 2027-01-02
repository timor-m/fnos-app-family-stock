import {vi,afterEach,expect,it} from 'vitest';
import {mount} from '@vue/test-utils';
import ProfilePage from '../../packages/ui/src/components/ProfilePage.vue';
import {defaultNavigation} from '../../packages/ui/src/utils/mobile-navigation';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>wrappers.splice(0).forEach(w=>w.unmount()));
function setup(isAdmin=false,canManageFamily=false){
 const w=mount(ProfilePage,{props:{mobileNavigation:[...defaultNavigation],profileName:'用户',profileUid:'user',profileRoleLabel:'成员',session:{authenticated:true,uid:'user',username:'用户',isAdmin,authMode:'local'},currentFamily:null,families:[],familyMembers:{},canManageFamily,expandedProfileSection:null,expandedFamilyTreeId:'',selectedFamilyId:'',dashboard:null,refreshing:false,ocrStatus:null,aiStatus:null,systemStatus:null},global:{stubs:{RuntimeStatusPanel:true,AgentAccessPanel:true,AgentCallLogsPanel:true}}});wrappers.push(w);return w;
}
it('hides runtime and Agent entries for members and family admins while preserving ordinary settings',()=>{
 for(const familyAdmin of [false,true]){
  const w=setup(false,familyAdmin),entries=w.findAll('.profile-entry strong').map(e=>e.text());
  expect(entries).not.toContain('运行状态');expect(entries).not.toContain('Agent 接入');
  for(const name of ['导航设置','账号安全','家庭分组','反馈与进度','关于'])expect(entries).toContain(name);
 }
});
it('blocks member access to runtime, Agent settings and call logs through direct sections',async()=>{
 const w=setup(false,true);
 for(const section of ['runtime','agent','agentLogs'] as const){
  await w.setProps({expandedProfileSection:section});
  expect(w.get('[role=status]').text()).toContain('仅应用管理员');
  expect(w.find('runtime-status-panel-stub, agent-access-panel-stub, agent-call-logs-panel-stub').exists()).toBe(false);
 }
});
it('keeps admin entries and sections available and removes panels when admin access is lost',async()=>{
 const w=setup(true);expect(w.text()).toContain('运行状态');expect(w.text()).toContain('Agent 接入');
 for(const [section,selector] of [['runtime','runtime-status-panel-stub'],['agent','agent-access-panel-stub'],['agentLogs','agent-call-logs-panel-stub']] as const){
  await w.setProps({expandedProfileSection:section});expect(w.find(selector).exists()).toBe(true);
 }
 await w.setProps({session:{authenticated:true,uid:'member',username:'普通用户',isAdmin:false,authMode:'local'}});
 expect(w.find('agent-call-logs-panel-stub').exists()).toBe(false);expect(w.get('[role=status]').text()).toContain('仅应用管理员');
});
it('preserves the local development owner fallback',async()=>{
 const w=setup();await w.setProps({session:{authenticated:false,uid:'local-owner',username:'本地用户',isAdmin:false,authMode:'development'}});
 expect(w.text()).toContain('运行状态');expect(w.text()).toContain('Agent 接入');
});
it('shows the actual gateway UID and copies it independently of the display name',async()=>{
 const w=setup();
 expect(w.find('.profile-uid').exists()).toBe(false);
 const copy=vi.spyOn(await import('../../packages/ui/src/utils/clipboard'),'copyTextToClipboard').mockResolvedValue(true);
 try{
  await w.setProps({profileUid:'1002',session:{authenticated:true,uid:'1002',username:'name',isAdmin:false,authMode:'gateway'}});
  expect(w.get('.profile-uid').text()).toContain('1002');
  await w.get('[aria-label="复制飞牛 UID"]').trigger('click');
  expect(copy).toHaveBeenCalledWith('1002');
 }finally{copy.mockRestore();}
});
