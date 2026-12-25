import {loadNext} from './helpers/load-next';
import {afterEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import BackupSettingsPanel from '../../packages/ui/src/components/BackupSettingsPanel.vue';
import ProfilePage from '../../packages/ui/src/components/ProfilePage.vue';
import {request} from '../../packages/ui/src/utils/api';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{for(const wrapper of wrappers.splice(0))wrapper.unmount();vi.useRealTimers();vi.clearAllMocks();});
const manifest={appVersion:'1.0.7',schemaVersion:8,createdAt:'2026-11-29T01:00:00Z',fileCount:5,totalBytes:1024,counts:{families:1,products:2,media_assets:1}};
const empty=()=>({backups:[],running:null,recovery:null,limits:{compressed:2*1024**3,expanded:10*1024**3,files:50000}});
function button(wrapper:ReturnType<typeof mount>,text:string){return wrapper.findAll('button').find(item=>item.text()===text||item.attributes('aria-label')===text)!;}
it('device admins see backup settings but an ordinary family admin does not',()=>{
  const props={profileName:'用户',profileUid:'2000',profileRoleLabel:'管理员',session:{authenticated:true,uid:'2000',username:'用户',isAdmin:false},currentFamily:null,families:[],familyMembers:{},canManageFamily:true,expandedProfileSection:null,expandedFamilyTreeId:'',selectedFamilyId:'',dashboard:null,refreshing:false,ocrStatus:null,aiStatus:null,systemStatus:null};
  const regular=mount(ProfilePage,{props});wrappers.push(regular);expect(regular.text()).not.toContain('备份与恢复');
  const admin=mount(ProfilePage,{props:{...props,session:{...props.session,isAdmin:true}}});wrappers.push(admin);expect(admin.text()).toContain('备份与恢复');
});
it('a denied backup read does not expose export or restore controls',async()=>{
  vi.mocked(request).mockRejectedValue(new Error('仅管理员可以修改应用配置'));
  const wrapper=mount(BackupSettingsPanel);wrappers.push(wrapper);await flushPromises();
  expect(wrapper.get('[role=alert]').text()).toContain('管理员');expect(button(wrapper,'生成完整备份')).toBeUndefined();expect(wrapper.find('input[type=file]').exists()).toBe(false);
});
it('export runs as a polled job and exposes a download only after completion',async()=>{
  vi.useFakeTimers();let exported=false;
  vi.mocked(request).mockImplementation(async(path,init)=>{
    if(path==='backups/export')return {id:'export-job',createdAt:manifest.createdAt,kind:'export',status:'running',phase:'生成快照'};
    if(path==='backups/jobs/export-job'){exported=true;return {id:'export-job',createdAt:manifest.createdAt,kind:'export',status:'complete',phase:'完成',result:{backupId:'backup'}};}
    return {...empty(),backups:exported?[{id:'backup',kind:'manual',bytes:123,createdAt:manifest.createdAt,manifest}]:[]};
  });
  const wrapper=mount(BackupSettingsPanel);wrappers.push(wrapper);await flushPromises();
  await button(wrapper,'生成完整备份').trigger('click');await flushPromises();expect(button(wrapper,'生成完整备份').attributes('disabled')).toBeDefined();
  await vi.advanceTimersByTimeAsync(1000);await flushPromises();expect(wrapper.get('a[download]').attributes('href')).toBe('/api/backups/backup/download');expect(wrapper.text()).toContain('备份包已生成');
});
it('migration requires validation and explicit confirmation, then permits family reassignment',async()=>{
  vi.useFakeTimers();let restored=false;
  const recovery={restoreId:'restore-job',families:[{id:'family',name:'旧家庭',ownerId:'admin',historicalMembers:[{historicalId:'historical-1',sourceId:'1000',name:'原用户',role:'owner'}],members:[{userId:'admin',name:'新管理员',role:'owner'}]}],users:[{id:'admin',name:'新管理员'}]};
  vi.mocked(request).mockImplementation(async(path,init)=>{
    if(path==='backups/validate')return {id:'validate-job',createdAt:manifest.createdAt,kind:'validate',status:'running',phase:'校验中'};
    if(path==='backups/jobs/validate-job')return {id:'validate-job',createdAt:manifest.createdAt,kind:'validate',status:'complete',phase:'完成',result:{validationId:'validated',manifest,sameInstallation:false}};
    if(path==='backups/restore')return {id:'restore-job',createdAt:manifest.createdAt,kind:'restore',status:'running',phase:'恢复中'};
    if(path==='backups/jobs/restore-job'){restored=true;return {id:'restore-job',createdAt:manifest.createdAt,kind:'restore',status:'complete',phase:'完成',result:{reassignmentRequired:true,rollbackBackupId:'rollback'}};}
    if(path==='backups/assign')return {assigned:true};
    return {...empty(),recovery:restored?recovery:null};
  });
  const wrapper=mount(BackupSettingsPanel);wrappers.push(wrapper);await flushPromises();
  const upload=wrapper.get('input[type=file]');Object.defineProperty(upload.element,'files',{value:[new File(['backup'],'data.tar.gz')],configurable:true});await upload.trigger('change');
  await button(wrapper,'上传并校验').trigger('click');await flushPromises();await vi.advanceTimersByTimeAsync(1000);await flushPromises();
  expect(wrapper.text()).toContain('校验通过');expect(wrapper.find('option[value=same]').exists()).toBe(false);
  expect(wrapper.get('.backup-restore-warning').text()).toContain('替换当前数据');
  expect(wrapper.findAll('.backup-restore-warning li')).toHaveLength(3);
  expect(wrapper.get('.backup-restore-warning').text()).toContain('自动回滚');
  expect(button(wrapper,'备份当前数据并恢复').attributes('disabled')).toBeDefined();await wrapper.get('input[autocomplete=off]').setValue('恢复数据');
  await wrapper.get('.backup-preview form').trigger('submit');await flushPromises();
  const restore=vi.mocked(request).mock.calls.find(([path])=>path==='backups/restore')!;expect(JSON.parse(restore[1]!.body as string)).toMatchObject({validationId:'validated',mode:'migration',confirmation:'恢复数据'});
  await vi.advanceTimersByTimeAsync(1000);await flushPromises();expect(wrapper.text()).toContain('迁移数据重新分配');expect(wrapper.text()).toContain('原用户');
  await wrapper.get('input[list=backup-users]').setValue('new-user');await wrapper.get('form.form-grid').trigger('submit');await flushPromises();
  const assignment=vi.mocked(request).mock.calls.find(([path])=>path==='backups/assign')!;expect(JSON.parse(assignment[1]!.body as string)).toMatchObject({familyId:'family',userId:'new-user',role:'member'});
});
it('backup deletion requires its own confirmation and does not restore anything',async()=>{
  vi.mocked(request).mockResolvedValue({...empty(),backups:[{id:'backup',kind:'manual',bytes:123,createdAt:manifest.createdAt,manifest}]});
  const wrapper=mount(BackupSettingsPanel);wrappers.push(wrapper);await flushPromises();await button(wrapper,'删除备份').trigger('click');
  expect(vi.mocked(request).mock.calls.some(([,init])=>init?.method==='DELETE')).toBe(false);
  await button(wrapper,'确认删除').trigger('click');await flushPromises();expect(vi.mocked(request).mock.calls.some(([path,init])=>path==='backups/backup'&&init?.method==='DELETE')).toBe(true);
});
it('Docker recovery chooses real local accounts and offers account management instead of arbitrary IDs',async()=>{
 vi.mocked(request).mockImplementation(async path=>path==='auth/directory'?[{userId:'local_member',username:'alice',displayName:'小明'}]:{...empty(),localAccounts:true,recovery:{restoreId:'restore',families:[{id:'family',name:'旧飞牛家庭',ownerId:'local-owner',historicalMembers:[],members:[]}],users:[{id:'2000',name:'旧飞牛身份'}]}});
 const w=mount(BackupSettingsPanel);wrappers.push(w);await flushPromises();
 expect(w.find('input[list=backup-users]').exists()).toBe(false);expect(w.find('a[href=account]').text()).toBe('管理账号');
 expect(button(w,'分配家庭数据权限').attributes('disabled')).toBeDefined();
 const {default:FormSelect}=await import('../../packages/ui/src/components/form/FormSelect.vue');
 const picker=w.findAllComponents(FormSelect).find(picker=>picker.props('ariaLabel')==='目标本地账号')!;expect(picker.props('options')).toContainEqual({value:'local_member',label:'小明（alice）'});
 picker.vm.$emit('update:modelValue','local_member');await flushPromises();await w.get('form.form-grid').trigger('submit');await flushPromises();
 const assignment=vi.mocked(request).mock.calls.find(([path])=>path==='backups/assign')!;expect(JSON.parse(assignment[1]!.body as string).userId).toBe('local_member');
});

