#!/bin/sh
# db-post 一键安装脚本
#
# 用法:
#   curl -fsSL https://raw.githubusercontent.com/ooaaaa/db-post/main/install.sh | sh
#   DBX_AUTOSTART=0 sh install.sh   # 只安装，不自动启动
#   DBX_DEBUG=1 sh install.sh       # 输出每条命令的执行过程，便于排查
#   sh install.sh uninstall         # 停止相关进程并删除安装文件
#
# 支持: Linux (x64/arm64, glibc/musl), macOS (x64/arm64)
# 流程: 系统检测 -> 安装下载工具 -> 选择系统包镜像 -> 安装基础工具 -> 选择应用镜像
#       -> 安装 Node.js -> 安装 db-post -> 安装 cloudflared
#       -> 生成临时 Token -> 后台启动并建立临时穿透 -> 输出访问信息
#
# 全程日志: ${DBX_HOME}/install.log
set -e

# ============================================================
# 配置
# ============================================================

DBX_HOME="${DBX_HOME:-$HOME/.dbx}"
NODE_VERSION="22.23.2"
DBX_PACKAGE="${DBX_PACKAGE:-db-post}"
# 安装来源，可用于测试或私有 Registry：
#   DBX_INSTALL_SPEC=/path/to/db-post.tgz sh install.sh
DBX_INSTALL_SPEC="${DBX_INSTALL_SPEC:-${DBX_PACKAGE}@latest}"

# npm 下载并发连接数。npm 默认 15，对上百个包的安装偏保守；
# 国内镜像通常可承受更高并发，网络较差时可调小
NPM_MAXSOCKETS="${NPM_MAXSOCKETS:-64}"

# PORT / DBX_AUTOSTART / DBX_DEBUG / DBX_TOKEN 均支持外部传入
PORT_ENV_SET="${PORT:-}"
PORT="${PORT:-3901}"
AUTOSTART="${DBX_AUTOSTART:-1}"
DEBUG="${DBX_DEBUG:-0}"

# 最小镜像里 apt 可能因为 debconf 前端不可用而报错或等待输入
export DEBIAN_FRONTEND="${DEBIAN_FRONTEND:-noninteractive}"

SERVICE_LOG="${DBX_HOME}/db-post.log"
PID_FILE="${DBX_HOME}/db-post.pid"
PORT_FILE="${DBX_HOME}/db-post.port"
TOKEN_FILE="${DBX_HOME}/token"

# 颜色
if [ -t 1 ]; then
  RED='\033[0;31m'
  GREEN='\033[0;32m'
  YELLOW='\033[0;33m'
  CYAN='\033[0;36m'
  RESET='\033[0m'
else
  RED='' GREEN='' YELLOW='' CYAN='' RESET=''
fi

STEP="初始化"

info()  { printf "${CYAN}[INFO]${RESET} %s\n" "$1"; }
ok()    { printf "${GREEN}[OK]${RESET}   %s\n" "$1"; }
warn()  { printf "${YELLOW}[WARN]${RESET} %s\n" "$1"; }
fail()  { printf "${RED}[ERR]${RESET}  %s\n" "$1"; exit 1; }
skip()  { printf "${YELLOW}[SKIP]${RESET} %s\n" "$1"; }

step() {
  STEP="$1"
  printf "\n${CYAN}==> %s${RESET}\n" "$1"
}

# ============================================================
# 日志与错误汇总
# ============================================================

prepare_log() {
  # 卸载会删除 ${DBX_HOME}，日志改放 /tmp，避免汇总时指向已删除的目录
  if [ "$ACTION" = "uninstall" ]; then
    LOG_FILE="/tmp/db-post-uninstall.$$.log"
    STATUS_FILE="/tmp/db-post-uninstall.$$.status"
  elif mkdir -p "${DBX_HOME}/tmp" 2>/dev/null; then
    LOG_FILE="${DBX_HOME}/install.log"
    STATUS_FILE="${DBX_HOME}/tmp/install.status"
  else
    LOG_FILE="/tmp/db-post-install.$$.log"
    STATUS_FILE="/tmp/db-post-install.$$.status"
  fi
  : > "$LOG_FILE" 2>/dev/null || true
  chmod 600 "$LOG_FILE" 2>/dev/null || true
  rm -f "$STATUS_FILE"
}

# 失败时输出可定位的信息：阶段、退出码、日志位置、日志末尾
on_exit() {
  exit_code=$?
  printf '%s\n' "$exit_code" > "$STATUS_FILE" 2>/dev/null || true
  if [ "$exit_code" -ne 0 ]; then
    printf "\n${RED}================ 执行失败 ================${RESET}\n"
    printf "  失败阶段: %s\n" "$STEP"
    printf "  退出码:   %s\n" "$exit_code"
    printf "  完整日志: %s\n" "$LOG_FILE"
    if [ "$ACTION" = "uninstall" ]; then
      printf "  调试方式: DBX_DEBUG=1 sh install.sh uninstall\n"
    else
      printf "  调试方式: DBX_DEBUG=1 sh install.sh 重新执行\n"
    fi
    if [ -f "$LOG_FILE" ]; then
      printf "  ---------- 日志末尾 40 行 ----------\n"
      tail -n 40 "$LOG_FILE" 2>/dev/null || true
    fi
    printf "${RED}==========================================${RESET}\n"
  fi
}

# ============================================================
# 系统检测
# ============================================================

detect_os() {
  OS="$(uname -s)"
  case "$OS" in
    Linux*)  OS="linux" ;;
    Darwin*) OS="darwin" ;;
    *)       fail "不支持的操作系统: $OS" ;;
  esac
  info "操作系统: $OS"
}

detect_arch() {
  ARCH="$(uname -m)"
  case "$ARCH" in
    x86_64|amd64)   ARCH="x64" ;;
    aarch64|arm64)  ARCH="arm64" ;;
    *)              fail "不支持的架构: $ARCH" ;;
  esac
  info "架构: $ARCH"
}

detect_libc() {
  LIBC="glibc"
  if [ "$OS" = "linux" ]; then
    if [ -f /etc/alpine-release ] || ldd --version 2>&1 | grep -qi musl 2>/dev/null || [ -e /lib/ld-musl-* ] 2>/dev/null; then
      LIBC="musl"
    fi
  fi
  info "C 库: $LIBC"
}

detect_pkg_mgr() {
  PKG_MGR="none"
  if command -v apt-get >/dev/null 2>&1; then
    PKG_MGR="apt"
  elif command -v dnf >/dev/null 2>&1; then
    PKG_MGR="dnf"
  elif command -v yum >/dev/null 2>&1; then
    PKG_MGR="yum"
  elif command -v apk >/dev/null 2>&1; then
    PKG_MGR="apk"
  elif command -v brew >/dev/null 2>&1; then
    PKG_MGR="brew"
  elif command -v pacman >/dev/null 2>&1; then
    PKG_MGR="pacman"
  elif command -v zypper >/dev/null 2>&1; then
    PKG_MGR="zypper"
  fi
  info "包管理器: $PKG_MGR"
}

detect_sudo() {
  SUDO=""
  if [ "$(id -u)" != "0" ]; then
    if command -v sudo >/dev/null 2>&1; then
      SUDO="sudo"
    elif [ "$PKG_MGR" != "brew" ]; then
      warn "当前用户不是 root 且没有 sudo，系统工具安装可能失败"
    fi
  fi
}

ensure_home() {
  mkdir -p "${DBX_HOME}/tmp" "${DBX_HOME}/bin" 2>/dev/null ||
    fail "无法创建 ${DBX_HOME}，请确认 HOME 目录可写"
  export PATH="${DBX_HOME}/bin:$PATH"

  # 最小镜像可能没有 which，服务端检测 cloudflared 时会用到
  if ! command -v which >/dev/null 2>&1; then
    cat > "${DBX_HOME}/bin/which" << 'WHICHEOF'
#!/bin/sh
command -v "$1" 2>/dev/null || exit 1
WHICHEOF
    chmod +x "${DBX_HOME}/bin/which"
    info "已补充 which 命令到 ${DBX_HOME}/bin"
  fi
}

