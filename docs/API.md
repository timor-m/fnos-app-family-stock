# 接口参考

[文档索引](README.md)

以下路径以 `/api/` 为起点。Docker 根路径部署直接使用这些地址，飞牛原生包需在前面加 `/app/fnos-app-family-stock`。Docker 的旧前缀地址会跳转到对应新路径。网页调用复用前端请求工具，按当前登录账号和家庭权限校验访问。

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

`GET /api/ocr/status` 对普通成员仅返回脱敏后的 Worker 与队列状态；安装器、安装日志、文件路径和详细环境错误仅应用管理员可见。

## 首页、批量操作和条码查询

- `GET /api/dashboard?familyId=...` 在有权限时返回 `homePreferences` 和 `homeStats`。分类、地点、保质期按当前范围全部在库批次聚合，分组字段为 `label` 和 `count`。
- `POST /api/home-preferences` 接收 `{familyId,preferences}`。按登录账号及家庭保存，返回保存后的偏好。偏好包含有序模块 `modules`、1 至 4 个快捷入口 `actions`、每组条数 `limit`（3、5、8）和默认图表 `chart`（`category`、`location`、`expiry`、`cost`）。可选值见 [首页配置](../packages/shared/home.ts)。
- `POST /api/list-batch` 接收 `{action,scope,items}`，每次 1 至 50 条不同记录。库存操作的 `scope` 为家庭 ID，支持 `transfer`（另传 `toLocationId` 和可选的 `toStoragePlaceId`）和 `archive-products`。衣物操作的 `scope` 为衣橱档案 ID，支持 `classify`（另传 `categoryKey`）和 `archive-clothes`。每条记录需带 ID 和对应版本或库存快照，成功返回 `{count}`。
- `GET /api/inventory/barcode?familyId=...&barcode=...` 接收 8 至 14 位数字字符串，保留前导零。先查家庭商品，未命中时按账号配置查询外部建议。
- `GET /api/inventory/barcode-settings` 返回 `{source,hasKey,customAvailable}`。`PUT` 同一路径保存当前账号的配置。来源为 `local`、`apizero` 或已配置服务地址的 `custom`。省略 `apiKey` 保留密钥，传 `removeKey:true` 清除。
- `POST /api/inventory/barcode-test` 的 `mode` 为 `anonymous`、`saved` 或 `draft`。测试临时密钥时另传 `apiKey`，测试不会保存配置。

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

订阅新增可选字段 `categoryKey`（ai/vpn/entertainment/fitness/learning/shopping/membership/cloud/software/other）、`autoRenew`、`isTrial`、`trialEndsOn` 和 `reminderDays`。分类单选；提醒天数为 0–365，`null` 跟随全局设置，0 表示到期当天起提醒；`isTrial=true` 时试用结束日期必须与首次付费日期 `nextPaymentDate` 一致。旧记录默认“其他”、不标记自动续费和试用，提醒沿用全局设置；旧调用省略新增字段时保留已有值。

- `GET subscriptions?familyId=...&page=1&categoryKey=ai&q=...` 支持分类和名称/备注搜索，月均总额仍按整个家庭的有效订阅、币种分别计算。
- `GET subscriptions/statistics?familyId=...&year=2027&currency=CNY` 返回月均预算、已记录支出、所选年份中今天及之后的预计付款、分类/服务明细和每月统计。历史按付款快照统计；预测按当前价格及继续订阅估算，未标记自动续费的免费试用不计入预测。不同币种不合并、不换汇。
- `POST subscriptions/:id/payments` 接收 `{requestId,amount,currency,paidAt,notes?}`，只补录已付款，不推进续费日期。`requestId` 为 8–120 位字母、数字、下划线或连字符，同一请求重试复用编号；参数变化返回 409。付款日期不能晚于今天。
- `POST subscriptions/:id/renew` 继续要求 `version`，现在会在同一事务中记录一笔已付款并推进一期；试用转为付费。可传 `amount`、`currency`、`paidAt`、`notes` 和 `requestId`，省略时按当前价格和确认当天记账。版本冲突或写账失败不会部分更新；显式请求编号支持安全重试。本接口不会实际支付或扣款。
- `GET subscriptions/payments?familyId=...&year=2027&currency=CNY&page=1` 分页读取付款快照，可按 `subscriptionId`、`categoryKey`、`month=2027-01` 筛选。删除订阅后付款快照和原订阅编号仍保留。
- `DELETE subscription-payments/:id` 仅家庭管理者可删除错误账目，不退款，也不修改订阅日期。

