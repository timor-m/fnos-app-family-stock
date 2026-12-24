#!/bin/sh
set -eu
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
DATA_DIR="${STORAGE_DIR:-.data}"
VENV_DIR="${OCR_VENV_DIR:-${DATA_DIR}/ocr-venv}"
export PIP_INDEX_URL="${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"
export PIP_DEFAULT_TIMEOUT="${PIP_DEFAULT_TIMEOUT:-120}"
export PIP_DISABLE_PIP_VERSION_CHECK=1
fail(){ printf 'OCR 安装失败：%s\n' "$*" >&2; exit 1; }
printf '== 检查安装条件 ==\n'
mkdir -p "${DATA_DIR}" || fail '无法创建应用数据目录'
[ -w "${DATA_DIR}" ] || fail '应用数据目录不可写'
if [ -z "${PYTHON_BIN:-}" ]; then
 for candidate in python3.11 python3.10 python3.12 python3.9 python3; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys,venv,ensurepip,ssl; assert (3,9)<=sys.version_info[:2]<(3,13)' >/dev/null 2>&1; then PYTHON_BIN="$candidate";break;fi
 done
fi
[ -n "${PYTHON_BIN:-}" ] || fail '未找到 Python 3.9–3.12（需包含 venv、ensurepip 和 ssl），请在飞牛安装完整 Python 运行时后重试'
"${PYTHON_BIN}" -c 'import sys,venv,ensurepip,ssl; assert (3,9)<=sys.version_info[:2]<(3,13); print("Python:",sys.version)' || fail 'Python 版本不兼容或缺少 venv、ensurepip、ssl'
printf '== 准备虚拟环境 ==\n'
"${PYTHON_BIN}" -m venv "${VENV_DIR}" || fail '创建虚拟环境失败，请检查 Python 组件与应用目录权限'
printf '== 更新安装工具 ==\n'
"${VENV_DIR}/bin/python" -m pip install --upgrade pip || fail 'pip 更新失败，请检查网络或更换镜像源'
printf '== 下载并安装 OCR 依赖 ==\n'
"${VENV_DIR}/bin/python" -m pip install --no-deps -r "${SCRIPT_DIR}/requirements.txt" || fail 'OCR 依赖安装失败，请查看上方具体错误，检查网络、镜像源及 CPU 架构'
printf '== 验证 OCR 运行环境 ==\n'
"${VENV_DIR}/bin/python" "${SCRIPT_DIR}/worker.py" --check || fail 'OCR 运行验证失败，请查看上方缺失组件或动态库错误'
printf 'OCR runtime installed at %s\n' "${VENV_DIR}"