# ============================================================
# 包管理器 / 基础下载工具引导
# ============================================================

pkg_install() {
  case "$PKG_MGR" in
    apt)
      if [ -n "$APT_SOURCELIST" ]; then
        $SUDO apt-get \
          -o "Dir::Etc::sourcelist=$APT_SOURCELIST" \
          -o "Dir::Etc::sourceparts=$APT_SOURCEPARTS" update -qq &&
          $SUDO apt-get \
            -o "Dir::Etc::sourcelist=$APT_SOURCELIST" \
            -o "Dir::Etc::sourceparts=$APT_SOURCEPARTS" install -y -qq "$@"
      else
        $SUDO apt-get update -qq && $SUDO apt-get install -y -qq "$@"
      fi
      ;;
    dnf)     $SUDO dnf install -y -q --setopt=fastestmirror=True "$@" ;;
    yum)     $SUDO yum install -y -q --setopt=fastestmirror=True "$@" ;;
    apk)
      if [ -n "$APK_REPOSITORIES_FILE" ]; then
        $SUDO apk add --no-cache --repositories-file "$APK_REPOSITORIES_FILE" "$@"
      else
        $SUDO apk add --no-cache "$@"
      fi
      ;;
    brew)
      if [ -n "$HOMEBREW_API_DOMAIN" ] && [ -n "$HOMEBREW_BOTTLE_DOMAIN" ]; then
        HOMEBREW_API_DOMAIN="$HOMEBREW_API_DOMAIN" \
          HOMEBREW_BOTTLE_DOMAIN="$HOMEBREW_BOTTLE_DOMAIN" brew install "$@"
      else
        brew install "$@"
      fi
      ;;
    pacman)
      if [ -n "$PACMAN_CONFIG" ]; then
        $SUDO pacman --config "$PACMAN_CONFIG" -S --noconfirm --needed "$@"
      else
        $SUDO pacman -S --noconfirm --needed "$@"
      fi
      ;;
    zypper)  $SUDO zypper --non-interactive install -y "$@" ;;
    none)    fail "没有可用的包管理器，请手动安装: $*" ;;
  esac
}

read_os_release() {
  DISTRO_ID=$(sed -n 's/^ID=//p' /etc/os-release 2>/dev/null | head -1 | tr -d '"')
  DISTRO_CODENAME=$(sed -n 's/^VERSION_CODENAME=//p' /etc/os-release 2>/dev/null | head -1 | tr -d '"')
}

# 无 curl / wget 时，用固定国内镜像先把 curl 装上，不改写系统软件源
bootstrap_downloader() {
  if command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1; then
    return 0
  fi

  step "安装基础下载工具"

  case "$PKG_MGR" in
    apt)
      read_os_release
      local mirror_path="" codename="$DISTRO_CODENAME"
      case "$DISTRO_ID" in
        ubuntu)
          mirror_path="ubuntu"
          [ "$ARCH" = "arm64" ] && mirror_path="ubuntu-ports"
          ;;
        debian)
          mirror_path="debian"
          ;;
        *)
          warn "未知 APT 发行版 ${DISTRO_ID:-unknown}，使用官方源安装 curl"
          $SUDO apt-get update -qq &&
            $SUDO apt-get install -y -qq --no-install-recommends curl ca-certificates ||
            fail "curl 安装失败"
          return
          ;;
      esac

      if [ -z "$codename" ]; then
        warn "无法识别发行版代号，使用官方源安装 curl"
        $SUDO apt-get update -qq &&
          $SUDO apt-get install -y -qq --no-install-recommends curl ca-certificates ||
          fail "curl 安装失败"
        return
      fi

      local dir="${DBX_HOME}/tmp/apt-bootstrap"
      local mirror="http://mirrors.aliyun.com/${mirror_path}"
      mkdir -p "$dir/empty"
      # 临时源使用 http，避免最小镜像缺少 CA 证书导致 https 传输失败
      printf 'deb [trusted=yes] %s %s main\n' "$mirror" "$codename" > "$dir/sources.list"

      info "使用国内镜像安装 curl 与 CA 证书..."
      $SUDO apt-get \
        -o "Dir::Etc::sourcelist=$dir/sources.list" \
        -o "Dir::Etc::sourceparts=$dir/empty" \
        -o "APT::Get::List-Cleanup=0" update -qq ||
        fail "APT 源更新失败（镜像: $mirror）"
      $SUDO apt-get \
        -o "Dir::Etc::sourcelist=$dir/sources.list" \
        -o "Dir::Etc::sourceparts=$dir/empty" \
        install -y -qq --no-install-recommends curl ca-certificates ||
        fail "curl 安装失败（镜像: $mirror）"
      ;;
    apk)
      info "Alpine busybox 自带 wget，跳过 curl 安装"
      return 0
      ;;
    dnf)     $SUDO dnf install -y -q curl || fail "curl 安装失败" ;;
    yum)     $SUDO yum install -y -q curl || fail "curl 安装失败" ;;
    pacman)  $SUDO pacman -Sy --noconfirm --needed curl || fail "curl 安装失败" ;;
    zypper)  $SUDO zypper --non-interactive install -y curl || fail "curl 安装失败" ;;
    brew)    return 0 ;;
    none)    fail "没有可用的包管理器，无法安装 curl" ;;
  esac

  if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    fail "下载工具安装后仍不可用"
  fi
  ok "下载工具就绪"
}

# ============================================================
# 下载工具（兼容 curl / wget）
# ============================================================

download() {
  # $1: URL  $2: 输出文件（可选，不传则输出到 stdout）  $3: 超时秒数（默认 600）
  local url="$1" out="$2" max_time="${3:-600}"
  if command -v curl >/dev/null 2>&1; then
    if [ -n "$out" ]; then
      curl -fsSL --retry 3 --retry-delay 1 --connect-timeout 15 --max-time "$max_time" -o "$out" "$url"
    else
      curl -fsSL --retry 3 --retry-delay 1 --connect-timeout 15 --max-time "$max_time" "$url"
    fi
  elif command -v wget >/dev/null 2>&1; then
    # busybox wget 没有总超时，用 timeout 兜底，避免镜像卡住时安装一直挂起
    if command -v timeout >/dev/null 2>&1; then
      if [ -n "$out" ]; then
        timeout "$max_time" wget -q --tries=1 --timeout=20 -O "$out" "$url"
      else
        timeout "$max_time" wget -q --tries=1 --timeout=20 -O - "$url"
      fi
    else
      if [ -n "$out" ]; then
        wget -q --tries=1 --timeout=20 -O "$out" "$url"
      else
        wget -q --tries=1 --timeout=20 -O - "$url"
      fi
    fi
  else
    fail "需要 curl 或 wget"
  fi
}

# ============================================================
# 镜像源探测
# ============================================================

# 秒（浮点）转毫秒，纯 shell 实现，不依赖 awk
to_ms() {
  local t="$1" secs frac
  case "$t" in
    *.*) secs=${t%%.*}; frac=${t#*.} ;;
    *)   secs="$t"; frac="000" ;;
  esac
  secs=$(printf '%s' "$secs" | sed 's/^0*//')
  [ -z "$secs" ] && secs=0
  frac=$(printf '%s000' "$frac" | cut -c1-3 | sed 's/^0*//')
  [ -z "$frac" ] && frac=0
  echo $(( secs * 1000 + frac ))
}

# 测量 URL 响应耗时（毫秒），失败返回 99999
probe_url() {
  local url="$1" t start end

  if command -v curl >/dev/null 2>&1; then
    if t=$(curl -fsSIL --connect-timeout 3 --max-time 8 -o /dev/null -w '%{time_total}' "$url" 2>/dev/null); then
      to_ms "$t"
      return
    fi
  elif command -v wget >/dev/null 2>&1; then
    start=$(date +%s)
    if wget -q --spider --timeout=8 "$url" 2>/dev/null; then
      end=$(date +%s)
      echo $(( (end - start) * 1000 + 1 ))
      return
    fi
  fi

  echo "99999"
}

