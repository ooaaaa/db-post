#!/bin/sh
# DBX 一键安装脚本
# 用法: curl -fsSL https://raw.githubusercontent.com/xxx/dbx/main/install.sh | sh
#
# 支持: Linux (x64/arm64, glibc/musl), macOS (x64/arm64)
# 步骤: 检测系统 -> 安装基础工具 -> 选择镜像源 -> 安装 Node.js -> 安装 DBX -> 安装 cloudflared
set -e

# ============================================================
# 配置
# ============================================================

DBX_HOME="${DBX_HOME:-$HOME/.dbx}"
NODE_VERSION="20.19.2"
DBX_PACKAGE="db-post"
CLOUDFLARED_VERSION="latest"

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

info()  { printf "${CYAN}[INFO]${RESET} %s\n" "$1"; }
ok()    { printf "${GREEN}[OK]${RESET}   %s\n" "$1"; }
warn()  { printf "${YELLOW}[WARN]${RESET} %s\n" "$1"; }
fail()  { printf "${RED}[ERR]${RESET}  %s\n" "$1"; exit 1; }
skip()  { printf "${YELLOW}[SKIP]${RESET} %s\n" "$1"; }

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
    aarch64|arm64)   ARCH="arm64" ;;
    *)               fail "不支持的架构: $ARCH" ;;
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
    fi
  fi
}

# ============================================================
# 安装基础工具
# ============================================================

pkg_install() {
  case "$PKG_MGR" in
    apt)     $SUDO apt-get update -qq && $SUDO apt-get install -y -qq "$@" ;;
    dnf)     $SUDO dnf install -y -q "$@" ;;
    yum)     $SUDO yum install -y -q "$@" ;;
    apk)     $SUDO apk add --no-cache "$@" ;;
    brew)    brew install "$@" ;;
    pacman)  $SUDO pacman -S --noconfirm --needed "$@" ;;
    zypper)  $SUDO zypper install -y "$@" ;;
    none)    fail "没有可用的包管理器，请手动安装: $*" ;;
  esac
}

install_prerequisites() {
  info "检查基础工具..."

  # curl 或 wget
  if ! command -v curl >/dev/null 2>&1; then
    if command -v wget >/dev/null 2>&1; then
      info "curl 不存在，使用 wget"
    else
      info "安装 curl..."
      pkg_install curl
    fi
  fi

  # tar
  if ! command -v tar >/dev/null 2>&1; then
    info "安装 tar..."
    pkg_install tar
  fi

  # ca-certificates (HTTPS 需要)
  if [ "$OS" = "linux" ]; then
    # 检测 CA 证书是否可用
    if ! curl -sf --connect-timeout 3 https://www.google.com >/dev/null 2>&1 &&
       ! curl -sf --connect-timeout 3 https://www.baidu.com >/dev/null 2>&1; then
      info "安装 CA 证书..."
      case "$PKG_MGR" in
        apk) pkg_install ca-certificates ;;
        apt) pkg_install ca-certificates ;;
        dnf|yum) pkg_install ca-certificates ;;
        *) warn "请确保系统已安装 CA 证书" ;;
      esac
    fi
  fi

  # 编译工具（用于 better-sqlite3 等原生模块，非必须）
  if [ "$OS" = "linux" ]; then
    if ! command -v make >/dev/null 2>&1 || ! command -v gcc >/dev/null 2>&1; then
      info "安装编译工具（用于可选的原生模块）..."
      case "$PKG_MGR" in
        apt)     pkg_install build-essential python3 || warn "编译工具安装失败，SQLite 等原生模块可能不可用" ;;
        dnf)     pkg_install gcc gcc-c++ make python3 || warn "编译工具安装失败" ;;
        yum)     pkg_install gcc gcc-c++ make python3 || warn "编译工具安装失败" ;;
        apk)     pkg_install build-base python3 || warn "编译工具安装失败" ;;
        pacman)  pkg_install base-devel python || warn "编译工具安装失败" ;;
        zypper)  pkg_install gcc gcc-c++ make python3 || warn "编译工具安装失败" ;;
        *)       warn "无法自动安装编译工具" ;;
      esac
    fi
  fi

  ok "基础工具就绪"
}

# ============================================================
# 下载工具（兼容 curl / wget）
# ============================================================

download() {
  # $1: URL  $2: 输出文件（可选，不传则输出到 stdout）
  if command -v curl >/dev/null 2>&1; then
    if [ -n "$2" ]; then
      curl -fsSL --connect-timeout 10 --max-time 300 -o "$2" "$1"
    else
      curl -fsSL --connect-timeout 10 --max-time 300 "$1"
    fi
  elif command -v wget >/dev/null 2>&1; then
    if [ -n "$2" ]; then
      wget -q --timeout=10 -O "$2" "$1"
    else
      wget -q --timeout=10 -O - "$1"
    fi
  else
    fail "需要 curl 或 wget"
  fi
}

