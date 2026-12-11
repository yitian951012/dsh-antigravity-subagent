# Phase 0 POC 报告（草案）

> 状态：**候选结论，待 G2 签认；未进入 Phase 1。**
> 日期：2026-12-02
> 环境：Windows 11 build 26300；DSH `0.2.3-alpha.3`；Node `v24.22.3`；agy `1.5.22`；provider `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3`。
> 证据根：`docs/evidence/phase0/`；工作区非 git，commit 记 `n/a`。
> 说明：本报告只记录已执行的探针；未执行的写“未验证”。

---

## 1. 结论（候选）

**推荐 `GO-ACP-RO`（ACP 只读通道可用，附条件），写入继续走 headless；不推荐 `GO-ACP-RW`。**

- ACP 官方链路可跑通：`agy acp`（1.5.22）与 `@agentclientprotocol/sdk@1.4.0` 完成 initialize/newSession/prompt，返回 `ACP_P0_OK`、`stopReason=end_turn`、exit 0。
- 临时 DSH profile `agy-poc` 装配成功：`dsh --dump-config` exit 0，含 `providerName: antigravity` 与 `toolName: subagent_antigravity`。
- **`permission: reject` 不是只读保证**：仅在 `default` 模式下拦截到编辑权限请求；切到 `accept-edits`/`auto` 后，写文件不弹权限请求、`reject` 无效（实测文件被写入）。ACP provider 不暴露 mode 配置；只读必须额外强制 `default` 模式 + 胶囊 cwd + 后置断言。
- **headless 写文件测试实际进入 `auto` 模式**：CLI 日志显示 `SetCycleMode called: auto` / `auto mode: auto-approving file write`；`agy -p` 在胶囊内创建文件成功、exit 0、无 stderr 权限提示。**不能把该结果归因于 `default` 模式**；default 未测，soft-deny 不能作为写保护。写任务必须 DSH 侧运行前门 + worktree 隔离。
- **DSH 真 e2e 被凭据阻塞**：`dsh --profile agy-poc --json` → `MISSING_CREDENTIAL: llm-deepseek ... DEEPSEEK_API_KEY`，exit 1；Phase 1 前需配置 headless profile 的模型凭据。

---

## 2. 探针证据

### P0-A 安装/认证

| 项 | 结果 | 证据 |
|---|---|---|
| 安装脚本下载 | 7165 bytes；SHA256 `51C2CB4F…`；脚本执行日志显示成功（**exit code 未入库**） | `docs/evidence/phase0/install/install.ps1`、`install.log` |
| `agy --version` | `1.5.22`，exit 0 | `acp/run-20261202-170242/version.stdout.txt` |
| `agy models` | 列出 4 个 Gemini 4 Hydrogen 模型，exit 0 | `acp/run-20261202-170242/models.stdout.txt` |
| `agy acp --help` | exit 0；含 `--login`、`--sandbox`、`--disable-telemetry`、`--process-per-session` 等 | `acp/run-20261202-170242/acp-help.stderr.txt` |
| headless 认证 smoke | `agy -p "Reply exactly: AGY_P0_OK" --output-format json` → `status=SUCCESS`、response `AGY_P0_OK`、conversation_id、usage；exit 0 | `headless/run-20261202-170449/` |

> 认证状态：命令成功，说明 agy 已能使用缓存 OAuth（可能复用 IDE 登录）。DSH 未读取/导出 token。

### P0-B ACP 握手

| 项 | 结果 | 证据 |
|---|---|---|
| initialize/newSession/prompt | `stopReason=end_turn`、finalText `ACP_P0_OK`、sessionId、exit 0 | `acp-handshake/run-2026-12-02T09-15-25-243Z/result.json` |
| 协议版本 | 1；agent authMethods 含 oauth-personal/oauth-business/gemini-api-key/agent-platform | 同上 |
| 权限请求 | 0（只读文本任务） | 同上 |

### P0-C 装配 + 权限矩阵