# 实际下载一小段，按速度打分（越小越快），用于大文件镜像选择
probe_speed_score() {
  local url="$1" out size speed kbps

  if ! command -v curl >/dev/null 2>&1; then
    probe_url "$url"
    return
  fi

  # 探测 256KB；代理忽略 Range 时最多跑 6 秒，只看实际拿到的字节数
  out=$(curl -sSL -r 0-262143 --connect-timeout 3 --max-time 6 -o /dev/null \
    -w '%{size_download} %{speed_download}' "$url" 2>/dev/null || true)
  size=${out%% *}
  speed=${out#* }
  case "$size" in ''|*[!0-9]*) size=0 ;; esac
  case "$speed" in ''|*[!0-9.]*) speed=0 ;; esac
  speed=${speed%%.*}

  # 拿不到 32KB 视为不可用
  if [ "$size" -lt 32768 ]; then
    echo 99999
    return
  fi

  kbps=$(( speed / 1024 ))
  # 分数需小于 probe_url 的失败值 99999，保证可比较
  if [ "$kbps" -ge 99980 ]; then
    echo 0
  else
    echo $(( 99980 - kbps ))
  fi
}

# 候选格式: 名称|下载根地址|探测地址
select_mirror() {
  local category="$1"
  shift
  local candidate name remainder url probe elapsed
  local best_name="" best_url="" best_time="99999"

  SELECTED_MIRROR=""
  for candidate in "$@"; do
    name=${candidate%%|*}
    remainder=${candidate#*|}
    url=${remainder%%|*}
    probe=${remainder#*|}
    elapsed=$("${PROBE_FN:-probe_url}" "$probe")
    if [ "$elapsed" -lt "$best_time" ] 2>/dev/null; then
      best_name="$name"
      best_url="$url"
      best_time="$elapsed"
    fi
  done

  if [ -z "$best_url" ]; then
    warn "$category 镜像探测均失败，将使用默认源"
    return 1
  fi

  SELECTED_MIRROR="$best_url"
  if [ "${PROBE_FN:-probe_url}" = "probe_speed_score" ]; then
    info "$category 镜像: $best_name (按实测下载速度)"
  else
    info "$category 镜像: $best_name (${best_time}ms)"
  fi
}

rewrite_apt_source() {
  local source_file="$1"
  local output_file="${source_file}.tmp"

  case "$DISTRO_ID" in
    ubuntu)
      sed \
        -e "s#http[s]*://archive\.ubuntu\.com/ubuntu#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://security\.ubuntu\.com/ubuntu#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://ports\.ubuntu\.com/ubuntu-ports#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.tuna\.tsinghua\.edu\.cn/ubuntu-ports#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.tuna\.tsinghua\.edu\.cn/ubuntu#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.ustc\.edu\.cn/ubuntu-ports#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.ustc\.edu\.cn/ubuntu#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.aliyun\.com/ubuntu-ports#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.aliyun\.com/ubuntu#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.cloud\.tencent\.com/ubuntu-ports#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.cloud\.tencent\.com/ubuntu#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://repo\.huaweicloud\.com/ubuntu-ports#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://repo\.huaweicloud\.com/ubuntu#$SYSTEM_MIRROR#g" \
        "$source_file" > "$output_file"
      ;;
    debian)
      sed \
        -e "s#http[s]*://deb\.debian\.org/debian-security#${SYSTEM_MIRROR}-security#g" \
        -e "s#http[s]*://security\.debian\.org/debian-security#${SYSTEM_MIRROR}-security#g" \
        -e "s#http[s]*://deb\.debian\.org/debian#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.tuna\.tsinghua\.edu\.cn/debian#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.ustc\.edu\.cn/debian#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.aliyun\.com/debian#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.cloud\.tencent\.com/debian#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://repo\.huaweicloud\.com/debian#$SYSTEM_MIRROR#g" \
        -e "s#http[s]*://mirrors\.edge\.kernel\.org/debian#$SYSTEM_MIRROR#g" \
        "$source_file" > "$output_file"
      ;;
  esac

  mv "$output_file" "$source_file"
}

prepare_apt_mirror() {
  local source_file ubuntu_path official_ubuntu
  read_os_release

  case "$DISTRO_ID" in
    ubuntu)
      ubuntu_path="ubuntu"
      official_ubuntu="https://archive.ubuntu.com/ubuntu"
      if [ "$ARCH" = "arm64" ]; then
        ubuntu_path="ubuntu-ports"
        official_ubuntu="https://ports.ubuntu.com/ubuntu-ports"
      fi
      select_mirror "APT" \
        "Aliyun|http://mirrors.aliyun.com/${ubuntu_path}|http://mirrors.aliyun.com/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "TUNA|http://mirrors.tuna.tsinghua.edu.cn/${ubuntu_path}|http://mirrors.tuna.tsinghua.edu.cn/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "USTC|http://mirrors.ustc.edu.cn/${ubuntu_path}|http://mirrors.ustc.edu.cn/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "Tencent|http://mirrors.cloud.tencent.com/${ubuntu_path}|http://mirrors.cloud.tencent.com/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "Huawei|http://repo.huaweicloud.com/${ubuntu_path}|http://repo.huaweicloud.com/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "官方|${official_ubuntu}|${official_ubuntu}/dists/${DISTRO_CODENAME}/Release" || return
      ;;
    debian)
      select_mirror "APT" \
        "Aliyun|http://mirrors.aliyun.com/debian|http://mirrors.aliyun.com/debian/dists/${DISTRO_CODENAME}/Release" \
        "TUNA|http://mirrors.tuna.tsinghua.edu.cn/debian|http://mirrors.tuna.tsinghua.edu.cn/debian/dists/${DISTRO_CODENAME}/Release" \
        "USTC|http://mirrors.ustc.edu.cn/debian|http://mirrors.ustc.edu.cn/debian/dists/${DISTRO_CODENAME}/Release" \
        "Tencent|http://mirrors.cloud.tencent.com/debian|http://mirrors.cloud.tencent.com/debian/dists/${DISTRO_CODENAME}/Release" \
        "Huawei|http://repo.huaweicloud.com/debian|http://repo.huaweicloud.com/debian/dists/${DISTRO_CODENAME}/Release" \
        "官方 CDN|https://deb.debian.org/debian|https://deb.debian.org/debian/dists/${DISTRO_CODENAME}/Release" \
        "Kernel.org|https://mirrors.edge.kernel.org/debian|https://mirrors.edge.kernel.org/debian/dists/${DISTRO_CODENAME}/Release" || return
      ;;
    *)
      info "APT 发行版 ${DISTRO_ID:-unknown} 保留现有软件源"
      return
      ;;
  esac

  SYSTEM_MIRROR="$SELECTED_MIRROR"
  rm -rf "${DBX_HOME}/tmp/apt"
  mkdir -p "${DBX_HOME}/tmp/apt/sources.list.d"
  APT_SOURCELIST="${DBX_HOME}/tmp/apt/sources.list"
  APT_SOURCEPARTS="${DBX_HOME}/tmp/apt/sources.list.d"
  if [ -f /etc/apt/sources.list ]; then
    cp /etc/apt/sources.list "$APT_SOURCELIST"
    rewrite_apt_source "$APT_SOURCELIST"
  else
    : > "$APT_SOURCELIST"
  fi

  for source_file in /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do
    [ -f "$source_file" ] || continue
    cp "$source_file" "$APT_SOURCEPARTS/"
    rewrite_apt_source "$APT_SOURCEPARTS/$(basename "$source_file")"
  done
}

