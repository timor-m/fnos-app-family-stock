# 家藏 · 原始截图

2026-12-02。PC 5 张、手机 5 张，Chrome 原生截图，真实应用界面和虚构演示数据。

栖山小家、12 种物品、3 项临期、2 项低库存、5 项订阅；包装为虚构 SVG，OCR 与 AI 为预设数据，未确认入库。API 4889，UI 4890。日期基准 2026-12-02。

## 重现

在本仓库安装现有依赖后运行：

```sh
node scripts/preview-screenshots.mjs
```

入口：http://127.0.0.1:4890/app/fnos-app-family-stock/

页面依次为：overview；inventory（批次明细）；expiry；intakes（原味燕麦片草稿，收起价格和渠道）；subscriptions。使用浅色主题。PC 目标视口 1600 × 1000，手机 430 × 932；原生截图实际尺寸如下，可能受滚动条及设备比例影响。相对日期与计时随重拍变化。未注入 CSS 或后处理改写界面，未请求真实反馈服务。

| 编号 | 页面 | 实际像素 | JPG |
|---|---|---|---|
| PC 01 | 库存概览 | 1585 × 991 | [01-overview](pc/01-overview.jpg) |
| PC 02 | 库存明细 | 1585 × 991 | [02-inventory](pc/02-inventory.jpg) |
| PC 03 | 临期管理 | 1600 × 1000 | [03-expiry](pc/03-expiry.jpg) |
| PC 04 | 拍照录入 | 1600 × 1000 | [04-capture](pc/04-capture.jpg) |
| PC 05 | 订阅会员 | 1600 × 1000 | [05-subscriptions](pc/05-subscriptions.jpg) |
| MOBILE 01 | 库存概览 | 415 × 899 | [01-overview](mobile/01-overview.jpg) |
| MOBILE 02 | 库存明细 | 415 × 899 | [02-inventory](mobile/02-inventory.jpg) |
| MOBILE 03 | 临期管理 | 430 × 932 | [03-expiry](mobile/03-expiry.jpg) |
| MOBILE 04 | 拍照录入 | 430 × 932 | [04-capture](mobile/04-capture.jpg) |
| MOBILE 05 | 订阅会员 | 415 × 899 | [05-subscriptions](mobile/05-subscriptions.jpg) |

[海报与提示词](../store-posters/v1/README.md)
