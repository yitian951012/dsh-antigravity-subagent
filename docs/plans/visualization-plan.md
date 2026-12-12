---
id: PLAN-OBS-1
title: Antigravity 子代理实时可视化与状态面板 · 计划任务书
kind: plan
status: draft
signed: false
date: 2026-12-10
approver: 用户
related: [DEC-006, DEC-001, DEC-003, G3]
evidence: docs/evidence/p1c/real-e2e-2026-12-07.md; docs/evidence/p1c/c2-cancel/updates.ndjson; docs/evidence/p1c/c3-concurrency2/; docs/evidence/p2/stream-feasibility/
---

# 计划任务书 · Antigravity 子代理实时可视化与状态面板

> 本文件是 agent 起草的计划，不是签认记录。`signed: false`。
> 结论口径：**候选方案 + 证据链 + 未验证项**；禁止「100% 完成」。

---

## 1. 背景与目标

现状：`subagent_antigravity` 通过官方 ACP provider 运行，父会话**只收到最终文本**；工具调用、思考、上下文用量在 provider 内部被丢弃，用户看不到子代理在做什么，等同「无感知命令行」。

目标（三件事）：

1. **实时可视化**：在 DSH 前端看到 Antigravity 子代理运行中的思考、工具调用（含状态流转）、消息流、上下文用量。
2. **状态面板**：登录态与 5 小时 / 周配额，放在左侧栏或设置中。
3. **不改变安全边界**：观测面只读，不成为新的权限通道。

---

## 2. 事实基线（已验证）

### 2.1 ACP 事件流确实存在且内容丰富

真实 ACP 运行（agy 1.5.25，2026-12-07）捕获到的 `session/update` 类型：

| 事件类型 | 用途 | 样本 |
|---|---|---|
| `agent_message_chunk` | 助手文本流式增量 | c1-allow、f4-readonly |
| `agent_thought_chunk` | 思考片段 | c2-cancel（"Executing a lengthy background sleep…"） |
| `tool_call` | 工具调用开始（含 `toolCallId`/`name`/`kind`/`title`/`rawInput`/`status`） | c2-cancel（`run_command` / `Start-Sleep -Seconds 120` / `in_progress`） |
| `tool_call_update` | 同一 `toolCallId` 的状态/结果更新 | c2-cancel（`pending` → `in_progress` → `failed`） |
| `usage_update` | 上下文窗口用量 `{used,size}` | c2-cancel（`used=27327,size=1048576`） |
| `session_info_update` | 会话标题 | c2-cancel（`PowerShell Sleep And Create File`） |
| `current_mode_update` | 当前模式 | c1-accept-edits |
| `config_option_update` | 配置项（模型/思考级别） | c1-accept-edits |
| `available_commands_update` | 可用斜杠命令（单条约 106KB） | 每轮 1 条 |

证据：[real-e2e-2026-12-07.md](../evidence/p1c/real-e2e-2026-12-07.md)、[c2-cancel/updates.ndjson](../evidence/p1c/c2-cancel/updates.ndjson)、[c1-accept-edits/updates.ndjson](../evidence/p1c/c1-accept-edits/updates.ndjson)

### 2.2 事件是**增量到达**，不是末尾批量

`c2-cancel` 的时间线证明事件在执行过程中陆续到达：

- 0–8s：`session_info_update`、`agent_thought_chunk`、`tool_call`（`in_progress`）已到达；
- 8s：客户端发送 `session/cancel`；
- 取消后：同一工具收到 `tool_call_update`（`failed`），prompt 以 `stopReason=cancelled` 结束。

若事件是末尾批量，取消前不可能已看到 `in_progress` 的工具调用。证据：[c2-cancel/probe.stdout.txt](../evidence/p1c/c2-cancel/probe.stdout.txt)、[c2-cancel/result.json](../evidence/p1c/c2-cancel/result.json)

### 2.3 官方 provider 丢弃这些事件