`cycle` 支持 `weekly/monthly/quarterly/yearly/lifetime`。`lifetime` 表示一次性买断 / 终身，`amount` 为买断价格；`nextPaymentDate` 可省略或传 `null`，保存后返回 `null`，`renewalDate` 也为 `null`。买断模式会清除 `autoRenew`、`isTrial`、`trialEndsOn` 和 `reminderDays`，不参与续费提醒、临期查询、月均预算与未来付款预测；调用 `renew` 返回 400。购买日期及实付金额通过 `payments` 登记后计入对应月份的实际支出，保存订阅本身不会生成付款。周期订阅仍必须提供有效的下次付款日期，切换计费方式保留已有付款历史。

自动续费标记只描述用户在服务商处的设置。各订阅的试用/续费提醒使用应用现有推送通道，管理员可从编辑页打开推送设置。

## 统一位置树

数据库版本 17 起，原地点和具体位置统一存储为 `locations` 节点。`GET families` 的 `locations` 是扁平节点列表，每个节点包含 `parentId`（顶层为空）、`nodeName`（自身名称）、`name`（完整路径）、`isDefault`、`hasPhoto` 和 `photoVersion`。`kind` 仅保留旧类型信息；兼容字段 `storagePlaces` 为空，不再表示第二种节点。

- `POST families/:familyId/locations` 接收 `{name,parentId?}`，省略或传空上级创建顶层节点。
- `PATCH locations/:locationId` 接收 `{name,parentId?}`；省略 `parentId` 保持原上级，显式传 `null` 提升至顶层。跨家庭上级、自身或后代上级被拒绝，同级重名返回 409。
- 节点有下级、库存（含零库存和回收站）、草稿或历史流水引用时不能删除。删除不清空库存位置；家庭至少保留一个节点，删除无引用的默认节点时自动选择剩余节点作为默认位置。
- 入库、库存编辑和设备位置使用 `locationId`，调拨使用 `toLocationId`，可选择任意深度的节点。名称展示返回完整路径。
- `assets` 和 `dashboard` 的 `locationId` 默认包含下级；`includeChildren=false` 仅匹配当前节点。MCP `search_inventory` 使用相同语义。

旧 `storagePlaceId` / `toStoragePlaceId` 参数保留在接口兼容边界，由所属关系校验后转换为统一位置 ID，不再落入独立库存列。迁移的旧位置 ID 冲突映射保存在应用配置中，家庭响应中的 `legacyStoragePlaceIds` 仅返回本家庭的映射，供浏览器迁移偏好。旧创建、重命名及删除位置接口暂保留为统一节点操作的别名。当前兼容期内保留这些入口；下一个主版本移除前须发布弃用说明并更新 MCP 客户端和自动化脚本。

## 存放位置照片

`GET families` 中每个存放位置增加 `hasPhoto`、`photoVersion`，兼容原有仅名称的位置。

- `GET storage-places/:storagePlaceId/photo`：家庭成员读取 JPEG，响应使用 `private, no-store` 缓存策略。
- `POST storage-places/:storagePlaceId/photo?version=N`：管理者上传原始 JPG / PNG 请求体，`Content-Type` 为 `image/jpeg` 或 `image/png`，最大 8 MB，最长边 8192、总像素不超过 16 × 1024²。转为最长边 1600 的 JPEG，返回 `{hasPhoto:true,photoVersion:N+1}`。
- `DELETE storage-places/:storagePlaceId/photo?version=N`：管理者移除照片，返回 `{hasPhoto:false,photoVersion:N+1}`。

