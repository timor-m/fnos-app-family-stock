import { defineEventHandler, setResponseHeader } from "h3";
import { barcodeSettings } from "../../../services/barcode-settings";
import { ok } from "../../../utils/api-response";
import { getRequestUser } from "../../../utils/request-user";

export default defineEventHandler(event => {
  setResponseHeader(event, "Cache-Control", "private, no-store");
  return ok(barcodeSettings(getRequestUser(event).id));
});