prepare_apk_mirror() {
  read_os_release
  local alpine_version apk_arch
  alpine_version="v$(echo "$DISTRO_CODENAME" | sed 's/^v//' | cut -d. -f1,2)"
  [ "$ARCH" = "arm64" ] && apk_arch="aarch64" || apk_arch="x86_64"
  if [ "$alpine_version" = "v" ]; then
    alpine_version="v$(sed -n 's/^VERSION_ID=//p' /etc/os-release | tr -d '"' | cut -d. -f1,2)"
  fi

  select_mirror "APK" \
    "Aliyun|http://mirrors.aliyun.com/alpine|http://mirrors.aliyun.com/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    "TUNA|http://mirrors.tuna.tsinghua.edu.cn/alpine|http://mirrors.tuna.tsinghua.edu.cn/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    "USTC|http://mirrors.ustc.edu.cn/alpine|http://mirrors.ustc.edu.cn/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    "官方 CDN|https://dl-cdn.alpinelinux.org/alpine|https://dl-cdn.alpinelinux.org/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    || return

  APK_REPOSITORIES_FILE="${DBX_HOME}/tmp/apk-repositories"
  printf '%s\n%s\n' \
    "${SELECTED_MIRROR}/${alpine_version}/main" \
    "${SELECTED_MIRROR}/${alpine_version}/community" > "$APK_REPOSITORIES_FILE"
}

prepare_brew_mirror() {
  local brew_api_default="https://formulae.brew.sh/api"
  local brew_bottle_default="https://ghcr.io/v2/homebrew/core"

  select_mirror "Homebrew API" \
    "TUNA|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "USTC|https://mirrors.ustc.edu.cn/homebrew-bottles/api|https://mirrors.ustc.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "SJTU|https://mirror.sjtu.edu.cn/homebrew-bottles/api|https://mirror.sjtu.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "官方|$brew_api_default|$brew_api_default/formula.jws.json" || return
  HOMEBREW_API_DOMAIN="$SELECTED_MIRROR"

  select_mirror "Homebrew Bottle" \
    "TUNA|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "USTC|https://mirrors.ustc.edu.cn/homebrew-bottles|https://mirrors.ustc.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "SJTU|https://mirror.sjtu.edu.cn/homebrew-bottles|https://mirror.sjtu.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "官方|$brew_bottle_default|$brew_api_default/formula.jws.json" || return
  HOMEBREW_BOTTLE_DOMAIN="$SELECTED_MIRROR"
}

prepare_pacman_mirror() {
  if [ "$ARCH" != "x64" ]; then
    info "Pacman ARM 使用发行版已配置的镜像列表"
    return
  fi

  select_mirror "Pacman" \
    "TUNA|http://mirrors.tuna.tsinghua.edu.cn/archlinux|http://mirrors.tuna.tsinghua.edu.cn/archlinux/core/os/x86_64/core.db" \
    "USTC|http://mirrors.ustc.edu.cn/archlinux|http://mirrors.ustc.edu.cn/archlinux/core/os/x86_64/core.db" \
    "Aliyun|http://mirrors.aliyun.com/archlinux|http://mirrors.aliyun.com/archlinux/core/os/x86_64/core.db" \
    "Kernel.org|https://mirrors.edge.kernel.org/archlinux|https://mirrors.edge.kernel.org/archlinux/core/os/x86_64/core.db" || return

  PACMAN_CONFIG="${DBX_HOME}/tmp/pacman.conf"
  PACMAN_MIRRORLIST="${DBX_HOME}/tmp/pacman-mirrorlist"
  cp /etc/pacman.conf "$PACMAN_CONFIG"
  printf 'Server = %s/$repo/os/$arch\n' "$SELECTED_MIRROR" > "$PACMAN_MIRRORLIST"
  sed "s#/etc/pacman.d/mirrorlist#$PACMAN_MIRRORLIST#g" "$PACMAN_CONFIG" > "${PACMAN_CONFIG}.tmp"
  mv "${PACMAN_CONFIG}.tmp" "$PACMAN_CONFIG"
}

prepare_system_mirror() {
  step "探测系统包镜像"
  mkdir -p "${DBX_HOME}/tmp"
  case "$PKG_MGR" in
    apt) prepare_apt_mirror ;;
    apk) prepare_apk_mirror ;;
    brew) prepare_brew_mirror ;;
    dnf|yum)
      info "${PKG_MGR} 使用发行版全球 Metalink/MirrorList，并启用 fastestmirror 实测国内外镜像"
      ;;
    pacman) prepare_pacman_mirror ;;
    zypper)
      info "zypper 使用发行版全球 MirrorCache 实测国内外镜像"
      ;;
    none) ;;
  esac
}

# Cloudflare 官方 apt 源提供 cloudflared 的 deb 包，国内访问通常比 GitHub 代理稳定
resolve_cf_deb_url() {
  [ "$OS" = "linux" ] && [ "$PKG_MGR" = "apt" ] || return 1
  local deb_arch="amd64" packages filename
  [ "$ARCH" = "arm64" ] && deb_arch="arm64"

  packages=$(download "https://pkg.cloudflare.com/cloudflared/dists/bookworm/main/binary-${deb_arch}/Packages" "" 20 2>/dev/null) || return 1
  filename=$(printf '%s\n' "$packages" | sed -n 's/^Filename: //p' | tail -n 1)
  [ -n "$filename" ] || return 1
  printf 'https://pkg.cloudflare.com/cloudflared/%s' "$filename"
}

probe_mirrors() {
  step "探测应用下载镜像"

  local node_file="node-v${NODE_VERSION}-linux-${ARCH}.tar.gz"
  [ "$OS" = "darwin" ] && node_file="node-v${NODE_VERSION}-darwin-${ARCH}.tar.gz"

  if [ "$LIBC" = "musl" ] && [ "$PKG_MGR" = "apk" ]; then
    info "Alpine 使用 apk 安装 Node.js，跳过 Node.js 镜像测速"
    NODE_MIRROR="https://npmmirror.com/mirrors/node"
  else
    # Node.js 包体积大，按实际下载速度选源，避免延迟低但吞吐慢的镜像
    PROBE_FN=probe_speed_score
    select_mirror "Node.js" \
      "华为云|https://repo.huaweicloud.com/nodejs|https://repo.huaweicloud.com/nodejs/v${NODE_VERSION}/${node_file}" \
      "腾讯云|https://mirrors.cloud.tencent.com/nodejs-release|https://mirrors.cloud.tencent.com/nodejs-release/v${NODE_VERSION}/${node_file}" \
      "NJU|https://mirrors.nju.edu.cn/nodejs-release|https://mirrors.nju.edu.cn/nodejs-release/v${NODE_VERSION}/${node_file}" \
      "npmmirror|https://npmmirror.com/mirrors/node|https://npmmirror.com/mirrors/node/v${NODE_VERSION}/${node_file}" \
      "TUNA|https://mirrors.tuna.tsinghua.edu.cn/nodejs-release|https://mirrors.tuna.tsinghua.edu.cn/nodejs-release/v${NODE_VERSION}/${node_file}" \
      "BFSU|https://mirrors.bfsu.edu.cn/nodejs-release|https://mirrors.bfsu.edu.cn/nodejs-release/v${NODE_VERSION}/${node_file}" \
      "官方|https://nodejs.org/dist|https://nodejs.org/dist/v${NODE_VERSION}/${node_file}" \
      || true
    PROBE_FN=probe_url
    # 探测全部失败时回落到官方源：探测用的 curl 与实际下载工具的 TLS 栈可能不同
    NODE_MIRROR="${SELECTED_MIRROR:-https://nodejs.org/dist}"
  fi

  # npm 安装是大量小请求，用元数据延迟选源比单包吞吐更贴近实际
  select_mirror "npm" \
    "npmmirror|https://registry.npmmirror.com|https://registry.npmmirror.com/hono/latest" \
    "腾讯云|https://mirrors.cloud.tencent.com/npm|https://mirrors.cloud.tencent.com/npm/hono/latest" \
    "华为云|https://repo.huaweicloud.com/repository/npm|https://repo.huaweicloud.com/repository/npm/hono/latest" \
    "官方|https://registry.npmjs.org|https://registry.npmjs.org/hono/latest" \
    || true
  # npm 使用 Node.js 的 TLS 栈，探测失败不代表 npm 不可用
  NPM_MIRROR="${SELECTED_MIRROR:-https://registry.npmjs.org}"

  local cf_platform="linux"
  local cf_arch="amd64"
  [ "$OS" = "darwin" ] && cf_platform="darwin"
  [ "$ARCH" = "arm64" ] && cf_arch="arm64"
  local cf_probe="cloudflared-${cf_platform}-${cf_arch}"
  [ "$OS" = "darwin" ] && cf_probe="${cf_probe}.tgz"
  local cf_deb_url
  cf_deb_url=$(resolve_cf_deb_url || true)

  # cloudflared 体积较大，按实测速度选源，避免代理延迟低但吞吐极慢
  PROBE_FN=probe_speed_score
  if [ -n "$cf_deb_url" ]; then
    select_mirror "cloudflared" \
      "Cloudflare 官方源|$cf_deb_url|$cf_deb_url" \
      "gh-proxy|https://gh-proxy.com/https://github.com/cloudflare/cloudflared/releases/latest/download|https://gh-proxy.com/https://github.com/cloudflare/cloudflared/releases/latest/download/${cf_probe}" \
      "ghproxy.net|https://ghproxy.net/https://github.com/cloudflare/cloudflared/releases/latest/download|https://ghproxy.net/https://github.com/cloudflare/cloudflared/releases/latest/download/${cf_probe}" \
      "GitHub|https://github.com/cloudflare/cloudflared/releases/latest/download|https://github.com/cloudflare/cloudflared/releases/latest/download/${cf_probe}" \
      || warn "没有可用的 cloudflared 下载源，将跳过安装"
  else
    select_mirror "cloudflared" \
      "gh-proxy|https://gh-proxy.com/https://github.com/cloudflare/cloudflared/releases/latest/download|https://gh-proxy.com/https://github.com/cloudflare/cloudflared/releases/latest/download/${cf_probe}" \
      "ghproxy.net|https://ghproxy.net/https://github.com/cloudflare/cloudflared/releases/latest/download|https://ghproxy.net/https://github.com/cloudflare/cloudflared/releases/latest/download/${cf_probe}" \
      "GitHub|https://github.com/cloudflare/cloudflared/releases/latest/download|https://github.com/cloudflare/cloudflared/releases/latest/download/${cf_probe}" \
      || warn "没有可用的 cloudflared 下载源，将跳过安装"
  fi
  PROBE_FN=probe_url
  CF_MIRROR="${SELECTED_MIRROR:-}"

  ok "镜像源探测完成"
}

