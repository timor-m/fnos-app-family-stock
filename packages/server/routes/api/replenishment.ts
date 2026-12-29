import { createError, defineEventHandler, getQuery, readBody } from 'h3';
import { listReplenishment, changeReplenishment } from '../../services/replenishment.service';
import { getRequestUser } from '../../utils/request-user';
import { ok } from '../../utils/api-response';

export default defineEventHandler(async (event) => {
  const user = getRequestUser(event);
  const method = event.req.method;
  if (method === 'GET') return ok(listReplenishment(user, String(getQuery(event).familyId || '')));
  if (method === 'POST' || method === 'DELETE')
    return ok(
      changeReplenishment(user, (await readBody<Record<string, unknown>>(event)) ?? {}, method === 'DELETE'),
    );
  throw createError({ statusCode: 405, statusMessage: '请求方法无效' });
});
