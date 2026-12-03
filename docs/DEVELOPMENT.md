# 本地开发与项目结构

[文档索引](README.md)

## 技术栈

- Vue 3 + Vite
- Nitro 3
- Node.js 22 内置 `node:sqlite`
- SQLite + WAL
- PP-OCRv4 mobile + RapidOCR，飞牛使用 OpenVINO，Docker 使用 ONNX Runtime
- OpenAI-compatible AI Provider
- fnOS Native `.fpk` 打包流程

项目基于模板仓库 [timor-m/fnos-app-template](https://github.com/timor-m/fnos-app-template) 初始化。

## 本地运行

```bash
npm ci
npm run dev
```

- Nitro 页面与 API：<http://127.0.0.1:3333/app/fnos-app-family-stock/>
- Vite 页面：<http://127.0.0.1:3334/app/fnos-app-family-stock/>

端口被占用时可使用：

```bash
APP_PORT=3340 WEB_PORT=3341 npm run dev
```

构建并运行生产产物：

```bash
npm run build
NODE_ENV=production npm start
```

验证业务与前端改动。

```bash
npm test
npm run test:ui
npm run typecheck
```

## 项目结构

```text
packages/ui/                 Vue 前端
packages/server/database/    SQLite Schema 与连接
packages/server/services/    领域服务、OCR/AI 队列与业务逻辑
packages/server/routes/api/  Nitro API
packages/ocr-worker/         单进程 Python OCR Worker
packages/assets/             fnOS 图标资源
scripts/                     开发、构建和打包脚本
template.config.json         fnOS 应用配置
```

## 数据目录

开发环境：

```text
.data/db/          SQLite 数据库
.data/images/      原始图片和 120x120 封面缩略图
.data/models/      OCR 模型
.data/backups/     数据库备份
.data/logs/        应用日志
.data/ocr-venv/    OCR Python 虚拟环境
.data/secrets/     AI 配置本机加密密钥
```

fnOS 安装环境：

```text
TRIM_PKGVAR/data
TRIM_PKGVAR/log
```

应用升级时，只要 fnOS 的持久化数据目录不被删除，SQLite 数据库、图片、OCR 虚拟环境、AI 加密密钥和日志不会随应用包重装丢失。备份/迁移时必须同时保留数据库、图片目录和 `secrets/` 目录，否则已保存的 AI API Key 无法解密。若用户在 fnOS 卸载时选择同时删除应用数据，则上述持久化数据也会被清除。

## Docker 构建

```sh
docker build -t family-stock:local .
```

Dockerfile 在构建前端和服务端时设置 `APP_DEPLOYMENT=docker`，生成根路径产物。普通本地开发与 fnOS 打包继续生成带应用前缀的产物，构建产物需与部署方式对应。

## fnOS 打包

生成 `app.tgz`：

```bash
npm run pack:app
```

生成 `.fpk`：

```bash
npm run pack:fpk:dev
```

构建产物位于 `dist/`，本地测试包命名为 `<appName>-<version>-dev.fpk`，正式签名包为 `<appName>-<version>.fpk`，版本号与包内 manifest 一致。`pack:fpk` 会自动构建、生成内部归档 `app.tgz`、检查 manifest/权限/网关/图标/OCR Worker/checksum，再调用官方 `fnpack`。

安装后入口使用 `/app/fnos-app-family-stock`，服务监听 `${TRIM_APPDEST}/app.sock`。fnOS 网关负责校验 NAS 登录态，应用负责家庭、成员和数据归属等业务鉴权。

[fnOS 开发规范](FNOS_DEVELOPMENT.md) · [正式打包与签名](FPK_SIGNING.md) · [接口参考](API.md)
