#!/bin/bash
# HBase standalone 启动：
# start-hbase.sh 在 standalone 模式下一次拉起内置 ZooKeeper、Master、RegionServer，
# REST Gateway 单独启动并保持前台，作为容器主进程。
set -e

mkdir -p /data/hbase /data/zookeeper

/opt/hbase/bin/start-hbase.sh

exec /opt/hbase/bin/hbase rest start -p 8080
