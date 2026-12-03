import {createError,type H3Event} from 'h3';
import {requireLocalBrowserRequest} from '../services/local-auth.service';
export async function boundedRequestBody(event:H3Event,limit=16384){
 requireLocalBrowserRequest(event);
 if(Number(event.req.headers.get('content-length')||0)>limit)throw createError({statusCode:413,statusMessage:'请求内容过大'});
 const reader=event.req.body?.getReader(),chunks:Uint8Array[]=[];let size=0;
 if(reader)try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw createError({statusCode:413,statusMessage:'请求内容过大'});}chunks.push(value);}}finally{reader.releaseLock();}
 return Buffer.concat(chunks);
}

export async function boundedRequestJson(event:H3Event){
 const bytes=await boundedRequestBody(event);let value:Record<string,unknown>;
 try{value=JSON.parse(bytes.toString());}catch{throw createError({statusCode:400,statusMessage:'请求格式无效'});}
 if(!value||typeof value!=='object'||Array.isArray(value))throw createError({statusCode:400,statusMessage:'请求格式无效'});return value;
}
