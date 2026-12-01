import { afterEach, expect, it, vi } from 'vitest';
import { postFeedback, requestFeedback } from '../../packages/ui/src/utils/feedback-service';

afterEach(()=>vi.unstubAllGlobals());

it.each(['tickets','tickets/B0001/messages','tickets/B0001/resolution'])('adds the application request header to feedback action %s',async path=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({ok:true,data:{number:'B0001'}})));
  vi.stubGlobal('fetch',fetcher);
  await postFeedback(path,{content:'测试内容'},'feedback-operation-001');
  expect(fetcher.mock.calls[0][1].headers).toMatchObject({'x-family-stock-request':'1','idempotency-key':'feedback-operation-001','content-type':'application/json'});
});

it('adds the request header to attachments while preserving the multipart boundary',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({ok:true,data:{id:1}})));
  vi.stubGlobal('fetch',fetcher);
  const body=new FormData();body.set('file',new File(['image'],'test.png',{type:'image/png'}));
  await requestFeedback('upload',{method:'POST',body,headers:{'Idempotency-Key':'feedback-upload-001'}});
  const init=fetcher.mock.calls[0][1];
  expect(init.headers).toMatchObject({'x-family-stock-request':'1','idempotency-key':'feedback-upload-001'});
  expect(init.headers).not.toHaveProperty('content-type');
  expect(init.body).toBe(body);
});
