# 接口参考

[文档索引](README.md)

以下路径以 `/api/` 为起点。Docker 根路径部署直接使用这些地址，飞牛原生包需在前面加 `/app/fnos-app-family-stock`。Docker 的根路径调整包含在待发布的 1.0.5 中，旧前缀地址会跳转到对应新路径。网页调用复用前端请求工具，按当前登录账号和家庭权限校验访问。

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
- `GET /api/assets?familyId=...&scope=inventory&view=summary&assetType=all&page=1&pageSize=20`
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
- `GET /api/subscriptions/:id`
- `POST /api/subscriptions`
- `PATCH /api/subscriptions/:id`
- `DELETE /api/subscriptions/:id`
- `POST /api/subscriptions/:id/renew`
- `GET /api/subscriptions/:id/logo`
- `POST /api/subscriptions/:id/logo`

取消订阅通过 `PATCH /api/subscriptions/:id` 更新状态。

## 存放位置照片

`GET families` 中每个存放位置增加 `hasPhoto`、`photoVersion`，兼容原有仅名称的位置。

- `GET storage-places/:storagePlaceId/photo`：家庭成员读取 JPEG，响应使用 `private, no-store` 缓存策略。
- `POST storage-places/:storagePlaceId/photo?version=N`：管理者上传原始 JPG / PNG 请求体，`Content-Type` 为 `image/jpeg` 或 `image/png`，最大 8 MB，最长边 8192、总像素不超过 16 × 1024²。转为最长边 1600 的 JPEG，返回 `{hasPhoto:true,photoVersion:N+1}`。
- `DELETE storage-places/:storagePlaceId/photo?version=N`：管理者移除照片，返回 `{hasPhoto:false,photoVersion:N+1}`。

写操作沿用浏览器请求校验，必须传当前 `photoVersion`，版本冲突返回 409。照片路径不暴露给客户端；位置或所属地点删除后清理照片。数据库版本 10 自动为旧位置补充可空照片字段，完整备份校验包含照片引用和摘要，旧备份仍可迁移。

## 列表分页

新列表请求使用 `page`（从 1 开始）和 `pageSize`（默认 20、上限 50），返回 `items`、筛选后完整 `total`、实际 `page` 和 `pageSize`。页码超过末页时自动回退，适用于删除、取消和记录减少后的刷新。已有旧调用不带 `page` 时保留原响应结构。

| 列表 | 分页请求与附加字段 |
| --- | --- |
| 库存、临期混排 | `GET assets`；`scope=inventory/expiry`、`view=summary/batches`、`assetType=all/physical/subscription`、`q`、`locationId`、`storagePlaceId`；库存还支持 `stock=low`、`productId`、`unit`。返回 `physicalCount` 与 `subscriptionCount`，先筛选并合并排序，再统一分页。 |
| 历史物品 | `GET inventory/history?familyId=...&page=1`，支持 `locationId` 与 `q`。 |
| 录入任务、待处理 | `GET intakes?familyId=...&page=1&status=all`，状态支持 `all/pending/review/processing/completed`，支持 `q`。额外 `meta.pendingCount/actionCount/processingCount` 为全家庭统计，不受页码或当前筛选影响。 |
| 订阅管理 | `GET subscriptions?familyId=...&page=1`，支持 `q`、`status=active/cancelled/all`；`monthlyTotals` 保持全家庭有效订阅汇总。 |
| Docker 本地账号 | `GET auth/accounts?page=1&pageSize=10`，支持 `q`、`status=all/enabled/disabled`；仍使用 `accounts`、`families` 字段，并增加 `total/page/pageSize`。 |
| 备份、维护任务 | `GET backups?page=1&pageSize=20&jobsPage=1&jobsPageSize=20`；文件与维护任务各自排序分页，元数据位于 `pagination.backups` 与 `pagination.jobs`。 |
| Agent 授权、待确认/执行结果 | 分别使用 `GET agent/grants?page=1&pageSize=10` 与 `GET agent/operations?page=1&pageSize=10`，按当前用户授权范围分页；翻页保留未保存的接入设置。初次设置响应中的分页元数据为 `grantPagination`、`operationPagination`。 |