it('paginates backup files and maintenance jobs independently and follows the server after deleting the last page',async()=>{
 let deleted=false;
 vi.mocked(request).mockImplementation(async(path,init)=>{
  if(init?.method==='DELETE'){deleted=true;return {deleted:true};}
  const params=new URL(String(path),'http://local/').searchParams;
  const requested=Number(params.get('page')||1),page=deleted?Math.min(2,requested):requested,jobsPage=Number(params.get('jobsPage')||1);
  return {...empty(),backups:[{id:'backup-'+page,kind:'manual',bytes:123,createdAt:manifest.createdAt,manifest}],recentJobs:[{id:'job-'+jobsPage,createdAt:manifest.createdAt,kind:'export',status:'complete',phase:'维护记录 '+jobsPage}],pagination:{backups:{page,pageSize:20,total:deleted?40:41},jobs:{page:jobsPage,pageSize:20,total:41}}};
 });
 const w=mount(BackupSettingsPanel);wrappers.push(w);await flushPromises();
 const files=()=>w.get('[aria-label="备份文件分页"]'),jobs=()=>w.get('[aria-label="维护任务分页"]');
 await loadNext(w,'备份文件分页');await flushPromises();
 await loadNext(w,'备份文件分页');await flushPromises();
 expect(w.findAll('a[download]').map(link=>link.attributes('href'))).toEqual([1,2,3].map(page=>`/api/backups/backup-${page}/download`));
 await loadNext(w,'维护任务分页');await flushPromises();
 expect(vi.mocked(request).mock.calls.some(([url])=>String(url).includes('page=3')&&String(url).includes('jobsPage=2'))).toBe(true);expect(w.text()).toContain('维护记录 2');
 await w.findAll('button').filter(b=>b.attributes('aria-label')==='删除备份').at(-1)!.trigger('click');await button(w,'确认删除').trigger('click');await flushPromises();
 expect(w.findAll('a[download]').map(link=>link.attributes('href'))).toEqual([1,2].map(page=>`/api/backups/backup-${page}/download`));expect(files().text()).toContain('已全部加载');expect(jobs().text()).toContain('向下滚动加载更多');expect(w.text()).toContain('维护记录 1');expect(w.text()).toContain('维护记录 2');
});
it('assigns a migrated wardrobe independently of families and removes the completed assignment form',async()=>{
 let assigned=false;
 vi.mocked(request).mockImplementation(async(path,init)=>{
  if(path==='auth/directory')return [{userId:'local_member',username:'alice',displayName:'小明'}];
  if(path==='backups/assign'){assigned=true;return {assigned:true};}
  return {...empty(),localAccounts:true,recovery:{restoreId:'restore',families:[],users:[],wardrobes:[{id:'private-profile',name:'旧衣橱',ownerName:assigned?'小明':'原持有人',pending:!assigned}]}};
 });
 const w=mount(BackupSettingsPanel);wrappers.push(w);await flushPromises();expect(w.text()).toContain('个人衣橱重新分配');expect(w.text()).not.toContain('迁移数据重新分配');
 const {default:FormSelect}=await import('../../packages/ui/src/components/form/FormSelect.vue');
 w.findAllComponents(FormSelect).find(p=>p.props('ariaLabel')==='衣橱新持有人')!.vm.$emit('update:modelValue','local_member');await flushPromises();
 await w.get('form.backup-assignment').trigger('submit');await flushPromises();
 const call=vi.mocked(request).mock.calls.find(([path])=>path==='backups/assign')!;expect(JSON.parse(String(call[1]?.body))).toEqual({wardrobeProfileId:'private-profile',userId:'local_member',displayName:''});
 expect(w.text()).toContain('当前持有人：小明');expect(w.find('form.backup-assignment').exists()).toBe(false);
});

it('requires a deliberate new owner for an isolated certificate profile after migration',async()=>{
 let assigned=false;
 vi.mocked(request).mockImplementation(async(path,init)=>{
  if(path==='backups/assign'){assigned=true;return {assigned:true};}
  return {...empty(),recovery:{restoreId:'restore',families:[],users:[],documentProfiles:[{id:'person',name:'孩子',ownerName:assigned?'新持有人':'原所有者',pending:!assigned}]}};
 });
 const wrapper=mount(BackupSettingsPanel);wrappers.push(wrapper);await flushPromises();expect(wrapper.text()).toContain('证照档案重新分配');expect(wrapper.text()).toContain('待分配');
 const form=wrapper.findAll('form').find(f=>f.text().includes('分配证照档案'))!;await form.get('input[maxlength="128"]').setValue('new-owner');await form.trigger('submit');await flushPromises();
 const call=vi.mocked(request).mock.calls.find(([path])=>path==='backups/assign')!;expect(JSON.parse(String(call[1]?.body))).toMatchObject({documentProfileId:'person',userId:'new-owner'});expect(wrapper.text()).toContain('已分配');expect(wrapper.text()).not.toContain('待分配证照档案');
});
