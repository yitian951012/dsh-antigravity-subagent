# 观测面接口契约（P0，2026-12-11）

> 目的：让 runner / 路由 / 前端三方并行开发不漂移。IDE 层归 `lib/`，不改官方 provider。

## 1. 模块划分与文件归属

| 模块 | 文件 | 负责 |
|---|---|---|
| 事件环 + run 注册表 | `lib/runs/store.mjs` | Tooling A |
| ACP 运行器 | `lib/live/runner.mjs` | Tooling A |
| 宿主路由 + 工具 | `index.js` | Tooling B |
| 前端面板 | `client/client.js` | Frontend |
| 归一化 / 脱敏 / 配额 | `lib/acp/normalize.mjs`、`lib/redact.mjs`、`lib/quota.mjs` | 已完成 |

## 2. Store API（Tooling A 实现）

```js
createRunStore({ maxEvents = 2000, maxBytes = 2 * 1024 * 1024 })
  → {
    create({ title?, mode?, model?, workspace?, parentSessionId? }) → { runId }
    get(runId) → Run | null
    list() → RunSummary[]
    append(runId, event) → { seq, gap? }          // event 为 normalize 产出
    since(runId, afterSeq, limit = 500) → { events, firstSeq, lastSeq, gap, dropped }
    setStatus(runId, status, extra?)               // terminal 不可覆盖
    cancel(runId) → { ok, accepted }               // 幂等；触发 onCancel
    onCancel(runId, fn) → unsubscribe
    evictFinished(keep = 12)                       // 结束 run 保留上限
    dispose()
  }
```

- `Run`：`{ runId, acpSessionId, title, status, mode, model, workspace, usage:{used,size}|null, createdAt, updatedAt, lastSeq, counters:{toolCalls,messages,thoughts}, failure?:{stage,category,message}, endedAt? }`
- `status`：`starting|running|cancelling|ended|failed|cancelled|interrupted`
  - `interrupted` 仅由重启恢复写入（终态；`setStatus` 拒绝覆盖）。
- `append` 不得抛；环满丢最旧并返回 `gap`；`seq` 单调从 1 开始。

## 3. Runner API（Tooling A 实现）

```js
createRunner({ store, agyPath?, model = 'gemini-4-hydrogen-high', cwdDefault, timeoutMs = 600000, permission = 'reject' })
  → {
    start({ prompt, cwd?, timeoutMs?, signal? }) → { runId, done: Promise<{status, stopReason}> }
    cancel(runId) → { ok }
    dispose()                      // 清所有进程树
    activeCount() → number
  }
```

- 内部：`spawn(agy, ['--model', model, 'acp', '--sandbox', '--disable-telemetry'], {shell:false, windowsHide:true, env: allowlist})`
- ACP：`initialize` → `session/new{cwd, mcpServers:[]}` → `prompt`
- 每收到 `session/update`：`normalize → store.append`；`session_info_update.title` 写 run.title；`usage_update` 写 run.usage
- 权限：`requestPermission` 一律返回 `{outcome:{outcome:'cancelled'}}`（只读策略；不弹人）
- 取消：`session/cancel` → 5s 未结束 → 关 stdin → 3s → `taskkill /T /F`；状态 `cancelling → cancelled`
- 失败：`spawn` 失败 `failed/AGY_NOT_FOUND`；握手超时 `failed/handshake_timeout`；协议错误 `failed/protocol`
- `dispose`：杀所有子进程；进程判据排除 `--bg-updater`

## 4. 宿主路由（Tooling B 在 index.js 实现）

| 方法 | 路径 | 返回 |
|---|---|---|
| GET | `/antigravity/runs` | `{ ok, runs: RunSummary[] }` |
| GET | `/antigravity/runs/:id?after=N` | `{ ok, run, events, firstSeq, lastSeq, gap, dropped }` |
| GET | `/antigravity/runs/:id/events?after=N` | SSE：`id:<seq>` + `data:<envelope>`；15s 心跳；`Last-Event-ID` 优先；慢客户端 1MB 断开 |
| GET | `/antigravity/quota` | `{ ok, health, buckets, sampledAt }`（TTL 300s，失败 `buckets:[]`） |
| POST | `/antigravity/runs/:id/cancel` | `{ ok, accepted }`；必须带 `X-DSH-Action: cancel` |
| 其他 | 任意 | 405 |

- 只注册在 `ctx.webServer`（复用 Host 认证；不自建 listener）。
- 未知 run → 404；`after` 非数字 → 400。
- 审计：取消写 `{action:'cancel', runId, actor:'ui', ts}` 到内存日志（不落 prompt）。
- 新增工具 `antigravity_live`：`{ prompt, cwd? }` → 启动 run，返回 `{ ok, runId }`；描述中说明「面板可见、只读、默认拒绝写」。

## 5. 前端（Frontend 实现）

- `client/client.js`，`exports.inject = ['slots']`
- 槽位：`sidebar.panellist`（id `antigravity`，order 12）+ `main`（key `antigravity`）
- 面板：状态条（状态/耗时/标题/模式/上下文用量）、run tabs、工具时间线（按 callId upsert）、消息流、思考折叠（默认隐藏）、配额条（5h/周 + 采样时间）、取消按钮（确认 popover）
- P1：`conversation.input.left` chip（有运行中 run 时显示）
- 渲染：纯文本，`textContent`；不 import 第三方库；只用 `React.createElement` 与 `styles.insert`
- 轮询：活跃 400ms / 空闲 3s / 面板不可见 15s；`after=lastSeq` 增量

## 6. 验收（本轮）

- `npm test` 全绿；新增 store/runner/routes 单测（fake ACP 进程，不耗额度）。
- 真实链路：工具 `antigravity_live` 启动 → 面板路由返回事件 → 取消 → 无 agy 残留。
- 未验证项写清，不写 100%。
