import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {H3Event} from 'h3';

registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);
    if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});

test('Docker root routes preserve old links, sessions and MCP settings while fnOS keeps its prefix',async t=>{
  const previous={...process.env},storage=mkdtempSync(join(tmpdir(),'stock-root-path-'));
  Object.assign(process.env,{STORAGE_DIR:storage,LOG_DIR:join(storage,'logs'),APP_DEPLOYMENT:'docker',NODE_ENV:'production'});
  delete process.env.FNOS_SOCKET_PATH;
  delete process.env.APP_ORIGIN;
  delete process.env.AUTH_COOKIE_SECURE;
  const {default:redirect}=await import('../middleware/00-deployment-path.ts');
  const auth=await import('./local-auth.service.ts');
  const {getAppConfig}=await import('../utils/runtime-config.ts');
  const {agentSettings,updateAgentSettings}=await import('./agent-access.service.ts');
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const prefix='/app/fnos-app-family-stock';
  const event=(path:string,cookie='')=>new H3Event(new Request('https://nas.example'+path,{headers:{cookie}}));
  try{
    await t.test('redirects only the old path boundary and preserves deep links and queries',async()=>{
      assert.equal(getAppConfig().gatewayPrefix,'');
      for(const [path,target] of [[prefix,'/'],[prefix+'/','/'],[prefix+'/inventory?search=milk','/inventory?search=milk'],[prefix+'//other.example/path','/other.example/path']]){
        const request=event(path);
        const response=await redirect(request);
        assert.ok(response);
        assert.equal(response.status,308);
        assert.equal(response.headers.get('location'),target);
      }
      for(const path of ['/','/api/auth/status','/assets/app.js',prefix+'-other/inventory']){
        const request=event(path);
        assert.equal(await redirect(request),undefined);
        assert.equal(request.res.headers.get('location'),null);
      }
    });
    await t.test('moves only a valid single legacy session and preserves an existing root session',async()=>{
      const login=event('/api/auth/login');
      await auth.loginLocalAccount(login,{username:'admin',password:'admin'});
      const cookie=login.res.headers.getSetCookie()[0].split(';')[0];
      assert.match(login.res.headers.get('set-cookie')!,/Path=\/(?:;|$)/);
      const request=event(prefix+'/me',cookie);
      await redirect(request);
      const cookies=request.res.headers.getSetCookie();
      assert.ok(cookies.some(value=>value.startsWith(cookie+';')&&/Path=\/(?:;|$)/.test(value)));
      assert.ok(cookies.some(value=>value.includes('Path='+prefix+'/')));
      assert.equal(auth.localSession(event('/api/session',cookie))?.userId,'local-owner');
      process.env.APP_ORIGIN='https://nas.example';
      const proxied=new H3Event(new Request('http://internal.local'+prefix+'/me',{headers:{cookie}}));
      await redirect(proxied);
      assert.ok(proxied.res.headers.getSetCookie().some(value=>value.startsWith(cookie+';')&&/; Secure(?:;|$)/i.test(value)));
      delete process.env.APP_ORIGIN;
      for(const value of ['family_stock_session=invalid',cookie+'; '+cookie]){
        const request=event(prefix+'/me',value);
        await redirect(request);
        assert.equal(request.res.headers.getSetCookie().length,1);
        assert.ok(request.res.headers.getSetCookie()[0].includes('Path='+prefix+'/'));
      }
    });
    await t.test('accepts a root confirmation URL and normalizes saved legacy confirmation links',()=>{
      const admin={id:'local-owner',displayName:'管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
      assert.equal(updateAgentSettings(admin,{enabled:false,consoleUrl:'https://nas.example',publicUrl:''}).consoleUrl,'https://nas.example');
      assert.equal(updateAgentSettings(admin,{enabled:false,consoleUrl:'https://nas.example'+prefix,publicUrl:''}).consoleUrl,'https://nas.example');
      getDatabase().prepare("UPDATE app_settings SET value_json=? WHERE setting_key='agent.access'").run(JSON.stringify({consoleUrl:'https://nas.example'+prefix}));
      assert.equal(agentSettings().consoleUrl,'https://nas.example');
      for(const consoleUrl of ['https://nas.example/another-app','https://user:password@nas.example'+prefix,'https://nas.example'+prefix+'?other=1']){
        assert.throws(()=>updateAgentSettings(admin,{enabled:false,consoleUrl,publicUrl:''}),/确认页面/);
      }
    });
    await t.test('keeps the fnOS prefix and confirmation URL validation',async()=>{
      process.env.APP_DEPLOYMENT='fnos';
      process.env.FNOS_SOCKET_PATH='/tmp/test-fnos.sock';
      assert.equal(getAppConfig().gatewayPrefix,prefix);
      const request=event(prefix+'/inventory');
      assert.equal(await redirect(request),undefined);
      const admin={id:'nas-admin',displayName:'管理员',isGatewayAuthenticated:true,isGatewayAdmin:true};
      assert.equal(updateAgentSettings(admin,{enabled:false,consoleUrl:'https://nas.example'+prefix,publicUrl:''}).consoleUrl,'https://nas.example'+prefix);
      assert.throws(()=>updateAgentSettings(admin,{enabled:false,consoleUrl:'https://nas.example',publicUrl:''}),/确认页面/);
    });
  }finally{
    auth.closeLocalAuthDatabase();
    closeDatabaseForRestore();
    for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
    Object.assign(process.env,previous);
    rmSync(storage,{recursive:true,force:true});
  }
});
