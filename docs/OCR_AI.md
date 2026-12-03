# OCR 与 AI 配置

[文档索引](README.md)

## 识别流程

图片上传后保存为草稿，由本地 OCR 识别文字，再交给规则或可选的 AI 整理入库字段。字段齐全时自动入库，需要补充的信息留在待确认页面。识别在后台继续，上传完成后可以离开页面。

生产日期图片会经过放大、灰度、对比度、锐化及二值化等增强处理，以改善包装喷码、点阵日期和低对比度文字的识别。

## OCR 安装

| 部署方式 | OCR 环境 |
| --- | --- |
| 飞牛原生安装包 | 管理员在应用内安装，由 NAS 联网下载依赖和模型，保存到持久化数据目录 |
| Docker | 镜像已内置环境和模型，拉取后即可使用 |
| 本地开发 | 在项目根目录执行下方安装脚本 |

```sh
sh packages/ocr-worker/setup-runtime.sh
```

本地开发使用以下默认路径。

```text
OCR_PYTHON_BIN=.data/ocr-venv/bin/python
OCR_WORKER_SCRIPT=packages/ocr-worker/worker.py
OCR_SETUP_SCRIPT=packages/ocr-worker/setup-runtime.sh
OCR_POLL_INTERVAL_MS=1500
```

飞牛与开发环境使用 RapidOCR / OpenVINO，Docker 使用 RapidOCR / ONNX Runtime。两种环境都使用 headless OpenCV，安装脚本显式固定推理依赖，避免引入图形库。OCR 采用单个常驻工作进程。上传、草稿和任务队列可以在 OCR 环境准备完成前使用。

## 安装镜像源

管理员可在“我的 → 运行状态 → Python 依赖镜像源”选择并保存安装源。新安装默认使用清华大学镜像，可切换阿里云、腾讯云、华为云、官方 PyPI 或自定义地址。保存后在下次安装或重试时生效，正在安装时需等待当前任务结束。

自定义地址填写 PyPI simple API 地址，例如 `https://packages.example/simple`。Docker 的 OCR 依赖随镜像构建，运行页显示内置状态。

直接执行安装脚本时可通过环境变量指定来源，默认下载超时为 120 秒。

```sh
PIP_INDEX_URL=https://pypi.org/simple sh packages/ocr-worker/setup-runtime.sh
```

## AI 连接

AI 默认关闭。管理员在“我的 → AI 设置”添加连接，填写服务商、API 地址、模型、API Key、超时和重试次数，再选择默认连接并启用。同一服务商可以保存多个连接，各自保留配置和加密密钥。

应用支持 DeepSeek、Kimi、GLM、Qwen、OpenAI、豆包、MiniMax、自定义 Chat Completions 兼容服务和本地 Ollama。模型 ID 可手动填写，本地 Ollama 可不填 API Key。

进阶配置可补充服务商要求的鉴权信息。编辑连接时可先测试再保存，保存失败时保留输入。连接编辑器中的超时范围为 5–3600 秒，重试次数为 0–3 次。

### 环境变量

环境变量可提供默认配置，界面保存的连接用于日常管理。

```text
AI_ENABLED=true
AI_PROVIDER=deepseek
AI_API_BASE=https://api.deepseek.com
AI_API_KEY=你的密钥
AI_MODEL=deepseek-chat
AI_TIMEOUT_SECONDS=30
AI_MAX_RETRIES=1
```

旧版 DeepSeek 环境变量仍可使用。

```text
DEEPSEEK_API_BASE=https://api.deepseek.com
DEEPSEEK_API_KEY=你的密钥
DEEPSEEK_MODEL=deepseek-chat
```

## 数据与识别边界

AI 接收 OCR 文本及必要字段上下文。文本按商品主体、配料与标签、日期分组，帮助模型定位信息。API Key 在服务端加密保存，加密密钥位于持久化数据目录的 `secrets/ai-settings.key`，备份时需要一并保留。

反光、倾斜、模糊、遮挡和浅色喷码仍可能造成漏字。AI 依据 OCR 文本提取，缺失信息需要人工核对。AI 服务不可用时，已识别的文字和草稿保留，可以继续手工入库。

自动入库采用保守校验，食品缺少配料或可信保质期等必要信息时进入待确认。历史物品页展示已离库批次，完整操作记录暂未提供独立审计页面。

目标 Intel J4105 的 OpenVINO 指令兼容性、1080p 图片耗时及连续识别内存仍需真机验收。

[Docker OCR 依赖](DOCKER.md#ocr-依赖) · [备份与恢复](BACKUP_RESTORE.md)
