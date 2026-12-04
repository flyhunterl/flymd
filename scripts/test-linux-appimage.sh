#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "用法：xvfb-run -a bash scripts/test-linux-appimage.sh <AppImage>" >&2
  exit 1
fi

appimage=$(realpath "$1")
workdir=$(mktemp -d)
app_pid=

cleanup() {
  if [[ -n "$app_pid" ]]; then
    kill -- "-$app_pid" 2>/dev/null || true
    sleep 1
    kill -KILL -- "-$app_pid" 2>/dev/null || true
    wait "$app_pid" 2>/dev/null || true
  fi
  rm -rf -- "$workdir"
}
trap cleanup EXIT

fail() {
  echo "AppImage 启动检查失败：$1" >&2
  cat "$workdir/app.log" >&2
  find "$HOME" -name flymd-startup.log -type f -exec cat {} \; >&2
  exit 1
}

# 使用独立配置，避免已有窗口状态或用户数据掩盖首次启动问题。
export HOME="$workdir/home"
export XDG_CONFIG_HOME="$HOME/.config"
export XDG_DATA_HOME="$HOME/.local/share"
export XDG_CACHE_HOME="$HOME/.cache"
export GDK_BACKEND=x11
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export LC_ALL=C
mkdir -p "$HOME"

# 解包运行可在没有 FUSE 的构建环境中检查同一个发布包。
cd "$workdir"
"$appimage" --appimage-extract > extract.log 2>&1 || {
  cat extract.log >&2
  exit 1
}
setsid dbus-run-session -- "$workdir/squashfs-root/AppRun" > app.log 2>&1 &
app_pid=$!

for ((second = 0; second < 15; second++)); do
  kill -0 "$app_pid" 2>/dev/null || fail "程序提前退出"
  grep -Fq '[xcb] Aborting' app.log && fail "X11/XCB 断言失败"
  sleep 1
done

kill -0 "$app_pid" 2>/dev/null || fail "程序提前退出"
grep -Fq '[xcb] Aborting' app.log && fail "X11/XCB 断言失败"
# 按窗口类查找，避免 C 区域设置无法转换中文标题造成误判。
xdotool search --onlyvisible --class '^[Ff]lymd$' >/dev/null || fail "没有可见主窗口"
echo "AppImage 启动检查通过：主窗口可见，程序持续运行 15 秒"