写操作沿用浏览器请求校验，必须传当前 `photoVersion`，版本冲突返回 409。照片路径不暴露给客户端；节点实际删除后清理照片，有下级的节点不能直接删除。照片接口的 ID 现在可指向任意统一位置节点，沿用旧 URL 和图片文件路径；完整备份校验包含照片引用和摘要，旧备份仍可迁移。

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
| Agent 调用记录 | `GET agent/logs?limit=20&offset=0`，支持 `search`、`tool` 和 `status=success/failed/rejected/conflict`。`decide_operation` 记录人工确认结果，`completed` 统一映射为 `success`；重复确认不重复写入。 |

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
| `DELETE /api/wardrobe/:resource/:id` | 移入回收站，JSON 传 `version`，返回 `trash` 恢复凭据 |
| `GET /api/wardrobe/{items,brands}/:id/image` | 读取照片或 Logo，禁止共享缓存 |
| `POST /api/wardrobe/{items,brands}/:id/image?version=N` | 原始 JPG / PNG 图片上传，衣物 8 MB、品牌 2 MB 上限 |
| `DELETE /api/wardrobe/{items,brands}/:id/image?version=N` | 删除图片，递增版本 |

衣物与搭配可按 `season=auto/all/spring/summer/autumn/winter` 筛选；`auto` 依据上海时区的北半球月份。衣物还支持 `category`（预设主或子分类键）、`gender=all/unisex/female/male`、`brandId`。分页响应为 `{items,total,page,pageSize,resolvedSeason}`。

档案字段为 `name,gender`；品牌为 `profileId,name`；衣物为 `profileId,name,categoryKey,gender,seasons,brandId,price,size,locationId,storageNote,notes,tags`。`locationId` 可为空，用于引用当前用户已加入家庭的位置树节点，响应同时返回 `locationName` 完整路径；共享成员没有该位置所在家庭权限时保留 `locationId` 但 `locationName` 为 `null`。`storageNote` 是独立的补充说明，不与位置树重复。衣物列表可用 `locationId` 筛选，包含所选节点的下级位置。`price` 为最多两位小数的元金额，响应使用整数 `priceCents`；未知价格可留空。`seasons` 是非空季节数组，`tags` 最多 12 个，每个最多 24 字。分类定义见 `packages/shared/wardrobe.ts`。

搭配为 `profileId,name,seasons,notes,itemIds`，`itemIds` 只能引用同一档案内的 1–20 件衣物。响应包含实时关联衣物及 `totalPriceCents`。版本冲突返回 409。

跨安装恢复后，`GET /api/backups` 的 `recovery.wardrobes` 提供待分配档案的名称和历史归属，不提供衣物内容。管理员可向现有 `POST /api/backups/assign` 传 `{wardrobeProfileId,userId,displayName}`，将历史档案分配给新登录账号。Docker / 本地认证必须选择已启用的本地账号；已完成分配的档案拒绝再次改派。

档案 POST/PUT 可传 `sharing: {mode: "private" | "view" | "collaborate", familyId?: string}`；新建默认私有，更新省略 `sharing` 保持原权限。非私有模式必须选择所有者已加入的家庭。共享覆盖档案内衣物、品牌、搭配、图片与全局搜索。数据库 v11 升级默认无共享，跨安装迁移恢复清除共享授权。

## 设备与保修（数据版本 13）

- `POST /api/inventory/intakes` 与拍照草稿 `values` 可选 `asset`：`managed`、`model`、`serialNumber`、`startedAt`、`warrantyStart`、`warrantyUntil`、`warrantyProvider`、`warrantyNotes`、初始 `status=in_use|idle`。省略时保持原数量管理，普通库存也可记录保修。
- `GET /api/inventory/batches/:batchId` 返回一条完整库存资料，包含可选 `asset` 摘要。
- `GET /api/inventory/batches/:batchId/asset` 返回当前批次、同物品设备、保修状态、持有成本及最近 100 条设备操作记录。
- `POST /api/inventory/batches/:batchId/asset` 必须带最新整数 `version`，冲突返回 409。`action=configure` 配置普通保修／开启设备，转换须 `confirmed:true`；`action=update` 修改设备资料；`action=status` 传 `status=in_use|idle|transferred|retired`、可选 `endedAt,reason` 并明确确认；`action=move` 传同家庭 `locationId,storagePlaceId`。
- `GET /api/assets` 可传 `deviceStatus=all|in_use|idle|transferred|retired`，设备过滤包括历史设备；省略保持原在库查询。日期排序与列表展示的保修日期一致。
- Dashboard 增加 `warrantyReminders`，30 天内到期且在库的设备或普通保修批次进入提醒。

