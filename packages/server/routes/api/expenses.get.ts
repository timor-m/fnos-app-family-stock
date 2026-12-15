import { defineEventHandler, getQuery } from 'h3';
import { getExpenseStats } from '../../services/expense.service';
import { ok } from '../../utils/api-response';
import { getRequestUser } from '../../utils/request-user';

export default defineEventHandler(event => ok(getExpenseStats(getRequestUser(event), getQuery(event))));
