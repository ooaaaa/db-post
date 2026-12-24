# db-post Agent Skill

客户端 Agent 只需要安装一个 Skill，覆盖全部数据源。按数据源读取对应 reference，不加载无关文档。

## 结构

```
skill/db-post/
├── SKILL.md              # 公共约定、数据源路由表、错误码
└── references/
    ├── sql.md            # PostgreSQL、MySQL、SQLite、SQL Server、Oracle
    ├── redis.md
    ├── mongodb.md
    ├── neo4j.md
    ├── elasticsearch.md
    ├── hbase.md
    ├── milvus.md
    ├── mq.md             # Kafka、RabbitMQ、RocketMQ
    └── write-audit.md    # 写操作审计规范与模板
```

## 使用方式

下载整个 `skill/db-post` 目录，安装到客户端 Agent 的 Skill 目录。

Agent 的行为约定：

1. 先读当前目录 `.db-post.env` 的 `DB_POST_URL` / `DBX_TOKEN`；缺失时再询问网关地址（形如 `http://127.0.0.1:3901`）、访问 Token（形如 `9f2c8e1a7b4d4e0f`，不带 `Bearer ` 前缀），以及数据源类型、连接信息、本次操作
2. 调用 `GET /api/health` 确认数据源已加载
3. 读取对应 reference 后再构造请求，不凭记忆写连接参数
4. 业务请求携带 Bearer Token 和 `Content-Type: application/json`
5. 同时检查 HTTP 状态码与 `ok` 字段
6. 只读操作直接执行；写操作先生成 `db-post-audit/` 下的审计文件，等用户确认后才执行，不可逆操作在确认时提示备份

已在当前会话提供的信息可以复用，不要重复询问。Token 和数据库密码仅用于构造请求，不得写入 Skill、项目文件、对话回复或日志。

## 维护

修改接口或 action 后，同步更新 `references/` 对应文件，并执行：

```bash
bash scripts/check-skill.sh
```

脚本会校验 Skill 中出现的端点都能在服务端路由中找到，并自检审计规范的关键约定，防止文档与代码漂移。
