import { defineEventHandler, getRouterParam, setResponseHeader } from "h3";
import { listMemberCandidates } from "../../../../services/catalog.service";
import { ok } from "../../../../utils/api-response";
import { getRequestUser } from "../../../../utils/request-user";

export default defineEventHandler((event) => {
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const familyId = getRouterParam(event, "familyId");
  return ok(listMemberCandidates(getRequestUser(event), familyId || ""));
});
