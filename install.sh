#!/bin/sh
# DBX 一键安装脚本
# 用法: curl -fsSL https://raw.githubusercontent.com/ooaaaa/db-post/main/install.sh | sh
#
# 支持: Linux (x64/arm64, glibc/musl), macOS (x64/arm64)
# 步骤: 检测系统 -> 选择系统包镜像 -> 安装基础工具 -> 选择应用镜像 -> 安装 Node.js -> 安装 DBX -> 安装 cloudflared
set -e

# ============================================================
# 配置
# ============================================================

DBX_HOME="${DBX_HOME:-$HOME/.dbx}"
NODE_VERSION="22.23.2"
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

# 检测系统是否已有 CA 证书包
has_ca_certificates() {
  [ -f /etc/ssl/certs/ca-certificates.crt ] ||
    [ -f /etc/pki/tls/certs/ca-bundle.crt ] ||
    [ -f /etc/ssl/ca-bundle.pem ] ||
    [ -f /etc/ssl/cert.pem ]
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

  # tar 和 gzip（解压 Node.js 预编译包必需）
  if ! command -v tar >/dev/null 2>&1; then
    info "安装 tar..."
    pkg_install tar || fail "tar 安装失败，无法解压 Node.js 预编译包。请手动安装 tar 后重试"
  fi
  if ! command -v gzip >/dev/null 2>&1; then
    info "安装 gzip..."
    pkg_install gzip || fail "gzip 安装失败，无法解压 Node.js 预编译包。请手动安装 gzip 后重试"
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

# 测量 URL 响应耗时（毫秒），失败返回 99999
probe_url() {
  local url="$1"
  local curl_time start end

  if command -v curl >/dev/null 2>&1; then
    if curl_time=$(curl -fsSIL --connect-timeout 3 --max-time 8 -o /dev/null -w '%{time_total}' "$url" 2>/dev/null); then
      awk -v seconds="$curl_time" 'BEGIN { printf "%.0f\n", seconds * 1000 }'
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
    elapsed=$(probe_url "$probe")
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
  info "$category 镜像: $best_name (${best_time}ms)"
}

read_os_release() {
  DISTRO_ID=$(sed -n 's/^ID=//p' /etc/os-release 2>/dev/null | head -1 | tr -d '"')
  DISTRO_CODENAME=$(sed -n 's/^VERSION_CODENAME=//p' /etc/os-release 2>/dev/null | head -1 | tr -d '"')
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
        -e "s#http[s]*://mirrors\.edge\.kernel\.org/debian#$SYSTEM_MIRROR#g" \
        "$source_file" > "$output_file"
      ;;
  esac

  mv "$output_file" "$source_file"
}
prepare_apt_mirror() {
  local source_file
  read_os_release
  rm -rf "${DBX_HOME}/tmp/apt"
  mkdir -p "${DBX_HOME}/tmp/apt/sources.list.d"

  case "$DISTRO_ID" in
    ubuntu)
      local ubuntu_path="ubuntu"
      local official_ubuntu="https://archive.ubuntu.com/ubuntu"
      if [ "$ARCH" = "arm64" ]; then
        ubuntu_path="ubuntu-ports"
        official_ubuntu="https://ports.ubuntu.com/ubuntu-ports"
      fi
      select_mirror "APT" \
        "官方|${official_ubuntu}|${official_ubuntu}/dists/${DISTRO_CODENAME}/Release" \
        "TUNA|https://mirrors.tuna.tsinghua.edu.cn/${ubuntu_path}|https://mirrors.tuna.tsinghua.edu.cn/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "USTC|https://mirrors.ustc.edu.cn/${ubuntu_path}|https://mirrors.ustc.edu.cn/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "Aliyun|https://mirrors.aliyun.com/${ubuntu_path}|https://mirrors.aliyun.com/${ubuntu_path}/dists/${DISTRO_CODENAME}/Release" \
        "Kernel.org|https://mirrors.edge.kernel.org/ubuntu|https://mirrors.edge.kernel.org/ubuntu/dists/${DISTRO_CODENAME}/Release" || return
      ;;
    debian)
      select_mirror "APT" \
        "官方 CDN|https://deb.debian.org/debian|https://deb.debian.org/debian/dists/${DISTRO_CODENAME}/Release" \
        "TUNA|https://mirrors.tuna.tsinghua.edu.cn/debian|https://mirrors.tuna.tsinghua.edu.cn/debian/dists/${DISTRO_CODENAME}/Release" \
        "USTC|https://mirrors.ustc.edu.cn/debian|https://mirrors.ustc.edu.cn/debian/dists/${DISTRO_CODENAME}/Release" \
        "Aliyun|https://mirrors.aliyun.com/debian|https://mirrors.aliyun.com/debian/dists/${DISTRO_CODENAME}/Release" \
        "Kernel.org|https://mirrors.edge.kernel.org/debian|https://mirrors.edge.kernel.org/debian/dists/${DISTRO_CODENAME}/Release" || return
      ;;
    *)
      info "APT 发行版 ${DISTRO_ID:-unknown} 保留现有软件源"
      return
      ;;
  esac

  SYSTEM_MIRROR="$SELECTED_MIRROR"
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
    "官方 CDN|https://dl-cdn.alpinelinux.org/alpine|https://dl-cdn.alpinelinux.org/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    "TUNA|https://mirrors.tuna.tsinghua.edu.cn/alpine|https://mirrors.tuna.tsinghua.edu.cn/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    "USTC|https://mirrors.ustc.edu.cn/alpine|https://mirrors.ustc.edu.cn/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    "Aliyun|https://mirrors.aliyun.com/alpine|https://mirrors.aliyun.com/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" \
    "Kernel.org|https://mirrors.edge.kernel.org/alpine|https://mirrors.edge.kernel.org/alpine/${alpine_version}/main/${apk_arch}/APKINDEX.tar.gz" || return

  APK_REPOSITORIES_FILE="${DBX_HOME}/tmp/apk-repositories"
  printf '%s\n%s\n' \
    "${SELECTED_MIRROR}/${alpine_version}/main" \
    "${SELECTED_MIRROR}/${alpine_version}/community" > "$APK_REPOSITORIES_FILE"
}

