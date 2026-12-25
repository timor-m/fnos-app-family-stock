#!/usr/bin/env node
// Isolated production HTTP checks. Uses temporary accounts, synthetic files and a disposable database.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {Jimp,JimpMime} from 'jimp';
import {documentPdf} from '../tests/fixtures/document-pdf.mjs';
const storage=mkdtempSync(join(tmpdir(),'stock-document-http-'));
const reservation=createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
const base=`http://127.0.0.1:${port}/app/fnos-app-family-stock`,origin=new URL(base).origin;
let output='';const child=spawn(process.execPath,['scripts/start.mjs'],{env:{...process.env,NODE_ENV:'production',PORT:String(port),HOST:'127.0.0.1',APP_DEPLOYMENT:'',STORAGE_DIR:storage,LOG_DIR:join(storage,'logs'),FNOS_SOCKET_PATH:'',VITE_DEV_SERVER_URL:''},stdio:['ignore','pipe','pipe']});
child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
async function api(path,method='GET',body,cookie='',headers={}){
 const response=await fetch(`${base}/api/${path}`,{method,headers:{origin,'x-family-stock-request':'1','content-type':'application/json',cookie,...headers},body:body===undefined?undefined:Buffer.isBuffer(body)?body:JSON.stringify(body)});
 const bytes=Buffer.from(await response.arrayBuffer());let payload;try{payload=JSON.parse(bytes.toString());}catch{}
 return {status:response.status,headers:response.headers,data:payload?.data,payload,bytes,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
async function login(username){
 const response=await api('auth/login','POST',{username,password:'admin'});assert.equal(response.status,200);
 const changed=await api('auth/password','POST',{currentPassword:'admin',password:'synthetic-document-password-123'},response.cookie);assert.equal(changed.status,200);return changed.cookie;
}
try{
 await new Promise((resolve,reject)=>{const until=Date.now()+15000;const check=()=>{if(output.includes('Nitro listening'))resolve();else if(child.exitCode!==null||Date.now()>until)reject(Error(output));else setTimeout(check,30);};check();});
 assert.equal((await api('documents')).status,401);assert.equal((await api('documents/summary')).status,401);
 const admin=await login('admin');
 const readerAccount=await api('auth/accounts','POST',{username:'document_reader',displayName:'测试家人',families:[{familyId:'default-family',role:'member'}]},admin);assert.equal(readerAccount.status,200);
 const outsiderAccount=await api('auth/accounts','POST',{username:'document_outsider',displayName:'其他账号'},admin);assert.equal(outsiderAccount.status,200);
 const reader=await login('document_reader'),outsider=await login('document_outsider');
 const person=await api('documents/profiles','POST',{name:'测试孩子'},admin);assert.equal(person.status,200);
 const png=await new Jimp({width:48,height:32,color:0xddeeffff}).getBuffer(JimpMime.png),pdf=documentPdf();
 const image=await api('documents/uploads?name=front.png','POST',png,admin,{'content-type':'image/png'});assert.equal(image.status,200,JSON.stringify(image.payload));
 const stagedThumb=await api(`documents/uploads/${image.data.id}?thumbnail=1`,'GET',undefined,admin);assert.equal(stagedThumb.status,200);assert.equal(stagedThumb.headers.get('content-type'),'image/jpeg');
 assert.equal((await api(`documents/uploads/${image.data.id}?thumbnail=1`,'GET',undefined,reader)).status,404);
 const scan=await api('documents/uploads?name=scan.pdf','POST',pdf,admin,{'content-type':'application/pdf'});assert.equal(scan.status,200);
 const staged=await api(`documents/uploads/${scan.data.id}`,'GET',undefined,admin);assert.deepEqual(staged.bytes,pdf);assert.equal(staged.headers.get('cache-control'),'private, no-store');
 for(const cookie of ['',reader,outsider])assert.equal((await api(`documents/uploads/${scan.data.id}`,'GET',undefined,cookie)).status,cookie?404:401);
 assert.equal((await api(`documents/uploads/${scan.data.id}`,'GET',undefined,admin,{authorization:'Bearer invalid-agent-token'})).status,403);
 const created=await api('documents','POST',{profileId:person.data.id,name:'合成身份证',type:'identity',files:[{id:image.data.id,pageName:'正面'},{id:scan.data.id,pageName:'扫描件'}]},admin);assert.equal(created.status,200,JSON.stringify(created.payload));let doc=created.data;assert.equal((await api(`documents/uploads/${scan.data.id}`,'GET',undefined,admin)).status,404);
 assert.equal((await api(`documents/${doc.id}`,'GET',undefined,outsider)).status,404);
 assert.equal((await api(`documents/files/${image.data.id}`,'GET',undefined,reader)).status,404);
 assert.equal((await api(`search?q=${encodeURIComponent('合成身份证')}`,'GET',undefined,outsider)).data.documents.total,0);
 assert.equal((await api('documents','GET',undefined,admin,{authorization:'Bearer invalid-agent-token'})).status,403);
 assert.equal((await api('search?q=test','GET',undefined,admin,{authorization:'Bearer invalid-agent-token'})).status,403);
 assert.equal((await api(`documents/files/${image.data.id}`,'GET',undefined,admin,{authorization:'Bearer invalid-agent-token'})).status,403);
 assert.equal((await api('documents/profiles','POST',{name:'跨站'},admin,{origin:'https://invalid.example'})).status,403);
 const summary=await api('documents/summary','GET',undefined,admin);assert.deepEqual(summary.data,{total:1,profileCount:1,expiringSoon:0,expired:0});assert.equal(summary.headers.get('cache-control'),'private, no-store');
 assert.equal((await api('documents/summary','GET',undefined,outsider)).data.total,0);assert.equal((await api('documents/summary','GET',undefined,admin,{authorization:'Bearer invalid-agent-token'})).status,403);
 assert.equal(doc.coverFileId,image.data.id);
 const selectedCover=await api(`documents/${doc.id}`,'PUT',{...doc,coverFileId:scan.data.id,coverPage:2},admin);assert.equal(selectedCover.status,200);doc=selectedCover.data;
 assert.equal(doc.coverPage,2);assert.deepEqual(doc.files.map(file=>file.id),[image.data.id,scan.data.id]);assert.equal((await api('documents','GET',undefined,admin)).data.items[0].cover.id,scan.data.id);
 const grant={userId:readerAccount.data.userId,familyId:'default-family'};
 const shared=await api(`documents/${doc.id}/shares`,'PUT',{version:doc.version,shares:[grant]},admin);assert.equal(shared.status,200);doc=shared.data;
 assert.equal((await api(`documents/${doc.id}`,'GET',undefined,reader)).data.canEdit,false);assert.equal((await api('documents/summary','GET',undefined,reader)).data.total,1);
 assert.equal((await api(`documents/${doc.id}`,'PUT',doc,reader)).status,404);
 const thumbnail=await api(`documents/files/${image.data.id}?thumbnail=1`,'GET',undefined,reader);assert.equal(thumbnail.status,200);assert.equal(thumbnail.headers.get('cache-control'),'private, no-store');assert.equal(thumbnail.headers.get('content-type'),'image/jpeg');
 assert.equal((await api(`documents?ids=${doc.id}&pageSize=50`,'GET',undefined,reader)).data.total,1);assert.equal((await api(`documents?ids=${doc.id}&pageSize=50`,'GET',undefined,outsider)).data.total,0);
 assert.equal((await api(`documents/files/${image.data.id}?thumbnail=1`,'GET',undefined,admin,{authorization:'Bearer invalid-agent-token'})).status,403);
 const raw=await api(`documents/files/${image.data.id}`,'GET',undefined,reader);assert.equal(raw.status,200);assert.deepEqual(raw.bytes,png);assert.equal(raw.headers.get('cache-control'),'private, no-store');
 const rawPdf=await api(`documents/files/${scan.data.id}`,'GET',undefined,reader);assert.deepEqual(rawPdf.bytes,pdf);assert.match(rawPdf.headers.get('content-disposition'),/^attachment;/);assert.equal(rawPdf.headers.get('x-content-type-options'),'nosniff');
 assert.equal((await api('documents/profiles','GET',undefined,reader)).data.length,0);
 assert.equal((await api(`search?q=${encodeURIComponent('合成身份证')}`,'GET',undefined,reader)).data.documents.total,1);
 // Updating a role retains membership and the explicit grant.
 assert.equal((await api('auth/family-permissions','POST',{userId:readerAccount.data.userId,families:[{familyId:'default-family',role:'admin'}]},admin)).status,200);
 assert.equal((await api(`documents/${doc.id}`,'GET',undefined,reader)).status,200);
 await api('auth/family-permissions','POST',{userId:outsiderAccount.data.userId,families:[{familyId:'default-family',role:'member'}]},admin);
 assert.equal((await api(`documents/${doc.id}`,'GET',undefined,outsider)).status,404);
 await api('auth/family-permissions','POST',{userId:readerAccount.data.userId,families:[]},admin);
 await api('auth/family-permissions','POST',{userId:readerAccount.data.userId,families:[{familyId:'default-family',role:'member'}]},admin);
 assert.equal((await api(`documents/files/${image.data.id}`,'GET',undefined,reader)).status,404);
 assert.equal((await api(`documents/files/${image.data.id}?thumbnail=1`,'GET',undefined,reader)).status,404);
 assert.equal((await api('documents/summary','GET',undefined,reader)).data.total,0);
 const regrant=await api(`documents/${doc.id}/shares`,'PUT',{version:doc.version,shares:[grant]},admin);assert.equal(regrant.status,200);doc=regrant.data;
 const backup=await api('backups/export','POST',{},admin);assert.equal(backup.status,202);let job;
 const deadline=Date.now()+15000;
 do{job=await api(`backups/jobs/${backup.data.id}`,'GET',undefined,admin);if(job.data.status==='running')await new Promise(r=>setTimeout(r,40));}while(job.data.status==='running'&&Date.now()<deadline);
 assert.equal(job.data.status,'complete',JSON.stringify(job.payload));assert.equal(job.data.result.manifest.counts.documents,1);
 const removed=await api(`documents/${doc.id}`,'DELETE',{version:doc.version},admin);assert.equal(removed.status,200);assert.equal((await api(`documents/${doc.id}`,'GET',undefined,reader)).status,404);
 assert.equal((await api('trash?scope=documents','GET',undefined,reader)).data.total,0);
 assert.equal((await api('trash/restore','POST',removed.data.trash,admin)).status,200);doc=(await api(`documents/${doc.id}`,'GET',undefined,admin)).data;assert.equal(doc.shares.length,0);assert.equal(doc.coverFileId,scan.data.id);assert.equal(doc.coverPage,2);
 const deleted=await api(`documents/${doc.id}`,'DELETE',{version:doc.version},admin);assert.equal(deleted.status,200);
 assert.equal((await api(`documents/${doc.id}`,'DELETE',{permanent:true,revision:deleted.data.trash.revision},admin)).status,200);
 assert.equal((await api(`documents/files/${image.data.id}`,'GET',undefined,admin)).status,404);
 for(const [type,category] of [['social_security','credential'],['marriage','credential'],['birth','credential'],['contract','contract'],['receipt','receipt'],['photo','photo'],['certificate','certificate'],['insurance','insurance'],['property','property']]){
  const upload=await api('documents/uploads?name=type.png','POST',png,admin,{'content-type':'image/png'});assert.equal(upload.status,200);
  const saved=await api('documents','POST',{profileId:person.data.id,name:'补充类型 '+type,type,files:[upload.data]},admin);assert.equal(saved.status,200,JSON.stringify(saved.payload));
  const filtered=await api(`documents?category=${category}&type=${type}`,'GET',undefined,admin);assert.equal(filtered.status,200);assert.deepEqual(filtered.data.items.map(row=>row.id),[saved.data.id]);
  assert.equal((await api(`documents?category=${category}&type=${type}`,'GET',undefined,outsider)).data.total,0);
 }
 assert.equal((await api('documents?category=invalid','GET',undefined,admin)).status,400);
 console.log('PASS: production document HTTP routes, real account isolation, CSRF, agent exclusion, individual sharing, membership changes, original downloads, backup, trash, purge and new category/subtype filters.');
}catch(error){console.error(error);console.error(output.slice(-2500));process.exitCode=1;}
finally{if(child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}rmSync(storage,{recursive:true,force:true});}
