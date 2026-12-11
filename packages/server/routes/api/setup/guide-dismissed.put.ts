import { defineEventHandler } from "h3";
import { dismissSetupGuide } from "../../../services/setup-guide.service";
import { ok } from "../../../utils/api-response";
import { getRequestUser } from "../../../utils/request-user";

export default defineEventHandler((event) => ok(dismissSetupGuide(getRequestUser(event))));
