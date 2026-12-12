import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});


test('retaking removes obsolete recognition but preserves edited values and ignores late OCR callbacks',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'stock-retake-'));process.env.STORAGE_DIR=dir;process.env.NODE_ENV='test';
 const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
 const {createIntakeDraft,saveIntakeImage,getIntakeDetail,updateIntakeDraft}=await import('./intake.service.ts');
 const {ocrJobRunner}=await import('./ocr-job-runner.service.ts');
 const runner=ocrJobRunner as unknown as {completeJob:(job:any,result:any)=>void;failJob:(job:any,error:Error)=>void};
 const user={id:'local-owner',displayName:'测试',isGatewayAuthenticated:false,isGatewayAdmin:false};
 const db=getDatabase();
 try {
  const draft=createIntakeDraft(user,{familyId:'default-family',locationId:'default-location'});
  const upload=()=>saveIntakeImage({user,intakeId:draft.id,imageRole:'product',mimeType:'image/png',data:Buffer.from('test photo')});
  await upload();
  const old=getIntakeDetail(user,draft.id);const imageId=old.media[0].id;
  const outsider={...user,id:"outside-family"};
  const {getMediaAsset,completeIntake:confirm}=await import('./intake.service.ts');
  await assert.rejects(getMediaAsset(outsider,imageId),{statusCode:404});
  await assert.rejects(getMediaAsset(outsider,imageId,{variant:"thumb"}),{statusCode:404});
  assert.throws(()=>getIntakeDetail(outsider,draft.id),{statusCode:404});
  assert.throws(()=>confirm(outsider,draft.id,{}),{statusCode:404});
  const job=db.prepare('SELECT id FROM processing_jobs WHERE intake_id=?').get(draft.id)!;
  db.prepare("UPDATE processing_jobs SET status='processing' WHERE id=?").run(job.id);
  for(const [id,key,value] of [['old-name','name','旧药'],['old-brand','brand','识别品牌']]){
   db.prepare("INSERT INTO field_candidates(id,intake_id,field_key,value_json,source,confidence,evidence_json,based_on_version) VALUES(?,?,?,?,'ocr_rule',0.9,?,?)")
    .run(id,draft.id,key,JSON.stringify(value),JSON.stringify({imageId}),old.version);
  }
  updateIntakeDraft(user,draft.id,{values:{name:'旧药',brand:'用户手改品牌',quantity:3,locationId:'default-location'}});
  db.prepare("INSERT INTO processing_jobs(id,intake_id,job_type,status,pipeline_version,deduplication_key) VALUES('old-ai',?,'ai','processing','test','old-ai')").run(draft.id);
  db.prepare("INSERT INTO ai_extraction_runs(id,job_id,intake_id,purpose,provider,model,status) VALUES('old-run','old-ai',?,'extraction','test','test','processing')").run(draft.id);
  db.prepare("INSERT INTO field_candidates(id,intake_id,field_key,value_json,source,confidence,evidence_json,based_on_version,accepted_at) VALUES('old-ai-value',?,'specification','\"旧规格\"','ai',0.9,'{}',?,CURRENT_TIMESTAMP)").run(draft.id,old.version);
  await upload();
  assert.equal(db.prepare("SELECT status FROM processing_jobs WHERE id='old-ai'").get()?.status,'cancelled');
  assert.equal(db.prepare("SELECT status FROM ai_extraction_runs WHERE id='old-run'").get()?.status,'cancelled');
  const current=getIntakeDetail(user,draft.id);
  assert.equal(current.candidates.length,0);
  assert.equal(current.userValues.name,undefined);
  assert.equal(current.userValues.brand,'用户手改品牌');
  assert.equal(current.userValues.quantity,3);
  assert.notEqual(current.media[0].id,imageId);
  const stale={id:job.id,intakeId:draft.id,imageId,imageRole:'product',fieldsJson:'{}',attempts:1};
  runner.completeJob(stale,{lines:[{id:'line',text:'旧药',confidence:0.9}]});
  runner.failJob(stale,new Error('旧任务迟到失败'));
  assert.equal(getIntakeDetail(user,draft.id).candidates.length,0);
  assert.equal(getIntakeDetail(user,draft.id).status,'queued');
  const {completeIntake}=await import('./intake.service.ts');
  const body={values:{categoryId:'category-food',name:'提前确认',quantity:2,unit:'件'}};
  const result=completeIntake(user,draft.id,body);
  assert.ok(result.batchId);
  assert.throws(()=>completeIntake(user,draft.id,body));
  const completed=getIntakeDetail(user,draft.id);
  assert.equal(completed.status,'completed');
  assert.equal(completed.jobs.some(j=>['processing','queued'].includes(j.status)),false);
  runner.failJob(stale,new Error('入库后失败'));
  assert.equal(getIntakeDetail(user,draft.id).status,'completed');
 }finally{closeDatabaseForRestore();rmSync(dir,{recursive:true,force:true});}
});
