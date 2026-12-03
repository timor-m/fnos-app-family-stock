# 接口参考

[文档索引](README.md)

业务接口位于 `/app/fnos-app-family-stock/api/` 下，以下路径省略应用前缀。网页调用复用前端请求工具，按当前登录账号和家庭权限校验访问。

## 库存、录入与配置

- `GET /api/health`
- `GET /api/session`
- `GET /api/system`
- `GET /api/config`
- `GET /api/families`
- `POST /api/families`
- `PATCH /api/families/:familyId`
- `GET /api/families/:familyId/members`
- `POST /api/families/:familyId/members`
- `DELETE /api/families/:familyId/members/:userId`
- `POST /api/families/:familyId/locations`
- `PATCH /api/locations/:locationId`
- `DELETE /api/locations/:locationId`
- `POST /api/locations/:locationId/storage-places`
- `PATCH /api/storage-places/:storagePlaceId`
- `DELETE /api/storage-places/:storagePlaceId`
- `GET /api/categories`
- `GET /api/dashboard?inventoryLimit=20&inventoryOffset=0&search=...&stock=low`
- `GET /api/notifications/push/settings`
- `PUT /api/notifications/push/settings`
- `POST /api/notifications/push/test`
- `POST /api/notifications/push/send-now`
- `POST /api/inventory/intakes`
- `PATCH /api/inventory/batches/:batchId`
- `POST /api/inventory/batches/:batchId/operations`
- `GET /api/inventory/history?familyId=...&locationId=...`
- `POST /api/intakes`
- `GET /api/intakes?familyId=...`
- `GET /api/intakes/:intakeId`
- `PATCH /api/intakes/:intakeId`
- `POST /api/intakes/:intakeId/images`
- `POST /api/intakes/:intakeId/retry`
- `POST /api/intakes/:intakeId/cancel`
- `POST /api/intakes/:intakeId/complete`
- `POST /api/intakes/:intakeId/ocr/rerun`
- `POST /api/intakes/:intakeId/ai/reextract`
- `GET /api/media/:mediaId`
- `GET /api/ocr/status`
- `POST /api/ocr/install`
- `GET /api/ai/settings`
- `PUT /api/ai/settings`
- `POST /api/ai/test`
- `GET /api/ai/status`

## 订阅与会员

- `GET /api/subscriptions?familyId=...`
- `POST /api/subscriptions`
- `PATCH /api/subscriptions/:id`
- `DELETE /api/subscriptions/:id`
- `POST /api/subscriptions/:id/renew`
- `GET /api/subscriptions/:id/logo`
- `POST /api/subscriptions/:id/logo`

取消订阅通过 `PATCH /api/subscriptions/:id` 更新状态。

具体参数和权限规则以 `packages/server/routes/api/` 与对应领域服务为准。外部自动化接入见 MCP 使用说明。

[Docker 登录与初始化](DOCKER.md#访问路径与首次登录) · [MCP 使用说明](MCP_USAGE.md) · [本地开发](DEVELOPMENT.md)