以上接口均按家庭成员权限读取／操作。设备写接口要求同源浏览器请求，拒绝 Agent 令牌；MCP 不提供设备专用写工具，通用消耗／盘点不能修改单件设备。药品不可转入单件设备管理。备份校验检查新表、外键和设备状态与数量的一致性；恢复沿用本机／迁移恢复契约。

### 设备详情补齐（数据版本 14）

`asset.installationPosition` 为可选安装位置，独立于地点／存放位置。设备明细 `items[].elapsedUseDays` 返回自然日启用时长（包含闲置，结束后冻结），不记录打卡时长。

设备详情响应增加 `maintenance` 数组。沿用 `POST /api/inventory/batches/:batchId/asset`、同源校验、家庭权限和批次 `version`：

- `action=maintenance_save`：`planId`（新增省略）、`name`、整数 `intervalValue`、`intervalUnit=days|months`、`nextDue`；名称在同设备内唯一，每台最多 20 个项目。周期天数上限 36500、月数上限 1200。
- `action=maintenance_complete`：`planId,completedAt,notes?,confirmed:true`，完成后从完成日重新计算下次日期，追加操作历史并递增版本，重复旧版本返回 409。
- `action=maintenance_toggle`：`planId,enabled`；只停用提醒，保留计划与历史。

维护仅用于已开启单件管理且仍在用／闲置的设备，不改变数量或保修。完成日不得晚于今天、早于购买日期，且必须晚于该项目最近完成日；下次日期须晚于最近完成日。项目 ID 必须属于当前设备。

Dashboard 增加 `maintenanceReminders`，包括提前 7 天及逾期项目；库存 `asset.nextMaintenance` 返回最近启用的项目摘要。消息忽略按项目、下次日期和最近完成日匹配；外部推送按同样周期成功后去重。备份校验增加维护表、日期和周期检查；v13 升级保留设备身份，安装位置为空，不自动生成维护计划。


## 回收站（数据版本 15）

- `GET /api/trash`：`scope=all|inventory|wardrobe`、`q`、`page`；按当前权限过滤后搜索及分页，每页 20 条。返回记录包含 `kind,id,name,revision,deletedAt,deletedByName,sourceName,categoryName,batchCount,barcodeConflict`。
- `POST /api/trash/restore`：传 `{kind,id,revision,name?,clearBarcode?}`。`kind=inventory|profiles|items|brands|outfits`，`revision` 必须与本次删除相符；已恢复、再次删除、重名或条码冲突返回 409。条码冲突需显式 `clearBarcode:true`，仅清除被恢复记录的条码，不合并库存。名称可选，最多 80 字。
- 库存整物品删除及衣橱整条记录删除返回 `trash:{kind,id,revision}`，可用于即时撤销。恢复不修改数量、设备状态、药品包装或原关联。

接口要求当前浏览器登录及页面校验，拒绝 Agent 令牌。库存按当前家庭成员授权；衣橱按当前所有权／协作权授权，已删除档案仅所有者可恢复。只读共享、已移除的家庭成员及无对应权限的管理员均不能恢复。删除父档案后，子记录须先恢复父档案再操作。

数据版本 15 增加删除人、删除修订号、衣橱原名称及 `recycle_events` 删除／恢复审计。完整备份保留回收站数据、图片及审计；旧版软删除库存升级后可恢复，旧版已物理删除的衣橱记录无法追溯恢复。


## 家庭证照

这些接口使用浏览器登录会话并拒绝 Agent Authorization 凭据。写操作复用页面来源和 `x-family-stock-request` 校验。所有列表、搜索、详情、图片及下载均按当前账号检查归属和指定成员授权。

