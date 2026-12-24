# HBase

端点：`POST $DB_POST_URL/api/hbase/action`

通过 HBase REST Gateway（Stargate，默认 8080 端口）代理，不是 RegionServer 的 RPC 端口。

## 连接参数

| 字段 | 必填 | 说明 |
|---|---|---|
| `restUrl` | 是 | 必须是 `http://` 或 `https://` 开头，如 `http://127.0.0.1:8080` |
| `namespace` | 否 | 命名空间，指定后所有表操作按 `namespace:table` 拼接 |

`namespace` 只影响表级路径，`listTables` 仍返回全部表。

## 请求

```bash
curl -fsS -X POST "$DB_POST_URL/api/hbase/action" \
  -H "Authorization: Bearer $DBX_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "connection":{"restUrl":"http://127.0.0.1:8080"},
    "action":"scan",
    "params":{"table":"users","limit":10},
    "timeout":30000
  }'
```

| 字段 | 说明 |
|---|---|
| `action` | 必填，见下表 |
| `params` | 随 action 变化，见下表 |
| `timeout` | `1000～300000` 毫秒，默认 `30000` |

## action 列表

| action | params | 说明 |
|---|---|---|
| `clusterStatus` | 无 | 集群状态 |
| `listTables` | 无 | 表列表 |
| `listNamespaces` | 无 | 命名空间列表 |
| `tableSchema` | `{table}` | 表结构 |
| `createTable` | `{table, columnFamilies:[{name, maxVersions?}]}` | 创建表，至少一个列族 |
| `deleteTable` | `{table}` | 删除表 |
| `enableTable` | `{table}` | 不支持，固定返回 `QUERY_ERROR` |
| `disableTable` | `{table}` | 不支持，固定返回 `QUERY_ERROR` |
| `get` | `{table, rowKey, columns?}` | 单行读取，不存在时返回空 `cells` |
| `scan` | `{table, startRow?, stopRow?, columns?, limit?}` | 范围扫描 |
| `put` | `{table, rowKey, cells:[{column, value}]}` | 写入 |
| `delete` | `{table, rowKey, columns?}` | 删除整行或指定列 |

`cells[].column` 必须是 `列族:列名` 格式，如 `cf:name`。`columns` 数组元素同样必须是 `列族:列名`。

## 响应

`data.result` 随 action 变化：

- `scan`：`{"rows":[{"rowKey":"r1","cells":[{"column":"cf:a","value":"v1","timestamp":1}]}],"totalRows":1,"truncated":false}`；`limit` 为 `1～10000`，默认 `500`
- `get`：`{"rowKey":"r1","cells":[...]}`
- `put`、`delete`：`{"rowKey":"r1","success":true}`
- `tableSchema`、`clusterStatus`、`listTables`、`listNamespaces`：HBase REST 原始 JSON

`data.duration` 为网关侧耗时。

## 注意

- `enableTable`、`disableTable` 在 REST Gateway 上没有对应能力，会直接返回错误并提示改用 HBase Shell 或 Thrift，不要重试
- 写操作按 SKILL.md「写操作流程」生成审计文件并等用户确认；删除表、批量删除数据还需说明影响行数
- REST Gateway 需要单独部署并开启，不能直连 HBase 的 16000/16020 端口
- 大表扫描必须设置 `limit` 和 `startRow`/`stopRow`，避免一次扫描全表
