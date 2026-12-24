import { defineEventHandler } from "h3";
import { recordGuideShown } from "../../../services/setup-guide.service";
import { ok } from "../../../utils/api-response";
import { getRequestUser } from "../../../utils/request-user";

export default defineEventHandler((event) => ok(recordGuideShown(getRequestUser(event))));
