import { afterEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
vi.mock('../../packages/ui/src/utils/api', () => ({ request: vi.fn() }));
import { request } from '../../packages/ui/src/utils/api';
import PushSettingsPanel from '../../packages/ui/src/components/PushSettingsPanel.vue';
import FormSelect from '../../packages/ui/src/components/form/FormSelect.vue';

const wrappers: ReturnType<typeof mount>[] = [];
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); vi.mocked(request).mockReset(); });
const settings = () => ({
  enabled: true, channel: 'ntfy', webhookConfigured: false, webhookUrlMask: '',
  ntfyServerUrl: 'https://ntfy.example/', ntfyTopic: 'family_stock', ntfyTokenConfigured: true, ntfyConfigured: true,
  schedule: 'daily', weekday: 1, sendHour: 9, expiringDays: 14, familyIds: [],
  includeLowStock: true, onlyWhenNonEmpty: true, lastSentAt: null, lastStatus: 'idle', lastMessage: null
});
async function setup() {
  vi.mocked(request).mockResolvedValueOnce(settings());
  const router = createRouter({ history: createMemoryHistory(), routes: [{path:'/', component:PushSettingsPanel}] });
  await router.push('/'); await router.isReady();
  const w = mount({template:'<RouterView/>'}, {global:{plugins:[router]}});
  wrappers.push(w); await flushPromises(); return w;
}
function lastBody() { return JSON.parse(String(vi.mocked(request).mock.calls.at(-1)?.[1]?.body)); }
it('tests unsaved ntfy inputs and preserves encrypted-token placeholders', async () => {
  const w = await setup();
  expect(w.get('[aria-label="ntfy Token"]').element.value).toBe('');
  expect(w.get('[aria-label="ntfy Token"]').attributes('placeholder')).toContain('留空保持不变');
  expect(w.text()).not.toContain('Webhook / 推送地址');
  await w.get('[aria-label="ntfy 服务地址"]').setValue('https://draft.example/');
  await w.get('[aria-label="ntfy Topic"]').setValue('draft_topic');
  await w.get('[aria-label="ntfy Token"]').setValue('test-only-token');
  vi.mocked(request).mockResolvedValueOnce({title:'测试摘要'});
  await w.get('.push-actions button').trigger('click'); await flushPromises();
  expect(vi.mocked(request).mock.calls.at(-1)?.[0]).toBe('notifications/push/test');
  expect(lastBody()).toMatchObject({channel:'ntfy',ntfyServerUrl:'https://draft.example/',ntfyTopic:'draft_topic',ntfyToken:'test-only-token'});
  expect(lastBody()).not.toHaveProperty('webhookUrl');
  expect(w.get('[aria-label="ntfy Token"]').element.value).toBe('test-only-token');
  expect(w.text()).toContain('测试推送已发送');
});
it('keeps token input on save failure and clears it only after successful save', async () => {
  const w = await setup(); await w.get('[aria-label="ntfy Token"]').setValue('replacement');
  vi.mocked(request).mockRejectedValueOnce(new Error('保存失败'));
  await w.get('form').trigger('submit'); await flushPromises();
  expect(w.get('[aria-label="ntfy Token"]').element.value).toBe('replacement');
  vi.mocked(request).mockResolvedValueOnce(settings());
  await w.get('form').trigger('submit'); await flushPromises();
  expect(lastBody().ntfyToken).toBe('replacement');
  expect(w.get('[aria-label="ntfy Token"]').element.value).toBe('');
  vi.mocked(request).mockResolvedValueOnce(settings());
  await w.get('form').trigger('submit'); await flushPromises();
  expect(lastBody()).not.toHaveProperty('ntfyToken');
  expect(lastBody().clearNtfyToken).toBe(false);
});
it('supports explicitly clearing a saved token', async () => {
  const w = await setup(); await w.get('.span-2 .push-checkbox input').setValue(true);
  expect(w.get('[aria-label="ntfy Token"]').attributes('disabled')).toBeDefined();
  vi.mocked(request).mockResolvedValueOnce({...settings(),ntfyTokenConfigured:false});
  await w.get('form').trigger('submit'); await flushPromises();
  expect(lastBody().clearNtfyToken).toBe(true);
  expect(w.text()).not.toContain('清除已保存的 Token');
});
it('uses saved ntfy configuration for immediate summaries even without a webhook', async () => {
  const w = await setup(); const send = w.findAll('.push-actions button')[1];
  expect(send.attributes('disabled')).toBeUndefined();
  vi.mocked(request).mockResolvedValueOnce({digest:{title:'库存摘要'}}).mockResolvedValueOnce(settings());
  await send.trigger('click'); await flushPromises();
  expect(vi.mocked(request).mock.calls[1]).toEqual(['notifications/push/send-now',{method:'POST',body:'{}'}]);
  expect(w.text()).toContain('摘要已推送：库存摘要');
});
it('never includes ntfy credentials when testing another channel', async () => {
  const w = await setup(); await w.get('[aria-label="ntfy Token"]').setValue('test-only-token');
  w.findAllComponents(FormSelect)[0].vm.$emit('update:modelValue','webhook'); await flushPromises();
  await w.get('input[type="url"]').setValue('https://hook.example/');
  vi.mocked(request).mockResolvedValueOnce({title:'Webhook'});
  await w.get('.push-actions button').trigger('click'); await flushPromises();
  expect(lastBody()).toMatchObject({channel:'webhook',webhookUrl:'https://hook.example/'});
  for (const key of ['ntfyToken','ntfyServerUrl','ntfyTopic','clearNtfyToken']) expect(lastBody()).not.toHaveProperty(key);
});

it('isolates Server酱 and PushPlus inputs and clears the password after saving', async () => {
  const w = await setup();
  const select = async (channel:string) => {
    w.findAllComponents(FormSelect)[0].vm.$emit('update:modelValue',channel);
    await flushPromises();
  };
  await select('serverchan');
  await w.get('[aria-label="Server酱 SendKey"]').setValue('SCTexample');
  vi.mocked(request).mockResolvedValueOnce({title:'测试'});
  await w.get('.push-actions button').trigger('click'); await flushPromises();
  expect(lastBody()).toMatchObject({channel:'serverchan',providerKey:'SCTexample'});
  expect(lastBody()).not.toHaveProperty('webhookUrl');
  await select('pushplus');
  const input=w.get('[aria-label="PushPlus Token"]');
  expect(input.element.value).toBe('');
  await input.setValue('example-token');
  vi.mocked(request).mockResolvedValueOnce({...settings(),channel:'pushplus',pushplusConfigured:true});
  await w.get('form').trigger('submit'); await flushPromises();
  expect(lastBody()).toMatchObject({channel:'pushplus',providerKey:'example-token'});
  expect(input.element.value).toBe('');
  expect(input.attributes('placeholder')).toContain('已加密保存');
});