# ============================================================
# 安装基础工具
# ============================================================

has_ca_certificates() {
  [ -f /etc/ssl/certs/ca-certificates.crt ] ||
    [ -f /etc/pki/tls/certs/ca-bundle.crt ] ||
    [ -f /etc/ssl/ca-bundle.pem ] ||
    [ -f /etc/ssl/cert.pem ]
}

install_prerequisites() {
  step "检查基础工具"

  if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    info "安装 curl..."
    pkg_install curl || fail "curl 安装失败"
  fi

  # tar 和 gzip（解压 Node.js 预编译包必需）
  command -v tar >/dev/null 2>&1 || pkg_install tar
  command -v gzip >/dev/null 2>&1 || pkg_install gzip
  if ! command -v tar >/dev/null 2>&1 || ! command -v gzip >/dev/null 2>&1; then
    fail "tar/gzip 安装失败，无法解压 Node.js 预编译包"
  fi

  # ca-certificates (HTTPS 需要)
  # 仅在证书文件确实缺失时安装；安装失败不中断流程，
  # 因为 TLS 失败也可能源于网络策略而非缺少证书
  if [ "$OS" = "linux" ] && ! has_ca_certificates; then
    info "安装 CA 证书..."
    case "$PKG_MGR" in
      apk|apt|dnf|yum) pkg_install ca-certificates || warn "CA 证书安装失败" ;;
      *) warn "请确保系统已安装 CA 证书" ;;
    esac
  fi

  # 所有依赖均为纯 JS，无需编译工具链
  ok "基础工具就绪"
}

# ============================================================
# 安装 Node.js
# ============================================================

install_nodejs() {
  step "检查 Node.js"

  if command -v node >/dev/null 2>&1; then
    local current_version
    current_version=$(node --version 2>/dev/null | sed 's/^v//' | cut -d. -f1)
    if [ "$current_version" -ge 22 ] 2>/dev/null; then
      ok "Node.js $(node --version) 已安装"
      write_env_file
      return
    fi
    warn "Node.js 版本过低 ($(node --version))，需要 >= v22"
  fi

  # Alpine (musl) 使用系统包管理器（Alpine 3.21+ 提供 Node.js 22）
  if [ "$LIBC" = "musl" ] && [ "$PKG_MGR" = "apk" ]; then
    info "Alpine 系统，使用 apk 安装 Node.js..."
    pkg_install nodejs npm
    local apk_node_ver
    apk_node_ver=$(node --version 2>/dev/null | sed 's/^v//' | cut -d. -f1)
    if [ "$apk_node_ver" -ge 22 ] 2>/dev/null; then
      ok "Node.js $(node --version) 已安装 (apk)"
      write_env_file
      return
    fi
    warn "apk 提供的 Node.js $(node --version) 版本过低，改用预编译包..."
  fi

  # 其他系统使用预编译包
  local node_filename="node-v${NODE_VERSION}-${OS}-${ARCH}"
  local node_url="${NODE_MIRROR}/v${NODE_VERSION}/${node_filename}.tar.gz"
  local node_dir="${DBX_HOME}/node"

  info "下载 Node.js v${NODE_VERSION}..."
  mkdir -p "$node_dir" "${DBX_HOME}/tmp"
  download "$node_url" "${DBX_HOME}/tmp/node.tar.gz" ||
    fail "Node.js 下载失败（源: $node_url）"

  info "解压 Node.js..."
  tar xzf "${DBX_HOME}/tmp/node.tar.gz" -C "$node_dir" --strip-components=1
  rm -f "${DBX_HOME}/tmp/node.tar.gz"

  export PATH="${node_dir}/bin:${DBX_HOME}/bin:$PATH"

  if ! command -v node >/dev/null 2>&1; then
    fail "Node.js 解压后仍找不到 node，请检查包是否适配当前系统"
  fi

  write_env_file
  ok "Node.js $(node --version) 已安装到 ${node_dir}"
}

# ============================================================
# 安装 db-post
# ============================================================

setup_npm_mirror() {
  step "配置 npm 镜像"
  info "npm 安装使用镜像: ${NPM_MIRROR} (并发连接 ${NPM_MAXSOCKETS})"
}

install_dbx() {
  step "安装 db-post"
  info "安装 ${DBX_INSTALL_SPEC}..."

  # 仅本次安装使用测速选出的 Registry 与并发数，不修改用户 npm 配置。
  # npm 默认 maxsockets=15，安装上百个包时明显拖慢，这里提高并发。
  local npm_flags="--registry=$NPM_MIRROR --maxsockets=$NPM_MAXSOCKETS --no-fund --no-audit --loglevel=warn"
  if ! npm install -g "${DBX_INSTALL_SPEC}" $npm_flags; then
    warn "全局安装失败，尝试安装到 ${DBX_HOME}/lib..."
    mkdir -p "${DBX_HOME}/lib"
    npm install --prefix "${DBX_HOME}/lib" "${DBX_INSTALL_SPEC}" $npm_flags ||
      fail "db-post 安装失败（来源: $DBX_INSTALL_SPEC，Registry: $NPM_MIRROR）"

    # 创建启动脚本
    cat > "${DBX_HOME}/bin/db-post" << BINEOF
#!/bin/sh
exec node "${DBX_HOME}/lib/node_modules/db-post/dist/index.js" "\$@"
BINEOF
    chmod +x "${DBX_HOME}/bin/db-post"
  fi

  ok "db-post 已安装"
}