prepare_brew_mirror() {
  local brew_api_default="https://formulae.brew.sh/api"
  local brew_bottle_default="https://ghcr.io/v2/homebrew/core"

  select_mirror "Homebrew API" \
    "官方|$brew_api_default|$brew_api_default/formula.jws.json" \
    "TUNA|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "USTC|https://mirrors.ustc.edu.cn/homebrew-bottles/api|https://mirrors.ustc.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "SJTU|https://mirror.sjtu.edu.cn/homebrew-bottles/api|https://mirror.sjtu.edu.cn/homebrew-bottles/api/formula.jws.json" || return
  HOMEBREW_API_DOMAIN="$SELECTED_MIRROR"

  select_mirror "Homebrew Bottle" \
    "官方|$brew_bottle_default|$brew_api_default/formula.jws.json" \
    "TUNA|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles|https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "USTC|https://mirrors.ustc.edu.cn/homebrew-bottles|https://mirrors.ustc.edu.cn/homebrew-bottles/api/formula.jws.json" \
    "SJTU|https://mirror.sjtu.edu.cn/homebrew-bottles|https://mirror.sjtu.edu.cn/homebrew-bottles/api/formula.jws.json" || return
  HOMEBREW_BOTTLE_DOMAIN="$SELECTED_MIRROR"
}
prepare_pacman_mirror() {
  if [ "$ARCH" != "x64" ]; then
    info "Pacman ARM 使用发行版已配置的镜像列表"
    return
  fi

  select_mirror "Pacman" \
    "Kernel.org|https://mirrors.edge.kernel.org/archlinux|https://mirrors.edge.kernel.org/archlinux/core/os/x86_64/core.db" \
    "TUNA|https://mirrors.tuna.tsinghua.edu.cn/archlinux|https://mirrors.tuna.tsinghua.edu.cn/archlinux/core/os/x86_64/core.db" \
    "USTC|https://mirrors.ustc.edu.cn/archlinux|https://mirrors.ustc.edu.cn/archlinux/core/os/x86_64/core.db" \
    "Aliyun|https://mirrors.aliyun.com/archlinux|https://mirrors.aliyun.com/archlinux/core/os/x86_64/core.db" || return

  PACMAN_CONFIG="${DBX_HOME}/tmp/pacman.conf"
  PACMAN_MIRRORLIST="${DBX_HOME}/tmp/pacman-mirrorlist"
  cp /etc/pacman.conf "$PACMAN_CONFIG"
  printf 'Server = %s/$repo/os/$arch\n' "$SELECTED_MIRROR" > "$PACMAN_MIRRORLIST"
  sed "s#/etc/pacman.d/mirrorlist#$PACMAN_MIRRORLIST#g" "$PACMAN_CONFIG" > "${PACMAN_CONFIG}.tmp"
  mv "${PACMAN_CONFIG}.tmp" "$PACMAN_CONFIG"
}

