#!/bin/zsh
set -u
unsetopt BGNICE

TRACE_DIR="${0:A:h}"
cd -- "$TRACE_DIR" || exit 1
TRACE_URL="http://127.0.0.1:5173/"
TRACE_NODE=""

# Finder 的 PATH 可能不含终端中安装的 Node。
for TRACE_CANDIDATE in "$(command -v node 2>/dev/null || true)" "/opt/homebrew/bin/node" "/usr/local/bin/node" "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"; do
  if [[ -n "$TRACE_CANDIDATE" && -x "$TRACE_CANDIDATE" ]] && "$TRACE_CANDIDATE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' >/dev/null 2>&1; then
    TRACE_NODE="$TRACE_CANDIDATE"
    break
  fi
done

if [[ -z "$TRACE_NODE" ]]; then
  print "没有找到 Node.js 24 或更新版本。安装 Node.js 后，再双击启动 Trace。"
  exit 1
fi

trace_is_running() {
  /usr/bin/curl --silent --fail --max-time 2 "${TRACE_URL}api/health" 2>/dev/null |
    "$TRACE_NODE" -e 'let s="";process.stdin.setEncoding("utf8");process.stdin.on("data",v=>s+=v);process.stdin.on("end",()=>{try{process.exit(JSON.parse(s).name==="Trace"?0:1)}catch{process.exit(1)}})' >/dev/null 2>&1
}

if trace_is_running; then
  print "Trace 已在运行，正在打开现有页面。"
  /usr/bin/open "$TRACE_URL"
  exit 0
fi

if /usr/sbin/lsof -nP -iTCP:5173 -sTCP:LISTEN -t >/dev/null 2>&1; then
  print "5173 端口已被其他程序占用。请先停止那个程序，再启动 Trace。"
  exit 1
fi

if [[ ! -f "node_modules/vite/bin/vite.js" ]]; then
  print "缺少前端运行组件。请在 Trace 文件夹运行 npm install 后重试。"
  exit 1
fi

if [[ ! -f "dist/client/index.html" ]]; then
  print "正在构建 Trace 页面…"
  "$TRACE_NODE" node_modules/vite/bin/vite.js build || exit 1
fi

print "正在启动 Trace…"
"$TRACE_NODE" --env-file-if-exists=.env server/index.mjs --port 5173 &
TRACE_PID=$!
trace_stop() {
  if kill -0 "$TRACE_PID" 2>/dev/null; then
    kill -TERM "$TRACE_PID" 2>/dev/null || true
    wait "$TRACE_PID" 2>/dev/null || true
  fi
}
trap trace_stop INT TERM HUP EXIT

TRACE_READY=0
for TRACE_ATTEMPT in {1..120}; do
  if trace_is_running; then
    TRACE_READY=1
    break
  fi
  if ! kill -0 "$TRACE_PID" 2>/dev/null; then
    print "Trace 未能启动，请查看上面的错误信息。"
    exit 1
  fi
  /bin/sleep 0.5
done

if [[ "$TRACE_READY" != 1 ]]; then
  print "Trace 启动后未返回健康状态，请查看终端中的错误信息。"
  exit 1
fi

print "Trace 已启动：$TRACE_URL"
print "请保持这个终端窗口打开。按 Control+C 停止 Trace。"
/usr/bin/open "$TRACE_URL"
wait "$TRACE_PID"
