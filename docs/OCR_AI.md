# OCR 与 AI 配置

[文档索引](README.md)

## 识别流程

图片上传后保存为草稿，由本地 OCR 识别文字，再交给规则或可选的 AI 整理入库字段。字段齐全时自动入库，需要补充的信息留在待确认页面。识别在后台继续，上传完成后可以离开页面。

生产日期先识别原图，再逐张生成长边不超过 4000 像素的增强图，不修改已上传的照片。仅当原图和对比度增强图各识别出一行独立、有效的年月日（如 2026-12-29），两次日期一致且置信度均不低于 98% 时，才跳过后续增强。多行、带标签、紧凑数字或有歧义的结果继续执行锐化、二值化和自适应反色识别。商品、标签和小票仍直接使用原图。

空闲时按 OCR_POLL_INTERVAL_MS 轮询，处理完一项后立即检查下一项。进程就绪时复用已有环境检查结果，手动强制检查仍生效。每次发送给 Python 后开始计时，超过 180 秒终止该进程，后续请求按需重启。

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

飞牛与开发环境使用 RapidOCR / OpenVINO，Docker 使用 RapidOCR / ONNX Runtime。两种环境都使用 headless OpenCV，安装脚本显式固定推理依赖，避免引入图形库。OCR 按需启动单个 Python 工作进程，连续识别时复用。全部请求结束后空闲 60 秒自动退出，下次识别时重新启动。上传、草稿和任务队列可以在 OCR 环境准备完成前使用。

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


## OCR 环境安装与日志

飞牛管理员可在“我的 → 运行状态 → OCR 环境安装”直接安装或重试，也可从拍照任务页安装。先在同页保存镜像源，再开始安装。安装前检测可用的 Python 3.9–3.12 和 venv、ensurepip、ssl；安装期间显示当前阶段，每两秒刷新状态，长下载期间仍记录心跳。可以离开页面，稍后回来查看。

安装失败后日志默认展开，可复制最近输出或下载安装日志；失败并不影响已保存的物品和照片。日志与安装状态保存在应用日志目录的 `ocr-install/` 中，重启后仍可查看；单个日志超过约 2 MB 时轮换保留上一段，下载提供当前文件，不是无限历史归档。重启时遗留的安装中状态会标记中断，应先刷新环境检查结果再重试。日志文件可能包含设备路径或网络信息，对外发送前应核对内容。

脚本成功后会再次检查实际 OCR 运行环境，通过后才显示安装成功。缺少完整 Python 运行时需先在设备准备；修改 PyPI 镜像源不能解决 Python 缺失、目录权限或架构不兼容。Docker 的 OCR 随镜像提供，不提供飞牛式在线安装，异常时检查容器日志或更新镜像。
