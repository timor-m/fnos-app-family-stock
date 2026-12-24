import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {request} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {legacySchemaSql} from '../packages/server/database/schema.ts';

const containerImage=process.env.LOCATION_TREE_IMAGE;
const docker=Boolean(containerImage)||process.argv.includes('--docker');
const containerName=`stock-location-tree-${process.pid}-${Date.now()}`,volume=containerName+'-data';
const dockerCommand=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',timeout:60000,stdio:['pipe','pipe','pipe']});
async function freePort(){const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
const root=mkdtempSync(join(tmpdir(),'stock-tree-http-')),port=await freePort(),mcpPort=await freePort();
const prefix=docker?'':'/app/fnos-app-family-stock',origin=`http://127.0.0.1:${port}`,socket=join(root,'app.sock');
mkdirSync(join(root,'db'));
const old=new DatabaseSync(join(root,'db','family-stock.sqlite'));
old.exec(legacySchemaSql);old.exec(`INSERT INTO schema_migrations(version)VALUES(15);
 INSERT INTO users(id,display_name)VALUES('local-owner','旧管理员');INSERT INTO families(id,name,owner_user_id)VALUES('default-family','旧家庭','local-owner');
 INSERT INTO family_members(family_id,user_id,role)VALUES('default-family','local-owner','owner');
 INSERT INTO locations(id,family_id,name,is_default)VALUES('default-location','default-family','家中',1);
 INSERT INTO storage_places(id,location_id,name)VALUES('legacy-shelf','default-location','旧柜子');
 INSERT INTO category_templates(id,system_key,name,icon,fields_json)VALUES('category-food','food','食品','x','{}');
 INSERT INTO products(id,family_id,category_id,name)VALUES('legacy-product','default-family','category-food','旧物品');
 INSERT INTO inventory_batches(id,product_id,location_id,storage_place_id,current_quantity,unit)VALUES('legacy-batch','legacy-product','default-location','legacy-shelf',7,'件');`);old.close();
let output='',cookie='',client;
if(containerImage){
 dockerCommand(['volume','create',volume]);
 try{dockerCommand(['run','--rm','-i','-v',`${volume}:/data`,containerImage,'node','--input-type=module','-e',"import{mkdirSync,writeFileSync,readFileSync}from'node:fs';mkdirSync('/data/db',{recursive:true});writeFileSync('/data/db/family-stock.sqlite',readFileSync(0));"],readFileSync(join(root,'db','family-stock.sqlite')));}
 catch(error){dockerCommand(['volume','rm',volume]);rmSync(root,{recursive:true,force:true});throw error;}
}
const child=containerImage?spawn('docker',['run','--rm','--name',containerName,'--init','-p',`127.0.0.1:${port}:3333`,'-v',`${volume}:/data`,containerImage],{stdio:['ignore','pipe','pipe']}):spawn(process.execPath,['scripts/start.mjs'],{env:{...process.env,NODE_ENV:'production',APP_DEPLOYMENT:docker?'docker':'fnos',FNOS_SOCKET_PATH:docker?'':socket,HOST:'127.0.0.1',PORT:String(port),STORAGE_DIR:root,LOG_DIR:join(root,'logs'),VITE_DEV_SERVER_URL:'',OCR_POLL_INTERVAL_MS:'60000'},stdio:['ignore','pipe','pipe']});
child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
async function api(path,method='GET',body){
 const headers={'content-type':'application/json',origin:docker?origin:'http://gateway.local','x-family-stock-request':'1',...(docker?{cookie}:{'x-trim-userid':'local-owner','x-trim-username':'admin','x-trim-isadmin':'true'})};
 const result=await new Promise((resolve,reject)=>{const req=request({...(docker?{hostname:'127.0.0.1',port}:{socketPath:socket}),path:`${prefix}/api/${path}`,method,headers:{host:docker?`127.0.0.1:${port}`:'gateway.local',...headers}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,payload:JSON.parse(text)}));});req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));});
 if(result.headers['set-cookie'])cookie=result.headers['set-cookie'].map(c=>c.split(';')[0]).join('; ');
 return {...result,data:result.payload.data};
}
async function ok(path,method,body){const result=await api(path,method,body);assert.ok(result.status>=200&&result.status<300,JSON.stringify(result));return result.data;}
try{
 await new Promise((resolve,reject)=>{const deadline=setTimeout(()=>reject(Error(output)),15000);const check=()=>{if(output.includes(docker?'Nitro listening':'gateway socket listening')){clearTimeout(deadline);resolve();}else if(child.exitCode!==null){clearTimeout(deadline);reject(Error(output));}else setTimeout(check,30);};check();});
 if(docker){await ok('auth/login','POST',{username:'admin',password:'admin'});await ok('auth/password','POST',{currentPassword:'admin',password:'tree-test-password-42'});}
 const families=await ok('families');assert.equal(families[0].locations.find(l=>l.id==='legacy-shelf').parentId,'default-location');
 const legacy=await ok('assets?familyId=default-family&view=batches&locationId=default-location');assert.equal(legacy.items[0].item.quantity,7);assert.equal(legacy.items[0].item.locationId,'legacy-shelf');
 const cabinet=await ok('families/default-family/locations','POST',{name:'餐边柜',parentId:'default-location'});
 const drawer=await ok('families/default-family/locations','POST',{name:'左上柜',parentId:cabinet.locationId});
 const bedroom=await ok('families/default-family/locations','POST',{name:'卧室'});
 const stock=await ok('inventory/intakes','POST',{familyId:'default-family',locationId:drawer.locationId,categoryId:'category-food',name:'位置树测试茶叶',quantity:3,unit:'盒'});
 const filtered=await ok(`assets?familyId=default-family&view=batches&locationId=${cabinet.locationId}`);assert.equal(filtered.physicalCount,1);assert.equal(filtered.items[0].item.locationName,'家中 / 餐边柜 / 左上柜');
 assert.equal((await ok(`assets?familyId=default-family&locationId=${cabinet.locationId}&includeChildren=false`)).physicalCount,0);
 assert.equal((await api('locations/default-location','PATCH',{name:'家中',parentId:drawer.locationId})).status,400);
 assert.equal((await api(`locations/${cabinet.locationId}`,'DELETE')).status,409);
 await ok(`locations/${cabinet.locationId}`,'PATCH',{name:'餐边柜',parentId:bedroom.locationId});
 assert.equal((await ok(`assets?familyId=default-family&view=batches&locationId=${bedroom.locationId}`)).items[0].item.locationName,'卧室 / 餐边柜 / 左上柜');
 const endpoint=docker?`${origin}/mcp`:`http://127.0.0.1:${mcpPort}/mcp`;
 await ok('agent/settings','PUT',{enabled:true,publicUrl:endpoint,consoleUrl:docker?origin:'https://gateway.local/app/fnos-app-family-stock',listenPort:mcpPort,listenMode:'local'});
 const grant=await ok('agent/grants','POST',{name:'位置树测试',familyId:'default-family',days:7,scopes:['inventory:read']});
 client=new Client({name:'tree-test',version:'1'});await client.connect(new StreamableHTTPClientTransport(new URL(endpoint),{requestInit:{headers:{Authorization:`Bearer ${grant.token}`}}}));
 const query=await client.callTool({name:'search_inventory',arguments:{locationId:bedroom.locationId}});assert.equal(query.isError,undefined);assert.equal(query.structuredContent.items[0].batchId,stock.batchId);assert.equal(query.structuredContent.items[0].locationName,'卧室 / 餐边柜 / 左上柜');
 if(containerImage){const state=JSON.parse(dockerCommand(['exec',containerName,'node','--input-type=module','-e',"import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync('/data/db/family-stock.sqlite');console.log(JSON.stringify({foreignKeys:db.prepare('PRAGMA foreign_key_check').all().length,legacyTable:Boolean(db.prepare(\"SELECT 1 FROM sqlite_master WHERE name='storage_places'\").get())}));db.close();"]));assert.equal(state.foreignKeys,0);assert.equal(state.legacyTable,false);}
 else{const db=new DatabaseSync(join(root,'db','family-stock.sqlite'));try{assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='storage_places'").get(),undefined);}finally{db.close();}}
 console.log(`PASS: ${docker?'Docker authentication + shared-port MCP':'fnOS gateway + independent MCP'}, real legacy upgrade, nested CRUD, subtree/exact filtering, paths, cycle and delete guards.`);
}catch(error){console.error(error);console.error(output.slice(-3000));process.exitCode=1;}
finally{await client?.close().catch(()=>{});const exited=new Promise(resolve=>child.once('exit',resolve));if(containerImage){try{dockerCommand(['rm','-f',containerName]);}catch{}dockerCommand(['volume','rm',volume]);}else if(child.exitCode===null)child.kill('SIGTERM');if(child.exitCode===null)await exited;rmSync(root,{recursive:true,force:true});}
