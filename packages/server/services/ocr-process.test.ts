import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {existsSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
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

test("OCR reuses a busy worker, releases it after idle and restarts on demand", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ocr-idle-"));
  const script = join(dir, "worker.cjs");
  const previous = { ...process.env };
  process.env.OCR_PYTHON_BIN = process.execPath;
  process.env.OCR_WORKER_SCRIPT = script;
  writeFileSync(script, `
    console.log(JSON.stringify({type:"ready",ok:true}));
    if (process.argv.includes("--check")) {
      require("node:fs").appendFileSync(__filename + ".checks", "1");
    } else {
      require("node:readline").createInterface({input:process.stdin}).on("line", line => {
        const {id,imagePath} = JSON.parse(line);
        if (imagePath !== "slow") console.log(JSON.stringify({id,ok:true,engine:String(process.pid)}));
      });
    }
  `);
  const { ocrProcessManager: worker } = await import("./ocr-process.service.ts");
  t.after(() => {
    worker.stop();
    process.env = previous;
    rmSync(dir, {recursive:true, force:true});
  });
  t.mock.timers.enable({apis:["setTimeout", "Date"], now: Date.now()});
  const first = await worker.recognize("first", "");
  t.mock.timers.tick(59_000);
  assert.equal((await worker.recognize("second", "")).engine, first.engine);
  t.mock.timers.tick(59_999);
  assert.equal(worker.getStatus().running, true);
  t.mock.timers.tick(1);
  assert.equal(worker.getStatus().running, false);
  assert.equal(worker.getStatus().ready, true);
  const next = await worker.recognize("next", "");
  assert.notEqual(next.engine, first.engine);
  assert.throws(() => process.kill(Number(first.engine), 0), {code:"ESRCH"});

  t.mock.timers.tick(50_000);
  const slow = assert.rejects(worker.recognize("same-id", "slow"), /识别超时/);
  const retry = worker.recognize("same-id", "retry");
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(179_999);
  assert.equal(worker.getStatus().running, true);
  const checks = () => readFileSync(script + ".checks", "utf8");
  const before = checks();
  await worker.checkRuntime();
  assert.equal(checks(), before);
  t.mock.timers.tick(1);
  await slow;
  const recovered = await retry;
  assert.notEqual(recovered.engine, next.engine);
  assert.throws(() => process.kill(Number(next.engine), 0), {code:"ESRCH"});
  await worker.checkRuntime(true);
  assert.equal(checks().length, before.length + 2);
  t.mock.timers.tick(60_000);
  assert.equal(worker.getStatus().running, false);
});

test("OCR drains queued jobs immediately, then resumes idle polling", async t => {
  const {ocrJobRunner: runner} = await import("./ocr-job-runner.service.ts");
  const {ocrProcessManager: worker} = await import("./ocr-process.service.ts");
  const delays: Array<number | undefined> = [];
  let jobs = 2;
  const loop = runner as any;
  t.mock.method(loop, "schedule", (delay?: number) => delays.push(delay));
  t.mock.method(loop, "recoverExpiredJobs", () => {});
  t.mock.method(loop, "hasEligibleJob", () => jobs > 0);
  t.mock.method(loop, "claimJob", () => ({id:String(jobs--), storagePath:"sample.jpg"}));
  t.mock.method(loop, "completeJob", () => {});
  t.mock.method(worker, "checkRuntime", async () => ({ready:true}));
  t.mock.method(worker, "recognize", async () => ({ok:true}));
  await loop.tick();
  await loop.tick();
  await loop.tick();
  assert.deepEqual(delays, [0, 0, undefined]);
});