# ============================================================
# 安装 cloudflared
# ============================================================

install_cloudflared() {
  step "检查 cloudflared"

  if command -v cloudflared >/dev/null 2>&1; then
    ok "cloudflared $(cloudflared --version 2>&1 | head -1) 已安装"
    return
  fi

  if [ -z "$CF_MIRROR" ]; then
    skip "没有可用的 cloudflared 下载源"
    return
  fi

  local cf_url="" cf_filename="" cf_bin="${DBX_HOME}/bin/cloudflared"

  case "$CF_MIRROR" in
    *.deb)
      cf_url="$CF_MIRROR"
      ;;
    *)
      case "${OS}-${ARCH}" in
        linux-x64)    cf_filename="cloudflared-linux-amd64" ;;
        linux-arm64)  cf_filename="cloudflared-linux-arm64" ;;
        darwin-x64)   cf_filename="cloudflared-darwin-amd64.tgz" ;;
        darwin-arm64) cf_filename="cloudflared-darwin-arm64.tgz" ;;
        *) skip "cloudflared 不支持当前平台 ${OS}-${ARCH}"; return ;;
      esac
      cf_url="${CF_MIRROR}/${cf_filename}"
      ;;
  esac

  mkdir -p "${DBX_HOME}/bin" "${DBX_HOME}/tmp"

  if echo "$cf_url" | grep -q '\.deb$'; then
    # apt 系统：直接解包 Cloudflare 官方 deb，避免 GitHub 代理不稳定
    local deb_dir="${DBX_HOME}/tmp/cloudflared-deb"
    info "下载 cloudflared deb 包..."
    download "$cf_url" "${DBX_HOME}/tmp/cloudflared.deb" 240 || {
      skip "cloudflared 下载失败或超时（源: $cf_url），临时穿透不可用"
      return
    }
    mkdir -p "$deb_dir"
    if ! dpkg-deb -x "${DBX_HOME}/tmp/cloudflared.deb" "$deb_dir" 2>/dev/null; then
      rm -f "${DBX_HOME}/tmp/cloudflared.deb"
      skip "cloudflared deb 解包失败，临时穿透不可用"
      return
    fi
    if [ -x "${deb_dir}/usr/bin/cloudflared" ]; then
      cp "${deb_dir}/usr/bin/cloudflared" "$cf_bin"
    else
      rm -f "${DBX_HOME}/tmp/cloudflared.deb"
      skip "cloudflared deb 内未找到可执行文件，临时穿透不可用"
      return
    fi
    rm -f "${DBX_HOME}/tmp/cloudflared.deb"
  elif echo "$cf_filename" | grep -q '\.tgz$'; then
    info "下载 cloudflared..."
    download "$cf_url" "${DBX_HOME}/tmp/cloudflared.tgz" 180 || {
      skip "cloudflared 下载失败或超时（源: $cf_url），临时穿透不可用"
      return
    }
    tar xzf "${DBX_HOME}/tmp/cloudflared.tgz" -C "${DBX_HOME}/bin/" cloudflared
    rm -f "${DBX_HOME}/tmp/cloudflared.tgz"
  else
    info "下载 cloudflared..."
    download "$cf_url" "$cf_bin" 180 || {
      skip "cloudflared 下载失败或超时（源: $cf_url），临时穿透不可用"
      return
    }
  fi

  chmod +x "$cf_bin"
  export PATH="${DBX_HOME}/bin:$PATH"
  ok "cloudflared 已安装到 ${cf_bin}"
}

# ============================================================
# 环境变量 / Token
# ============================================================

write_env_file() {
  {
    printf 'export DBX_HOME="%s"\n' "$DBX_HOME"
    printf 'export PATH="%s/node/bin:%s/bin:$PATH"\n' "$DBX_HOME" "$DBX_HOME"
    if [ -n "${DBX_TOKEN:-}" ]; then
      printf 'export DBX_TOKEN="%s"\n' "$DBX_TOKEN"
    fi
  } > "${DBX_HOME}/env.sh"
  chmod 600 "${DBX_HOME}/env.sh" 2>/dev/null || true
}

generate_token() {
  local t=""
  if command -v node >/dev/null 2>&1; then
    t=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(16).toString("hex"))' 2>/dev/null || true)
  fi
  if [ -z "$t" ] && command -v openssl >/dev/null 2>&1; then
    t=$(openssl rand -hex 16 2>/dev/null || true)
  fi
  if [ -z "$t" ] && [ -r /dev/urandom ]; then
    t=$(od -An -N16 -tx1 /dev/urandom 2>/dev/null | tr -d ' \n' || true)
  fi
  printf '%s' "$t" | tr -dc 'A-Za-z0-9'
}

# ============================================================
# 启动与访问信息
# ============================================================

is_running() {
  [ -f "$PID_FILE" ] || return 1
  local pid
  pid=$(cat "$PID_FILE" 2>/dev/null || true)
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null
}

resolve_dbx_cmd() {
  local prefix
  if command -v db-post >/dev/null 2>&1; then
    DBX_CMD=$(command -v db-post)
    DBX_JS=""
    return 0
  fi
  if [ -f "${DBX_HOME}/lib/node_modules/db-post/dist/index.js" ]; then
    DBX_CMD="node"
    DBX_JS="${DBX_HOME}/lib/node_modules/db-post/dist/index.js"
    return 0
  fi
  prefix=$(npm prefix -g 2>/dev/null || true)
  if [ -n "$prefix" ] && [ -f "${prefix}/lib/node_modules/db-post/dist/index.js" ]; then
    DBX_CMD="node"
    DBX_JS="${prefix}/lib/node_modules/db-post/dist/index.js"
    return 0
  fi
  return 1
}

http_ok() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --connect-timeout 2 --max-time 3 -o /dev/null "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -T 3 -O /dev/null "$1"
  else
    return 0
  fi
}

is_port_free() {
  local p="$1"
  if command -v node >/dev/null 2>&1; then
    node -e 'const net=require("node:net");const s=net.createServer();s.once("error",()=>process.exit(1));s.listen(Number(process.argv[1]),"0.0.0.0",()=>s.close(()=>process.exit(0)))' "$p" >/dev/null 2>&1
    return $?
  fi
  if http_ok "http://127.0.0.1:${p}/api/health"; then
    return 1
  fi
  return 0
}

pick_port() {
  local p="$PORT" i=0
  while [ "$i" -lt 10 ]; do
    if is_port_free "$p"; then
      printf '%s' "$p"
      return 0
    fi
    p=$((p + 1))
    i=$((i + 1))
  done
  return 1
}

read_tunnel_url() {
  [ -f "$SERVICE_LOG" ] || return 0
  sed -n 's#.*\(https://[a-z0-9][a-z0-9-]*\.trycloudflare\.com\).*#\1#p' "$SERVICE_LOG" | tail -n 1
}

print_access_info() {
  local service_port="$1" tunnel intranet
  tunnel=$(read_tunnel_url)
  # 服务端 banner 带边框，不能用行首锚点
  intranet=$(sed -n 's#.*\(http://[0-9][0-9.]*:[0-9][0-9]*/api\).*#\1#p' "$SERVICE_LOG" 2>/dev/null | head -n 1)
  [ -n "$intranet" ] || intranet="http://<本机内网IP>:${service_port}/api"

  printf '\n'
  printf "${GREEN}=========================================${RESET}\n"
  printf "  db-post 启动成功\n"
  printf "${GREEN}=========================================${RESET}\n"
  printf "  Token     : %s\n" "${DBX_TOKEN:-未知（见日志）}"
  printf "  本机访问  : http://localhost:%s/api\n" "$service_port"
  printf "  内网访问  : %s\n" "$intranet"
  if [ -n "$tunnel" ]; then
    printf "  公网访问  : %s/api\n" "$tunnel"
  else
    printf "  公网访问  : 未获取到临时域名，查看 %s\n" "$SERVICE_LOG"
  fi
  printf "  健康检查  : http://localhost:%s/api/health\n" "$service_port"
  printf '%s\n' "-----------------------------------------"
  printf "  进程 PID  : %s\n" "$(cat "$PID_FILE" 2>/dev/null)"
  printf "  服务日志  : %s\n" "$SERVICE_LOG"
  printf "  安装日志  : %s\n" "$LOG_FILE"
  printf "  停止服务  : kill \$(cat %s)\n" "$PID_FILE"
  printf "  卸载服务  : sh install.sh uninstall\n"
  printf "  Token 文件: %s (600)\n" "$TOKEN_FILE"
  printf "  环境变量  : source %s/env.sh\n" "$DBX_HOME"
  printf "${GREEN}=========================================${RESET}\n"
}

