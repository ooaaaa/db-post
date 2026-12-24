#!/usr/bin/env bash
# db-post 发布到 npm 官方 registry
#
# 背景：日常依赖安装走淘宝镜像（~/.npmrc 的 registry），但镜像只读，
# 不支持登录和发布。本脚本把发布相关的 registry 参数固化：
#   - npm login / whoami / view / publish 一律显式指定官方 registry
#   - package.json 的 publishConfig.registry 作为兜底
#
# 用法:
#   bash scripts/publish.sh            发布当前版本
#   bash scripts/publish.sh --check    只做前置检查，不发布
#   bash scripts/publish.sh --dry-run  预演打 tarball，不上传
#
# 可选环境变量:
#   DBX_PUBLISH_REGISTRY  发布目标 registry，默认 https://registry.npmjs.org
#   DBX_LOGIN_TIMEOUT     非交互等待登录的超时秒数，默认 300

set -euo pipefail

REGISTRY="${DBX_PUBLISH_REGISTRY:-https://registry.npmjs.org}"
LOGIN_TIMEOUT="${DBX_LOGIN_TIMEOUT:-300}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

MODE="publish"
case "${1:-}" in
  "") ;;
  --check)   MODE="check" ;;
  --dry-run) MODE="dry-run" ;;
  -h|--help)
    sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  *) echo "未知参数: $1（可用: --check / --dry-run / --help）" >&2; exit 1 ;;
esac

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

info() { printf "${CYAN}[INFO]${RESET} %s\n" "$1"; }
ok()   { printf "${GREEN}[OK]${RESET}   %s\n" "$1"; }
warn() { printf "${YELLOW}[WARN]${RESET} %s\n" "$1"; }
fail() { printf "${RED}[ERR]${RESET}  %s\n" "$1"; exit 1; }

step() { printf "\n${CYAN}==> %s${RESET}\n" "$1"; }

command -v node >/dev/null 2>&1 || fail "未找到 node，无法读取 package.json"
command -v npm  >/dev/null 2>&1 || fail "未找到 npm"

PKG_NAME="$(node -p "require('./package.json').name")"
VERSION="$(node -p "require('./package.json').version")"
LOGIN_URL="$REGISTRY"

# 所有 npm 调用都显式带 --registry，避免继承 npm run 注入的镜像配置
npm_at() { npm "$@" --registry="$REGISTRY"; }

whoami_at_registry() { npm whoami --registry="$REGISTRY" 2>/dev/null || true; }

# ============================================================
# 1. registry 可达性
# ============================================================

step "检查 registry: $REGISTRY"
if ! curl -fsS -m 15 "$REGISTRY/-/ping" >/dev/null 2>&1; then
  fail "无法访问 ${REGISTRY}，请确认网络或代理后重试"
fi
ok "registry 可达"

# ============================================================
# 2. 登录态：token 不存在或已过期时提示登录，登录成功后继续
# ============================================================

step "检查登录状态"
NPM_USER="$(whoami_at_registry)"

if [ -z "$NPM_USER" ]; then
  warn "未检测到有效登录态：~/.npmrc 中 $REGISTRY 的 token 不存在或已过期"
  info "登录态按 registry 隔离，淘宝镜像不支持登录，必须登录官方 registry"
  info "登录命令: npm login --registry=$LOGIN_URL"

  if [ "$MODE" = "check" ]; then
    fail "登录检查未通过（--check 模式不做登录）"
  fi

  if [ -t 0 ]; then
    printf "\n"
    info "即将执行 npm login，请在浏览器完成授权，登录成功后脚本会自动继续发布"
    npm login --registry="$REGISTRY" || fail "npm login 执行失败"
    NPM_USER="$(whoami_at_registry)"
    [ -n "$NPM_USER" ] || fail "登录后仍无法通过身份校验，请手动执行 npm whoami --registry=$REGISTRY 排查"
  else
    warn "当前不是交互终端，无法在这里完成浏览器登录"
    info "请另开终端执行: npm login --registry=$LOGIN_URL"
    info "本脚本每 3 秒检测一次登录态，最多等待 ${LOGIN_TIMEOUT} 秒"
    DEADLINE=$(( $(date +%s) + LOGIN_TIMEOUT ))
    while [ "$(date +%s)" -lt "$DEADLINE" ]; do
      sleep 3
      NPM_USER="$(whoami_at_registry)"
      [ -n "$NPM_USER" ] && break
    done
    [ -n "$NPM_USER" ] || fail "等待登录超时，请登录后重新执行"
  fi
fi

ok "已登录: $NPM_USER"

# ============================================================
# 3. 发布前检查
# ============================================================

step "检查版本: ${PKG_NAME}@${VERSION}"
if npm_at view "${PKG_NAME}@${VERSION}" version >/dev/null 2>&1; then
  fail "npm 上已存在 ${PKG_NAME}@${VERSION}，请先在 package.json 中提升版本号"
fi
ok "版本未被占用"

if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
  warn "工作区存在未提交改动，发布产物可能包含未入库的代码"
fi

if [ "$MODE" = "check" ]; then
  ok "前置检查全部通过"
  exit 0
fi

# ============================================================
# 4. 发布（prepack 会自动重建 dist）
# ============================================================

step "发布 ${PKG_NAME}@${VERSION}"
if [ "$MODE" = "dry-run" ]; then
  npm publish --registry="$REGISTRY" --dry-run || fail "dry-run 失败"
  ok "dry-run 完成，未实际上传"
  exit 0
fi

npm publish --registry="$REGISTRY" || fail "发布失败（若账号开启 2FA，需要在交互终端输入 OTP）"

# ============================================================
# 5. 验证
# ============================================================

step "验证发布结果"
for _ in 1 2 3 4 5; do
  if npm_at view "${PKG_NAME}@${VERSION}" version >/dev/null 2>&1; then
    ok "已发布: ${PKG_NAME}@${VERSION}"
    info "包地址: https://www.npmjs.com/package/${PKG_NAME}/v/${VERSION}"
    info "服务器安装: npm install -g ${PKG_NAME}@${VERSION}"
    exit 0
  fi
  sleep 3
done

warn "发布命令已执行，但暂时查不到该版本，请稍后手动确认："
info "npm view ${PKG_NAME}@${VERSION} version --registry=$REGISTRY"
exit 0
