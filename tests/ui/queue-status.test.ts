// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';

const { db } = vi.hoisted(() => ({ db: { value: null as any } }));
vi.mock('../../packages/server/database/client', () => ({ getDatabase: () => db.value }));
vi.mock('../../packages/server/services/ocr-process.service', () => ({
  ocrProcessManager: { getStatus: () => ({ state: 'ready', ready: true, running: false }) }
}));

import { ocrJobRunner } from '../../packages/server/services/ocr-job-runner.service';
import { aiJobRunner } from '../../packages/server/services/ai-job-runner.service';

beforeEach(() => {
  db.value?.close();
  db.value = new DatabaseSync(':memory:');
  db.value.exec('CREATE TABLE processing_jobs(job_type TEXT,status TEXT,stage TEXT,finished_at TEXT)');
  db.value.prepare("INSERT INTO processing_jobs(job_type,status,stage,finished_at) VALUES('ocr','failed','failed',datetime('now','-2 days'))").run();
  db.value.prepare("INSERT INTO processing_jobs(job_type,status,stage,finished_at) VALUES('ocr','failed','failed',datetime('now','-1 hour'))").run();
  db.value.prepare("INSERT INTO processing_jobs(job_type,status,stage,finished_at) VALUES('ocr','queued','waiting_runtime',NULL)").run();
  db.value.prepare("INSERT INTO processing_jobs(job_type,status,stage,finished_at) VALUES('ai','failed','failed',datetime('now','-2 days'))").run();
  db.value.prepare("INSERT INTO processing_jobs(job_type,status,stage,finished_at) VALUES('ai','failed','failed',datetime('now','-2 hours'))").run();
  db.value.prepare("INSERT INTO processing_jobs(job_type,status,stage,finished_at) VALUES('ai','queued','retry_wait',NULL)").run();
});

it('counts only recent failures while retaining queued work that is waiting or retrying',()=>{
  expect(ocrJobRunner.getStatus().queue).toEqual({ queued: 1, processing: 0, failed: 1, runnerStarted: false });
  expect(aiJobRunner.getStatus()).toEqual({ queued: 1, processing: 0, failed: 1, runnerStarted: false });
});
