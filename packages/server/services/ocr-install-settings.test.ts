import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,mkdtempSync,writeFileSync,readFileSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&context.parentURL&&!/\.(ts|js|json)$/.test(specifier)){
    const url=new URL(specifier+'.ts',context.parentURL);
    if(existsSync(fileURLToPath(url)))return next(url.href,context);
  }
  return next(specifier,context);
}});

test('OCR mirrors persist, validate input and reach the installation process',async t=>{
  const previous={...process.env},storage=mkdtempSync(join(tmpdir(),'stock-ocr-mirrors-'));
  Object.assign(process.env,{STORAGE_DIR:storage,LOG_DIR:join(storage,'logs'),NODE_ENV:'test',APP_DEPLOYMENT:'fnos'});
  const settings=await import('./ocr-install-settings.service.ts');
  const {getDatabase,closeDatabaseForRestore}=await import('../database/client.ts');
  const {ocrProcessManager}=await import('./ocr-process.service.ts');
  const {ocrRuntimeInstaller,OcrRuntimeInstaller}=await import('./ocr-runtime-installer.service.ts');
  try{
    await t.test('defaults to Tsinghua and retains a saved selection across database reloads',()=>{
      assert.equal(settings.getOcrInstallSettings().pipMirror,'tsinghua');
      assert.equal(settings.getOcrInstallSettings().mirrors.length,6);
      settings.saveOcrInstallSettings({pipMirror:'aliyun'});
      closeDatabaseForRestore();
      assert.equal(settings.getOcrInstallSettings().resolvedPipIndexUrl,'https://mirrors.aliyun.com/pypi/simple');
      settings.saveOcrInstallSettings({pipMirror:'custom',customPipIndexUrl:' https://packages.example/simple/ '});
      assert.equal(settings.getOcrInstallSettings().resolvedPipIndexUrl,'https://packages.example/simple');
    });
    await t.test('rejects invalid selections and unsafe URLs without replacing saved settings',()=>{
      for(const input of [
        {pipMirror:'unknown',customPipIndexUrl:''},
        {pipMirror:'custom',customPipIndexUrl:''},
        ...['file:///tmp/packages','https://user:pass@example.com/simple','https://example.com/simple?token=secret','https://example.com/simple#secret'].map(customPipIndexUrl=>({pipMirror:'custom',customPipIndexUrl}))
      ])assert.throws(()=>settings.saveOcrInstallSettings(input));
      assert.equal(settings.getOcrInstallSettings().resolvedPipIndexUrl,'https://packages.example/simple');
      getDatabase().prepare("UPDATE app_settings SET value_json='broken' WHERE setting_key='ocr.install'").run();
      assert.equal(settings.getOcrInstallSettings().pipMirror,'tsinghua');
    });
    await t.test('passes the saved source to the real child process and lets a retry use a different source',async()=>{
      const setup=join(storage,'setup.sh'),capture=join(storage,'selected-mirror');
      writeFileSync(setup,'#!/bin/sh\nprintf "%s" "$PIP_INDEX_URL" > "$STORAGE_DIR/selected-mirror"\n');
      process.env.OCR_SETUP_SCRIPT=setup;
      process.env.OCR_PYTHON_BIN=join(storage,'venv','bin','python');
      t.mock.method(ocrProcessManager,'checkRuntime',async()=>({ready:false}));
      for(const pipMirror of ['tencent','official']){
        const saved=settings.saveOcrInstallSettings({pipMirror,customPipIndexUrl:''});
        await ocrRuntimeInstaller.start();
        for(let i=0;i<100&&ocrRuntimeInstaller.getStatus().running;i++)await new Promise(resolve=>setTimeout(resolve,10));
        assert.equal(ocrRuntimeInstaller.getStatus().state,'failed');
        assert.equal(readFileSync(capture,'utf8'),saved.resolvedPipIndexUrl);
      }
      await new Promise(resolve=>setTimeout(resolve,30));
    });
    await t.test('shares concurrent preflight checks and launches only one installer',async()=>{
      let release:(value:{ready:boolean})=>void=()=>{};
      let checking=true;
      const gate=new Promise<{ready:boolean}>(resolve=>{release=resolve;});
      const check=t.mock.method(ocrProcessManager,'checkRuntime',()=>checking?gate:Promise.resolve({ready:false}));
      writeFileSync(process.env.OCR_SETUP_SCRIPT!,'#!/bin/sh\nprintf x >> "$STORAGE_DIR/install-count"\n');
      const first=ocrRuntimeInstaller.start(),second=ocrRuntimeInstaller.start();
      assert.equal(ocrRuntimeInstaller.getStatus().running,true);
      assert.equal(check.mock.callCount(),1);
      checking=false;
      release({ready:false});
      await Promise.all([first,second]);
      for(let i=0;i<100&&ocrRuntimeInstaller.getStatus().running;i++)await new Promise(resolve=>setTimeout(resolve,10));
      assert.equal(readFileSync(join(storage,'install-count'),'utf8'),'x');
      assert.equal(ocrRuntimeInstaller.getStatus().state,'failed');
      t.mock.method(ocrProcessManager,'checkRuntime',async()=>({ready:true}));
      assert.equal((await ocrRuntimeInstaller.start()).running,false);
      t.mock.method(ocrProcessManager,'checkRuntime',async()=>{throw Error('synthetic runtime check failure');});
      await assert.rejects(ocrRuntimeInstaller.start(),/synthetic runtime/);
      assert.equal(ocrRuntimeInstaller.getStatus().running,false);
      assert.equal(ocrRuntimeInstaller.getStatus().state,'failed');
      await new Promise(resolve=>setTimeout(resolve,30));
    });
    await t.test('persists failure details across installer reloads and verifies success after script completion',async()=>{
      const setup=process.env.OCR_SETUP_SCRIPT!;
      t.mock.method(ocrProcessManager,'checkRuntime',async()=>({ready:false}));
      writeFileSync(setup,'#!/bin/sh\nprintf "== 下载依赖 ==\\nsynthetic dependency error https://user:synthetic-secret@example.invalid/simple\\n" >&2\nexit 7\n');
      await ocrRuntimeInstaller.start();
      for(let i=0;i<100&&ocrRuntimeInstaller.getStatus().running;i++)await new Promise(r=>setTimeout(r,10));
      const restored=new OcrRuntimeInstaller();
      assert.equal(restored.getStatus().exitCode,7);
      assert.ok(restored.readLog().includes('synthetic dependency error'));
      assert.ok(!restored.readLog().includes('synthetic-secret'));
      assert.equal(statSync(restored.getStatus().logPath!).mode&0o777,0o600);
      assert.equal(restored.getStatus().stage,'下载依赖');
      writeFileSync(join(storage,'logs','ocr-install','status.json'),JSON.stringify({...restored.getStatus(),state:'installing'}));
      assert.match(new OcrRuntimeInstaller().getStatus().errorMessage!,/中断/);
      let checks=0;t.mock.method(ocrProcessManager,'checkRuntime',async()=>({ready:++checks>1}));
      writeFileSync(setup,'#!/bin/sh\nprintf "== 验证环境 ==\\n"\n');
      await ocrRuntimeInstaller.start();
      for(let i=0;i<100&&ocrRuntimeInstaller.getStatus().running;i++)await new Promise(r=>setTimeout(r,10));
      assert.equal(ocrRuntimeInstaller.getStatus().state,'succeeded');
      assert.equal(new OcrRuntimeInstaller().getStatus().state,'succeeded');
    });
    await t.test('Docker exposes the bundled state and rejects source changes',()=>{
      process.env.APP_DEPLOYMENT='docker';
      assert.equal(settings.getOcrInstallSettings().editable,false);
      assert.throws(()=>settings.saveOcrInstallSettings({pipMirror:'tsinghua',customPipIndexUrl:''}),/随镜像/);
    });
  }finally{
    t.mock.restoreAll();
    closeDatabaseForRestore();
    for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
    Object.assign(process.env,previous);
    rmSync(storage,{recursive:true,force:true});
  }
});
