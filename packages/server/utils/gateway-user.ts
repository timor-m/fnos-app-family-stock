import { createError, getHeader, type H3Event } from "h3";
import { localAuthRequired, localSession } from '../services/local-auth.service';

export type GatewayUser = {
  authenticated: boolean;
  uid: string | null;
  username: string | null;
  isAdmin: boolean;
};

export function decodeGatewayHeaderValue(value: string): string {
  if (!/[\u0080-\u00ff]/.test(value) || /[^\u0000-\u00ff]/.test(value)) return value;
  const decoded = Buffer.from(value, "latin1").toString("utf8");
  return decoded.includes("\uFFFD") ? value : decoded;
}

export function getGatewayUser(event: H3Event): GatewayUser {
  if (localAuthRequired()) {
    const session=localSession(event);
    if (!session) throw createError({statusCode:401,statusMessage:'请先登录家藏'});
    return {authenticated:true,uid:session.userId,username:session.displayName,isAdmin:session.isAdmin};
  }
  if (!process.env.FNOS_SOCKET_PATH) {
    return {
      authenticated: false,
      uid: null,
      username: null,
      isAdmin: false
    };
  }

  const uid = getHeader(event, "x-trim-userid")?.trim() || null;
  if(!uid)throw createError({statusCode:401,statusMessage:'请先通过飞牛登录'});
  const username = decodeGatewayHeaderValue(getHeader(event, "x-trim-username") || "").trim() || null;
  const adminHeader = (getHeader(event, "x-trim-isadmin") || "").trim().toLowerCase();

  return {
    authenticated: Boolean(uid),
    uid,
    username,
    isAdmin: ["true", "1", "yes"].includes(adminHeader)
  };
}
