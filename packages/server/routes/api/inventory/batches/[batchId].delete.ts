import {defineEventHandler,getRouterParam} from "h3";
import {deleteInventoryProduct} from "../../../../services/inventory.service";
import {agentManagementUser} from "../../../../utils/agent-management";
import {ok} from "../../../../utils/api-response";

export default defineEventHandler(event => ok(
  deleteInventoryProduct(getRouterParam(event,"batchId") || "",agentManagementUser(event))
));
