import {afterEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
import {request} from '../../packages/ui/src/utils/api';
import LocalAccountsManager from '../../packages/ui/src/components/LocalAccountsManager.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();});
const data=()=>({total:2,page:1,pageSize:10,accounts:[{userId:'local-owner',username:'admin',displayName:'管理员',isAdmin:true,disabled:false,mustChangePassword:false,families:[{familyId:'family',role:'owner'}]},{userId:'user-alice',username:'alice',displayName:'小明',isAdmin:false,disabled:false,mustChangePassword:true,families:[]}],families:[{id:'family',name:'我的家庭',ownerUserId:'local-owner'}]});
async function setup(){vi.mocked(request).mockResolvedValueOnce(data());const w=mount(LocalAccountsManager,{global:{stubs:{Teleport:true}}});wrappers.push(w);await flushPromises();return w;}
const body=()=>JSON.parse(String(vi.mocked(request).mock.calls.at(-2)?.[1]?.body));
it('creates ordinary accounts with no caller-controlled administrator privileges',async()=>{
 const w=await setup();await w.get('.accounts-heading button').trigger('click');await w.get('[aria-label="新账号用户名"]').setValue('bob');await w.get('[aria-label="新账号显示名称"]').setValue('小红');
 vi.mocked(request).mockResolvedValueOnce({temporaryPassword:'admin'}).mockResolvedValueOnce(data());await w.get('.account-editor').trigger('submit');await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toBe('auth/accounts');expect(body()).toEqual({username:'bob',displayName:'小红',families:[]});expect(w.text()).toContain('临时密码为 admin');
});
it('saves family permissions against the stable user ID and chosen role',async()=>{
 const w=await setup();await w.get('[aria-label="编辑账号 alice"]').trigger('click');
 w.findAllComponents(FormSelect).at(-1)!.vm.$emit('update:modelValue','member');await flushPromises();
 vi.mocked(request).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce(data());await w.get('.account-editor').trigger('submit');await flushPromises();
 expect(vi.mocked(request).mock.calls[1][0]).toBe('auth/account-action');expect(body()).toEqual({action:'profile',username:'alice',displayName:'小明',userId:'user-alice',families:[{familyId:'family',role:'member'}]});
});
it('requires explicit confirmation before resetting passwords or deleting identities',async()=>{
 const w=await setup();await w.get('[aria-label="更多操作 alice"]').trigger('click');await w.get('[aria-label="重置密码 alice"]').trigger('click');expect(request).toHaveBeenCalledTimes(1);expect(w.text()).toContain('原登录会话和 Agent 授权会撤销');
 vi.mocked(request).mockResolvedValueOnce({temporaryPassword:'admin'}).mockResolvedValueOnce(data());await w.get('.account-editor').trigger('submit');await flushPromises();expect(body()).toMatchObject({action:'reset',userId:'user-alice'});
 await w.get('[aria-label="更多操作 alice"]').trigger('click');await w.get('[aria-label="删除账号 alice"]').trigger('click');const submit=w.get('.account-editor button[type="submit"]');expect(submit.attributes('disabled')).toBeDefined();
 await w.get('[aria-label="删除账号确认用户名"]').setValue('wrong');expect(submit.attributes('disabled')).toBeDefined();
 await w.get('[aria-label="删除账号确认用户名"]').setValue('alice');expect(w.get('.account-editor button[type="submit"]').attributes('disabled')).toBeUndefined();
 vi.mocked(request).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce(data());await w.get('.account-editor').trigger('submit');await flushPromises();expect(body()).toMatchObject({action:'delete',userId:'user-alice',confirmation:'alice'});
});
it('never offers disabling/deleting the administrator and retains edits on validation errors',async()=>{
 const w=await setup();expect(w.find('[aria-label="删除账号 admin"]').exists()).toBe(false);expect(w.find('[aria-label="停用账号 admin"]').exists()).toBe(false);
 await w.get('[aria-label="编辑账号 alice"]').trigger('click');await w.get('[aria-label="编辑用户名"]').setValue('renamed');
 vi.mocked(request).mockRejectedValueOnce(new Error('用户名已存在'));await w.get('.account-editor').trigger('submit');await flushPromises();expect(w.text()).toContain('用户名已存在');expect((w.get('[aria-label="编辑用户名"]').element as HTMLInputElement).value).toBe('renamed');
});

it('filters by name and status without exposing more actions until requested',async()=>{
 const w=await setup();expect(w.find('[aria-label="重置密码 alice"]').exists()).toBe(false);
 vi.mocked(request).mockResolvedValueOnce({...data(),accounts:[data().accounts[1]],total:1});await w.get('[aria-label="搜索账号"]').setValue('小明');await flushPromises();expect(w.findAll('.account-row')).toHaveLength(1);expect(w.get('.account-row').text()).toContain('alice');
 vi.mocked(request).mockResolvedValueOnce({...data(),accounts:[],total:0});w.findComponent(FormSelect).vm.$emit('update:modelValue','disabled');await flushPromises();expect(w.findAll('.account-row')).toHaveLength(0);
});
