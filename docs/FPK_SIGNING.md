# fnOS 打包与签名

fnpack 固定使用 **1.3.3**；应用版本仍由 package.json 管理，本次调整不升版本。

## 本地测试

```bash
npm run pack:fpk:dev
```

生成 `dist/<appName>-<version>-dev.fpk` 和 SHA-256 校验文件，显式使用 `--nosign`，不需要飞牛开发者私钥或证书。两台电脑均可独立测试。内部 `app.tgz` 继续用于打包和校验，不重复上传为发布附件。

## 正式发布

GitHub Actions 的 Release 工作流使用平台签发证书签名。在本仓库 Settings → Secrets and variables → Actions 配置：

| Secret | 内容 |
| --- | --- |
| `FNPACK_PRIVATE_KEY` | 生成 CSR 对应的私钥 PEM 全文，包含 BEGIN/END 行与真实换行 |
| `FNPACK_CERTIFICATE` | 飞牛平台签发的证书 PEM 全文，包含 BEGIN/END 行与真实换行 |

不要填写 CSR、路径或 Base64；私钥必须与证书匹配。凭据仅在签名步骤以受限权限写入 runner 临时目录，退出时删除。正式入口缺少凭据或签名失败直接终止，不回退免签。Release 工作流手动运行时只验证签名并上传 Actions Artifact；仅推送 `v*` 标签时创建正式 GitHub Release，避免验证时覆盖现有版本。签名前检查证书有效期及私钥与证书是否匹配。

确需本地正式签名时，将文件保存在仓库外：

```bash
FNPACK_KEY_PATH=/安全路径/developer.key \
FNPACK_CERT_PATH=/安全路径/developer.crt \
  npm run pack:fpk
```

正式产物为 `dist/<appName>-<version>.fpk` 与 `.fpk.sha256`。普通 CI 使用免签测试包，不读取以上两个 FPK 签名 Secrets。本地验证与工作流静态检查不等于已在远程使用正式证书签名，也不等于飞牛真机安装验收。

## 先前本地验证（2026-12-02）

- 保持应用版本 1.0.2；免签 FPK 为 796,461 字节（约 0.80 MB），SHA-256 与包结构检查通过。
- fnpack 1.3.3 实际免签打包、缺少签名凭据时阻断、工作流 YAML 和 Bash 语法检查通过；未触发远程 Actions，正式证书签名待配置后验证。
- OCR 包排除 Python 缓存、测试文件及开发说明，保留 worker、安装脚本与运行依赖；Docker 从独立源路径复制，不受 FPK 过滤影响。
- 消融检查移除重复下载步骤、重复上传的内部 app.tgz，不增加跨仓库管理框架或运行依赖。
