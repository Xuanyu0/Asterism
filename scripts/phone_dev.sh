#!/usr/bin/env bash
#
# 手机联调一键就绪：建立 adb 反向端口转发，让手机浏览器直接访问本机的 dev server。
#
# 必要前提（缺任何一条，脚本会报错并说明该怎么补）：
#   1. 数据线已连接，且手机 USB 用途选为「USB 共享网络（RNDIS）」。
#      仅 MTP 模式下 adb 可能枚举不到设备。
#   2. 手机已开启「开发者选项 → USB 调试」，且已授权本机（首次插入时手机上会弹窗）。
#   3. 本机已安装 Android platform-tools（adb），可通过 `adb.exe` 调用。
#   4. 前端 dev server 已在本机监听目标端口（默认 5173）。
#
# 用法：
#   scripts/phone_dev.sh [端口]
#
# 成功后，手机浏览器打开脚本打印的地址即可；拔插数据线或 adb server 重启后需重新运行。
#
# 隐私：脚本不读取、不打印设备序列号与型号等设备标识信息。

set -euo pipefail

readonly DEFAULT_PORT=5173
readonly PORT="${1:-$DEFAULT_PORT}"

# ── 输出 ──

info() {
    printf '[ok] %s\n' "$1"
}

fail() {
    printf '[失败] %s\n' "$1" >&2
    shift
    for line in "$@"; do
        printf '       %s\n' "$line" >&2
    done
    exit 1
}

# ── 前提检查 ──

# 定位 Windows 侧 adb：WSL 内的 Linux adb 看不到 USB 设备，必须走 Windows 版本。
resolve_adb() {
    if [[ -n "${ADB:-}" ]]; then
        printf '%s' "$ADB"
        return 0
    fi
    if command -v adb.exe >/dev/null 2>&1; then
        command -v adb.exe
        return 0
    fi
    local candidate
    for candidate in /mnt/*/Users/*/AppData/Local/Android/Sdk/platform-tools/adb.exe; do
        if [[ -x "$candidate" ]]; then
            printf '%s' "$candidate"
            return 0
        fi
    done
    return 1
}

# 只统计状态，不回显 adb devices 的原始输出（其中含设备序列号）。
# Windows 版 adb 输出 CRLF，字段分隔符要把 \r 一并吃掉，否则第二列是 "device\r"。
count_devices_in_state() {
    "$ADB_BIN" devices 2>/dev/null | awk -F '[ \t\r]+' -v want="$1" 'NR > 1 && $2 == want' | wc -l
}

# dev server 是否可达：直接连一次 127.0.0.1，等价于手机经转发后要走的路径。
# 不用 ss 判断，避免「本机没装 ss 就默默跳过检查」这种假阳性。
dev_server_reachable() {
    (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null
}

# ── 主流程 ──

ADB_BIN="$(resolve_adb)" || fail '未找到 adb.exe' \
    '请先安装 Android platform-tools，或设置环境变量 ADB 指向 adb.exe 的绝对路径。'

authorized_count="$(count_devices_in_state device)"
unauthorized_count="$(count_devices_in_state unauthorized)"

if [[ "$authorized_count" -eq 0 ]]; then
    if [[ "$unauthorized_count" -gt 0 ]]; then
        fail '设备已连接但未授权' \
            '请在手机弹出的「是否允许 USB 调试」中点击允许；' \
            '若没有弹窗，运行 adb kill-server 后重试，或撤销 USB 调试授权并重新连接。'
    fi
    fail '未发现可用设备' \
        '请确认：数据线已连接；手机 USB 用途为「USB 共享网络（RNDIS）」；USB 调试已开启。'
fi

if [[ "$authorized_count" -gt 1 ]]; then
    fail '同时连接了多台已授权设备' \
        '本脚本不替你挑选设备，请只保留需要联调的那一台后重试。'
fi

info '设备已连接并授权'

# dev server 是硬前提：四条前提未满足前不做任何改动，也不给出「可以打开了」的结论。
if ! dev_server_reachable; then
    fail "dev server 未在本机监听 $PORT" \
        '先运行：pnpm --filter frontend dev --host 0.0.0.0' \
        '等 dev server 起来后，再运行本脚本。'
fi

info "dev server 正在监听 $PORT"

"$ADB_BIN" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null 2>&1 \
    || fail '建立端口转发失败' '请重试；若持续失败，运行 adb kill-server 后再试。'

"$ADB_BIN" reverse --list 2>/dev/null | grep -q "tcp:$PORT tcp:$PORT" \
    || fail '端口转发未生效' '运行 adb reverse --list 查看现有规则。'

info "端口转发已建立（手机 localhost:$PORT → 本机 $PORT）"

printf '\n手机浏览器打开：http://localhost:%s\n' "$PORT"
