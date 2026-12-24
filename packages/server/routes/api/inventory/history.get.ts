import { createError, defineEventHandler, getQuery } from "h3";
import { getInventoryHistory } from "../../../services/inventory.service";
import { ok } from "../../../utils/api-response";
import { getRequestUser } from "../../../utils/request-user";

export default defineEventHandler((event) => {
  const query = getQuery(event);
  const familyId = typeof query.familyId === "string" ? query.familyId : "";
  const locationId = typeof query.locationId === "string" && query.locationId ? query.locationId : undefined;

  if (!familyId) {
    throw createError({ statusCode: 400, statusMessage: "familyId 不能为空" });
  }

  const user = getRequestUser(event);
  return ok(query.page !== undefined
    ? getInventoryHistory(user, familyId, locationId, {
        page: Number(query.page), pageSize: Number(query.pageSize), q: typeof query.q === "string" ? query.q : ""
      })
    : getInventoryHistory(user, familyId, locationId));
});
