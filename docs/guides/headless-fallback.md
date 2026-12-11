# headless fallback：写入、结构化输出与续接

**状态（2026-12-05，候选）**：`scripts/agy-headless.mjs`（P1-E）已落地，离线契约测试 11/11 通过；**真实 `agy` 端到端尚未演示**，也尚未作为正式验收对象。它是 ACP 只读通道的补充，不是替代品。

**它解决什么问题**：ACP provider 不暴露写入、per-run cwd、usage、工具轨迹、结构化输出和续接。需要这些能力时，用官方 CLI 的 headless 模式，并由调用方承担进程、超时、证据和写入门禁。

**它不是什么**：

- 不是只读通道。不传 `--mode` 时遵循 agy 自身 `agentMode` 设置；自 1.5.7 起，未设置时 `agy -p` 在支持的环境进入 `auto`。`plan` 也会写 app-data 计划文件，不是零副作用。
- 不是“`ok:true` 即任务完成”。`ok` 只表示“可作候选证据”；必须做文件/diff/命令后置断言。
- 不是已验收功能。离线测试用 fake `agy`，不消耗额度，也不证明真实 CLI 的 stream-json、soft-deny 文案和认证行为。

## 何时使用

| 场景 | 用 headless？ | 说明 |
|---|---|---|
| 写入文件、跑命令、需要后置断言 | 是（仅胶囊 + 人工监督） | ACP 不开放写通道；`reject` 不是写保护 |
| 需要 `usage` / 成本核算 | 是 | ACP 不暴露 usage；注意 usage 是会话累计值 |
| 需要 JSON schema 结构化结果 | 是 | ACP 不支持 `outputSchema` |
| 需要 `--conversation` 多轮续接 | 是 | ACP 每次调用都是新会话 |
| 需要按次指定模型/effort | 是 | ACP 模型固定在 patch 的 `args` |
| 跨 workspace（一次调用换目录） | 是（或另开 DSH 会话） | ACP cwd 继承父会话，无 per-run cwd |
| 只读评审、第二意见 | 优先 ACP | ACP 原生 subagent 生命周期更省事；headless 的 plan/auto 都不是零副作用 |
| 需要逐动作人工审批 | 都不行 | ACP 自动应答；headless 无交互审批；需另立方案 |
| 机密/受监管数据 | 不要用 | 消费者账号的数据可能被记录/审查 |

## CLI 契约（以 `node scripts/agy-headless.mjs --help` 为准）

### 必填

| 参数 | 说明 |
|---|---|
| `--task <text>` | 自包含 prompt；通过 stdin 的 stream-json `user` 事件发送，**不进入 argv** |
| `--workspace <dir>` | 绝对且存在的目录，成为 `agy` child cwd；目录本身不是安全边界 |

### 可选

| 参数 | 默认/取值 | 说明 |
|---|---|---|
| `--model <slug>` | agy 设置 | 来自 `agy models` 的 slug |
| `--effort <level>` | agy 设置 | `low` / `medium` / `high` / `xhigh` / `max` |
| `--timeout <duration>` | `300s`，最大 `3600s` | 接受 `200ms`、`30s`、`5m`、`1h`；同时设置 agy `--print-timeout` 和外层 watchdog |
| `--schema <json\|file>` | 无 | 内联 JSON Schema 或 `.json` 文件路径；agy 上游执行 schema，本地再做子集校验 |
| `--conversation <id>` | 无 | 恢复同一 workspace 的既有会话 |
| `--mode <mode>` | **不传** | 只接受 `accept-edits` / `auto` / `plan`；不传 = 不向 agy 传该 flag，遵循 agy 自身 `agentMode` 设置（1.5.7+ 常为 auto，**不是只读保证**）。没有 `default` 值；`--mode default` 会被 preflight 拒绝（exit 2） |
| `--no-sandbox` | 沙箱默认开启 | 关闭 agy terminal sandbox；不推荐 |
| `--json` | 否 | stdout 只输出一个 JSON envelope，无 ANSI |
| `-h`, `--help` | — | 打印用法并以 0 退出 |

### 结果 envelope

```json
{
  "ok": true,
  "status": "succeeded_candidate",
  "conversationId": "...",
  "output": "...",
  "structured": null,
  "usage": { "total_tokens": 42 },
  "denied": false,
  "softDenied": false,
  "exitCode": 0,
  "diagnostic": null
}
```

- `status`：`succeeded_candidate` / `failed` / `rejected` / `timeout` / `blocked` / `cancelled`。
- `ok:true` 只对应 `succeeded_candidate`；不证明任务完成。
- `usage` 是 agy **会话累计**用量，不是本轮墙钟；`exitCode` 是 agy 子进程退出码，wrapper 的退出码按 status 映射。
- `denied` 覆盖认证/额度/权限/soft-deny；`softDenied` 单独标记 soft-deny。

