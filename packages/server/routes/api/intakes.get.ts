import { createError, defineEventHandler, getQuery } from "h3";
import { listIntakeDrafts } from "../../services/intake.service";
import { ok } from "../../utils/api-response";
import { getRequestUser } from "../../utils/request-user";

export default defineEventHandler((event) => {
  const query = getQuery(event);
  const familyId = typeof query.familyId === "string" ? query.familyId : "";
  if (!familyId) {
    throw createError({ statusCode: 400, statusMessage: "familyId 不能为空" });
  }
  const user = getRequestUser(event);
  return ok(query.page !== undefined
    ? listIntakeDrafts(user, familyId, {
        page: Number(query.page), pageSize: Number(query.pageSize),
        q: typeof query.q === "string" ? query.q : "", status: typeof query.status === "string" ? query.status : "all"
      })
    : listIntakeDrafts(user, familyId));
});