# ============================================================
# 镜像源探测
# ============================================================

# 测量下载一个小文件的耗时（毫秒），超时返回 99999
probe_url() {
  local url="$1"
  local start end elapsed
  if command -v curl >/dev/null 2>&1; then
    start=$(date +%s%N 2>/dev/null || echo 0)
    if curl -sf --connect-timeout 3 --max-time 5 "$url" >/dev/null 2>&1; then
      end=$(date +%s%N 2>/dev/null || echo 0)
      if [ "$start" != "0" ] && [ "$end" != "0" ]; then
        elapsed=$(( (end - start) / 1000000 ))
        echo "$elapsed"
        return
      fi
      echo "1"
      return
    fi
  fi
  echo "99999"
}

probe_mirrors() {
  info "探测镜像源网络..."

  # Node.js 二进制镜像
  local taobao_node="https://npmmirror.com/mirrors/node"
  local official_node="https://nodejs.org/dist"

  local t1 t2
  t1=$(probe_url "$taobao_node/v${NODE_VERSION}/SHASUMS256.txt")
  t2=$(probe_url "$official_node/v${NODE_VERSION}/SHASUMS256.txt")

  if [ "$t1" -lt "$t2" ] 2>/dev/null; then
    NODE_MIRROR="$taobao_node"
    info "Node.js 镜像: npmmirror (${t1}ms)"
  else
    NODE_MIRROR="$official_node"
    info "Node.js 镜像: 官方 (${t2}ms)"
  fi

  # npm registry
  local taobao_npm="https://registry.npmmirror.com"
  local official_npm="https://registry.npmjs.org"

  t1=$(probe_url "$taobao_npm/hono/latest")
  t2=$(probe_url "$official_npm/hono/latest")

  if [ "$t1" -lt "$t2" ] 2>/dev/null; then
    NPM_MIRROR="$taobao_npm"
    info "npm 镜像: npmmirror (${t1}ms)"
  else
    NPM_MIRROR="$official_npm"
    info "npm 镜像: 官方 (${t2}ms)"
  fi

  # cloudflared 下载源
  CF_MIRROR="https://github.com/cloudflare/cloudflared/releases/latest/download"
  t1=$(probe_url "https://npmmirror.com/mirrors/cloudflared/latest/VERSION")
  if [ "$t1" -lt 5000 ] 2>/dev/null; then
    CF_MIRROR="https://npmmirror.com/mirrors/cloudflared/latest"
    info "cloudflared 镜像: npmmirror"
  else
    info "cloudflared 镜像: GitHub"
  fi

  ok "镜像源探测完成"
}

# ============================================================
# 安装 Node.js
# ============================================================

install_nodejs() {
  info "检查 Node.js..."

  if command -v node >/dev/null 2>&1; then
    local current_version
    current_version=$(node --version 2>/dev/null | sed 's/^v//' | cut -d. -f1)
    if [ "$current_version" -ge 20 ] 2>/dev/null; then
      ok "Node.js $(node --version) 已安装"
      return
    fi
    warn "Node.js 版本过低 ($(node --version))，需要 >= v20"
  fi

  # Alpine (musl) 使用系统包管理器
  if [ "$LIBC" = "musl" ] && [ "$PKG_MGR" = "apk" ]; then
    info "Alpine 系统，使用 apk 安装 Node.js..."
    pkg_install nodejs npm
    ok "Node.js $(node --version) 已安装 (apk)"
    return
  fi

  # 其他系统使用预编译包
  local node_filename="node-v${NODE_VERSION}-${OS}-${ARCH}"
  local node_url="${NODE_MIRROR}/v${NODE_VERSION}/${node_filename}.tar.gz"
  local node_dir="${DBX_HOME}/node"

  info "下载 Node.js v${NODE_VERSION}..."
  mkdir -p "$node_dir" "${DBX_HOME}/tmp"
  download "$node_url" "${DBX_HOME}/tmp/node.tar.gz"

  info "解压 Node.js..."
  tar xzf "${DBX_HOME}/tmp/node.tar.gz" -C "$node_dir" --strip-components=1
  rm -f "${DBX_HOME}/tmp/node.tar.gz"

  # 写入环境变量文件
  mkdir -p "${DBX_HOME}/bin"
  cat > "${DBX_HOME}/env.sh" << 'ENVEOF'
export DBX_HOME="${DBX_HOME:-$HOME/.dbx}"
export PATH="$DBX_HOME/node/bin:$DBX_HOME/bin:$PATH"
ENVEOF

  # 使当前 shell 生效
  export PATH="${node_dir}/bin:${DBX_HOME}/bin:$PATH"

  ok "Node.js $(node --version) 已安装到 ${node_dir}"
}

