import { defineEventHandler, readBody } from "h3";
import { submitReceipt } from "../../../services/receipt.service";
import { getRequestUser } from "../../../utils/request-user";
import { ok } from "../../../utils/api-response";
export default defineEventHandler(async (event) => {
  const { familyId, digest, rows } = await readBody(event);
  return ok(submitReceipt(getRequestUser(event), familyId, digest, rows));
});