`dashboard` 保留概览与旧接口契约；主库存和临期列表使用 `assets`，翻页不重新加载整个 dashboard。概览中的最近入库、临期关注等简短预览继续提供进入完整列表的入口。

具体参数和权限规则以 `packages/server/routes/api/` 与对应领域服务为准。外部自动化接入见 MCP 使用说明。

[Docker 登录与初始化](DOCKER.md#访问路径与首次登录) · [MCP 使用说明](MCP_USAGE.md) · [本地开发](DEVELOPMENT.md)

## 衣橱与家庭共享（数据库 v12）

所有衣橱接口都要求当前登录身份，默认按档案 `owner_user_id` 隔离；仅当所有者明确共享给家庭且所有者与访问者仍在该家庭时，允许家人查看或协作。系统管理员无额外绕过权限。未授权记录和图片返回 404，只读写入返回 403。档案更新、共享及整档删除始终仅所有者可操作。

| 接口 | 用途 |
| --- | --- |
| `GET /api/wardrobe/profiles` | 本人及可访问共享档案、数量和价格汇总；首次访问创建私有“我的衣橱”；包含 `access=owner/view/collaborate`、`ownerName` 和 `sharing` |
| `GET /api/wardrobe/{items,brands,outfits}` | 按 `profileId` 查询，支持 `page`、`pageSize`（默认 20，最大 50）、`q` |
| `POST /api/wardrobe/{profiles,items,brands,outfits}` | 新增本人档案，或在本人/可协作档案内新增记录 |
| `GET /api/wardrobe/:resource/:id` | 获取一条所属记录 |
| `PUT /api/wardrobe/:resource/:id` | 更新，必须传当前整数 `version` |
| `DELETE /api/wardrobe/:resource/:id` | 删除，JSON 传 `version` |
| `GET /api/wardrobe/{items,brands}/:id/image` | 读取照片或 Logo，禁止共享缓存 |
| `POST /api/wardrobe/{items,brands}/:id/image?version=N` | 原始 JPG / PNG 图片上传，衣物 8 MB、品牌 2 MB 上限 |
| `DELETE /api/wardrobe/{items,brands}/:id/image?version=N` | 删除图片，递增版本 |

衣物与搭配可按 `season=auto/all/spring/summer/autumn/winter` 筛选；`auto` 依据上海时区的北半球月份。衣物还支持 `category`（预设主或子分类键）、`gender=all/unisex/female/male`、`brandId`。分页响应为 `{items,total,page,pageSize,resolvedSeason}`。

档案字段为 `name,gender`；品牌为 `profileId,name`；衣物为 `profileId,name,categoryKey,gender,seasons,brandId,price,size,storageNote,notes,tags`。`price` 为最多两位小数的元金额，响应使用整数 `priceCents`；未知价格可留空。`seasons` 是非空季节数组，`tags` 最多 12 个，每个最多 24 字。分类定义见 `packages/shared/wardrobe.ts`。

搭配为 `profileId,name,seasons,notes,itemIds`，`itemIds` 只能引用同一档案内的 1–20 件衣物。响应包含实时关联衣物及 `totalPriceCents`。版本冲突返回 409。

跨安装恢复后，`GET /api/backups` 的 `recovery.wardrobes` 提供待分配档案的名称和历史归属，不提供衣物内容。管理员可向现有 `POST /api/backups/assign` 传 `{wardrobeProfileId,userId,displayName}`，将历史档案分配给新登录账号。Docker / 本地认证必须选择已启用的本地账号；已完成分配的档案拒绝再次改派。

档案 POST/PUT 可传 `sharing: {mode: "private" | "view" | "collaborate", familyId?: string}`；新建默认私有，更新省略 `sharing` 保持原权限。非私有模式必须选择所有者已加入的家庭。共享覆盖档案内衣物、品牌、搭配、图片与全局搜索。数据库 v11 升级默认无共享，跨安装迁移恢复清除共享授权。
