import { afterEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn()}));
import {request} from '../../packages/ui/src/utils/api';
import LocalAuthGate from '../../packages/ui/src/components/LocalAuthGate.vue';
import LocalAccountPanel from '../../packages/ui/src/components/LocalAccountPanel.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());vi.mocked(request).mockReset();});
async function setup(status:unknown){vi.mocked(request).mockResolvedValueOnce(status);const w=mount(LocalAuthGate,{slots:{default:'<div>库存内容</div>'}});wrappers.push(w);await flushPromises();return w;}
it('does not mount inventory before checking auth, and preserves gateway access',async()=>{
  let resolve!:(value:unknown)=>void;vi.mocked(request).mockImplementationOnce(()=>new Promise(r=>resolve=r));
  const w=mount(LocalAuthGate,{slots:{default:'库存内容'}});wrappers.push(w);expect(w.text()).not.toContain('库存内容');
  resolve({required:false});await flushPromises();expect(w.text()).toContain('库存内容');
});
it('requires changing a temporary password before mounting inventory',async()=>{
  const w=await setup({required:true,configured:true,authenticated:true,mustChangePassword:true});
  expect(w.text()).toContain('修改临时密码');expect(w.text()).not.toContain('库存内容');
  await w.get('[aria-label="当前密码"]').setValue('admin');await w.get('[aria-label="密码"]').setValue('test-password-only');
  await w.get('[aria-label="确认密码"]').setValue('different');await w.get('form').trigger('submit');expect(request).toHaveBeenCalledTimes(1);
  await w.get('[aria-label="确认密码"]').setValue('test-password-only');
  vi.mocked(request).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({required:true,configured:true,authenticated:true});
  await w.get('form').trigger('submit');await flushPromises();expect(w.text()).toContain('库存内容');
  expect(vi.mocked(request).mock.calls[1][0]).toBe('auth/password');
});
it('keeps login errors visible and hides inventory when the session expires',async()=>{
  const w=await setup({required:true,configured:true,authenticated:false});
  await w.get('[aria-label="用户名"]').setValue('admin');await w.get('[aria-label="密码"]').setValue('wrong');
  vi.mocked(request).mockRejectedValueOnce(new Error('用户名或密码错误'));await w.get('form').trigger('submit');await flushPromises();
  expect(w.get('[role="alert"]').text()).toContain('用户名或密码错误');expect(w.text()).not.toContain('库存内容');
  vi.mocked(request).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({required:true,configured:true,authenticated:true});
  await w.get('form').trigger('submit');await flushPromises();expect(w.text()).toContain('库存内容');
  vi.mocked(request).mockResolvedValueOnce({required:true,configured:true,authenticated:false});window.dispatchEvent(new Event('family-stock-session-expired'));await flushPromises();
  expect(w.text()).not.toContain('库存内容');expect(w.text()).toContain('登录家藏');
});
it('offers password changes only in standalone mode and clears secret inputs after success',async()=>{
  vi.mocked(request).mockResolvedValueOnce({required:true});const w=mount(LocalAccountPanel);wrappers.push(w);await flushPromises();
  await w.findAll('button')[0].trigger('click');await w.get('[aria-label="当前密码"]').setValue('old-password');
  await w.get('[aria-label="新密码"]').setValue('new-password-123');await w.get('[aria-label="确认新密码"]').setValue('new-password-123');
  vi.mocked(request).mockResolvedValueOnce({ok:true});await w.get('.password-form').trigger('submit');await flushPromises();
  expect(w.find('.password-form').exists()).toBe(false);expect(w.text()).toContain('密码已更新');
  await w.findAll('button')[0].trigger('click');expect((w.get('[aria-label="当前密码"]').element as HTMLInputElement).value).toBe('');
});
