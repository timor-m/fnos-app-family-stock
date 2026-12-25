# 家藏

家藏是一款支持 fnOS 和 Docker 部署的家庭库存应用，管理药品、囤货、耗材、工具及订阅续费。

- 按家庭和多级位置树查找物品，支持消耗、转移和盘点。
- 拍照或文字入库，本地 OCR 识别，可选 AI 整理字段。
- 集中查看物品到期、低库存和订阅续费，支持外部推送。
- 记录药品包装的开封、余量和期限。
- 按人员保存家庭证照原件，支持多页附件、快速搜索和指定家人只读共享。
- 按分类管理订阅，分别查看月均预算、付款历史和未来费用预测，记录试用、自动续费及独立提醒；支持一次性买断 / 终身服务，购买付款计入实际支出。
- 支持完整备份、跨设备恢复，以及需要人工确认的 MCP 库存操作。

[下载 fnOS 安装包](https://github.com/timor-m/fnos-app-family-stock/releases/latest) · [Docker Hub](https://hub.docker.com/r/timorm/fnos-app-family-stock) · [更新记录](CHANGELOG.md)

## 界面预览

家藏 v1.0.9 界面预览，使用虚构家庭数据。

![家藏桌面库存概览海报](snapshots/pc/01-overview.png)

| 按位置找物 | 临期管理 | 订阅与会员 |
| --- | --- | --- |
| ![手机按位置找物](snapshots/mobile/02-inventory.png) | ![手机临期管理](snapshots/mobile/03-expiry.png) | ![手机订阅与会员](snapshots/mobile/05-subscriptions.png) |

[查看全部桌面、手机和平板海报](docs/SCREENSHOTS.md)

## 安装

fnOS 在 Releases 下载正式 `.fpk`，通过应用中心手动安装。安装后使用飞牛账号访问，OCR 环境由管理员在应用内安装。

Docker 支持 Linux amd64 和 arm64，镜像内置 OCR。下载仓库后启动服务。

```sh
git clone https://github.com/timor-m/fnos-app-family-stock.git
cd fnos-app-family-stock
docker compose up -d
```

打开 `http://NAS地址:3333/`，首次使用 `admin/admin` 登录并修改密码。持久化、反向代理和更新方法见部署文档。

## 文档导航

| 主题 | 文档 |
| --- | --- |
| 安装、更新与反向代理 | [Docker 部署](docs/DOCKER.md) |
| 入库、库存、订阅与推送 | [使用指南](docs/USER_GUIDE.md) |
| 本地识别与模型连接 | [OCR 与 AI 配置](docs/OCR_AI.md) |
| 数据备份与跨设备迁移 | [备份与恢复](docs/BACKUP_RESTORE.md) |
| 外部客户端与操作确认 | [MCP 接入](docs/MCP_USAGE.md) |
| 本地开发、构建与贡献 | [开发说明](docs/DEVELOPMENT.md) · [贡献指南](CONTRIBUTING.md) |

[完整文档索引](docs/README.md) · [开发计划](家庭物品管理应用-TODO.md)