`@deepseek-ai/dsh-subagent-acp` 只收集 `agent_message_chunk` 文本；工具/思考/用量不进入父会话（P0 源码核对与 ACP 探针交叉验证）。→ **可视化必须自持会话**，不能靠现有 provider。

### 2.4 DSH 前端扩展点可用

参考插件实测可用的客户端槽位：

| 槽位 | 用途 | 本项目用法 |
|---|---|---|
| `sidebar.panellist` | 左侧栏条目 | 「反重力」入口 |
| `main` | 主面板（key 需与 panellist id 一致） | 实时视图 |
| `conversation.input.left` | 输入框左侧 chip | 运行中指示（P1） |
| `conversation.composer.dock` | 输入框下方条 | 迷你状态 + 停止（P1） |

数据通道：宿主 `ctx.webServer.register({kind:'exact',path,handler})` + 客户端 `fetch`；仓库内已有 `text/event-stream` 先例（HMR），但本项目**尚未验证** SSE。

### 2.5 配额与登录态数据源可用

`agy usage --json`（2026-12-09 实测）返回结构化配额：

```json
{"command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","buckets":[
 {"id":"gemini-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":0.988,"reset_time":"2026-12-14T01:50:33Z"},
 {"id":"gemini-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":1,"reset_time":"2026-12-09T09:37:06Z"}]}]}}}
```

`agy models` 可判登录态（未登录返回 `Please sign in`）。

### 2.6 当前环境异常（阻断实时探针）

- agy 自更新 `1.5.25 → 1.5.27` 后，ACP 与 headless 均返回
  `Authentication required` / `Eligibility check failed: Your current account is not eligible for Antigravity. Verify your account to continue.`
- `agy models` 仍能列出模型；`agy usage --json` 与 `agy -p` 失败。
- 结论：账号层面需要你在浏览器完成验证，**不是代码问题**；本轮无法补新的到达时序测量。

---

## 3. 可行性判定（P0 门禁）

**判定：结构可行（已证实）；实时性「有条件成立」（时序证据为间接）；正式判定需一次带时间戳的真跑。**

> **2026-12-10 实测（agy 1.5.27，n=3 + 独立 n=2）**：结构可行成立；**「首事件 ≤2s」不达标（3297–4232ms，5/5 次冷启动）**；跨度 67–72%、tool 两帧、usage 递增均达标。
> **2026-12-12 用户裁决：采用 B 方案** —— 首事件判据修订为 **≤5s**，启动期 UI 明示「启动中（约 3–4s）」；稳态判据（跨度 ≥50%、tool ≥2 帧、非末尾批量）不变。
> 证据：[GATE.md](../evidence/p2/timing/GATE.md)、[timing/](../evidence/p2/timing/)。

## 3.1 2026-12-12 用户裁决记录

| 议题 | 选择 |
|---|---|
| O-1 门禁 | B：≤5s + 启动期提示 |
| DEC-006 观测面 | 签认 |
| 思考片段 | 默认不下发，按 run 显式开启 |
| P2 范围 | 全做（O-15/17/18/19） |
| 交付形态 | 本地 bundle 1.0.0 + GitHub（不发 npm） |
| G1 | 与 G3 一并签认 |

| 问题 | 判定 | 依据 |
|---|---|---|
| ACP 事件流是否包含可视化所需字段？ | **是** | §2.1 九类事件，含 tool 状态、思考、用量、标题、模式 |
| 事件是否增量到达？ | **是（间接证据）** | §2.2 取消前已收到 `in_progress`，取消后收到 `failed` |
| 是否能在不修改官方 provider 的前提下拿到？ | **能，但需自持 ACP 会话** | §2.3；探针 `scripts/phase0/acp-handshake.mjs` 已能独立驱动 |
| 官方 provider 能否直接透出？ | **不能** | 源码只取 `agent_message_chunk` |
| 前端能否实时消费？ | **待验证（P0-2）** | 槽位已验证；SSE 未验证，轮询可兜底 |
| 配额能否稳定获取？ | **能（带限流）** | `agy usage --json` 有结构化字段；需缓存+单飞 |

