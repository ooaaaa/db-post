#!/bin/bash
# 全量测试入口
# 单元测试 -> 本地脚本测试 -> 接口级集成 -> 驱动级集成
# 依赖容器未就绪的套件会自动跳过，启动方式见 docker/README.md
set -uo pipefail

cd "$(dirname "$0")/.."

FAILED=0

step() {
  echo ""
  echo "########################################"
  echo "# $1"
  echo "########################################"
  shift
  "$@" || FAILED=1
}

step "单元测试" pnpm test
step "类型检查" pnpm typecheck
step "构建" pnpm build
step "本地测试" bash tests/local/test-local.sh
step "SQLite 边界测试" bash tests/local/test-sqlite-edge.sh
step "接口级集成测试" bash tests/api/run-all.sh
step "驱动级集成测试" bash tests/integration/test-drivers.sh

echo ""
if [ "$FAILED" = "1" ]; then
  echo "存在失败步骤"
  exit 1
fi
echo "全部通过"
