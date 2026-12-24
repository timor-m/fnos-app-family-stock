# 家藏 Agent/MCP 接入

[文档索引](README.md)

统一位置树中，`get_context` 返回扁平位置节点及 `parentId`、自身名称 `nodeName` 和完整路径 `name`；入库和调拨可直接选择任意层级的 `locationId`。`search_inventory` 按位置查询时默认包含下级，传 `includeChildren:false` 仅查询当前节点；库存返回的 `locationName` 为完整路径。旧具体位置参数暂在边界转换，不再维护独立库存位置列。升级到位置树结构时，旧待确认操作失效，需要重新发起。

Docker 的家藏确认页面使用应用根地址，例如 `http://NAS地址:3333/`。飞牛原生包的确认页面继续使用 `/app/fnos-app-family-stock/`。旧 Docker 确认地址会兼容跳转，保存过的旧入口在读取时转换为根地址。

## 兼容方式

本版提供标准 MCP Streamable HTTP、工具发现与调用，使用官方 `@modelcontextprotocol/sdk` 1.32.2；当前 SDK 协议版本为 2025-11-25，向后兼容范围以 SDK 协商结果为准。

授权方式是用户在家藏生成、客户端手动配置的 **Bearer Token**。这不是 OAuth 浏览器自动授权：本版没有 OAuth 客户端注册、授权码、自动刷新或 OAuth metadata。需要 OAuth 自动登录的客户端暂不能直接使用，不应把手动 Token 填成 OAuth 配置。

## 配置

1. 在“我的 → Agent 接入”由设备管理员选择独立入口范围和端口（默认 3335），填入客户端实际可访问的 MCP 地址。仅同机使用 `http://127.0.0.1:3335/mcp`；局域网使用 `http://NAS局域网IP:3335/mcp`，并选择“局域网”。默认停用，不会自动开放端口。
   飞牛统一网关要求网页登录，不能直接把 `/app/fnos-app-family-stock/mcp` 给外部 Agent。独立入口仅开放 MCP，不提供页面、管理或确认 API。局域网 HTTP 仅用于可信内网；跨公网需自行配置 HTTPS 反向代理，切勿直接公开明文 Token。
   “家藏确认页面地址”仍填飞牛登录入口，例如 `https://你的设备域名/app/fnos-app-family-stock`。保存并启用后页面显示实际监听地址；端口占用会报错并保留原设置。
2. 新增授权：输入连接名称，选择家庭和 7/30/90 天有效期。默认仅允许查询实物库存，可额外允许查询库存流水、提出库存变更；订阅查询和订阅变更分别勾选，默认均关闭。允许提出订阅变更时会同时选中订阅查询。
3. 创建后立即保存授权，Token 只展示一次。复制到你选择的 Agent 客户端，禁止发到群聊或提交到代码库。
4. 在支持自定义 Header 的 Streamable HTTP 客户端配置接入 URL，并设置 `Authorization: Bearer <Token>`。不同客户端的 JSON 格式可能不同，以该客户端配置界面为准。
5. 撤销立即生效，到期后需新建授权。凭据丢失或泄露时撤销旧授权再创建；家藏不保存可回读的 Token 明文。

官方 SDK 客户端示例：

```js
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const client = new Client({ name: 'my-family-agent', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(process.env.FAMILY_STOCK_MCP_URL), {
  requestInit: { headers: { Authorization: `Bearer ${process.env.FAMILY_STOCK_MCP_TOKEN}` } }
}));
console.log(await client.listTools());
console.log(await client.callTool({ name: 'search_inventory', arguments: { query: '牛奶' } }));
await client.close();
```

Token 绑定具体用户和家庭。更换聊天渠道不会改变 Token 的权限；如果把一份 Token 配到多人共用的机器人，能使用该机器人的人可能间接访问对应家庭，应在 Agent 侧限制消息发送者。家藏不能通过 MCP 凭空识别微信/飞书消息的实际发送者。

## 工具与写入

实物库存工具保持原契约，不因网页将实物、订阅统一展示而混入订阅记录：

- 查询：`get_context`、`search_inventory`、`get_inventory_item`、`list_expiring_inventory`、`get_inventory_history`。
- 提出变更：`prepare_stock_in`、`prepare_stock_operation`（consume/discard/transfer）。