**P0 门禁判据（必须先跑通，否则降级）**：

- G0-1：一次真实任务中，首事件到达 ≤ 2s；事件跨度 ≥ 任务时长的 50%；`tool_call` 至少 2 帧（开始/结束）；无「全部事件集中在末尾 <500ms」。
- G0-2：`usage_update` 出现 ≥2 次且数值递增。
- G0-3：不修改官方 provider 即可获得上述事件（用现有探针）。
- 通过 → 进入 UI 实现；不通过 → 降级为「仅 run 级状态 + 最终文本 + 配额」的轻量面板（无工具时间线）。

---

## 4. 架构方案

```text
┌─ DSH Host（插件 index.js）───────────────────────────────┐
│  AcpRunner（自持 ACP 会话，spawn 官方 agy acp）           │
│    ├─ NDJSON 解析 → 归一化（message/thought/tool/usage）  │
│    ├─ 每 run 环形缓冲（2000 条 / 2MB，seq 单调）          │
│    └─ 脱敏裁剪（服务端，隐藏字段不下发）                   │
│  QuotaProbe（agy usage --json，TTL 300s，单飞）           │
│  只读路由：GET /antigravity/runs · /runs/:id?after=seq    │
│            GET /antigravity/runs/:id/events (SSE，可选)   │
│            GET /antigravity/quota                          │
└──────────────────────────┬───────────────────────────────┘
                           │ 同源 Cookie / Host 认证
┌──────────────────────────▼───────────────────────────────┐
│ 客户端 client.js（ctx.inject=['slots']）                  │
│  sidebar.panellist(id=antigravity) + main(key=antigravity)│
│  状态条 / 工具时间线 / 消息流 / 用量 / 配额 / 取消         │
└──────────────────────────────────────────────────────────┘
```

### 4.1 关键设计决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 事件来源 | 插件自建 ACP 客户端（不 fork provider） | 官方 provider 无可扩展点；fork 会牵动 G3 验收与供应链 |
| 与现有工具关系 | **双轨共存**：`subagent_antigravity` 保留（父会话文本），新增 `antigravity_live`（面板可视化） | 可回退；不改已签验收 |
| 传输 | 轮询为主（400ms 活跃 / 3s 空闲），SSE 作为 P1 增强 | 轮询已验证（参考插件 fetch 模式）；SSE 未验证 |
| 事件合并 | 120ms 窗口合并 chunk；`available_commands_update` 正文丢弃 | 实测单条 106KB，占整轮 96% |
| 思考默认 | **默认不下发**，按 run 显式开启 | 思考可能复述密钥/路径；安全基线 |
| 工具参数 | 默认折叠 + 服务端裁剪（命令只给 argv0/argc，文件内容不给） | `write_file.rawContent` 是整份文件正文 |
| 取消 | 面板可取消；映射 `session/cancel` → teardown | 与 C2 实测一致（cancelled/6ms/12s） |

### 4.2 数据模型（传输层）

```text
RunSummary { runId, acpSessionId, title, status, mode, model, usage{used,size}, startedAt, lastSeq, counters }
RunEvent  = message | thought | tool | usage | meta | lifecycle | notice
            （全部带 seq/t；tool 以 callId upsert）
```

### 4.3 多会话

P0：单面板 + run tab（≤3 并发）；P1：面板内左列表；P2：`sidebar.nav.tab` 整页清单。

---

## 5. 任务分解与优先级

> 顺序不可换：**P0-A 门禁未过，不写 UI**。

> **集成契约（2026-12-10 定）**：`redact(raw ACP frame)` 与 `normalize(frame)→events` 都吃原始帧，二者不能串联成两条链。采用 **normalize 先行（默认丢 raw）→ 事件级 egress 脱敏**（`redactNormalizedEvent`）。normalize 不是出口边界，路由下发前必须过事件级脱敏。

