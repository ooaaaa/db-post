#!/usr/bin/env bash
# db-post 发布到 npm 官方 registry
#
# 背景：日常依赖安装走淘宝镜像（~/.npmrc 的 registry），但镜像只读，
# 不支持登录和发布。本脚本把发布相关的 registry 参数固化：
#   - npm login / whoami / view / publish 一律显式指定官方 registry
#   - package.json 的 publishConfig.registry 作为兜底
#
# 用法:
#   bash scripts/publish.sh            发布当前版本；版本已被占用时交互选择新版本并写回
#   bash scripts/publish.sh --check    只做前置检查，不发布
#   bash scripts/publish.sh --dry-run  预演打 tarball，不上传
#
# 版本被占用时会列出 patch / minor / major 候选，选定后同步写入
# package.json 与 service/src/lib/version.ts。
#
# 可选环境变量:
#   DBX_PUBLISH_REGISTRY  发布目标 registry，默认 https://registry.npmjs.org
#   DBX_LOGIN_TIMEOUT     非交互等待登录的超时秒数，默认 300
#   DBX_NPM_OTP           账号 2FA 的一次性密码，设置后随 npm publish 传给 registry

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
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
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
command -v curl >/dev/null 2>&1 || fail "未找到 curl，无法检测 registry 连通性"

PKG_NAME="$(node -p "require('./package.json').name")"
VERSION="$(node -p "require('./package.json').version")"
VERSION_WRITTEN=0
LOGIN_URL="$REGISTRY"

# 所有 npm 调用都显式带 --registry，避免继承 npm run 注入的镜像配置
npm_at() { npm "$@" --registry="$REGISTRY"; }

whoami_at_registry() { npm whoami --registry="$REGISTRY" 2>/dev/null || true; }

# ============================================================
# 1. registry 可达性
# ============================================================

step "检查 registry: $REGISTRY"
registry_reachable() {
  local attempt
  for attempt in 1 2 3; do
    if curl -fsS -m 20 "$REGISTRY/-/ping" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}
if ! registry_reachable; then
  warn "无法访问 ${REGISTRY}（已重试 3 次）"
  info "如需代理，可先在终端启动 Clash 后带代理重试："
  info "HTTPS_PROXY=http://127.0.0.1:7890 bash scripts/publish.sh"
  fail "registry 不可达，已中止发布"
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
      if [ -n "$NPM_USER" ]; then
        break
      fi
    done
    [ -n "$NPM_USER" ] || fail "等待登录超时，请登录后重新执行"
  fi
fi

ok "已登录: $NPM_USER"

# ============================================================
# 3. 发布前检查（版本被占用时交互选择新版本并写回）
# ============================================================

version_exists() {
  npm_at view "${PKG_NAME}@$1" version >/dev/null 2>&1
}

