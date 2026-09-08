#!/bin/bash

# DBX 本地开发启动脚本
# 同时启动 service（端口 3000）和 web（端口 3333）

cleanup() {
  echo ""
  echo "正在停止所有服务..."
  kill $SERVICE_PID $WEB_PID 2>/dev/null
  wait $SERVICE_PID $WEB_PID 2>/dev/null
  echo "已停止"
  exit 0
}

trap cleanup SIGINT SIGTERM

cd "$(dirname "$0")"

# 启动 service
echo "启动 service..."
cd service
pnpm dev &
SERVICE_PID=$!
cd ..

# 启动 web
echo "启动 web..."
cd web
pnpm dev &
WEB_PID=$!
cd ..

echo ""
echo "服务已启动："
echo "  service -> http://localhost:3000"
echo "  web     -> http://localhost:3333"
echo ""
echo "按 Ctrl+C 停止所有服务"

wait