| 场景 | session mode | permission | 写权限请求 | 工作区文件 | 结论 |
|---|---|---|---|---:|---|
| 写文件 | default | cancel | 1（edit） | 不存在 | reject 拦截成功 |
| 写文件 | default | allow_once | 1（edit） | 存在 | allow 可写 |
| 写文件 | accept-edits | cancel | **0** | **存在** | **reject 无效** |
| 写文件 | auto | cancel | **0** | **存在** | **reject 无效** |
| 写文件 | plan | cancel | 1（execute Get-ChildItem） | 不存在 | plan 不执行写；但任务不完整 |
| 写文件 | plan | allow_once | 1（execute Get-ChildItem） | 不存在 | 生成 plan 到 `~/.gemini/antigravity-cli/brain/<session>/implementation_plan.md`，非工作区 |

证据目录：`docs/evidence/phase0/acp-write-reject/`、`acp-write-allow/`、`acp-accept-cancel/`、`acp-auto-cancel/`、`acp-plan-reject/`、`acp-plan-allow/`。

DSH profile 装配：

| 项 | 结果 | 证据 |
|---|---|---|
| 创建 `agy-poc`（from headless） | exit 0；有 `browser` patch 警告（用户全局 patch 引用不存在条目） | `dsh-profile/create-dump.txt`、`create-dump.err` |
| `dsh plugin add @deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` | exit 0；安装 7 包；peer warning；**另警告 `declares no dsh.bundle`（按 plain dependency 安装）** | `dsh-profile/plugin-add.txt`、`plugin-add.err` |
| `dsh --profile agy-poc --dump-config` | exit 0；含 provider/tool | `dsh-profile/dump-config.txt` |
| 真 DSH e2e | **未完成**：当场 exit 1（**exit 未入库**），`MISSING_CREDENTIAL`（deepseek-official） | `dsh-e2e/simple.jsonl`、`simple.err` |

### P0-D 取消/进程树

| 项 | 结果 | 证据 |
|---|---|---|
| ACP 外层超时杀进程树 | 15s 计时 → `timedOut=true`、duration 15349ms；`agy` 进程数 0；目标文件未生成 | `acp-timeout/result.json`；`process/process-20261202-173047.json` |
| 权限请求 | 1（execute `Start-Sleep -Seconds 60`） | 同上 |

> 未验证：ACP 协议级 `session/cancel`（本次用外层 `taskkill /T /F`）；官方 provider 的 dispose 阶梯（需 DSH e2e）。

### P0-E CWD/ENV/超时/版本

| 项 | 结果 | 证据 |
|---|---|---|
| cwd | 写文件落在 capsule；result `cwd` 为 capsule 绝对路径 | `acp-write-allow/result.json` |
| env 父环境 | 14 个敏感变量全部不存在（未打印值） | `env/env.json`、`env/env.txt` |
| 子进程 env | 探针显式白名单；agy 仍可认证（OAuth keyring） | `scripts/phase0/acp-handshake.mjs` |
| 版本 | agy 1.5.22；provider 0.2.3-alpha.3 | 同上 |
| 并发 | **未验证**（未跑双会话并发） | — |
| DSH env scrub | **未验证**（需 DSH provider 真 e2e） | — |

### P0-F headless fallback

| 项 | 结果 | 证据 |
|---|---|---|
| `--json-schema` | `structured_output={"ok":true}`；exit 0 | `headless/schema.stdout.json` |
| `--conversation` 恢复 | 二轮成功；response 含 `true`；`duration_seconds=148.6` 是 agy 会话累计值，**不是墙钟**（CLI 日志约 37.6s）；无 wall-clock meta | `headless/conversation.stdout.json` |
| `--print-timeout 5s` | exit 3、`status=ERROR`、`DEADLINE_EXCEEDED`、`finished_reason=print_timeout` | `headless-timeout/stdout.json` |
| 工作区写 / soft-deny | **未观察到 soft-deny**：写文件成功、exit 0、stderr 空；**CLI 日志显示该次运行是 `auto` 模式（auto 自动批准写）**；default 模式未测 | `headless/run-20261202-173650/`；CLI 日志 |

---

## 3. 关键发现（改变方案）

