import { testStoredQQ } from "../../../../services/push-notification.service";
import { defineEventHandler, readBody, setResponseHeader } from "h3";
import { probeRequest } from "../../../../services/qqbot-probe.service";
import { requireAppAdmin } from "../../../../utils/access-control";
import { ok } from "../../../../utils/api-response";
import { getRequestUser } from "../../../../utils/request-user";

export default defineEventHandler(async (event) => {
  const user = getRequestUser(event);
  requireAppAdmin(user);
  setResponseHeader(event, "Cache-Control", "no-store");
  const body = (await readBody<Record<string, unknown>>(event)) || {};
  if (body.action === "savedPush") return ok(await testStoredQQ(user.id, body.stage));
  return ok(probeRequest(user.id, body));
});
