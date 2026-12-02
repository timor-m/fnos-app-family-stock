import assert from "node:assert/strict";
import test from "node:test";
import type { H3Event } from "h3";
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});
const { getGatewayUser } = await import('../utils/gateway-user.ts');

function event(headers: Record<string, string | undefined> = {}) {
  return {
    req: {
      headers: new Headers(Object.entries(headers).filter((entry): entry is [string, string] => {
        return typeof entry[1] === "string";
      }))
    }
  } as unknown as H3Event;
}

test("falls back to local development user mode without fnOS socket", () => {
  const previousSocketPath = process.env.FNOS_SOCKET_PATH;
  delete process.env.FNOS_SOCKET_PATH;
  try {
    assert.deepEqual(getGatewayUser(event({
      "x-trim-userid": "gateway-user",
      "x-trim-username": "Gateway User",
      "x-trim-isadmin": "true"
    })), {
      authenticated: false,
      uid: null,
      username: null,
      isAdmin: false
    });
  } finally {
    if (previousSocketPath === undefined) delete process.env.FNOS_SOCKET_PATH;
    else process.env.FNOS_SOCKET_PATH = previousSocketPath;
  }
});

test("reads fnOS gateway identity headers when running behind gateway", () => {
  const previousSocketPath = process.env.FNOS_SOCKET_PATH;
  process.env.FNOS_SOCKET_PATH = "/tmp/fnos.sock";
  try {
    assert.deepEqual(getGatewayUser(event({
      "x-trim-userid": " user-a ",
      "x-trim-username": " User A ",
      "x-trim-isadmin": "1"
    })), {
      authenticated: true,
      uid: "user-a",
      username: "User A",
      isAdmin: true
    });
  } finally {
    if (previousSocketPath === undefined) delete process.env.FNOS_SOCKET_PATH;
    else process.env.FNOS_SOCKET_PATH = previousSocketPath;
  }
});

test('fnOS never falls back to a development administrator when gateway identity is missing',()=>{
  const previous=process.env.FNOS_SOCKET_PATH;process.env.FNOS_SOCKET_PATH='/tmp/fnos.sock';
  try{
    for(const headers of [{},{'x-trim-isadmin':'true'},{'x-trim-userid':'   ','x-trim-isadmin':'1'}])assert.throws(()=>getGatewayUser(event(headers)),/飞牛登录/);
  }finally{if(previous===undefined)delete process.env.FNOS_SOCKET_PATH;else process.env.FNOS_SOCKET_PATH=previous;}
});

test('feedback machine identity is accepted only in fnOS gateway mode',async()=>{
 const {readFnOSMachineId}=await import('./feedback-installation.service.ts');
 const machine={TRIM_SYS_MACHINE_ID:'synthetic-fnos-machine-0001'};
 assert.equal(readFnOSMachineId(machine),null);
 assert.equal(readFnOSMachineId({...machine,NODE_ENV:'production'}),null);
 assert.equal(readFnOSMachineId({...machine,FNOS_SOCKET_PATH:'/tmp/fnos.sock'}),machine.TRIM_SYS_MACHINE_ID);
 assert.equal(readFnOSMachineId({...machine,FNOS_SOCKET_PATH:'/tmp/fnos.sock',APP_DEPLOYMENT:'docker'}),null);
});

test('deployment flags consistently select gateway, Docker and standalone authentication',async()=>{
 const {localAuthRequired}=await import('./local-auth.service.ts');const {getAppConfig}=await import('../utils/runtime-config.ts');
 const keys=['APP_DEPLOYMENT','FNOS_SOCKET_PATH','NODE_ENV','STANDALONE_AUTH','VITE_DEV_SERVER_URL'];const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  for(const env of [
   {APP_DEPLOYMENT:'docker',FNOS_SOCKET_PATH:'/tmp/incorrect.sock',NODE_ENV:'development',STANDALONE_AUTH:'false',VITE_DEV_SERVER_URL:'http://127.0.0.1:9'},
   {NODE_ENV:'production',STANDALONE_AUTH:'false'}
  ]){
   for(const key of keys)delete process.env[key];Object.assign(process.env,env);
   assert.equal(localAuthRequired(),true);assert.equal(getAppConfig().accessMode,'port');assert.notEqual(getAppConfig().appPort,null);
   assert.throws(()=>getGatewayUser(event({'x-trim-userid':'spoof','x-trim-isadmin':'true'})),/登录/);
  }
  for(const key of keys)delete process.env[key];process.env.NODE_ENV='development';
  assert.equal(localAuthRequired(),false);assert.equal(getGatewayUser(event({'x-trim-userid':'spoof','x-trim-isadmin':'true'})).isAdmin,false);
  process.env.NODE_ENV='production';process.env.FNOS_SOCKET_PATH='/tmp/fnos.sock';
  assert.equal(localAuthRequired(),false);assert.equal(getAppConfig().accessMode,'gateway');assert.equal(getAppConfig().appPort,null);
 }finally{for(const key of keys){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}}
});