订阅与会员使用独立权限和工具：

| 工具 | 权限 | 行为 |
| --- | --- | --- |
| `search_subscriptions` | `subscription:read` | 按名称/备注搜索，`status` 可选 active/cancelled/all，默认全部状态；支持 limit/offset 分页 |
| `get_subscription` | `subscription:read` | 通过 subscriptionId 查询详情，只访问本授权家庭 |
| `list_due_subscriptions` | `subscription:read` | 仅查询使用中的订阅；withinDays 默认 30、范围 1–365，默认包含逾期，includeOverdue=false 排除逾期 |
| `prepare_subscription` | `subscription:propose` | 新增或完整编辑订阅；编辑需 subscriptionId 和 expectedVersion，仅创建待确认操作 |
| `prepare_subscription_operation` | `subscription:propose` | 登记续费 renew 或取消记录 cancel，需 subscriptionId、expectedVersion 和 requestId |
| `get_operation` | 任一提出权限 | 查询本授权提出的库存或订阅操作及执行结果，不自动执行 |

新授权默认仍只有 `inventory:read`。`subscription:read`、`subscription:propose` 独立于实物权限；提出订阅变更必须同时拥有订阅查询权限。**旧 Token 不会自动获得订阅权限**；需要订阅能力时显式创建新授权，并将新 Token 配置给客户端。接入地址、Streamable HTTP 和 Bearer Token 传输方式无需改变。工具发现会按实际权限返回列表；只有订阅查询权限不能提出变更。

入库需明确品类、地点、商品名、数量和单位。可选 `trackingMode:record` 仅记录照片、数量和位置，默认 `stock` 保持消耗补货方式；库存查询返回记录方式，仅记录物品不允许消耗或丢弃提案，仍可移动位置。可选 `lowStockThreshold` 设置商品级补货阈值，达到或低于该数量时进入低库存提醒；传 `null` 表示不设置。库存查询返回该字段，`search_inventory` 传 `lowStock:true` 可仅查询待补货商品，普通物品按全部批次合计，药品按实际可用量计算。消耗/丢弃/移动需先查批次 ID 和 version；丢弃要填写原因。多个同名批次需由用户选择，不能猜测。工具只允许当前授权家庭，不接收任意 familyId/userId。

订阅新增和编辑可传 `categoryKey`（预设分类）、`autoRenew`、`isTrial`、`trialEndsOn`、`reminderDays`。新增字段省略时，编辑保留已有值；试用结束日期与首次付费日期必须一致。`search_subscriptions` 支持按 `categoryKey` 筛选，查询结果返回分类、试用、自动续费和独立提醒配置。

订阅新增和编辑需完整填写名称、金额字符串 `amount`（如 `12.50`）、三位币种、weekly/monthly/quarterly/yearly/lifetime 计费方式和 active/cancelled 状态；周期订阅必须填写下次付费日期，lifetime（买断 / 终身）可省略日期或传 null，返回的下次付费日期与续费日期为 null，不参与提醒、预算、预测，也不支持 renew。买断购买费用需在网页登记或补录，切换计费方式不改已有付款历史，网址和备注可选。完整编辑未填写的可选字段视为空，需先查询并保留仍要使用的值。查询结果 `amountCents` 是整数金额，显示时除以 100；不同币种不能直接相加。续费/到期日期是 Asia/Shanghai 日历日期，不能当作 UTC 时间偏移。

`prepare` 返回待确认操作与 confirmationUrl，**不会直接修改正式库存或订阅**。用户登录家藏后核对具体对象、金额币种、周期、日期、网址、备注和状态，再确认执行；编辑显示修改前后值。续费按当前价格、确认当天登记一笔已付款并推进下一期日期，试用会转为付费；账目与日期更新在同一事务中执行，**不付款、不扣费**。升级前未确认的旧订阅操作会过期，需要重新提出；取消仅停止家藏记录与提醒，不会替用户在服务商退订。本版不提供订阅删除或实际付款工具。

订阅操作摘要使用 `resourceType: subscription`，包含 create/update/renew/cancel 动作、名称、before 和 after；成功结果是订阅公共字段及新 version，不是实物批次。实物写入结果保持原格式。