start_service() {
  step "生成 Token 并启动服务"

  resolve_dbx_cmd || fail "未找到 db-post，请先执行: npm install -g ${DBX_PACKAGE}"

  # 已有实例：复用，不重复启动
  if is_running; then
    warn "db-post 已在运行 (PID $(cat "$PID_FILE"))，复用现有实例"
    if [ -n "${DBX_TOKEN:-}" ]; then
      TOKEN="$DBX_TOKEN"
    else
      TOKEN=$(cat "$TOKEN_FILE" 2>/dev/null || true)
    fi
    if [ -n "$TOKEN" ]; then
      export DBX_TOKEN="$TOKEN"
      write_env_file
    fi
    print_access_info "$(cat "$PORT_FILE" 2>/dev/null || printf '%s' "$PORT")"
    return 0
  fi

  # Token：环境变量优先，否则生成临时 Token
  if [ -n "${DBX_TOKEN:-}" ]; then
    TOKEN="$DBX_TOKEN"
    info "使用环境变量提供的 DBX_TOKEN"
  else
    TOKEN=$(generate_token)
    [ -n "$TOKEN" ] || fail "Token 生成失败（node/openssl//dev/urandom 均不可用）"
    info "已生成临时 Token"
  fi

  printf '%s\n' "$TOKEN" > "$TOKEN_FILE"
  chmod 600 "$TOKEN_FILE"
  export DBX_TOKEN="$TOKEN"
  write_env_file

  # 端口
  local service_port
  service_port="$PORT"
  if [ -n "$PORT_ENV_SET" ]; then
    is_port_free "$service_port" || fail "端口 ${service_port} 已被占用，请换一个 PORT"
  else
    service_port=$(pick_port) || fail "3901-3910 端口均被占用，请手动指定 PORT"
  fi
  printf '%s\n' "$service_port" > "$PORT_FILE"
  export PORT="$service_port"

  # 启动
  : > "$SERVICE_LOG"
  chmod 600 "$SERVICE_LOG" 2>/dev/null || true
  export DBX_TUNNEL="${DBX_TUNNEL:-1}"

  info "启动 db-post (端口 ${service_port})..."
  if [ -n "${DBX_JS:-}" ]; then
    nohup "$DBX_CMD" "$DBX_JS" </dev/null >>"$SERVICE_LOG" 2>&1 &
  else
    nohup "$DBX_CMD" </dev/null >>"$SERVICE_LOG" 2>&1 &
  fi
  local service_pid=$!
  printf '%s\n' "$service_pid" > "$PID_FILE"

  # 等待健康检查
  info "等待服务就绪..."
  local i=0
  while [ "$i" -lt 30 ]; do
    if http_ok "http://127.0.0.1:${service_port}/api/health"; then
      ok "服务已就绪"
      break
    fi
    if ! kill -0 "$service_pid" 2>/dev/null; then
      printf "\n---------- db-post 日志 ----------\n"
      tail -n 40 "$SERVICE_LOG" 2>/dev/null || true
      fail "db-post 启动后立即退出"
    fi
    sleep 1
    i=$((i + 1))
  done
  if [ "$i" -ge 30 ]; then
    printf "\n---------- db-post 日志 ----------\n"
    tail -n 40 "$SERVICE_LOG" 2>/dev/null || true
    fail "服务 30 秒内未就绪"
  fi

  # 等待 cloudflared 临时域名（服务内部最多等 10 秒）
  if [ "${DBX_TUNNEL}" != "0" ] && [ "${DBX_TUNNEL}" != "false" ]; then
    info "等待 cloudflared 临时域名..."
    local j=0
    while [ "$j" -lt 25 ]; do
      if [ -n "$(read_tunnel_url)" ]; then
        break
      fi
      sleep 1
      j=$((j + 1))
    done
  fi

  print_access_info "$service_port"
}

# ============================================================
# 验证安装
# ============================================================

verify_install() {
  step "验证安装"

  printf "  Node.js:      "
  if command -v node >/dev/null 2>&1; then
    ok "$(node --version)"
  else
    fail "未找到"
  fi

  printf "  npm:          "
  if command -v npm >/dev/null 2>&1; then
    ok "$(npm --version)"
  else
    fail "未找到"
  fi

  printf "  db-post:      "
  if resolve_dbx_cmd; then
    ok "已安装"
  else
    fail "未找到"
  fi

  printf "  cloudflared:  "
  if command -v cloudflared >/dev/null 2>&1 || [ -x "${DBX_HOME}/bin/cloudflared" ]; then
    ok "已安装"
  else
    skip "未安装（临时穿透不可用）"
  fi

  ok "安装完成"
}

print_manual_start() {
  printf '\n'
  info "未自动启动（DBX_AUTOSTART=${AUTOSTART}），手动启动方式:"
  echo ""
  echo "  source ${DBX_HOME}/env.sh"
  echo ""
  echo "  # 设置自定义 Token 启动"
  echo "  DBX_TOKEN='your-strong-token' db-post"
  echo ""
  echo "  # 关闭临时穿透"
  echo "  DBX_TUNNEL=0 DBX_TOKEN='your-token' db-post"
  echo ""
  echo "  # 卸载（停止进程并删除安装文件）"
  echo "  sh install.sh uninstall"
  echo ""
}

# ============================================================
# 卸载
# ============================================================