# ============================================================
# 配置 npm 镜像
# ============================================================

setup_npm_mirror() {
  info "配置 npm 镜像: ${NPM_MIRROR}"
  npm config set registry "$NPM_MIRROR" 2>/dev/null || true
  ok "npm 镜像已配置"
}

# ============================================================
# 安装 DBX
# ============================================================

install_dbx() {
  info "安装 DBX Service..."

  # 全局安装
  npm install -g "$DBX_PACKAGE" --loglevel=warn 2>&1 || {
    warn "全局安装失败，尝试安装到 ${DBX_HOME}..."
    mkdir -p "${DBX_HOME}/lib"
    npm install --prefix "${DBX_HOME}/lib" "$DBX_PACKAGE" --loglevel=warn 2>&1 || fail "DBX 安装失败"

    # 创建启动脚本
    cat > "${DBX_HOME}/bin/dbx" << BINEOF
#!/bin/sh
exec node "${DBX_HOME}/lib/node_modules/db-post/dist/index.js" "\$@"
BINEOF
    chmod +x "${DBX_HOME}/bin/dbx"
  }

  ok "DBX Service 已安装"
}

# ============================================================
# 安装 cloudflared（可选）
# ============================================================

install_cloudflared() {
  info "检查 cloudflared..."

  if command -v cloudflared >/dev/null 2>&1; then
    ok "cloudflared $(cloudflared --version 2>&1 | head -1) 已安装"
    return
  fi

  # 构建下载文件名
  local cf_filename=""
  case "${OS}-${ARCH}" in
    linux-x64)   cf_filename="cloudflared-linux-amd64" ;;
    linux-arm64) cf_filename="cloudflared-linux-arm64" ;;
    darwin-x64)  cf_filename="cloudflared-darwin-amd64.tgz" ;;
    darwin-arm64) cf_filename="cloudflared-darwin-arm64.tgz" ;;
    *) skip "cloudflared 不支持当前平台 ${OS}-${ARCH}"; return ;;
  esac

  local cf_url="${CF_MIRROR}/${cf_filename}"
  local cf_bin="${DBX_HOME}/bin/cloudflared"

  info "下载 cloudflared..."
  mkdir -p "${DBX_HOME}/bin"

  if echo "$cf_filename" | grep -q '\.tgz$'; then
    # macOS 是 tgz 包
    download "$cf_url" "${DBX_HOME}/tmp/cloudflared.tgz" || { skip "cloudflared 下载失败，跳过"; return; }
    tar xzf "${DBX_HOME}/tmp/cloudflared.tgz" -C "${DBX_HOME}/bin/" cloudflared
    rm -f "${DBX_HOME}/tmp/cloudflared.tgz"
  else
    # Linux 是裸二进制
    download "$cf_url" "$cf_bin" || { skip "cloudflared 下载失败，跳过"; return; }
  fi

  chmod +x "$cf_bin"
  ok "cloudflared 已安装到 ${cf_bin}"
}

# ============================================================
# 验证安装
# ============================================================

verify_install() {
  echo ""
  info "验证安装..."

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

  printf "  cloudflared:  "
  if command -v cloudflared >/dev/null 2>&1 || [ -x "${DBX_HOME}/bin/cloudflared" ]; then
    ok "已安装"
  else
    skip "未安装（临时穿透不可用）"
  fi

  echo ""
  ok "安装完成"
  echo ""
  info "启动命令:"
  echo ""
  echo "  # 加载环境变量（如果使用 DBX 自带的 Node.js）"
  echo "  source ${DBX_HOME}/env.sh"
  echo ""
  echo "  # 启动服务（设置自定义 Token）"
  echo "  DBX_TOKEN='your-strong-token' dbx serve"
  echo ""
  echo "  # 关闭穿透"
  echo "  DBX_TUNNEL=0 DBX_TOKEN='your-token' dbx serve"
  echo ""
}

# ============================================================
# 入口
# ============================================================

main() {
  echo ""
  echo "╭──────────────────────────────────────╮"
  echo "│  db-post 安装脚本                    │"
  echo "╰──────────────────────────────────────╯"
  echo ""

  detect_os
  detect_arch
  detect_libc
  detect_pkg_mgr
  detect_sudo

  echo ""
  install_prerequisites

  echo ""
  probe_mirrors

  echo ""
  install_nodejs

  echo ""
  setup_npm_mirror

  echo ""
  install_dbx

  echo ""
  install_cloudflared

  echo ""
  verify_install
}

main "$@"