操作有效期 15 分钟。库存或订阅版本改变时返回冲突，重新查询、提出并确认。同一笔操作在重试时复用 requestId；相同 requestId 的参数不能变更。超时先查 `get_operation`，避免用新 requestId 重复创建。Agent 没有批准接口，Token 不能代替浏览器身份执行确认。

## 排查

- 401：Token 缺失/错误、授权过期或撤销、MCP 停用、用户已不属于该家庭。
- 403：Origin 不允许、权限范围不足，或拿 Agent Token 调用管理/确认接口。
- 工具错误：查看 isError 和中文原因；scope 不够不会通过直接拼工具名绕过。
- 待确认操作显示不可用：授权失效、家庭角色或权限变化、接入停用都会阻断执行；恢复权限后重新查询并提出操作。
- 云端 Agent 需要自己能连到设备地址；局域网地址不能自动从外网访问。
- “调用记录”独立页面支持连接名称搜索、状态/操作筛选和每页 20 条服务端分页；显示家藏侧工具审计，不代表外部 Agent 的模型 Token 消耗。`decide_operation` 另记录人工确认结果：completed 显示为成功，拒绝、版本冲突和执行失败分别显示为已拒绝、版本冲突和失败；重复确认不重复记录。

## 实例测试

运行 `npm run test:mcp`，会构建应用并在随机本机端口、独立临时数据库中启动真实服务，使用官方 MCP 客户端完成连接和全部工具调用。

覆盖实物工具与授权的原有回归，包括 Token 摘要存储、工具参数、只读范围、家庭隔离、入库/消耗/移动/丢弃、用户确认、幂等、版本冲突、事务故障回滚、拒绝/过期/撤销、用户离开家庭、Origin、管理接口隔离和全局关闭。订阅测试覆盖独立 scope、旧 Token 不扩权、查询与逾期边界、完整编辑、续费/取消待确认及订阅版本冲突。测试结束销毁临时数据，不使用开发库或飞牛现有库存。另用冻结的 v5 数据库执行真实生产模式升级，验证 v5→v17 迁移、原家庭/地点/库存/流水保留、完整性/外键检查以及迁移前 0600 备份。

生产模式还会通过 Unix Socket 管理入口配置真实 TCP MCP 监听，验证官方 SDK 连接、同机/局域网切换、端口占用回滚、确认地址分离、私有路由隔离及停用关闭端口。

1.0.6 飞牛实机已确认独立端口启停、授权创建/撤销及独立日志页；当前执行电脑无法直连 NAS 局域网，外部 Agent 的实机调用仍需在可达该局域网的环境验证。测试后入口已关闭、临时 Token 已撤销。


## 流水时间约定

get_inventory_history 的 occurredAt 是带 Z 的 ISO 8601 UTC 时间，例如 2026-11-28T12:37:06.000Z；响应 timeZone 为 Asia/Shanghai，展示时应转换成北京时间 2026-11-28 20:37:06。无法解析的历史时间返回 null，不能据此猜测时间。格式转换只发生在查询结果，数据库原值保留。


## 本地开发与独立端口

本地开发版与飞牛使用相同的独立 MCP 监听和配置。打开本地“我的 → Agent 接入”，选择“仅本机”、默认端口 3335，点击“使用同机地址”填入 http://127.0.0.1:3335/mcp，启用后保存。确认页面地址仍为 http://127.0.0.1:3334/app/fnos-app-family-stock。配置及新增授权分别保存；Token 在创建时仅展示一次。

独立端口随后端进程启动恢复，停用后关闭；开发热重载会释放旧监听并恢复已启用配置。首次添加启动插件后，已运行的开发服务需要重启一次。MCP 端口仅提供 /mcp，不提供管理页面或确认接口。

本机 Codex 直接接入可用 Streamable HTTP URL 加 Bearer Token 环境变量。复现独立测试库验收：先 npm run build，再运行 node scripts/test-mcp-listener.mjs --local --codex。此命令临时运行 Codex，不改其全局配置、不使用现有库存；macOS 登录凭据使用系统钥匙串时，设置 CODEX_TEST_CREDENTIALS_STORE=keyring。可用 CODEX_BIN 指定 Codex 可执行文件路径。
