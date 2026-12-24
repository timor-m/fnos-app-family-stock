import { defineEventHandler } from "h3";
import { getSetupGuideStatus } from "../../../services/setup-guide.service";
import { ok } from "../../../utils/api-response";
import { getRequestUser } from "../../../utils/request-user";

export default defineEventHandler(async (event) => {
  return ok(await getSetupGuideStatus(getRequestUser(event)));
});