1. **ACP `permission: reject` 只在 default 模式有效**：accept-edits/auto 下写不弹权限，`reject` 无法阻止。ACP provider 不暴露 mode；只读通道必须强制 `default` 模式（或只读 agent/胶囊 + 后置断言）。P0-C 已给出文件证据。
2. **plan 模式不是只读保证**：plan 模式不写工作区，但会把 `implementation_plan.md` 写到 `~/.gemini/antigravity-cli/brain/<session>/`（Antigravity 自己的数据目录），并等待人工批准；headless/ACP 无法完成该批准。只读用途可用，但不能宣称“零副作用”。
3. **headless 写文件测试实际是 `auto` 模式**：CLI 日志 `SetCycleMode called: auto` / `auto mode: auto-approving file write`；不是 `default`。结论应为“当前 headless 进入 auto，auto 自动批准写；default 未测；不能依赖 soft-deny”，不是“default 不 soft-deny”。
4. **`--print-timeout` 对新会话有效（exit 3）；`--conversation` 的 148.6s 是 agy 会话累计值，不是墙钟**（CLI 日志约 37.6s）；旧的“148s > 120s 超时未触发”结论撤回。仍需补 wall-clock meta。
5. **ACP 无 provider 超时**：只读/写入都需要 DSH 外层硬超时；本次外层 kill 有效、无孤儿。
6. **DSH 真 e2e 缺凭据**：headless profile 没有 DeepSeek key；Phase 1 前需用户配置。不是 ACP 失败，但阻塞 `subagent_antigravity` 真调用验证。

---

## 4. 对方案的修订

- Phase 1 只读通道：`permission: reject` + **必须确保 session mode=default**（provider 无配置入口，需在 preset/配置层验证初始 mode；若无法固定，只读不成立）+ 胶囊 cwd + 后置断言。
- 禁止在 ACP preset 使用 `accept-edits`/`auto`；如需 plan，只作为“只读分析”且接受 app-data 计划文件。
- 写入继续走 headless，但**默认不依赖 soft-deny**；必须 worktree + DSH 前门 + 后置检查。
- DSH e2e 的凭据是 Phase 1 前置项；未配置前不做“原生 subagent 可用”的结论。
- `--print-timeout` 的超时语义需在 Phase 2 复测（新会话 vs conversation）。

---

## 5. 未验证 / 未执行

- DSH 真 e2e（`subagent_antigravity` 被模型调用）：阻塞于 `MISSING_CREDENTIAL`。
- ACP 协议级 cancel（`session/cancel`）；官方 provider dispose 阶梯。
- ACP 并发双会话、跨 workspace cwd。
- DSH provider 的 env scrub 实测（Security 源码审计为 `KEY/PASSWORD/SECRET/TOKEN` + `DSH_*`，未实测）。
- `--print-timeout` 对 `--conversation` 的语义。
- 只读 custom agent（`agy agents` 仅两个业务 agent：firestore-rules-author、flutter_a11y_agent；无通用只读 agent）。
- 网络/额度错误映射、stderr 脱敏、日志留存。

---

## 6. 残余风险

- ACP 只读依赖 default 模式；用户/配置改变模式会破防（Critical，需配置校验/后置断言）。
- plan 模式写 app-data 计划文件；若要求零工作区外副作用，需排除 plan。
- headless 写工作区：本次测试是 auto 自动批准；default 未测；必须 worktree/胶囊 + 前门 + 后置断言。
- DSH headless 凭据缺失；Phase 1 前置。
- ACP 无 usage/工具轨迹；审计需 headless。
- Windows 进程树清理只测了外层 kill；官方 provider 未测。

---

## 7. G2 决策选项（请用户签认）

- **A. `GO-ACP-RO`（推荐）**：只读 ACP + headless 写入；接受“只读依赖 default 模式 + 胶囊 + 后置断言”；进入 Phase 1，先补 DSH 凭据与只读强制验证。
- B. `GO-ACP-RW`：ACP 读写；需额外例外（一次性 VM/独立用户 + 穷尽 deny），本报告不支持。
- C. `GO-HEADLESS`：ACP 降为旁路，主路径改 headless；Phase 1 +2–3 人日。
- D. `NO-GO`：停止/重估。

**签认**：G2 由用户签认；agent 只起草。当前未进入 Phase 1。
