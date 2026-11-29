import {maintenanceOperation} from "../services/data-maintenance";
import { defineEventHandler } from "h3";
import { getDatabase } from "../database/client";
import { ocrJobRunner } from "../services/ocr-job-runner.service";
import { aiJobRunner } from "../services/ai-job-runner.service";
import { pushNotificationRunner } from "../services/push-notification.service";

export default defineEventHandler(() => {
  if(maintenanceOperation())return;
  getDatabase();
  ocrJobRunner.start();
  aiJobRunner.start();
  pushNotificationRunner.start();
});
