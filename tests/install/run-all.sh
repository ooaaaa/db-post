#!/bin/bash
# 批量执行所有发行版的安装测试
#
# 用法:
#   bash tests/install/run-all.sh              # 跑核心用例
#   bash tests/install/run-all.sh --all        # 跑全部用例（含边缘场景）
#   bash tests/install/run-all.sh alpine ubuntu # 只跑指定用例

set -u

cd "$(dirname "$0")"
INSTALL_DIR=$(pwd)
cd ../..
ROOT=$(pwd)

# 核心用例：主流发行版，必须全部通过
CORE_CASES="alpine ubuntu debian fedora amazonlinux rockylinux opensuse archlinux"
# 边缘用例：验证特殊分支，允许已知失败
EDGE_CASES="node-preinstalled node-outdated alpine-320"

# 解析参数
if [ $# -eq 0 ]; then
  CASES="$CORE_CASES"
elif [ "$1" = "--all" ]; then
  CASES="$CORE_CASES $EDGE_CASES"
else
  CASES="$*"
fi

# 确保 dist/ 存在
if [ ! -d "${ROOT}/dist" ]; then
  echo "dist/ 不存在，先执行构建..."
  (cd service && pnpm build) || exit 1
fi

PASSED=""
FAILED=""

for case_name in $CASES; do
  compose_file="${INSTALL_DIR}/${case_name}/compose.yml"
  if [ ! -f "$compose_file" ]; then
    echo "跳过 ${case_name}: compose.yml 不存在"
    continue
  fi

  echo ""
  echo "########################################################"
  printf "#  %s\n" "$case_name"
  echo "########################################################"

  if docker compose -f "$compose_file" run --rm install-test; then
    PASSED="${PASSED} ${case_name}"
  else
    FAILED="${FAILED} ${case_name}"
  fi

  # 清理该用例创建的网络等资源
  docker compose -f "$compose_file" down --remove-orphans >/dev/null 2>&1 || true
done

echo ""
echo "########################################################"
echo "#  汇总"
echo "########################################################"
[ -n "$PASSED" ] && printf "通过:%s\n" "$PASSED"
[ -n "$FAILED" ] && printf "失败:%s\n" "$FAILED"

[ -n "$FAILED" ] && exit 1 || exit 0
