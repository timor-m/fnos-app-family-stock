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
async function setup(initial = settings()) {
  vi.mocked(request).mockResolvedValueOnce(initial);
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

it('runs QQ verification inline without replacing the saved channel or forwarding its credentials',async()=>{
  const w=await setup();
  const select=()=>w.getComponent(FormSelect);
  await w.get('[aria-label="ntfy Topic"]').setValue('keep-draft');
  vi.mocked(request).mockResolvedValueOnce({id:'scanning'})
    .mockResolvedValueOnce({busy:true,qrImage:'data:image/gif;base64,AAAA',result:'等待扫码'})
    .mockResolvedValueOnce({});
  select().vm.$emit('update:modelValue','qqbot');
  await flushPromises();
  expect(w.get('button[type=submit]').attributes('disabled')).toBeDefined();
  expect(w.find('[aria-label="QQ AppID"]').exists()).toBe(false);
  expect(w.get('.qq-scan img').attributes('src')).toContain('data:image/gif');
  expect(JSON.parse(String(vi.mocked(request).mock.calls[1][1]?.body))).toEqual({action:'scan',environment:'sandbox',scope:'c2c'});
  await w.get('.qq-modes button:last-child').trigger('click');
  expect(lastBody()).toEqual({action:'clear',id:'scanning'});
  vi.mocked(request).mockClear();
  await w.get('[aria-label="QQ AppID"]').setValue('123456');
  await w.get('[aria-label="QQ AppSecret"]').setValue('qq-test-only');
  await w.get('form').trigger('submit');
  expect(vi.mocked(request)).toHaveBeenCalledTimes(0);
  vi.mocked(request).mockResolvedValueOnce({id:'session'})
    .mockResolvedValueOnce({busy:false,verified:true,result:'机器人连接验证通过'});
  await w.get('.qq-row button').trigger('click');
  await flushPromises();
  const [path,init]=vi.mocked(request).mock.calls[0];
  expect(path).toBe('notifications/push/qqbot');
  expect(JSON.parse(String(init?.body))).toEqual({action:'connect',appId:'123456',appSecret:'qq-test-only',scope:'c2c',environment:'sandbox'});
  expect(w.find('[aria-label="QQ AppSecret"]').exists()).toBe(false);
  expect(w.text()).toContain('生成绑定码');
  expect(w.text()).not.toContain('发送测试消息');
  vi.mocked(request).mockResolvedValueOnce({id:'session'})
    .mockResolvedValueOnce({busy:true,verified:true,result:'已收到 QQ 消息，但绑定码不匹配',codeText:'绑定 abc123',remainingSeconds:288})
    .mockResolvedValueOnce({busy:false,verified:true,bound:true,result:'绑定成功'});
  await w.get('.qq-row button').trigger('click');
  await flushPromises();
  expect(w.text()).toContain('绑定码不匹配');
  expect(w.text()).toContain('剩余 288 秒');
  expect(w.get('code').text()).toBe('绑定 abc123');
  await vi.waitFor(()=>expect(w.text()).toContain('绑定成功'),{timeout:2500});
  expect(w.text()).toContain('发送测试消息');
  expect(w.find('code').exists()).toBe(false);
  vi.mocked(request).mockResolvedValueOnce({});  select().vm.$emit('update:modelValue','ntfy');
  await flushPromises();
  expect(lastBody()).toEqual({action:'clear',id:'session'});
  expect(w.get('[aria-label="ntfy Topic"]').element.value).toBe('keep-draft');
  expect(w.text()).toContain('保存推送配置');
  expect(JSON.stringify(vi.mocked(request).mock.calls.slice(2))).not.toContain('qq-test-only');
});

it('defaults to QR authorization and unlocks the push test after automatic private binding', async()=>{
  const w=await setup();
  vi.mocked(request).mockResolvedValueOnce({id:'qr'})
    .mockResolvedValueOnce({result:'已自动绑定扫码账号的 QQ 私聊',verified:true,bound:true,busy:false})
    .mockResolvedValueOnce({});
  w.getComponent(FormSelect).vm.$emit('update:modelValue','qqbot');
  await flushPromises();
  expect(w.get('.qq-badge').text()).toContain('已绑定');
  expect(w.text()).toContain('已自动绑定');
  expect(w.text()).toContain('发送测试消息');
  expect(w.find('[aria-label="QQ AppSecret"]').exists()).toBe(false);
  expect(w.find('code').exists()).toBe(false);
  expect(vi.mocked(request).mock.calls.slice(1).map(([,init])=>JSON.parse(String(init?.body)).action)).toEqual(['scan','status']);
});

it('shows the immediate cooldown without blocking cross-day validation',async()=>{
  const w=await setup();
  vi.mocked(request).mockResolvedValueOnce({id:'qr'})
    .mockResolvedValueOnce({verified:true,bound:true,busy:false,immediateWaitMs:60000})
    .mockResolvedValueOnce({});
  vi.useFakeTimers();
  try {
    w.getComponent(FormSelect).vm.$emit('update:modelValue','qqbot');
    await flushPromises();
    const send=()=>w.get('.qq-row .primary-button');
    expect(send().text()).toBe('60 秒后可重试');
    expect(send().attributes('disabled')).toBeDefined();
    const stage=()=>w.findAllComponents(FormSelect).find(c=>c.props('ariaLabel')==='主动推送测试时间')!;
    stage().vm.$emit('update:modelValue','daily');
    await flushPromises();
    expect(send().attributes('disabled')).toBeUndefined();
    stage().vm.$emit('update:modelValue','immediate');
    await vi.advanceTimersByTimeAsync(59000);
    expect(send().text()).toBe('1 秒后可重试');
    await vi.advanceTimersByTimeAsync(1000);
    expect(send().attributes('disabled')).toBeUndefined();
    expect(send().text()).toBe('发送测试消息');
  } finally {vi.useRealTimers();}
});

it('saves the bound session and reopens the saved connection without another scan', async()=>{
  const saved={...settings(),channel:'qqbot',qqbot:{appIdSuffix:'1234',scope:'c2c',environment:'sandbox',boundAt:1}};
  const w=await setup();
  vi.mocked(request).mockResolvedValueOnce({id:'bound-session'})
    .mockResolvedValueOnce({verified:true,bound:true,busy:false})
    .mockResolvedValueOnce(saved).mockResolvedValueOnce({});
  w.getComponent(FormSelect).vm.$emit('update:modelValue','qqbot');
  await flushPromises();
  await w.get('form').trigger('submit');
  await flushPromises();
  const input=JSON.parse(String(vi.mocked(request).mock.calls[3][1]?.body));
  expect(input).toMatchObject({channel:'qqbot',qqSession:'bound-session'});
  expect(input).not.toHaveProperty('appSecret');
  expect(w.get('.qq-badge').text()).toBe('已保存');
  vi.mocked(request).mockClear();
  const restored=await setup(saved);
  expect(vi.mocked(request)).toHaveBeenCalledTimes(1);
  expect(restored.text()).toContain('应用尾号 1234');
  await restored.get('.qq-link.danger').trigger('click');
  expect(restored.text()).toContain('撤销移除');
  vi.mocked(request).mockResolvedValueOnce({...saved,enabled:false,qqbot:null});
  await restored.get('form').trigger('submit');
  await flushPromises();
  expect(lastBody()).toMatchObject({clearQQ:true,enabled:false});
  expect(restored.text()).toContain('获取授权二维码');
});
