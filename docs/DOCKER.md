# Docker 部署

[文档索引](README.md)

家藏的 Docker 镜像支持 Linux amd64 和 arm64，使用 Node.js 22，内置 RapidOCR 和 ONNX Runtime。Compose 默认从 Docker Hub 拉取 `timorm/fnos-app-family-stock:latest`，Docker 会根据主机架构选择镜像。[Docker Hub 镜像与标签](https://hub.docker.com/r/timorm/fnos-app-family-stock/tags)

```sh
git clone https://github.com/timor-m/fnos-app-family-stock.git
cd fnos-app-family-stock
docker compose up -d
```

如需固定到 1.0.4，在 `compose.yaml` 同目录的 `.env` 中设置下面这行，再运行 `docker compose up -d`。

```dotenv
FAMILY_STOCK_IMAGE=timorm/fnos-app-family-stock:1.0.4
```

## 访问路径与首次登录

从 1.0.5 起，Docker 默认使用根路径 `/`，网页、资源和 API 分别位于 `/`、`/assets/`、`/api/`，登录 Cookie 的 Path 为 `/`，健康检查为 `/healthz`。飞牛原生包继续使用 `/app/fnos-app-family-stock/` 前缀。

Docker 旧地址保留兼容跳转。例如 `/app/fnos-app-family-stock/inventory?search=milk` 返回 HTTP 308 并跳转至 `/inventory?search=milk`，查询参数保留，POST 请求也保留原方法和请求体。从旧地址访问时，会迁移仍有效的登录 Cookie 并清除旧路径 Cookie。已有库存、账号和会话继续使用原数据卷。

已发布的 1.0.4 使用原前缀，访问 `/` 会自动跳转到旧入口。

以下 Nginx 示例将整个站点转发到容器，保留完整请求路径、浏览器访问的 Host 与端口。外部 HTTPS 来源还需按后面的说明加入 `APP_ORIGIN` 或 `APP_ORIGINS`。

```nginx
location / {
    proxy_pass http://127.0.0.1:3333;
    proxy_set_header Host $http_host;
}
```

打开 `http://NAS地址:3333/`，新安装使用 `admin/admin` 登录，首次登录必须设置 至少 8 个字符的新密码，完成前只能修改密码或退出。普通账号的临时密码也为 `admin`，首次登录及密码重置后同样强制改密。

自动部署脚本需要遵循“登录 → 修改临时密码 → 保存最终凭据”的流程。新安装会自动创建管理员，`POST /api/auth/setup` 返回 HTTP 409。脚本应先调用 `POST /api/auth/login`，提交 `{"username":"admin","password":"admin"}`，再携带登录 Cookie 调用 `POST /api/auth/password`，提交 `{"currentPassword":"admin","password":"生成的最终密码"}`。改密成功会签发新 Cookie，后续请求需要更新 Cookie。已有数据卷继续使用原账号，自动化脚本应识别并保留已初始化状态。

“我的 → 账号安全”上方显示当前登录账号（只读），并提供修改密码和退出登录；同页下方的“本地账号管理”仅应用管理员可见，可新增普通账号、重置密码、停用、启用和删除账号，并为每个账号分配家庭及角色（成员、家庭管理员、所有者）。普通账号没有全局账号管理权限；家庭管理员也不等于应用管理员。管理员账号不能停用或删除。

账号按不可变用户 ID 关联家庭，改名不会改变权限或历史操作人。新账号默认不加入任何家庭，也不会因复用已删除用户名而获得旧权限。停用、重置、删除会撤销原登录会话及 Agent 授权，重新启用不会复活旧授权。删除仅移除登录身份和家庭关联，库存及操作历史保留；家庭所有者需先转交所有权，避免产生无人管理的家庭。

账号与会话使用独立 SQLite 存储，密码只保存 scrypt 派生值，Cookie 为 HttpOnly、SameSite=Strict，有效期 7 天；修改密码会退出其他会话。飞牛应用继续使用网关账号，不启用 Docker 账号管理。

## 持久化与迁移

Compose 使用 `family-stock-data` 命名卷挂载 `/data`，其中包含：

| 目录 | 内容 |
| --- | --- |
| `db/` | SQLite 数据库及应用设置 |
| `images/` | 图片原件、缩略图和订阅 Logo |
| `secrets/` | AI、推送密钥及备份安装标识 |
| `auth/accounts.sqlite` | 此部署的账号、会话和登录限流；其 WAL/SHM 文件也需保留 |
| `backups/` | 应用备份和数据库升级前备份 |
| `logs/` | 运行日志 |

更新时保留整个卷。OCR Python 环境和模型随镜像提供，不写入数据卷，也不需要首次启动联网下载。

需要宿主机目录时，将卷改为 `./data:/data`，并先创建目录、将属主设为镜像运行用户 UID/GID `1000:1000`。应用以非 root 用户运行。

从飞牛迁移时，先在飞牛导出完整备份，在 Docker 登录并完成管理员首次改密后，通过“备份与恢复”按“换系统 / 设备恢复”导入。应用备份包含库存、图片与加密密钥，不包含 `auth/`，恢复不会覆盖目标部署管理员和登录会话；恢复后从已启用的本地账号中重新分配家庭，旧飞牛 UID 不会自动关联；缺少账号可从恢复页进入“管理账号”。详细步骤见 [备份与恢复](BACKUP_RESTORE.md)。需要整体迁移部署时，停容器后备份整个数据卷。

从此前未发布的单管理员实现升级时，首次访问自动将 `auth/account.json` 迁移为 SQLite，保留旧用户名、密码、`local-owner` 用户 ID 和有效会话，不重新设置 `admin/admin`，也不改变库存数据。旧 JSON 迁移后保留为 `.migrated`；迁移中断可重试，损坏配置会报错并停止登录初始化，不会悄悄重建默认管理员。

忘记管理员密码时，先停止服务，再通过受限密码文件执行离线恢复，不要删除账号数据库：

```sh
docker compose stop family-stock
umask 077
RESET_FILE="$(mktemp /tmp/family-stock-password.XXXXXX)"
trap 'rm -f "$RESET_FILE"' EXIT
printf '%s\n' '替换为新的至少8位密码' > "$RESET_FILE"
docker compose run --rm --no-deps --user 0:0 -v "$RESET_FILE:/tmp/reset-password.txt:ro" family-stock \
  node scripts/reset-local-admin-password.mjs --password-file /tmp/reset-password.txt --username admin
docker compose start family-stock
```

恢复会撤销该管理员会话与 Agent 授权，并要求下次登录后修改密码；库存、图片与其他账号保留。

## 更新与回退

从之前的源码构建切换到 Docker Hub 时，在原项目目录执行一次 `git pull --ff-only` 更新 Compose 配置，再执行下面的命令。继续使用原目录和 Compose 项目名即可复用已有数据卷。

```sh
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail=100
```

使用固定版本时，先在 `.env` 中改成目标标签，再执行以上命令。

如需从源码构建，在项目根目录运行 `docker build -t family-stock:local .`，将 `.env` 中的 `FAMILY_STOCK_IMAGE` 设为 `family-stock:local`，再执行 `docker compose up -d --pull never`。更新源码后重新构建并执行同一启动命令。

更新前可在应用内导出备份；数据库有结构更新时，服务会复用现有迁移流程并生成升级前 SQLite 备份。不要使用 `docker compose down -v`，该选项会删除数据卷。回退旧程序前应确认数据库版本兼容，必要时使用对应版本的完整备份恢复。

镜像健康检查访问 `/healthz`，业务 API、图片和反馈都要求登录。独立 MCP 入口继续使用自己的 Bearer Token，不能拿登录 Cookie 调用，也不能拿 Agent Token 管理网页配置。


## OCR 依赖

Docker 使用 headless OpenCV，移除了 GUI 图形库、`libgl1` 和符号计算工具 `sympy`、`mpmath`。`requirements-docker.txt` 显式固定推理依赖，构建时使用 `--no-deps`，避免上游依赖声明重新引入 GUI OpenCV 和模型转换工具。修改依赖后，需要在 amd64 和 arm64 上运行实际 OCR 与备份恢复测试。

## 验证

```sh
docker build -t family-stock:iteration .
node scripts/test-docker.mjs
DOCKER_TEST_IMAGE=family-stock:iteration node scripts/test-docker-restore.mjs
```

测试会创建临时容器和独立数据卷，验证登录与跨站防护、旧库迁移、上传图片后的实际 OCR、重建容器后数据/密钥/会话保留，以及退出和密码变更；结束后只清理自己创建的测试资源。可用 `DOCKER_TEST_IMAGE` 指定初始镜像、`DOCKER_UPDATE_IMAGE` 指定更新后的镜像，验证两次构建之间的更新。

迁移测试通过飞牛模式的 Unix Socket 生成真实完整备份，再上传到独立 Docker 实例，验证目标账号保留、旧身份隔离、家庭授权、图片和密钥恢复、重启及回滚备份可下载。

### 当前完整代码验证（2026-12-02）

- 验证快照为 `codex/family-stock-current-validation` / `ecc1d6befb74881bf9021c730ee32ecd92857032`，与签名 FPK 和普通 CI 对应同一份代码；版本仍为 1.0.2。Compose 配置检查通过，Linux arm64、amd64 均实际构建并运行，两端各自的主测试与跨部署恢复测试共四组全部通过。amd64 在本机通过架构兼容运行，未单独使用 x86 NAS。
- 两端均实测登录/权限/CSRF、v5→v9 迁移、真实图片上传与 OCR、换容器后的数据库/图片/加密密钥/会话持久化，以及飞牛 Unix Socket 模式导出完整备份后恢复到 Docker。订阅、Logo、统一 dashboard 订阅列表、家庭归属重映射、目标账号和会话保留、重启及回滚包下载均通过。
- arm64 还验证了旧本地 `family-stock:subscriptions` 镜像替换为新镜像；amd64 验证同一新镜像保留数据卷重建。测试仅使用独立临时容器与数据卷，结束后全部清理，原本的审核容器未改动。
- 本地镜像 `family-stock:validation-ecc1d6b-arm64` 的 image ID 为 `sha256:7926cbd9e0912071a6dae3f078de2ce28016683af2d45e6d87e8975251bdaeb8`，inspect Size 为 308,920,147 字节；`family-stock:validation-ecc1d6b-amd64` 为 `sha256:97e19d686b7e4b757b9da61d3888d12ba4b4ab39dadecbd18e280de9227a9617`，337,458,132 字节。Docker Desktop 列表分别显示 1.25 GB / 1.34 GB；这些都是本地镜像记录，不是镜像仓库发布摘要。
- 验证报告位于 `dist/verification-current-20261202-ecc1d6b/docker-validation.json`，记录每组命令结果和日志摘要。没有推送镜像、创建 Release 或提交飞牛审核。FPK 的 NAS 真机安装与平台验包仍需另行执行。

## 反向代理与多个访问入口

`APP_ORIGINS` 为 1.0.5 新增配置。已发布的 1.0.4 使用单个 `APP_ORIGIN`，可包含端口。

直接通过 NAS 的 HTTP 端口访问时，浏览器 Origin 与容器收到的地址一致即可通过来源校验。反代改变 Host、协议或端口时，在 Compose 的 `environment` 中声明浏览器实际访问的 origin。单个入口可继续使用 `APP_ORIGIN`，多个入口使用逗号分隔的 `APP_ORIGINS`，两者会共同生效。

Origin 包含协议、主机名与非默认端口。例如 `https://nas.example:8443` 和 `https://nas.example:9024` 是两个不同的 origin，都需要显式列出。配置值应使用浏览器的 `location.origin`，不包含路径或末尾斜线。

```yaml
services:
  family-stock:
    environment:
      APP_ORIGINS: "https://nas.example:8443,https://nas.example:9024,http://192.168.1.10:3333"
```

修改 Compose 环境后运行 `docker compose up -d` 重建容器。上述配置让两个 HTTPS 反代入口与一个内网 HTTP 入口都可提交操作。登录改密、备份恢复、MCP 授权管理和反馈均使用该来源列表。

通过已配置的 HTTPS origin 登录会使用 Secure Cookie，通过 HTTP 登录则使用普通 Cookie。仅允许 HTTPS 访问的部署可以额外设置 `AUTH_COOKIE_SECURE=true`，强制所有登录 Cookie 带 Secure 属性。混用 HTTP 和 HTTPS 时按上述方式配置来源列表即可。`AUTH_COOKIE_SECURE` 控制 Cookie 传输属性，来源白名单由 `APP_ORIGIN` 和 `APP_ORIGINS` 配置。

## 运行环境边界

Docker 镜像显式设置 `APP_DEPLOYMENT=docker`，启动时忽略误传入的飞牛 Socket 和 Vite 开发代理配置；只接受独立登录会话，不信任飞牛身份请求头。飞牛原生应用只接受网关用户身份，缺少用户 ID 时业务 API 返回 401，不回退开发管理员；Docker 账号管理接口在飞牛模式不可用。生产环境端口部署同样要求独立登录，只有本地开发模式保留开发身份。

### 可选的外部商品查询

未配置环境变量时默认仅查询家庭库存。各账号可在「我的 → 商品数据源」选择极数本源免费版，按需配置个人 API Key，无需修改容器变量。内置适配器只访问 `https://v1.apizero.cn/api/barcode-lookup`，使用可选的 Bearer 请求头，超时 5 秒。个人密钥不会传给自定义服务。

如需使用其他服务，管理员可在容器环境变量中配置已获授权的 HTTPS 服务地址 `STOCK_BARCODE_URL` 和可选的 `STOCK_BARCODE_TOKEN`。设置地址后，未自行选择数据源的账号沿用此服务。本地未命中时服务端发起 GET，追加 `barcode` 参数，令牌通过 Bearer 请求头传递。服务应直接返回 JSON 对象，如 `{"name":"纯牛奶","brand":"示例","specification":"250 mL"}`，未命中返回 404。超时 3.5 秒，不跟随重定向，不缓存外部响应。只发送商品编码，不传照片和家庭数据。此接口是通用适配，未内置中国物品编码中心凭据或专用协议。
