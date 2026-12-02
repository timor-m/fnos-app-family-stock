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

## GitHub Actions 签名验证（2026-12-02）

- 验证分支：`codex/family-stock-signing-check`，提交 `e32ef15`。以已发布 1.0.2 代码为基线，只带入打包改动与一行 MCP 测试连接锁等待设置，未包含原工作目录中尚未提交的功能改动。
- [正式签名验证](https://github.com/timor-m/fnos-app-family-stock/actions/runs/46899490113)成功；证书有效、私钥匹配，fnpack 1.3.3 正式签名成功。首次重跑曾遇官方 fnpack 下载连接超时，再次运行成功。
- [普通 CI](https://github.com/timor-m/fnos-app-family-stock/actions/runs/46899433968)成功：打包保护测试 2 项、后端 57 项、前端 102 项、类型检查、免签打包，以及 MCP 客户端/升级/监听集成测试均通过。
- 本地实际免签包为 730,890 字节，不包含签名元数据；本地 MCP HTTP 集成测试通过。初次依赖安装遇用户 npm 缓存权限问题，改用独立临时缓存后完成。
- 最终 CI 签名包为 **725,121 字节**，相对旧正式包 722,802 字节增加 2,319 字节。SHA-256：`d525aab445a47e36dfce9f385619a54ca44f6665d1ab95158b86dc958d1ad1a6`。
- 包内应用名、版本、平台匹配；17 个签名清单文件摘要、证书指纹与有效期检查通过。186 个运行文件未发现 OCR 开发缓存、嵌套安装包或超过 50 KB 的相同内容重复文件。
- 验证产物保存在 `dist/signing-verification-1.0.2/`，含 FPK、SHA-256 与 `validation.json`。本次仅生成 Actions 验证产物，未覆盖现有 GitHub Release，未升版本或提交飞牛审核，尚未执行 NAS 真机安装或平台验包。
- 消融检查仅保留同一个 Release 工作流：手动验证，标签发布；没有额外工作流、重复内部 app.tgz 附件或通用重试框架。