# 同步写入 package.json 与 service/src/lib/version.ts，只替换字面量，不重排格式
write_version() {
  node -e '
    const fs = require("fs");
    const next = process.argv[1];
    const patch = (file, re) => {
      if (!fs.existsSync(file)) return false;
      const src = fs.readFileSync(file, "utf8");
      const out = src.replace(re, (_, a, b) => a + next + b);
      if (out === src) return false;
      fs.writeFileSync(file, out);
      return true;
    };
    const q = String.fromCharCode(39);
    const okPkg = patch("package.json", /("version"\s*:\s*")[^"]*(")/);
    patch("service/src/lib/version.ts", new RegExp("(SERVICE_VERSION = " + q + ")[^" + q + "]*(" + q + ")"));
    if (!okPkg) process.exit(1);
  ' "$1"
}

if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
  warn "工作区存在未提交改动，发布产物可能包含未入库的代码"
fi

step "检查版本: ${PKG_NAME}@${VERSION}"
if version_exists "$VERSION"; then
  warn "npm 上已存在 ${PKG_NAME}@${VERSION}"

  if [ "$MODE" = "check" ]; then
    fail "版本已被占用（--check 模式不修改版本号）"
  fi
  if [ ! -t 0 ]; then
    fail "当前不是交互终端，无法选择新版本；请手动修改 package.json 与 service/src/lib/version.ts 后重试"
  fi

  # 以 npm 上的 latest 与本地版本中较大者为基准，避免与已发布版本冲突
  LATEST="$(npm_at view "$PKG_NAME" version 2>/dev/null || printf '%s' "$VERSION")"
  [ -n "$LATEST" ] || LATEST="$VERSION"
  BASE="$(node -e '
    const cur = process.argv[1];
    const latest = process.argv[2] || cur;
    const parse = (v) => v.split("-")[0].split(".").map(Number);
    const cmp = (a, b) => {
      const pa = parse(a), pb = parse(b);
      for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
      return 0;
    };
    console.log(cmp(cur, latest) >= 0 ? cur : latest);
  ' "$VERSION" "$LATEST")" || fail "无法解析版本号: $LATEST"

  CANDIDATES="$(node -e '
    const m = process.argv[1].match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!m) process.exit(1);
    const maj = Number(m[1]), min = Number(m[2]), pat = Number(m[3]);
    console.log([`${maj}.${min}.${pat + 1}`, `${maj}.${min + 1}.0`, `${maj + 1}.0.0`].join(" "));
  ' "$BASE")" || fail "无法计算候选版本号: $BASE"

  # shellcheck disable=SC2206
  VERSION_OPTIONS=($CANDIDATES)
  LABELS=("小版本 +1（patch）" "中版本 +1（minor）" "大版本 +1（major）")
  MAX_IDX=${#VERSION_OPTIONS[@]}
  [ "$MAX_IDX" -eq 3 ] || fail "候选版本生成异常: ${CANDIDATES}"

  printf "\n当前 npm 上最新版本: %s\n请选择要发布的版本：\n" "$LATEST"
  IDX=1
  for cand in "${VERSION_OPTIONS[@]}"; do
    printf "  %d) %-10s %s\n" "$IDX" "$cand" "${LABELS[$((IDX - 1))]}"
    IDX=$((IDX + 1))
  done

  while :; do
    printf "输入序号 [1-%d]: " "$MAX_IDX"
    read -r CHOICE || fail "读取输入失败"
    case "$CHOICE" in
      ''|*[!0-9]*)
        warn "请输入数字序号"
        continue
        ;;
    esac
    if [ "$CHOICE" -lt 1 ] || [ "$CHOICE" -gt "$MAX_IDX" ]; then
      warn "序号超出范围"
      continue
    fi
    NEW_VERSION="${VERSION_OPTIONS[$((CHOICE - 1))]}"
    if version_exists "$NEW_VERSION"; then
      warn "$NEW_VERSION 已存在于 npm，请换一个"
      continue
    fi
    break
  done

  write_version "$NEW_VERSION" || fail "写入版本号失败，请检查 package.json 权限"
  VERSION="$NEW_VERSION"
  VERSION_WRITTEN=1
  ok "版本已更新为 ${VERSION}（package.json 与 service/src/lib/version.ts）"
else
  ok "版本未被占用"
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
  if [ "$VERSION_WRITTEN" = "1" ]; then
    info "版本号已写入 ${VERSION}（dry-run 同样会改写文件）"
  fi
  if ! npm publish --registry="$REGISTRY" --dry-run; then
    if [ "$VERSION_WRITTEN" = "1" ]; then
      warn "版本号已改写为 ${VERSION}"
      info "如需回滚: git checkout -- package.json service/src/lib/version.ts"
    fi
    fail "dry-run 失败"
  fi
  ok "dry-run 完成，未实际上传"
  exit 0
fi

PUBLISH_ARGS=(--registry="$REGISTRY")
if [ -n "${DBX_NPM_OTP:-}" ]; then
  PUBLISH_ARGS+=("--otp=${DBX_NPM_OTP}")
  info "使用 DBX_NPM_OTP 提供的一次性密码"
fi

if ! npm publish "${PUBLISH_ARGS[@]}"; then
  if [ "$VERSION_WRITTEN" = "1" ]; then
    warn "版本号已改写为 ${VERSION}，但本次发布未成功"
    info "如需回滚: git checkout -- package.json service/src/lib/version.ts"
  fi
  fail "发布失败（账号 2FA 为 auth-and-writes：可用 DBX_NPM_OTP=六位码 重试，或在交互终端完成浏览器授权）"
fi

# ============================================================
# 5. 验证
# ============================================================

step "验证发布结果"
for _ in 1 2 3 4 5; do
  if npm_at view "${PKG_NAME}@${VERSION}" version >/dev/null 2>&1; then
    ok "已发布: ${PKG_NAME}@${VERSION}"
    info "包地址: https://www.npmjs.com/package/${PKG_NAME}/v/${VERSION}"
    info "服务器安装: npm install -g ${PKG_NAME}@${VERSION}"
    info "国内镜像同步有延迟，install.sh 安装到新版本可能需要等几分钟"
    exit 0
  fi
  sleep 3
done

warn "发布命令已执行，但暂时查不到该版本，请稍后手动确认："
info "npm view ${PKG_NAME}@${VERSION} version --registry=$REGISTRY"
exit 0
