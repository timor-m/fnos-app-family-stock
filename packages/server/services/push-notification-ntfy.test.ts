import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && context.parentURL && !/\.(ts|js|json)$/.test(specifier)) {
    const url = new URL(specifier + '.ts', context.parentURL);
    if (existsSync(fileURLToPath(url))) return next(url.href, context);
  }
  return next(specifier, context);
} });

test('ntfy reuses encrypted push settings, HTTP transport and the existing scheduler', async t => {
  const storage = mkdtempSync(join(tmpdir(), 'stock-ntfy-test-'));
  process.env.STORAGE_DIR = storage;
  process.env.LOG_DIR = join(storage, 'logs');
  process.env.NODE_ENV = 'test';
  const { getDatabase, closeDatabaseForRestore } = await import('../database/client.ts');
  const { getPushSettings, updatePushSettings, testPushNotification, sendPushDigestNow, pushNotificationRunner } = await import('./push-notification.service.ts');
  const { decryptAiSecret } = await import('./ai-secret.service.ts');
  const db = getDatabase();
  const requests: Array<{path: string; authorization?: string; body: Record<string, any>}> = [];
  let mode: 'ok' | 'error' | 'redirect' = 'ok';
  const token = 'tk_synthetic-ntfy-test-only';
  const receiver = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push({ path: req.url!, authorization: req.headers.authorization, body });
    if (mode === 'error') { res.writeHead(403); res.end('private upstream response: ' + token); return; }
    if (mode === 'redirect') { res.writeHead(302, { location: '/capture' }); res.end(); return; }
    const valid = req.url === '/ntfy/' && body.topic && body.title && body.message && Object.keys(body).length === 3;
    res.writeHead(valid || body.app ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'synthetic-receipt' }));
  });
  await new Promise<void>(resolve => receiver.listen(0, '127.0.0.1', resolve));
  const serverUrl = `http://127.0.0.1:${(receiver.address() as {port:number}).port}/ntfy/`;
  const config = { enabled: true, channel: 'ntfy', ntfyServerUrl: serverUrl, ntfyTopic: 'stock_test', ntfyToken: token, schedule: 'daily', sendHour: 0 };
  const stored = () => JSON.parse((db.prepare('SELECT value_json AS json FROM app_settings WHERE setting_key=?').get('push_notification_settings') as {json:string}).json);
  t.beforeEach(() => { db.prepare('DELETE FROM app_settings WHERE setting_key=?').run('push_notification_settings'); requests.length = 0; mode = 'ok'; });
  try {
    await t.test('Server酱 and PushPlus isolate keys, validate receipts and support scheduled delivery', async t => {
      const calls:Request[]=[];
      let code=0;
      t.mock.method(globalThis,'fetch',async (url:string, options:RequestInit)=>{
        calls.push(new Request(url,options));
        return Response.json({code,msg:'private '+url});
      });
      const key='SCTtest_only';
      const server={channel:'serverchan',enabled:true,providerKey:key};
      assert.throws(()=>updatePushSettings({...server,providerKey:'https://invalid.example'}));
      assert.equal(updatePushSettings(server).serverchanConfigured,true);
      assert.equal(decryptAiSecret(stored().providerKeys.serverchan),key);
      assert.ok(!JSON.stringify(getPushSettings()).includes(key));
      await testPushNotification({providerKey:'sctp123tExample'});
      assert.equal(calls[0].url,'https://123.push.ft07.com/send/sctp123tExample.send');
      await testPushNotification();
      assert.equal(calls[1].url,'https://sctapi.ftqq.com/'+key+'.send');
      assert.ok((await calls[1].formData()).get('desp'));
      assert.equal(calls[1].redirect,'error');
      await assert.rejects(testPushNotification({channel:'pushplus'}),/密钥/);
      code=400;
      await assert.rejects(testPushNotification(),(e:Error)=>e.message.includes('400')&&!e.message.includes(key));
      const plus={channel:'pushplus',enabled:true,providerKey:'private_token',onlyWhenNonEmpty:false,schedule:'daily',sendHour:0};
      updatePushSettings(plus);
      assert.equal(decryptAiSecret(stored().providerKeys.pushplus),plus.providerKey);
      await assert.rejects(sendPushDigestNow(),/400/);
      assert.equal(getPushSettings().lastStatus,'failed');
      assert.ok(!getPushSettings().lastMessage?.includes('private'));
      code=200;
      await (pushNotificationRunner as any).tick();
      const request=calls.at(-1)!;
      assert.equal(request.url,'https://www.pushplus.plus/send');
      const body=await request.json();
      assert.equal(body.token,plus.providerKey);
      assert.ok(body.content);
      assert.equal(getPushSettings().lastStatus,'sent');
      assert.equal(updatePushSettings({channel:'serverchan',enabled:false,clearProviderKey:true}).serverchanConfigured,false);
      assert.equal(getPushSettings().pushplusConfigured,true);
    });
    await t.test('persists an encrypted token, retains it on blank saves and supports clearing it', () => {
      const view = updatePushSettings(config);
      assert.equal(view.channel, 'ntfy');assert.equal(view.ntfyConfigured, true);assert.equal(view.webhookConfigured, false);
      assert.equal(view.ntfyTokenConfigured, true);
      assert.ok(!JSON.stringify(view).includes(token));assert.ok(!JSON.stringify(stored()).includes(token));
      const ciphertext = stored().ntfyTokenEncrypted;assert.equal(decryptAiSecret(ciphertext), token);
      updatePushSettings({ channel: 'ntfy', enabled: true, ntfyToken: '', sendHour: 10 });
      assert.equal(stored().ntfyTokenEncrypted, ciphertext);
      assert.equal(updatePushSettings({ channel: 'ntfy', enabled: true, clearNtfyToken: true }).ntfyTokenConfigured, false);
    });
    await t.test('validates server, Topic and Token before saving or making requests', async () => {
      const invalid = [
        {ntfyServerUrl:'ftp://invalid.test/'}, {ntfyServerUrl:'https://user:password@invalid.test/'},
        {ntfyServerUrl:'https://invalid.test/?token=secret'}, {ntfyServerUrl:'https://invalid.test/#fragment'},
        {ntfyTopic:''}, {ntfyTopic:'with/slash'}, {ntfyTopic:'中文'}, {ntfyTopic:'a'.repeat(65)},
        {ntfyToken:'token\r\nInjected: header'}, {ntfyToken:123}
      ];
      for (const value of invalid) {
        assert.throws(() => updatePushSettings({...config,...value}));
        await assert.rejects(() => testPushNotification({...config,...value}));
      }
      assert.equal(requests.length,0);
      assert.equal(getPushSettings().ntfyConfigured,false);
    });
    await t.test('sends unsaved test settings and a Unicode JSON message without changing saved settings', async () => {
      const result = await testPushNotification({...config,ntfyServerUrl:serverUrl.slice(0,-1)});
      assert.equal(result.channel,'ntfy');assert.ok(result.title.startsWith('【测试】'));
      assert.equal(requests[0].path,'/ntfy/');assert.equal(requests[0].authorization,'Bearer '+token);
      assert.equal(requests[0].body.topic,'stock_test');assert.ok(requests[0].body.message.includes('家藏提醒'));
      assert.equal(getPushSettings().ntfyConfigured,false);
    });
    await t.test('test and immediate sends can use a saved token, or publish without any token', async () => {
      updatePushSettings(config);
      await testPushNotification();await sendPushDigestNow();
      assert.equal(requests.length,2);assert.ok(requests.every(req=>req.authorization==='Bearer '+token));
      updatePushSettings({channel:'ntfy',enabled:true,clearNtfyToken:true});
      await sendPushDigestNow();assert.equal(requests[2].authorization,undefined);
      assert.equal(getPushSettings().lastStatus,'sent');
    });
    await t.test('retains an existing Webhook when switching channels and never forwards the ntfy token to it', async () => {
      updatePushSettings({channel:'webhook',enabled:true,webhookUrl:serverUrl});
      const webhook = stored().webhookUrlEncrypted;
      updatePushSettings(config);assert.equal(stored().webhookUrlEncrypted,webhook);
      updatePushSettings({channel:'webhook',enabled:true});await sendPushDigestNow();
      assert.equal(requests[0].authorization,undefined);assert.equal(requests[0].body.app,'fnos-app-family-stock');
      assert.equal(stored().ntfyTokenEncrypted.length>0,true);
    });
    await t.test('blocks reusing a saved token for another server and allows an explicit replacement or clear', async () => {
      updatePushSettings(config);
      const other = serverUrl.replace('/ntfy/','/other/');
      assert.throws(()=>updatePushSettings({channel:'ntfy',enabled:true,ntfyServerUrl:other}),/重新填写 Token/);
      await assert.rejects(()=>testPushNotification({ntfyServerUrl:other}),/重新填写 Token/);
      updatePushSettings({channel:'ntfy',enabled:true,ntfyServerUrl:other,clearNtfyToken:true});
      assert.equal(getPushSettings().ntfyTokenConfigured,false);
      updatePushSettings({...config,ntfyServerUrl:other,ntfyToken:'tk_replacement-synthetic'});
      assert.equal(decryptAiSecret(stored().ntfyTokenEncrypted),'tk_replacement-synthetic');
    });
    await t.test('records status failures without exposing upstream response content or tokens', async () => {
      updatePushSettings(config);mode='error';
      await assert.rejects(()=>sendPushDigestNow(),/HTTP 403/);
      const view=getPushSettings();assert.equal(view.lastStatus,'failed');
      assert.ok(!JSON.stringify(view).includes(token));assert.ok(!JSON.stringify(view).includes('private upstream'));
      await assert.rejects(()=>testPushNotification(),error=>error instanceof Error&&!error.message.includes(token));
    });
    await t.test('reports connection and abort errors without exposing credentials', async () => {
      updatePushSettings(config);
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = async () => { throw new DOMException('private request: ' + token, 'AbortError'); };
        await assert.rejects(sendPushDigestNow(), /无法连接 ntfy 服务或请求超时/);
        assert.equal(getPushSettings().lastStatus, 'failed');
        assert.ok(!JSON.stringify(getPushSettings()).includes(token));
      } finally { globalThis.fetch = originalFetch; }
    });
    await t.test('does not follow redirects with a saved token', async () => {
      updatePushSettings(config);mode='redirect';
      await assert.rejects(()=>sendPushDigestNow(),/无法连接 ntfy/);
      assert.equal(requests.length,1);assert.equal(requests[0].path,'/ntfy/');
    });
    await t.test('existing scheduler skips empty summaries, sends real low-stock/expiry summaries once and honors maintenance', async () => {
      const {beginDataMaintenance,endDataMaintenance}=await import('./data-maintenance.ts');
      updatePushSettings({...config,onlyWhenNonEmpty:true});
      await (pushNotificationRunner as any).tick();
      assert.equal(getPushSettings().lastStatus,'skipped');assert.equal(requests.length,0);
      const {createManualStockIn,parseManualStockInInput}=await import('./inventory.service.ts');
      const category=db.prepare("SELECT id FROM category_templates WHERE system_key!='medicine' LIMIT 1").get() as {id:string};
      const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
      createManualStockIn(parseManualStockInInput({familyId:'default-family',locationId:'default-location',categoryId:category.id,name:'本地测试库存',quantity:1,unit:'个',lowStockThreshold:2,expirationDate:tomorrow}),{id:'local-owner',displayName:'测试用户',isGatewayAuthenticated:false,isGatewayAdmin:false});
      await (pushNotificationRunner as any).tick();assert.equal(requests.length,0);
      const reset={...stored(),lastPeriodKey:null};db.prepare('UPDATE app_settings SET value_json=? WHERE setting_key=?').run(JSON.stringify(reset),'push_notification_settings');
      beginDataMaintenance('ntfy-test');await (pushNotificationRunner as any).tick();endDataMaintenance();assert.equal(requests.length,0);
      await (pushNotificationRunner as any).tick();await (pushNotificationRunner as any).tick();
      assert.equal(requests.length,1);assert.ok(requests[0].body.message.includes('本地测试库存'));
      assert.ok(requests[0].body.message.includes('低库存'));assert.ok(requests[0].body.message.includes('临期'));
      assert.equal(getPushSettings().lastStatus,'sent');
    });
    await t.test('subscription-only reminders use the existing scheduled sender, family filter and period deduplication',async()=>{
      const {saveSubscription}=await import('./subscription.service.ts');
      const user={id:'local-owner',displayName:'测试用户',isGatewayAuthenticated:false,isGatewayAdmin:false};
      saveSubscription(user,{familyId:'default-family',name:'订阅专用提醒',amount:'9.90',currency:'CNY',cycle:'monthly',nextPaymentDate:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),status:'active'});
      updatePushSettings({...config,onlyWhenNonEmpty:true,includeLowStock:false,familyIds:['default-family']});
      // Expire no inventory in this case; only the subscription makes the summary non-empty.
      db.prepare("UPDATE inventory_batches SET expiration_date='2099-01-01'").run();
      const reset={...stored(),lastPeriodKey:null};db.prepare('UPDATE app_settings SET value_json=? WHERE setting_key=?').run(JSON.stringify(reset),'push_notification_settings');
      await (pushNotificationRunner as any).tick();await (pushNotificationRunner as any).tick();
      assert.equal(requests.length,1);assert.match(String(requests[0].body.message),/订阅专用提醒/);assert.match(String(requests[0].body.message),/CNY 9.90/);assert.equal(getPushSettings().lastStatus,'sent');
    });
  } finally {
    pushNotificationRunner.stop();closeDatabaseForRestore();
    await new Promise<void>(resolve=>receiver.close(()=>resolve()));
    rmSync(storage,{recursive:true,force:true});
  }
});