prepare_system_mirror() {
  info "探测系统包镜像..."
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

probe_mirrors() {
  info "探测应用下载镜像..."

  select_mirror "Node.js" \
    "官方|https://nodejs.org/dist|https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" \
    "npmmirror|https://npmmirror.com/mirrors/node|https://npmmirror.com/mirrors/node/v${NODE_VERSION}/SHASUMS256.txt" \
    "华为云|https://repo.huaweicloud.com/nodejs|https://repo.huaweicloud.com/nodejs/v${NODE_VERSION}/SHASUMS256.txt" \
    "dotsrc|https://mirrors.dotsrc.org/nodejs/release|https://mirrors.dotsrc.org/nodejs/release/v${NODE_VERSION}/SHASUMS256.txt" \
    || true
  # 探测全部失败时回落到官方源：探测用的 curl 与实际下载工具的 TLS 栈可能不同
  NODE_MIRROR="${SELECTED_MIRROR:-https://nodejs.org/dist}"

  select_mirror "npm" \
    "官方|https://registry.npmjs.org|https://registry.npmjs.org/hono/latest" \
    "npmmirror|https://registry.npmmirror.com|https://registry.npmmirror.com/hono/latest" \
    "腾讯云|https://mirrors.cloud.tencent.com/npm|https://mirrors.cloud.tencent.com/npm/hono/latest" \
    "Yarn Registry|https://registry.yarnpkg.com|https://registry.yarnpkg.com/hono/latest" \
    || true
  # npm 使用 Node.js 的 TLS 栈，探测失败不代表 npm 不可用
  NPM_MIRROR="${SELECTED_MIRROR:-https://registry.npmjs.org}"

  local cf_platform="linux"
  local cf_arch="amd64"
  [ "$OS" = "darwin" ] && cf_platform="darwin"
  [ "$ARCH" = "arm64" ] && cf_arch="arm64"
  local cf_probe="cloudflared-${cf_platform}-${cf_arch}"
  [ "$OS" = "darwin" ] && cf_probe="${cf_probe}.tgz"
  select_mirror "cloudflared" \
    "GitHub|https://github.com/cloudflare/cloudflared/releases/latest/download|https://github.com/cloudflare/cloudflared/releases/latest/download/${cf_probe}" \
    "npmmirror|https://npmmirror.com/mirrors/cloudflared/latest|https://npmmirror.com/mirrors/cloudflared/latest/${cf_probe}" \
    || warn "没有可用的 cloudflared 下载源，将跳过安装"
  CF_MIRROR="${SELECTED_MIRROR:-}"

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
    if [ "$current_version" -ge 22 ] 2>/dev/null; then
      ok "Node.js $(node --version) 已安装"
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
  info "npm 安装使用镜像: ${NPM_MIRROR}"
}

# ============================================================
# 安装 DBX
# ============================================================

install_dbx() {
  info "安装 DBX Service..."

  # 仅本次安装使用测速选出的 Registry，不修改用户 npm 配置。
  npm install -g "$DBX_PACKAGE" --registry="$NPM_MIRROR" --loglevel=warn 2>&1 || {
    warn "全局安装失败，尝试安装到 ${DBX_HOME}..."
    mkdir -p "${DBX_HOME}/lib"
    npm install --prefix "${DBX_HOME}/lib" "$DBX_PACKAGE" --registry="$NPM_MIRROR" --loglevel=warn 2>&1 || fail "DBX 安装失败"

    # 创建启动脚本
    cat > "${DBX_HOME}/bin/db-post" << BINEOF
#!/bin/sh
exec node "${DBX_HOME}/lib/node_modules/db-post/dist/index.js" "\$@"
BINEOF
    chmod +x "${DBX_HOME}/bin/db-post"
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

  if [ -z "$CF_MIRROR" ]; then
    skip "没有可用的 cloudflared 下载源"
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
  echo "  DBX_TOKEN='your-strong-token' db-post"
  echo ""
  echo "  # 关闭穿透"
  echo "  DBX_TUNNEL=0 DBX_TOKEN='your-token' db-post"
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

  # 确保有基础下载工具（镜像探测需要 curl 或 wget）
  if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    info "安装基础下载工具..."
    case "$PKG_MGR" in
      apt)    $SUDO apt-get update -qq && $SUDO apt-get install -y -qq curl >/dev/null 2>&1 ;;
      dnf)    $SUDO dnf install -y -q curl >/dev/null 2>&1 ;;
      yum)    $SUDO yum install -y -q curl >/dev/null 2>&1 ;;
      apk)    : ;; # Alpine busybox 自带 wget
      brew)   : ;; # macOS 自带 curl
      pacman) $SUDO pacman -S --noconfirm --needed curl >/dev/null 2>&1 ;;
      zypper) $SUDO zypper install -y curl >/dev/null 2>&1 ;;
    esac
  fi

  echo ""
  prepare_system_mirror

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
