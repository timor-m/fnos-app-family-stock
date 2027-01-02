import assert from "node:assert/strict";
import test from "node:test";
import type { H3Event } from "h3";
import { registerHooks } from 'node:module';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, request } from 'node:http';
import { fileURLToPath } from 'node:url';
registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});
const { getGatewayUser, decodeGatewayHeaderValue } = await import('../utils/gateway-user.ts');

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

test('decodes gateway UTF-8 bytes without altering already decoded or invalid text',()=>{
  for(const name of ['测试用户','中文 User 123','用户😀']){
    assert.equal(decodeGatewayHeaderValue(Buffer.from(name,'utf8').toString('latin1')),name);
  }
  for(const name of ['Plain User','测试用户','用户😀','héllo','中文 Ã©','\u00ff','']){
    assert.equal(decodeGatewayHeaderValue(name),name);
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


test('real gateway HTTP restores the session username and heals the existing user without changing identity',async()=>{
  const root=mkdtempSync(join(tmpdir(),'stock-gateway-name-'));
  const keys=['STORAGE_DIR','LOG_DIR','NODE_ENV','FNOS_SOCKET_PATH','APP_DEPLOYMENT'];
  const before=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const {getRequestUser}=await import('../utils/request-user.ts');
  const {createApp,defineEventHandler,toNodeHandler}=await import('h3');
  const socketPath=join(root,'app.sock');
  let server:ReturnType<typeof createServer>|undefined;
  try{
    delete process.env.APP_DEPLOYMENT;
    Object.assign(process.env,{STORAGE_DIR:root,LOG_DIR:join(root,'logs'),NODE_ENV:'test',FNOS_SOCKET_PATH:socketPath});
    const db=getDatabase(),name='测试用户',mangled=Buffer.from(name,'utf8').toString('latin1');
    db.prepare('INSERT INTO users(id,display_name)VALUES(?,?)').run('synthetic-gateway-user',mangled);
    db.prepare('INSERT INTO users(id,display_name)VALUES(?,?)').run('other-user','另一位用户');
    const app=createApp().use(defineEventHandler(event=>{
      const user=getRequestUser(event);
      return {username:user.displayName,uid:user.id,isAdmin:user.isGatewayAdmin};
    }));
    server=createServer(toNodeHandler(app));
    await new Promise<void>((resolve,reject)=>{server!.once('error',reject);server!.listen(socketPath,resolve);});
    const result=await new Promise<{status:number;body:{username:string;uid:string;isAdmin:boolean}}>((resolve,reject)=>{
      const req=request({socketPath,path:'/api/session',headers:{'x-trim-userid':'synthetic-gateway-user','x-trim-username':Buffer.from(` ${name}\u00a0`,'utf8').toString('latin1'),'x-trim-isadmin':'true'}},res=>{
        const chunks:Buffer[]=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);res.on('end',()=>{
          try{resolve({status:res.statusCode!,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))});}catch(error){reject(error);}
        });
      });
      req.setTimeout(5000,()=>req.destroy(new Error('Gateway session request timed out')));
      req.on('error',reject);req.end();
    });
    assert.equal(result.status,200);
    assert.deepEqual(result.body,{username:name,uid:'synthetic-gateway-user',isAdmin:true});
    assert.equal(db.prepare('SELECT display_name FROM users WHERE id=?').get('synthetic-gateway-user')!.display_name,name);
    assert.equal(db.prepare('SELECT display_name FROM users WHERE id=?').get('other-user')!.display_name,'另一位用户');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users WHERE id=?').get('synthetic-gateway-user')!.n,1);
  }finally{
    if(server){server.closeAllConnections();await new Promise<void>(resolve=>server!.close(()=>resolve()));}
    closeDatabaseForRestore();
    for(const key of keys){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}
    rmSync(root,{recursive:true,force:true});
  }
});

test('family picker trusts gateway visits, not legacy typed names or arbitrary IDs',async()=>{
  const root=mkdtempSync(join(tmpdir(),'stock-members-'));
  const keys=['STORAGE_DIR','FNOS_SOCKET_PATH','APP_DEPLOYMENT'];
  const before=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const {getRequestUser}=await import('../utils/request-user.ts');
  const {createFamily,addFamilyMember,listMemberCandidates,listFamiliesForUser,listFamilyMembers}=await import('./catalog.service.ts');
  try{
    delete process.env.APP_DEPLOYMENT;
    Object.assign(process.env,{STORAGE_DIR:root,FNOS_SOCKET_PATH:join(root,'app.sock')});
    const visit=(uid:string,name:string)=>getRequestUser(event({'x-trim-userid':uid,'x-trim-username':name}));
    const owner=visit('1000','owner');
    const {familyId}=createFamily(owner,'shared');
    const db=getDatabase();
    db.prepare('INSERT INTO users(id,display_name)VALUES(?,?)').run('legacy','legacy');
    assert.deepEqual(listMemberCandidates(owner,familyId),[]);
    const other=visit('1002','13812345678');
    visit('1002','13812345678');
    assert.deepEqual(listMemberCandidates(owner,familyId),[{userId:'1002',displayName:'138****5678'}]);
    assert.throws(()=>listMemberCandidates(other,familyId),/家庭不存在/);
    for(const userId of ['legacy','13812345678','unknown']){
      assert.throws(()=>addFamilyMember(owner,familyId,{userId}),/飞牛 UID/);
    }
    assert.equal(db.prepare("SELECT id FROM users WHERE id='unknown'").get(),undefined);
    addFamilyMember(owner,familyId,{userId:' 1002 ',displayName:'fake'});
    assert.equal(listFamilyMembers(owner,familyId).find(m=>m.userId===other.id)?.displayName,other.displayName);
    assert.ok(listFamiliesForUser(other).some(f=>f.id===familyId));
    assert.deepEqual(listMemberCandidates(owner,familyId),[]);
    assert.throws(()=>listMemberCandidates(other,familyId),/权限/);
    assert.throws(()=>addFamilyMember(owner,familyId,{userId:other.id}),/已在当前/);
  }finally{
    closeDatabaseForRestore();
    for(const key of keys){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}
    rmSync(root,{recursive:true,force:true});
  }
});