# 拒绝删除明显危险的路径，避免 DBX_HOME 误设后清盘
assert_safe_remove_path() {
  local p="$1" depth
  case "$p" in
    ""|"/"|"."|"..") fail "拒绝删除危险路径: '${p}'" ;;
    "$HOME"|"$HOME/"|"/tmp"|"/tmp/"|"/usr"|"/usr/"|"/var"|"/var/"|"/etc"|"/etc/")
      fail "拒绝删除危险路径: ${p}" ;;
  esac
  case "$p" in
    *..*) fail "拒绝删除含 .. 的路径: ${p}" ;;
    /*)   ;;
    *)    fail "DBX_HOME 必须是绝对路径: ${p}" ;;
  esac
  depth=$(printf '%s' "$p" | tr -cd '/' | wc -c | tr -d ' ')
  [ "$depth" -ge 2 ] || fail "DBX_HOME 层级过浅，拒绝删除: ${p}"
}

# 不同平台的 ps 参数支持不同，选一种能列出 pid + 完整命令行的
detect_proc_list() {
  PROC_LIST_CMD=""
  if ps -A -o pid= -o command= >/dev/null 2>&1; then
    PROC_LIST_CMD="ps -A -o pid= -o command="
  elif ps -A -o pid= -o args= >/dev/null 2>&1; then
    PROC_LIST_CMD="ps -A -o pid= -o args="
  elif ps -eo pid=,command= >/dev/null 2>&1; then
    PROC_LIST_CMD="ps -eo pid=,command="
  fi
}

# 按命令行子串查找 PID，排除自身、父进程以及只是字符串相似的命令
find_pids_by_pattern() {
  local pattern="$1" pid cmd
  [ -n "$PROC_LIST_CMD" ] || return 0
  $PROC_LIST_CMD 2>/dev/null | while read -r pid cmd; do
    case "$pid" in ''|*[!0-9]*) continue ;; esac
    if [ "$pid" = "$$" ] || [ "$pid" = "$PPID" ]; then
      continue
    fi
    case "$cmd" in
      *"$pattern"*) ;;
      *) continue ;;
    esac
    case "$cmd" in
      *grep*|*curl*|*uninstall*|*"ps -"*) continue ;;
    esac
    printf '%s\n' "$pid"
  done
}

stop_pid() {
  local pid="$1" label="$2" i=0
  [ -n "$pid" ] || return 0
  kill -0 "$pid" 2>/dev/null || return 0
  info "停止 ${label} (PID ${pid})..."
  kill -TERM "$pid" 2>/dev/null || true
  while [ "$i" -lt 10 ]; do
    sleep 1
    if kill -0 "$pid" 2>/dev/null; then
      i=$((i + 1))
    else
      return 0
    fi
  done
  warn "${label} (PID ${pid}) 未响应 SIGTERM，强制结束"
  kill -KILL "$pid" 2>/dev/null || true
}

uninstall_stop_processes() {
  step "停止相关进程"

  local port="" pid pids stopped=0
  if [ -f "$PORT_FILE" ]; then
    port=$(cat "$PORT_FILE" 2>/dev/null || true)
  fi

  if [ -f "$PID_FILE" ]; then
    pid=$(cat "$PID_FILE" 2>/dev/null || true)
    case "$pid" in
      ''|*[!0-9]*) ;;
      *)
        if kill -0 "$pid" 2>/dev/null; then
          stop_pid "$pid" "db-post"
          stopped=$((stopped + 1))
        fi
        ;;
    esac
  fi

  # PID 文件缺失或进程被重新拉起时，按命令行兜底清理
  detect_proc_list
  pids=$(find_pids_by_pattern "node_modules/db-post/dist/index.js")
  pids="$pids $(find_pids_by_pattern "${DBX_HOME}/lib/node_modules/db-post")"
  # 全局安装在 PATH 里的启动脚本，进程命令行会带上 bin/db-post
  pids="$pids $(find_pids_by_pattern "/bin/db-post")"
  if [ -n "$port" ]; then
    pids="$pids $(find_pids_by_pattern "cloudflared tunnel --url http://localhost:${port}")"
  fi

  for pid in $(printf '%s\n' $pids | sort -u); do
    case "$pid" in ''|*[!0-9]*) continue ;; esac
    if kill -0 "$pid" 2>/dev/null; then
      stop_pid "$pid" "db-post 残留进程"
      stopped=$((stopped + 1))
    fi
  done

  if [ "$stopped" -eq 0 ]; then
    skip "没有正在运行的 db-post 进程"
  else
    ok "相关进程已停止"
  fi
}

uninstall_npm_package() {
  step "卸载 npm 全局包"

  # 优先使用安装目录里的 node/npm，避免系统 PATH 里没有对应版本
  if [ -d "${DBX_HOME}/node/bin" ]; then
    PATH="${DBX_HOME}/node/bin:$PATH"
  fi
  if [ -d "${DBX_HOME}/bin" ]; then
    PATH="${DBX_HOME}/bin:$PATH"
  fi
  export PATH

  if ! command -v npm >/dev/null 2>&1; then
    skip "未找到 npm，跳过全局包卸载"
    return 0
  fi

  local prefix
  prefix=$(npm prefix -g 2>/dev/null || true)
  if [ -n "$prefix" ] && [ -d "${prefix}/lib/node_modules/${DBX_PACKAGE}" ]; then
    info "卸载全局包 ${DBX_PACKAGE}（${prefix}）..."
    if npm uninstall -g "$DBX_PACKAGE" --no-fund --no-audit --loglevel=warn; then
      ok "已卸载全局包 ${DBX_PACKAGE}"
    else
      warn "全局包卸载失败，可手动执行: npm uninstall -g ${DBX_PACKAGE}"
    fi
  else
    skip "未发现全局安装的 ${DBX_PACKAGE}"
  fi
}

uninstall_remove_files() {
  step "删除安装文件"

  if [ ! -e "$DBX_HOME" ]; then
    skip "${DBX_HOME} 不存在"
    return 0
  fi

  assert_safe_remove_path "$DBX_HOME"

  info "删除 ${DBX_HOME}..."
  if ! rm -rf "$DBX_HOME"; then
    fail "删除 ${DBX_HOME} 失败，请手动执行: rm -rf ${DBX_HOME}"
  fi
  DIR_REMOVED=1
  ok "已删除 ${DBX_HOME}"
}

confirm_uninstall() {
  local answer=""
  if [ "${DBX_YES:-0}" = "1" ]; then
    return 0
  fi

  # curl | sh 执行时 stdin 是脚本内容，确认必须从终端读
  if [ -r /dev/tty ]; then
    printf "${YELLOW}[?]${RESET}    将停止 db-post 相关进程并删除 %s（含 Token、日志与自建数据），继续？[y/N] " "$DBX_HOME"
    read -r answer < /dev/tty || true
    case "$answer" in
      y|Y|yes|YES) info "确认卸载" ;;
      *) printf '\n'; info "已取消卸载"; exit 0 ;;
    esac
  else
    fail "当前环境没有可交互终端，如确认卸载请加 DBX_YES=1 重新执行"
  fi
}

print_uninstall_result() {
  printf '\n'
  printf "${GREEN}=========================================${RESET}\n"
  printf "  db-post 卸载完成\n"
  printf "${GREEN}=========================================${RESET}\n"
  if [ "$DIR_REMOVED" = "1" ]; then
    printf "  安装目录  : %s 已删除\n" "$DBX_HOME"
  else
    printf "  安装目录  : %s 不存在，无需删除\n" "$DBX_HOME"
  fi
  printf "  卸载日志  : %s\n" "$LOG_FILE"
  printf '%s\n' "-----------------------------------------"
  printf "  如曾在 shell 配置里写过 source %s/env.sh，请手动删除该行\n" "$DBX_HOME"
  printf "${GREEN}=========================================${RESET}\n"
}

run_uninstall() {
  STEP="卸载确认"
  DIR_REMOVED=0

  echo ""
  echo "╭──────────────────────────────────────╮"
  echo "│  db-post 卸载脚本                    │"
  echo "╰──────────────────────────────────────╯"
  echo ""
  info "安装目录: ${DBX_HOME}"

  confirm_uninstall
  uninstall_stop_processes
  uninstall_npm_package
  uninstall_remove_files
  print_uninstall_result
}

# ============================================================
# 入口
# ============================================================

main() {
  if [ "$ACTION" = "uninstall" ]; then
    run_uninstall
    return 0
  fi

  echo ""
  echo "╭──────────────────────────────────────╮"
  echo "│  db-post 安装脚本                    │"
  echo "╰──────────────────────────────────────╯"

  detect_os
  detect_arch
  detect_libc
  detect_pkg_mgr
  detect_sudo
  ensure_home

  bootstrap_downloader
  prepare_system_mirror
  install_prerequisites
  probe_mirrors
  install_nodejs
  setup_npm_mirror
  install_dbx
  install_cloudflared
  verify_install

  case "$AUTOSTART" in
    0|false|False|FALSE|no|off)
      print_manual_start
      ;;
    *)
      start_service
      ;;
  esac
}

# ============================================================
# 执行（输出同时写入日志，失败时汇总报错）
# ============================================================

# 子命令：uninstall / remove / --uninstall / -u；其余一律视为安装
ACTION="install"
for arg in "$@"; do
  case "$arg" in
    uninstall|remove|--uninstall|-u) ACTION="uninstall" ;;
  esac
done

prepare_log
if [ "$DEBUG" = "1" ] || [ "$DEBUG" = "true" ]; then
  set -x
fi

(
  trap on_exit EXIT
  main "$@"
  printf '0\n' > "$STATUS_FILE"
) 2>&1 | tee "$LOG_FILE"

STATUS=$(cat "$STATUS_FILE" 2>/dev/null || echo 1)
exit "$STATUS"
