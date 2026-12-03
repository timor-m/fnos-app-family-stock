# 四款应用商店素材

2026-12-02。每款应用 PC、手机各 5 个核心页面，共 40 张原始截图、40 张带 Logo 海报。全部采用虚构演示数据。

[完整可切换画廊](index.html) · [四款完整 ZIP](fnos-app-store-assets-v1.zip)

| 应用 | 截图 | 海报 / 提示词 | 独立下载 |
|---|---|---|---|
| 家藏 | [10 张](../../fnos-app-family-stock/snapshot/README.md) | [10 张](../../fnos-app-family-stock/store-posters/v1/README.md) | [ZIP](../../fnos-app-family-stock/store-posters/fnos-app-family-stock-store-assets-v1.zip) |
| 幸运票票 | [10 张](../../lucky-note/snapshot/README.md) | [10 张](../../lucky-note/store-posters/v1/README.md) | [ZIP](../../lucky-note/store-posters/lucky-note-store-assets-v1.zip) |
| 智能关机 | [10 张](../../fnos-app-shutdown/snapshot/README.md) | [10 张](../../fnos-app-shutdown/store-posters/v1/README.md) | [ZIP](../../fnos-app-shutdown/store-posters/fnos-app-shutdown-store-assets-v1.zip) |
| 舒尔特训练 | [10 张](../../fnos-app-schulte/snapshot/README.md) | [10 张](../../fnos-app-schulte/store-posters/v1/README.md) | [ZIP](../../fnos-app-schulte/store-posters/fnos-app-schulte-store-assets-v1.zip) |

每张海报左上角包含本应用 Logo，与名称对齐。延续健康档案系列版式，去掉重复标语、徽章、浮动卡片和无关装饰，每张仅保留一个核心卖点。完整提示词、实际尺寸和 SHA-256 记录于各应用 prompts.json。海报可能重绘细小界面文字，精确 UI 以原始 JPG 为准。

## 验证

- 双端截图逐页检查，无横向溢出，模态框保留原生确认按钮。
- 各 40 张 JPG / PNG 的文件头、实际尺寸、SHA-256 和 ZIP 完整性检查。
- 三个新增 mock 脚本 node --check 通过；四个仓库 git diff --check 通过。
- 幸运票票单元测试 87 通过、typecheck 与 build 通过；smoke 10 通过，3 个真实 OCR 用例按环境跳过。未进行飞牛真机验证。
- mock 消融检查：删除未使用参数与不必要的异步包装，无生产 UI 修改或新依赖。

未提交、未推送、未上传或发布。保留各仓库原有未提交改动。健康档案已包含 Logo，本次未重复生成。

[幸运票票三端最终海报（15 张）](../../lucky-note/store-posters/platform-v3/index.html)：已统一宋体品牌名、加入 AI 选号、输出平台精确尺寸，1.0.1 已提交审核。
