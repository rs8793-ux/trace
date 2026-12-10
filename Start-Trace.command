#!/bin/bash
set -e

cd "$(dirname "$0")"

# Ensure common macOS Node paths (Homebrew, Intel, nvm, Volta, fnm) are available when opened from Finder
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.fnm/current/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck source=/dev/null
  source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi

clear
echo "========================================"
echo "  Trace — Interactive Installation Studio"
echo "========================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js（需要 Node 18 及以上版本）。"
  echo "Node.js was not found on this Mac (Node 18+ required)."
  echo ""
  echo "安装方式 / Install via either:"
  echo "  1) 打开 https://nodejs.org/ 下载安装 macOS LTS 安装包"
  echo "  2) 或在终端运行: brew install node"
  echo ""
  read -r -p "按回车键关闭窗口 / Press Enter to close..."
  exit 1
fi

NODE_VER=$(node -v)
NODE_MAJOR=$(echo "$NODE_VER" | sed -E 's/^v([0-9]+).*/\1/')
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "当前 Node.js 版本为 $NODE_VER，需要 Node 18 及以上版本。"
  echo "请升级 Node.js（https://nodejs.org/）后重新打开。"
  echo ""
  read -r -p "按回车键关闭窗口 / Press Enter to close..."
  exit 1
fi

PORT="${PORT:-4310}"
URL="http://127.0.0.1:${PORT}/"

# If already running on this port, open the browser directly
if curl -fsS "${URL}api/state" >/dev/null 2>&1; then
  echo "Trace 已在运行，正在打开浏览器: ${URL}"
  open "${URL}"
  echo ""
  read -r -p "按回车键关闭此提示窗口（服务继续保持运行）..."
  exit 0
fi

echo "Node.js: ${NODE_VER}"
echo "正在启动本地服务: ${URL}"
echo "关闭服务请在本窗口按 Control + C"
echo ""

# Wait in background until server responds, then open default browser automatically
(
  for _ in $(seq 1 30); do
    if curl -fsS "${URL}api/state" >/dev/null 2>&1; then
      open "${URL}"
      break
    fi
    sleep 0.25
  done
) &

exec node server/index.mjs