| 接口 | 用途 |
| --- | --- |
| `GET /api/documents/summary` | 当前账号可访问的有效记录汇总：`total`、`profileCount`、`expiringSoon`（今天至 30 天内）、`expired`；排除回收站和长期有效到期项，无家庭筛选，不返回原件及人员信息；拒绝 Agent token，private, no-store |
| `GET /api/documents?profileId=...&category=...&type=...&scope=all&page=1&sort=created` | 可访问证照分页；`scope` 为 all/owned/shared，`sort` 为 created/name/expiry；附带有权访问的人员筛选项 |
| `GET /api/documents/profiles` | 当前账号管理的人员档案 |
| `POST /api/documents/profiles` | 新增人员，接收 name、sortOrder |
| `PUT /api/documents/profiles?id=...` | 修改人员，另带 version |
| `DELETE /api/documents/profiles?id=...` | 删除空人员档案，接收 version |
| `POST /api/documents/uploads?name=...` | 原始二进制上传，Content-Type 使用 image/jpeg、image/png 或 application/pdf；返回仅当前账号可用的一小时暂存 ID |
| `DELETE /api/documents/uploads?id=...` | 丢弃当前账号的暂存文件 |
| `POST /api/documents` | 新增含附件的证照 |
| `GET /api/documents/:id` | 详情、附件元信息；所有者还可查看共享设置 |
| `PUT /api/documents/:id` | 修改资料及附件顺序，另带 version |
| `GET /api/documents/sharing` | 当前家庭与可供主动授权的成员 |
| `PUT /api/documents/:id/shares` | 接收 version 和 shares，每项为 userId、familyId；空数组撤销所有共享 |
| `GET /api/documents/uploads/:id` | 仅上传者在暂存一小时内读取原件，供保存前 PDF 分页预览；保存后失效；private, no-store，拒绝 Agent token |
| `GET /api/documents/files/:id?download=1` | 鉴权后下载原件；省略 download 时图片可预览，PDF 始终作为附件下载；图片可传 thumbnail=1 获取 960 像素 JPEG，仍逐次鉴权且 private, no-store |
| `DELETE /api/documents/:id` | 接收 version，移入回收站并撤销共享 |
| `DELETE /api/documents/:id` | 接收 permanent:true、revision，彻底删除回收站中的证照 |

证照保存体包含 profileId、name、type、expiresOn、longTerm、storageNote、notes 和 files。类型为 identity/household/passport/driving/bank/other；files 必须有 1–20 项，每项为 `{id,pageName}`，可引用此证照的现有附件或当前账号未过期的暂存 ID。保存整体在事务中完成，原件不重新编码，客户端无需再次上传已有附件。

`GET /api/search` 增加 documents 结果组及 documentsPage 参数，按标题、人员和类型检索授权记录。`GET /api/trash?scope=documents` 仅返回所有者的证照；`POST /api/trash/restore` 使用 `{kind:"documents",id,revision,name?}` 恢复并保持私有。迁移分配沿用 `POST /api/backups/assign`，传入 documentProfileId、userId、displayName。

证照 PDF 分页图片由浏览器在本地 Worker 中按需生成，仍从上述鉴权原件接口读取。分页图片不单独存储，不改变附件数量、原件字节及备份结构。

证照列表和详情增加 `coverFileId`、`coverPage`、`cover`（附件公开元数据）。保存时可指定当前附件的封面编号和 1–500 页码，照片页码固定为 1；`coverFileId: null` 使用自动选择。封面文件必须在本次保存的附件列表中。列表支持 `ids`（逗号分隔，最多 50 个）配合 `pageSize=50` 批量复核已有卡片权限；仍按当前账号权限过滤。暂存图片的 `GET documents/uploads/:id?thumbnail=1` 也仅上传者在一小时内可用。


证照分类（数据库 v22）：`category` 可选 `credential`（证件）、`contract`（合同）、`receipt`（票据）、`photo`（照片）、`certificate`（证书）、`insurance`（保险）、`property`（房屋资料）。证件 `type` 为 `identity`、`bank`、`social_security`、`household`、`marriage`、`passport`、`driving`、`birth`、`other`；其余主分类的 `type` 与 `category` 同名。保存仍只传 `type`，分类由服务端按类型映射；旧值 `other` 现在展示为“其他证件”。列表可组合分类、类型、人员、范围与分页；分类和类型不匹配返回空结果，非法值返回 400。类型／主分类中文名称也可用于授权范围内搜索。
