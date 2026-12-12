import { defineEventHandler, readBody } from "h3";
import { saveBarcodeSettings } from "../../../services/barcode-settings";
import { ok } from "../../../utils/api-response";
import { getRequestUser } from "../../../utils/request-user";

export default defineEventHandler(async event => {
  const user = getRequestUser(event);
  const body = await readBody<Record<string, unknown>>(event);
  return ok(saveBarcodeSettings(user.id, body || {}));
});
