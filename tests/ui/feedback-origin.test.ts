// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mockEvent } from 'h3';

vi.mock('../../packages/server/utils/request-user',()=>({getRequestUser:vi.fn()}));
vi.mock('../../packages/server/utils/runtime-config',()=>({getAppConfig:()=>({appPort:18832})}));
vi.mock('../../packages/server/services/feedback-remote.service',()=>({sendFeedbackRequest:vi.fn()}));
vi.mock('../../packages/server/services/about.service',()=>({feedbackEnvironment:()=>({})}));
import { getRequestUser } from '../../packages/server/utils/request-user';
import { sendFeedbackRequest } from '../../packages/server/services/feedback-remote.service';
import handler from '../../packages/server/routes/api/feedback/[...path]';

beforeEach(()=>{
  vi.stubEnv('NODE_ENV','production');
  vi.stubEnv('FNOS_SOCKET_PATH','/tmp/test-gateway.sock');
  vi.mocked(getRequestUser).mockReturnValue({id:'1000',displayName:'测试用户',isGatewayAuthenticated:true,isGatewayAdmin:false});
  vi.mocked(sendFeedbackRequest).mockResolvedValue({number:'B0001'});
});
afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks();});

function submit(headers:Record<string,string>={},path='tickets',body:Record<string,unknown>={title:'提交失败',category:'problem',description:'测试反馈'}) {
  const event=mockEvent('http://internal-gateway.local/api/feedback/'+path,{
    method:'POST',
    headers:{origin:'https://nas.example:8443','content-type':'application/json','x-family-stock-request':'1','idempotency-key':'feedback-test-001',...headers},
    body:JSON.stringify(body),
  });
  event.context.params={path};
  return handler(event);
}

it('submits through an authenticated fnOS gateway despite rewritten host and scheme',async()=>{
  await expect(submit({'sec-fetch-site':'same-origin'})).resolves.toMatchObject({ok:true,data:{number:'B0001'}});
  expect(sendFeedbackRequest).toHaveBeenCalledWith('/tickets',expect.objectContaining({method:'POST'}));
  const body=JSON.parse(vi.mocked(sendFeedbackRequest).mock.calls[0][1]!.body as string);
  expect(Object.keys(body).sort()).toEqual(['category','description','environment','title']);
  expect(body).not.toHaveProperty('appKey');
});

it('uploads only the file to the generic Apps endpoint, without a legacy appKey',async()=>{
  vi.mocked(sendFeedbackRequest).mockResolvedValue({id:12});
  const body=new FormData();body.set('file',new File(['test-image'],'test.png',{type:'image/png'}));
  const event=mockEvent('http://internal-gateway.local/api/feedback/upload',{
    method:'POST',body,headers:{origin:'https://nas.example:8443','x-family-stock-request':'1','idempotency-key':'upload-test-001'},
  });
  event.context.params={path:'upload'};
  await expect(handler(event)).resolves.toMatchObject({ok:true,data:{id:12}});
  const forwarded=vi.mocked(sendFeedbackRequest).mock.calls[0][1]!.body as FormData;
  expect([...forwarded.keys()]).toEqual(['file']);
  expect(forwarded.get('file')).toBeInstanceOf(File);
});

it.each([
  {title:'字'.repeat(81)},
  {description:'字'.repeat(3001)},
  {reproductionSteps:'字'.repeat(2001)},
  {category:'suggestion',reproductionSteps:'不应提交'},
  {appKey:'family-stock'},
])('rejects submissions outside the verified generic contract: %j',async fields=>{
  await expect(submit({},'tickets',{title:'标题',category:'problem',description:'描述',...fields})).rejects.toMatchObject({statusCode:400});
  expect(sendFeedbackRequest).not.toHaveBeenCalled();
});

it('accepts the verified maximum title, description and problem reproduction lengths',async()=>{
  await expect(submit({},'tickets',{title:'字'.repeat(80),category:'problem',description:'字'.repeat(3000),reproductionSteps:'字'.repeat(2000),attachmentIds:[]})).resolves.toMatchObject({ok:true});
});

it.each(['tickets','upload','tickets/B0001/messages','tickets/B0001/resolution'])('protects feedback writes to %s from cross-site requests',async path=>{
  await expect(submit({'sec-fetch-site':'cross-site'},path)).rejects.toMatchObject({statusCode:403});
  expect(sendFeedbackRequest).not.toHaveBeenCalled();
});

it.each(['','null','not-a-url','file:///tmp/page','https://nas.example/path'])('rejects invalid origin %s without forwarding',async origin=>{
  await expect(submit({origin})).rejects.toMatchObject({statusCode:403});
  expect(sendFeedbackRequest).not.toHaveBeenCalled();
});

it('requires the application request header even with authenticated gateway identity',async()=>{
  await expect(submit({'x-family-stock-request':''})).rejects.toMatchObject({statusCode:403});
});

it('still requires gateway login',async()=>{
  vi.mocked(getRequestUser).mockReturnValue({id:'local-owner',displayName:'访客',isGatewayAuthenticated:false,isGatewayAdmin:false});
  await expect(submit()).rejects.toMatchObject({statusCode:401});
});

it('checks the full origin in direct port mode and ignores forwarded host claims',async()=>{
  vi.stubEnv('FNOS_SOCKET_PATH','');
  await expect(submit({origin:'http://internal-gateway.local'})).resolves.toMatchObject({ok:true});
  await expect(submit({origin:'https://internal-gateway.local'})).rejects.toMatchObject({statusCode:403});
  await expect(submit({'x-forwarded-host':'nas.example:8443'})).rejects.toMatchObject({statusCode:403});
});

it('allows the configured development frontend only outside production',async()=>{
  vi.stubEnv('FNOS_SOCKET_PATH','');
  vi.stubEnv('VITE_DEV_SERVER_URL','http://127.0.0.1:18833');
  const headers={origin:'http://127.0.0.1:18833'};
  await expect(submit(headers)).rejects.toMatchObject({statusCode:403});
  vi.stubEnv('NODE_ENV','development');
  await expect(submit(headers)).resolves.toMatchObject({ok:true});
});

it('allows each configured proxy origin and preserves exact scheme, host and port matching',async()=>{
  vi.stubEnv('FNOS_SOCKET_PATH','');
  vi.stubEnv('APP_ORIGIN','https://legacy.example:9443');
  vi.stubEnv('APP_ORIGINS',' https://nas.example:8443, https://nas.example:9024, http://nas.lan:3333, https://invalid.example/path ');
  for(const origin of ['https://nas.example:8443','https://nas.example:9024','http://nas.lan:3333','https://legacy.example:9443']){
    await expect(submit({origin})).resolves.toMatchObject({ok:true});
  }
  vi.mocked(sendFeedbackRequest).mockClear();
  for(const origin of ['https://nas.example:9025','http://nas.example:8443','https://nas.example.evil:8443','https://invalid.example/path']){
    await expect(submit({origin})).rejects.toMatchObject({statusCode:403});
  }
  await expect(submit({origin:'https://nas.example:9024','sec-fetch-site':'cross-site'})).rejects.toMatchObject({statusCode:403});
  expect(sendFeedbackRequest).not.toHaveBeenCalled();
});
