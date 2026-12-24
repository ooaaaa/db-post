#!/usr/bin/env bash
# 校验 skill/db-post 中声明的端点都存在于服务端路由，防止 Skill 与代码漂移
# 同时自检写操作审计规范，防止审计模板退化成不能执行的写法

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
INDEX="$ROOT/service/src/index.ts"
SKILL_DIR="$ROOT/skill/db-post"

if [ ! -f "$INDEX" ]; then
  echo "找不到服务入口: $INDEX" >&2
  exit 1
fi
if [ ! -d "$SKILL_DIR" ]; then
  echo "找不到 Skill 目录: $SKILL_DIR" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

CODE_RAW="$TMP_DIR/code.raw"
CODE_LIST="$TMP_DIR/code.txt"
SKILL_LIST="$TMP_DIR/skill.txt"

: > "$CODE_RAW"

# 从 index.ts 解析挂载前缀与处理器，再从对应路由文件取 post/get 路径
while IFS= read -r line; do
  prefix="$(printf '%s\n' "$line" | sed -E "s/.*app\.route\('([^']+)',.*/\1/")"
  handler="$(printf '%s\n' "$line" | sed -E "s/.*,[[:space:]]*([A-Za-z0-9_]+)\).*/\1/")"
  module="${handler%Routes}"
  file="$ROOT/service/src/routes/${module}.ts"
  [ -f "$file" ] || continue

  while IFS= read -r raw; do
    path="${raw#*\'}"
    path="${path%\'}"
    printf '%s%s\n' "$prefix" "$path" >> "$CODE_RAW"
  done < <(grep -oE "\.(post|get)\('/[^']*'" "$file" || true)
done < <(grep -oE "app\.route\('[^']+',[[:space:]]*[A-Za-z0-9_]+\)" "$INDEX" || true)

# index.ts 里直接注册的端点，如 /api/health
grep -oE "app\.(get|post)\('/[^']*'" "$INDEX" | sed -E "s/^app\.(get|post)\('//; s/'$//" >> "$CODE_RAW"

# 路由参数 :name 统一成 {name}，与 Skill 文档写法一致
sed -E 's/:([A-Za-z0-9_]+)/{\1}/g' "$CODE_RAW" | sort -u > "$CODE_LIST"

# 提取 Skill 中出现的端点
grep -rhoE '/api/[A-Za-z0-9_/{}:.-]+' "$SKILL_DIR" \
  | sed -E 's/[.,;:]+$//' \
  | sort -u > "$SKILL_LIST"

status=0

# SKILL.md 引用的 reference 必须存在
while IFS= read -r ref; do
  [ -n "$ref" ] || continue
  if [ ! -f "$SKILL_DIR/$ref" ]; then
    echo "缺少 reference 文件: $ref"
    status=1
  fi
done < <(grep -oE 'references/[a-z0-9-]+\.md' "$SKILL_DIR/SKILL.md" | sort -u)

# 审计规范自检：模板必须是网关能直接执行的格式，防止文档漂移
AUDIT_DOC="$SKILL_DIR/references/write-audit.md"

require_text() {
  local file="$1"
  local pattern="$2"
  local label="$3"
  if ! grep -qF -- "$pattern" "$file"; then
    echo "缺少${label}：${pattern}（${file#"$ROOT"/}）"
    status=1
  fi
}

if [ ! -f "$AUDIT_DOC" ]; then
  echo "缺少审计规范文件: references/write-audit.md"
  status=1
else
  # 审计文件头部字段
  for field in '| 场景 |' '| 数据源 |' '| 操作时间 |' '| 影响范围 |' '| 回滚 |' '| 备份 |'; do
    require_text "$AUDIT_DOC" "$field" "审计头部字段"
  done

  # 执行结果块与状态判据
  require_text "$AUDIT_DOC" '执行结果：成功' "审计执行结果块"
  require_text "$AUDIT_DOC" '待确认或未执行' "审计文件状态说明"

  # MongoDB 模板必须是原生命令 JSON，不能退化成 shell 语法
  require_text "$AUDIT_DOC" '"update":"orders"' "MongoDB 原生命令模板"
  if grep -qE 'db\.[A-Za-z_]+\(\)' "$AUDIT_DOC"; then
    echo "审计规范里的 MongoDB 模板仍在用 shell 语法 db.xxx()"
    status=1
  fi

  # Redis 预检必须说明 SCAN 需要游标循环才能计数
  require_text "$AUDIT_DOC" '游标回到 0' "SCAN 计数说明"
  # Elasticsearch 必须给出网关请求结构，不能只写裸 HTTP
  require_text "$AUDIT_DOC" '"method":"PUT"' "Elasticsearch 网关请求示例"
  # PostgreSQL 并发建索引的事务约束
  require_text "$AUDIT_DOC" 'CONCURRENTLY 不能在事务块内执行' "CONCURRENTLY 事务说明"
fi

# SKILL.md 必须保留的写操作红线
for rule in '禁止自动执行' '分不清是读还是写时，按写操作处理' '这是不可逆操作' 'db-post-audit/'; do
  require_text "$SKILL_DIR/SKILL.md" "$rule" "写操作约定"
done

# 判断 Skill 端点是否匹配：精确命中，或匹配带参数的服务端端点
matches_endpoint() {
  local endpoint="$1"
  local candidate pattern

  if grep -qxF "$endpoint" "$CODE_LIST"; then
    return 0
  fi

  while IFS= read -r candidate; do
    case "$candidate" in
      *'{'*)
        pattern="$(printf '%s' "$candidate" | sed -E 's#[{][^}]*[}]#[^/]+#g')"
        if printf '%s\n' "$endpoint" | grep -qE "^${pattern}$"; then
          return 0
        fi
        ;;
    esac
  done < "$CODE_LIST"

  return 1
}

# Skill 中引用的端点必须在服务端路由中存在
ENDPOINT_FAILED=0
while IFS= read -r endpoint; do
  [ -n "$endpoint" ] || continue
  if ! matches_endpoint "$endpoint"; then
    echo "服务端没有此端点: $endpoint"
    status=1
    ENDPOINT_FAILED=1
  fi
done < "$SKILL_LIST"

if [ "$status" -ne 0 ]; then
  if [ "$ENDPOINT_FAILED" -eq 1 ]; then
    echo
    echo "服务端端点清单："
    sed 's/^/  /' "$CODE_LIST"
  fi
  exit 1
fi

echo "OK：端点 $(wc -l < "$CODE_LIST" | tr -d ' ') 个，Skill 引用 $(wc -l < "$SKILL_LIST" | tr -d ' ') 个，全部匹配；审计规范自检通过"
