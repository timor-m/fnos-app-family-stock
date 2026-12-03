import assert from 'node:assert/strict';
import test from 'node:test';
import {existsSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

registerHooks({resolve(specifier,context,next){if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);}return next(specifier,context);}});

test('backup files and maintenance history paginate independently without hiding older records',async()=>{
  const storage=mkdtempSync(join(tmpdir(),'stock-backup-pages-'));process.env.STORAGE_DIR=storage;process.env.NODE_ENV='test';
  const {listBackups,deleteBackup}=await import('./backup.service.ts');
  const {closeDatabaseForRestore}=await import('../database/client.ts');
  const admin={id:'local-owner',displayName:'本机管理员',isGatewayAuthenticated:false,isGatewayAdmin:false};
  try{
    assert.throws(()=>listBackups({...admin,id:'ordinary-user'}));
    const base=join(storage,'backups');mkdirSync(join(base,'exports'),{recursive:true});mkdirSync(join(base,'jobs'),{recursive:true});
    const ids=Array.from({length:45},()=>randomUUID()).sort((a,b)=>b.localeCompare(a));
    for(const id of ids){
      writeFileSync(join(base,'exports',id+'.json'),JSON.stringify({id,createdAt:'2026-12-03T00:00:00Z',bytes:0,kind:'manual',manifest:{files:[],schemaVersion:9}}));
      writeFileSync(join(base,'exports',id+'.tar.gz'),'');
      writeFileSync(join(base,'jobs',id+'.json'),JSON.stringify({id,createdAt:'2026-12-03T00:00:00Z',kind:'export',status:'complete',phase:'完成'}));
    }
    const seenFiles:string[]=[],seenJobs:string[]=[];
    for(let page=1;page<=3;page++){
      const result=listBackups(admin,{page,pageSize:20,jobsPage:page,jobsPageSize:20});
      assert.equal(result.pagination?.backups.total,45);assert.equal(result.pagination?.jobs.total,45);
      assert.equal(result.pagination?.backups.page,page);assert.equal(result.backups.length,page===3?5:20);
      seenFiles.push(...result.backups.map(item=>item.id));seenJobs.push(...result.recentJobs.map(item=>item.id));
    }
    assert.deepEqual(seenFiles,ids);assert.deepEqual(seenJobs,ids);
    const independent=listBackups(admin,{page:1,jobsPage:3});
    assert.equal(independent.backups.length,20);assert.equal(independent.recentJobs.length,5);
    assert.equal(listBackups(admin).backups.length,45);assert.equal(listBackups(admin).recentJobs.length,10);
    for(const id of ids.slice(40))deleteBackup(admin,id);
    const afterDelete=listBackups(admin,{page:3,jobsPage:3});
    assert.equal(afterDelete.pagination?.backups.page,2);assert.equal(afterDelete.pagination?.backups.total,40);
    assert.equal(afterDelete.backups.length,20);assert.equal(afterDelete.pagination?.jobs.page,3);
  }finally{closeDatabaseForRestore();rmSync(storage,{recursive:true,force:true});}
});
