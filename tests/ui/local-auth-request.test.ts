import { afterEach, expect, it, vi } from 'vitest';
import { request } from '../../packages/ui/src/utils/api';
afterEach(()=>vi.unstubAllGlobals());
it('marks all browser writes for CSRF checks including login, inventory and settings',async()=>{
  const fetcher=vi.fn().mockImplementation(async()=>new Response(JSON.stringify({ok:true,data:{}})));vi.stubGlobal('fetch',fetcher);
  for(const path of ['auth/login','inventory/intakes','notifications/push/settings'])await request(path,{method:'POST',body:'{}'});
  for(const [,init] of fetcher.mock.calls)expect(init.headers['x-family-stock-request']).toBe('1');
  await request('session');expect(fetcher.mock.calls.at(-1)![1].headers).not.toHaveProperty('x-family-stock-request');
});
it('returns expired business sessions to the login gate while preserving login validation errors',async()=>{
  const fetcher=vi.fn().mockImplementation(async()=>new Response(JSON.stringify({ok:false,statusMessage:'请先登录'}),{status:401}));vi.stubGlobal('fetch',fetcher);
  const listener=vi.fn();window.addEventListener('family-stock-session-expired',listener);
  try{
    await expect(request('dashboard')).rejects.toThrow('请先登录');expect(listener).toHaveBeenCalledTimes(1);
    await expect(request('auth/login',{method:'POST',body:'{}'})).rejects.toThrow('请先登录');expect(listener).toHaveBeenCalledTimes(1);
  }finally{window.removeEventListener('family-stock-session-expired',listener);}
});

it('discards in-flight responses from an old account without logging out the next account',async()=>{
  let resolve!:(response:Response)=>void;
  vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(r=>{resolve=r;})));
  const expired=vi.fn();window.addEventListener('family-stock-session-expired',expired);
  try{
    const pending=request('dashboard');window.dispatchEvent(new Event('family-stock-session-changing'));
    resolve(new Response(JSON.stringify({ok:false,statusMessage:'旧会话失效'}),{status:401}));
    await expect(pending).rejects.toThrow('登录账号已切换');expect(expired).not.toHaveBeenCalled();
  }finally{window.removeEventListener('family-stock-session-expired',expired);}
});
