import type { H3Event } from "h3";
import { getDatabase } from "../database/client";
import { localAuthRequired } from "../services/local-auth.service";
import { getGatewayUser } from "./gateway-user";

export type RequestUser = {
  id: string;
  displayName: string;
  isGatewayAuthenticated: boolean;
  isGatewayAdmin: boolean;
};

export function getRequestUser(event: H3Event): RequestUser {
  const gatewayUser = getGatewayUser(event);
  const id = gatewayUser.uid || "local-owner";
  const displayName = gatewayUser.username || (gatewayUser.uid ? gatewayUser.uid : "家庭管理员");

  const db = getDatabase();
  db.prepare(
    `
    INSERT INTO users (id, display_name)
    VALUES (?, ?)
    ON CONFLICT(id) DO UPDATE SET
      display_name = excluded.display_name,
      updated_at = CURRENT_TIMESTAMP
  `,
  ).run(id, displayName);

  // Legacy member entries could be typed by hand. Only a gateway request proves this UID.
  if (gatewayUser.uid && gatewayUser.authenticated && !localAuthRequired()) {
    db.prepare("INSERT OR IGNORE INTO app_settings(setting_key,value_json) VALUES(?, 'true')").run(
      "gateway.seen:" + id,
    );
  }

  return {
    id,
    displayName,
    isGatewayAuthenticated: gatewayUser.authenticated,
    isGatewayAdmin: gatewayUser.isAdmin,
  };
}
