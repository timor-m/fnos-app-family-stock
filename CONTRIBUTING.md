# 参与开发

欢迎参与家藏的开发。环境、命令和项目结构见本地开发文档，所有专题文档由文档索引统一导航。

[本地开发与测试](docs/DEVELOPMENT.md) · [完整文档索引](docs/README.md)

## 提交约定

- fnOS 元数据优先修改 `template.config.json`，版本号以 `package.json` 为准，打包时自动同步到 manifest。
- 业务变更同步更新开发计划，并运行与改动相关的验证。
- 修改打包逻辑后执行 `npm run pack:app`，确认包结构校验通过。
- 完成设计或实现后进行消融检查，去掉不必要的抽象和重复设计。

[开发计划](家庭物品管理应用-TODO.md) · [fnOS 开发规范](docs/FNOS_DEVELOPMENT.md) · [打包与签名](docs/FPK_SIGNING.md)
