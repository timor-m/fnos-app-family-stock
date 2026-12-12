// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { mockEvent } from 'h3';

const { currentUser } = vi.hoisted(() => ({ currentUser: { value: { id: 'member', displayName: '成员', isGatewayAuthenticated: true, isGatewayAdmin: false } } }));
vi.mock('../../packages/server/utils/agent-management', () => ({ agentManagementUser: () => currentUser.value }));
vi.mock('../../packages/server/services/ocr-process.service', () => ({ ocrProcessManager: { checkRuntime: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('../../packages/server/services/ocr-job-runner.service', () => ({
  ocrJobRunner: {
    getStatus: () => ({
      worker: {
        state: 'unavailable', ready: false, running: false, engine: null, modelVersion: null,
        errorCode: 'OCR_RUNTIME_UNAVAILABLE', errorMessage: '/private/python ENOENT',
        pythonBin: '/private/python', workerScript: '/private/worker.py'
      },
      queue: { queued: 1, processing: 0, failed: 0, runnerStarted: true }
    })
  }
}));
vi.mock('../../packages/server/services/ocr-runtime-installer.service', () => ({
  ocrRuntimeInstaller: {
    getStatus: () => ({ state: 'failed', running: false, logTail: ['private install output'], logPath: '/private/install.log' })
  }
}));

import handler from '../../packages/server/routes/api/ocr/status.get';

beforeEach(() => {
  currentUser.value = { id: 'member', displayName: '成员', isGatewayAuthenticated: true, isGatewayAdmin: false };
});

it('keeps installer details and filesystem paths available to application admins', async () => {
  currentUser.value = { id: 'admin', displayName: '管理员', isGatewayAuthenticated: true, isGatewayAdmin: true };
  const response = await handler(mockEvent('/')) as any;
  expect(response.data.installer.logTail).toEqual(['private install output']);
  expect(response.data.worker.pythonBin).toBe('/private/python');
  expect(response.data.worker.workerScript).toBe('/private/worker.py');
  expect(response.data.queue).toEqual({ queued: 1, processing: 0, failed: 0, runnerStarted: true });
});

it('keeps OCR state available to members without leaking installer logs or paths', async () => {
  const response = await handler(mockEvent('/')) as any;
  expect(response.data.installer).toBeUndefined();
  expect(response.data.worker.pythonBin).toBeUndefined();
  expect(response.data.worker.workerScript).toBeUndefined();
  expect(response.data.worker.errorMessage).toBe('OCR 运行环境不可用，请联系应用管理员检查');
  expect(response.data.queue.queued).toBe(1);
  expect(JSON.stringify(response)).not.toContain('/private/');
});
