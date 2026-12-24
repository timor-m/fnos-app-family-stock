import { defineEventHandler } from "h3";
import { ocrRuntimeInstaller } from "../../../services/ocr-runtime-installer.service";
import { requireAppAdmin } from "../../../utils/access-control";
import { ok } from "../../../utils/api-response";
import {agentManagementUser} from "../../../utils/agent-management";

export default defineEventHandler(async (event) => {
  requireAppAdmin(agentManagementUser(event));
  const installer = await ocrRuntimeInstaller.start();
  return ok({ installer });
});