### 退出码

| exit | status | 含义 |
|---:|---|---|
| 0 | `succeeded_candidate` | 有候选结果；仍需后置断言 |
| 1 | `failed` | spawn/协议/非零退出/空结果/坏 JSON/未知结果 |
| 2 | `rejected` | 参数错误（相对/不存在 workspace、坏 schema、`--mode default` 等） |
| 3 | `timeout` | watchdog 触发，或 agy 报告 `DEADLINE_EXCEEDED` |
| 4 | `blocked` | 认证/额度/权限拒绝，或 soft-deny |
| 130 | `cancelled` | SIGINT/SIGTERM |

## 安全流程（写任务）

以下步骤只用于一次性胶囊/临时 worktree，并由人工在旁监督。**不要在生产仓库、主目录或含密钥的目录执行。**

### 1. 准备胶囊

```powershell
$capsule = Join-Path $env:TEMP ('agy-capsule-' + [guid]::NewGuid().ToString('n').Substring(0, 8))
git worktree add --detach $capsule HEAD
# 确认 capsule 内没有 .env、密钥、客户数据、.agents；写入范围只限 capsule
```

没有 git 时，复制目标目录到临时路径，明确删除 `.env`、`.git`、`.agents`、凭据文件，再开始。

### 2. 设置环境

```powershell
$env:AGY_BIN = "$env:LOCALAPPDATA\agy\bin\agy.exe"
& $env:AGY_BIN --version
```

适配器只给 child 传 allowlist 环境变量（PATH、SystemRoot、TEMP、USERPROFILE 等），不读取/转发凭据；认证由 agy 自己的 keyring 管理。若任务确实依赖某个环境变量，先确认它是否在 allowlist 内，不要为了跑通而把密钥传进去。

### 3. 执行（示例）

结构化分析（仍不是零副作用；只读评审优先 ACP）：

```powershell
node scripts/agy-headless.mjs `
  --task "只读审查 E:\work\capsule，输出 JSON：ok/findings/risks，不写文件" `
  --workspace "E:\work\capsule" `
  --mode plan `
  --timeout 10m `
  --schema '{"type":"object","properties":{"ok":{"type":"boolean"},"findings":{"type":"array"},"risks":{"type":"array"}},"required":["ok","findings","risks"]}' `
  --json
```

写入任务（只在胶囊 + 人工监督）：

```powershell
node scripts/agy-headless.mjs `
  --task "在 E:\work\capsule 内按 <判据> 修改 <文件>；禁止越界、禁止网络/安装；完成后自报改动清单" `
  --workspace "E:\work\capsule" `
  --mode auto `
  --timeout 15m `
  --json
