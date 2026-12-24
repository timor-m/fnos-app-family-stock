import { defineEventHandler } from "h3";
import { ocrJobRunner } from "../../../services/ocr-job-runner.service";
import { ocrProcessManager } from "../../../services/ocr-process.service";
import { ocrRuntimeInstaller } from "../../../services/ocr-runtime-installer.service";
import { agentManagementUser } from "../../../utils/agent-management";
import { isAppAdmin } from "../../../utils/access-control";
import { ok } from "../../../utils/api-response";

export default defineEventHandler(async event => {
  const user = agentManagementUser(event);
  await ocrProcessManager.checkRuntime();
  const status = ocrJobRunner.getStatus();
  if (isAppAdmin(user)) {
    return ok({
      ...status,
      installer: ocrRuntimeInstaller.getStatus()
    });
  }
  const { pythonBin: _pythonBin, workerScript: _workerScript, ...worker } = status.worker;
  return ok({
    ...status,
    worker: {
      ...worker,
      errorMessage: status.worker.ready ? null : "OCR 运行环境不可用，请联系应用管理员检查"
    }
  });
});
