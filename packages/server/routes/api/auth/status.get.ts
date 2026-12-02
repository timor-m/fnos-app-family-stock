import { defineEventHandler, setHeader } from 'h3';
import { localAuthStatus } from '../../../services/local-auth.service';
import { ok } from '../../../utils/api-response';
export default defineEventHandler(event=>{setHeader(event,'Cache-Control','private, no-store');return ok(localAuthStatus(event));});