### P0 · 可行性门禁与最小闭环

| ID | 任务 | 产出 | 验收判据 | 依赖 |
|---|---|---|---|---|
| **O-1** | 事件时序探针 | `scripts/live/acp-live-probe.mjs`（记录每事件到达时间） | 满足 §3 G0-1/G0-2；归档 `docs/evidence/p2/timing/` | 账号可用 |
| **O-2** | 事件归一化 + 环缓冲 | `lib/acp/normalize.mjs`、`lib/runs/ring.mjs` | 单测：chunk 合并、tool upsert、丢最旧+gap、seq 单调 | **实现候选完成**（57 用例，见 `docs/evidence/p2/unit-tests.txt`） |
| **O-3** | 脱敏裁剪 | `lib/redact.mjs` | canary 不进 envelope；`redactions[]` 有记录；单测覆盖 path/command/content/thought | **实现候选完成**（32 用例；含事件级 `redactNormalizedEvent`） |
| **O-4** | 配额/登录探针 | `lib/quota.mjs` | `agy usage --json` 解析 5h/weekly + reset；TTL/单飞/失败降级为 `—`（不显示 0） | **实现候选完成**（18 用例；真实字段待账号恢复复核） |
| **O-5** | 宿主只读路由 | `index.js` 路由 | 无认证 401；`after=seq` 增量；`/quota` 返回缓存；POST → 405 | **实现候选完成**（20 路由用例；含出口脱敏） |
| **O-6** | 面板骨架 | `client.js`：`sidebar.panellist` + `main` | 左侧栏出现「反重力」；点击开面板；卸载无残留；深浅色正常 | **实现候选完成**（13 用例；GUI 未验） |
| **O-7** | 状态条 + 工具时间线 | 面板组件 | 真实 run 回放：1 个 callId 只 1 行、状态单向推进；用量显示正确 | **实现候选完成**（GUI 未验） |
| **O-8** | 消息流 + 思考折叠 | 面板组件 | 5 段 chunk 拼 1 条；HTML 不执行；思考默认隐藏 | **实现候选完成**（GUI 未验） |
| **O-9** | 取消 + 失败态 | 面板组件 | 取消 → `stopping` → `cancelled`；5 类 stage 文案 | **实现候选完成**；真实取消 177ms（runner 冒烟） |

**P0 完成定义**：从面板发起一次真实只读任务，能实时看到思考（可选开启）、工具状态流转、消息流、上下文用量，能取消并看到失败原因；无控制台错误。

### P1 · 日常可用

| ID | 任务 | 判据 |
|---|---|---|
| O-10 | `conversation.input.left` 运行 chip | 有 run 显示 ● 时长；无 run 不占位 | **实现候选完成** |
| O-11 | 多会话列表（左列表/右详情） | 3 并发不串流、切换不重拉 | **实现候选完成**（面板内列表；宿主无 `sidebar.nav.tab` 时降级） |
| O-12 | 配额面板（左侧栏或设置） | 5h/周余量 + 重置倒计时 + 采样时间；失败显示 `—` | **实现候选完成** |
| O-13 | SSE 传输 | 断线重连 + `after=seq` 补齐；失败降级轮询 | **实现候选完成**（宿主 SSE 12 用例；前端 27 用例；真实 GUI 未验） |
| O-14 | 失败 toast（`shell.overlay`） | 面板未开也能看到 | **实现候选完成**（无 overlay 时 DOM 降级） |

### P2 · 增值

| ID | 任务 |
|---|---|
| O-15 | `sidebar.nav.tab` 整页运行清单 | **实现候选完成**（宿主无该槽位时防御性空操作 + 面板内清单可用） |
| O-16 | 时间线筛选/搜索 | 未做（P2 可选，本轮未纳入） |
| O-17 | run 摘要落盘 + 重启恢复 | **实现候选完成**（原子写、`interrupted`、损坏容忍，19 用例） |
| O-18 | 导出运行记录（JSON/MD） | **实现候选完成**（不含 thought 正文/命令参数） |
| O-19 | 双语文案 | **实现候选完成**（`client/i18n.mjs` + 内置镜像，27 用例） |