```

- `--mode auto` / `accept-edits` 都可能改工作区；`plan` 只写 app-data 计划文件。没有“安全写模式”。
- 不传 `--mode` 不等于 default；它遵循 agy 设置，可能是 auto。
- 不要用 `--dangerously-skip-permissions`（适配器本身也不暴露该 flag）；不要 `--no-sandbox`，除非你明确接受风险并已隔离。
- prompt 不含凭据/客户数据/父会话 transcript；子代理仍可能被仓库内恶意内容诱导。

### 4. 判读结果（`ok:true` 不是任务完成）

按顺序检查：

1. **退出码/status**：`0/succeeded_candidate` 只进入复核；`1/2/3/4/130` 按 diagnostic 处理。
2. **文件断言**：任务前对 capsule 做文件清单 + SHA256 快照，任务后比对：
   - 预期文件存在且内容符合判据；
   - 没有任务外新增/修改/删除；
   - capsule 外无改动（至少检查工作目录与相邻项目）。
3. **soft-deny**：若 `softDenied:true` / `status:blocked`，说明 agy 可能 exit 0 但工具没执行；不要把 `output` 当完成。
4. **schema**：`structured` 必须匹配 `--schema`；本地只做 JSON Schema 子集校验，复杂 schema 仍以 agy 上游为准。
5. **usage**：只用于成本参考，是会话累计值；不要用 `duration_seconds` 当墙钟。
6. **结论**：全部通过也只写“候选完成 + 证据 + 剩余风险”，不写绝对完成表述。

### 5. 超时、取消与续接

- `--timeout` 同时设置 agy `--print-timeout` 与外层 watchdog；超时后适配器用 `taskkill /T /F` 终止进程树（Windows），并映射为 `timeout`/exit 3。仍需人工确认无 `agy` 残留。
- SIGINT/SIGTERM 下适配器终止进程树并返回 `cancelled`/exit 130；不保证远端会话状态一致。
- `--conversation <id>` 仅恢复同一 workspace 的既有会话；`conversationId` 从 envelope 获取。多轮仍要每次做后置断言。

### 6. 清理

```powershell
# 确认 capsule 路径无误后
git worktree remove --force $capsule
# 非 git：Remove-Item -LiteralPath $capsule -Recurse -Force（先确认路径）
```

保留失败 capsule 直到复核完成；不要直接清理掉证据。

## 真实运行尚未覆盖（P1-E/P2-1 剩余）

离线测试证明的是“适配器在 fake `agy` 下的契约”，不是真实通道。正式使用前至少需要：

- 在 agy `1.5.23`（或明确选定的基线）上跑一次真实成功 + 一次真实 soft-deny + 一次真实超时，并归档命令、exit、envelope、stderr、文件断言。
- 确认 `--input-format stream-json` 与 `--output-format stream-json` 的真实配对行为；1.5.22 仅依 changelog/版本区间推断，未现场跑。
- 验证真实 soft-deny 文案能被适配器的检测规则命中（当前规则基于 Phase 0 观察和常见措辞，可能漏判/误判）。
- 验证认证/额度错误的真实文案、退出码与 `blocked` 映射；确认不打印 token。
- 并发/同 workspace 串行、进程树清理、Windows 引号/长 prompt 的边界。
- 把证据归档到 `docs/evidence/`（当前适配器证据只在测试与 G3 现场记录中）。

P2-1 的正式工具（`antigravity_delegate`）仍未实现：参数构造、NDJSON 解析、soft-deny 映射、超时/取消、审计日志、worktree 前门都应复用本适配器并补齐证据。

## 手动 `agy -p` 兜底

适配器不可用时，仍可按官方 CLI 手工执行。它与适配器的差别：prompt 在 argv（可能被进程列表/日志看到）、没有统一的 envelope 映射、没有外层 watchdog、没有本地 schema 校验。

```powershell
Push-Location $capsule
& $env:AGY_BIN -p "<自包含 prompt>" `
  --output-format json `
  --json-schema "E:\path\to\schema.json" `
  --print-timeout 300s `
  --sandbox `
  --disable-slash-commands
$exit = $LASTEXITCODE
Pop-Location
```

- `exit 0` 不是成功：解析 JSON 的 `status`/`response`/`structured_output`/`usage`，并做文件后置断言。
- `--mode` 只接受 `accept-edits`/`auto`/`plan`；省略时遵循 agy 设置，可能 auto。
- Phase 0 写文件测试实际进入 `auto` 并自动批准；不能依赖 soft-deny 作为安全网。
- `--print-timeout 0`（默认）等于无超时；无人值守必须显式设置有限值。
- `--conversation` 的 `duration_seconds` 是会话累计值，不是墙钟。

## 常见坑

| 坑 | 后果 | 处理 |
|---|---|---|
| 把 `ok:true` 当任务完成 | 空回答/soft-deny 被记成功 | 文件/diff/命令后置断言 |
| 不传 `--mode` 就当 default | agy 可能进入 auto 并自动批准 | 明确 `--mode plan`（仍写 app-data）或只读走 ACP；写任务只在胶囊 |
| 传 `--mode default` | preflight 拒绝（exit 2） | 省略 `--mode`，或在 agy 设置里固定 `agentMode` |
| 依赖 soft-deny 当安全网 | 写操作可能已发生 | 不依赖；capsule + sandbox + deny 规则 |
| 把 usage 当本轮成本 | 成本核算偏差 | 它是会话累计值；需要墙钟另记 |
| 在真实仓库写 | 不可逆污染 | worktree/capsule + 人工前门 |
| 用 `--no-sandbox` 图省事 | 失去 terminal sandbox | 保持默认；确需关闭时书面说明风险 |
| 多轮/并发复用会话 | 上下文/额度串扰 | 同 workspace 串行；并发留到 P2-2 |
| 只看 exit code | 假绿/失败被误判 | 解析 envelope + 后置断言 |

## 相关

- [插件 README](../../dsh-antigravity-subagent/README.md)：ACP 能力边界与快速开始。
- [干净 profile 安装/卸载](install-clean-profile.md)
- [G3 验收报告](../acceptance/G3.md)：P1-E 未完成项与剩余风险。
- [P0 报告](../evidence/phase0/P0-REPORT.md)：Phase 0 原始证据与更正。
- 官方 headless 文档：<https://antigravity.google/docs/cli/headless>
- 官方 CLI reference：<https://antigravity.google/docs/cli/reference>
