import { defineEventHandler } from "h3";
import { ok } from "../../utils/api-response";
import { getRequestUser } from "../../utils/request-user";
import {localAuthRequired,localSession} from '../../services/local-auth.service';

export default defineEventHandler((event) => {
  const user = getRequestUser(event);
  return ok({
    authenticated: user.isGatewayAuthenticated,
    uid: user.id,
    username: user.displayName,
    isAdmin: user.isGatewayAdmin,
    authMode:localAuthRequired()?'local':process.env.FNOS_SOCKET_PATH?'gateway':'development',
    mustChangePassword:localAuthRequired()?Boolean(localSession(event)?.mustChangePassword):false
  });
});