---

## 6. 安全基线（必须同时满足）

1. **服务端裁剪**：隐藏字段根本不下发（不是前端 CSS 隐藏）。思考默认不下发；`write_file.Content` 永不显示；命令只给 argv0/argc/hash。
2. **复用 Host 认证**：路由挂 `ctx.webServer`，不自建 listener、不放 token 进 URL；只读 GET。
3. **UI 不参与权限决策**：不批准/拒绝 `request_permission`、不改 mode/permission/sandbox、不写文件、不回灌 agent；唯一控制是取消。
4. **配额单点**：只有宿主调用 `agy usage`，缓存 ≥300s + 单飞 + 熔断；失败显示 `—`，绝不显示 0。
5. **徽章不撒谎**：显示实际 `currentModeId`；`accept-edits`/`auto` 下明确警示「reject 不生效」；不得写「写入已阻断」。
6. **纯文本渲染**：不执行 HTML/Markdown；剥离控制符与双向字符。

---

## 7. 验收判据（摘）

| ID | 判据 |
|---|---|
| A-1 | 未认证请求可视化路由 → 401，无事件体 |
| A-2 | canary 埋入 thought/命令/文件内容 → envelope 内无明文 |
| A-3 | 同一 `toolCallId` 多帧 → UI 1 行、终态正确（用真实 ndjson 回放） |
| A-4 | 取消 → `cancelled`，无 agy 残留（排除 `--bg-updater`） |
| A-5 | 可视化路由 POST/PUT/DELETE → 405；工作区哈希不变 |
| A-6 | 配额失败 → `—`，无 0、无重试风暴 |
| A-7 | 30 分钟长 run 内存有界（≤2000 事件/2MB）+ `truncated` 标记 |

---

## 8. 风险与未验证

| ID | 风险/未验证 | 处置 |
|---|---|---|
| R1 | 事件增量时序仅间接证明；正式时序测量未做 | O-1 |
| R2 | 账号 eligibility 当前失败（浏览器验证后恢复） | 用户验证后复跑 |
| R3 | 思考内容含密钥/路径 | 默认不下发 |
| R4 | `--sandbox` 不限制越界写（已实测） | 徽章不承诺隔离；文档标注 |
| R5 | 官方 provider 无法透传事件 | 自持会话；双轨 |
| R6 | SSE 在非 loopback 可能被缓冲 | P1 再验证；先用轮询 |
| R7 | agy 频繁自更新（1.5.22→1.5.23→1.5.25→1.5.27） | 事件契约按 SDK 类型校验；未知字段忽略 |
| R8 | `available_commands_update` 106KB/轮 | 正文丢弃，只留计数 |
| R9 | 前端 bundle 不能 import 第三方库 | 只用 React.createElement + styles.insert |

---

## 9. 需要你确认（签认前）

1. **范围**：同意新增「只读观测面」，登记 DEC-006？（与 PLAN §11「不做 GUI」冲突，需你裁决）
2. **思考片段**：默认不下发、按 run 显式开启，是否接受？
3. **双轨**：保留 `subagent_antigravity`，新增 `antigravity_live` 作为可视化通道？
4. **配额位置**：左侧栏面板 还是 设置页（或两者）？
5. **SSE**：P0 只用轮询、P1 再加 SSE，是否接受？
6. **账号验证**：请在浏览器完成 agy 的 eligibility 验证，否则 O-1 无法执行。
7. **优先级**：认可 P0（O-1~O-9）→ P1 → P2 的顺序？

---

## 10. 当前状态

- 计划：本文件（draft）。
- 门禁：P0-A（事件时序）**未执行**——账号 eligibility 失败。
- 代码：**未实现**；仅登记 DEC-006 与本计划。
- 既有 G3：不受影响，仍为候选。
