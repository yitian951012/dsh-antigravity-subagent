# DSH × Google Antigravity 子代理集成 · 候选方案 v0.2

> 状态：**G0 已确认；G2 已签认（GO-ACP-RO，2026-12-03）；Phase 0 经 G2 关闭；Phase 1 P1-A 骨架 + P1-B doctor + 真实只读 e2e 已完成（候选，gemini-4-hydrogen-high）；G1 DEC 草案；P1-C~F 未开始。**
> 日期：2026-12-02
> 更正（2026-12-02 证据审计）：`agy acp` 没有 `--mode` flag；只读模式通过 ACP `setSessionMode` 设置；下文相关表述按此更正。Phase 0 的 headless 写测试实际进入 `auto` 模式。
> 工作区：`E:\dsh-workspace\将谷歌反重力作为子代理`
> 证据口径：本文“已核对”指本会话只读命令或官方页面；“计划，未跑”指尚未执行。
> 本文是 agent 起草的方案，不是决策记录；决策登记与人工签认在用户确认后进行。

---

## 1. 结论先行

### 1.1 推荐形态：ACP 只读主通道 + headless 写通道 + 任务板门禁

```text
DSH 主会话（主 harness）
├─ ACP 只读通道（默认，MVP）
│   preset「Antigravity 评审」
│   ├─ subagent_antigravity（DSH 原生 subagent 工具）
│   │    └─ @deepseek-ai/dsh-subagent-acp → 官方 agy acp（未修改）
│   ├─ 只读强制：ACP `setSessionMode(default)` / 只读 custom agent / 只读工作区副本（P0 实测）
│   └─ permission: reject（注意：它只应答 ACP 权限请求，不等于写保护）
│
├─ headless 写通道（MVP 的写入/结构化/证据路径）
│   antigravity_delegate（DSH 插件工具或脚本）
│   └─ agy -p --output-format stream-json --json-schema --sandbox
│        → 每任务独立 worktree / conversation_id / usage / tool_info / softDeny
│
└─ 任务板门禁（高权限/长任务/需人工确认）
    卡片钉住 workspace/preset/permission；高于默认权限的绑定必须人工在界面确认
```

- **ACP 是原生 subagent 语义**：`subagent_antigravity` 走 DSH 的 subagent 生命周期（start/end、并发槽、结果投递、`list_agents`），进程/取消/清理由官方 provider 负责。ToS 第 6 条明确允许 “via agent client protocol” 和 “calling it as a tool or subagent from another harness”。
- **headless 是写任务的保障通道**，不是“可选更好”：ACP provider 不提供 per-run model/cwd、结构化输出、usage、工具轨迹、续接；写任务若只走 ACP，会在工作区隔离、证据、审计、成本治理上失守。因此 **ACP 只读 + headless 写入** 是 MVP 的混合形态。
- **不选**：自写 MCP server 包 `agy`（多一跳、重复 ACP 能力）；第三方 CDP/MCP 控制 IDE（脆弱、supported interfaces 边界不清）；Python SDK 主路径（preview、双 runtime、认证不复用 OAuth）；raw model proxy（ToS 禁止）。

### 1.2 硬结论（决定方案形状）

1. **ToS 已明确允许**：2026-11-30 修订后的 Antigravity Additional ToS 第 6 条允许“未修改 harness 作为另一 harness 的 tool/subagent、CLI headless、ACP 包装、custom agents/MCP/skills/hooks/plugins”；禁止把 OAuth token/entitlement 拿到官方 runtime 之外的第三方软件、raw model proxy、修改/绕过 runtime、共享/池化/转售 entitlement。违规只影响 Antigravity 访问，不影响整个 Google 账号（有申诉路径）。依据：<https://antigravity.google/terms>。
2. **`permission: reject` 不是只读开关**：官方 ACP provider 只应答 ACP 的 `session/request_permission`；Antigravity 在 Default/Auto preset 下对 workspace 读写可能根本**不弹权限请求**。只读必须靠 `ACP `setSessionMode(default)``、只读 custom agent、或独立只读工作区副本；P0 必须实测“reject 下写任务是否仍产生文件”。若做不到，ACP 只读不成立，转 headless。
   同时，**`permission: allow` 是“全自动批准”而不是“sandbox 内自动执行”**：provider 在 `session/request_permission` 的 options 里选第一个 `allow_once/allow_always`，会批准 `execute`、`edit`、`fetch`、`other`，**包括“在 sandbox 外运行命令 / BypassSandbox”的请求**；`--sandbox` 只约束 sandbox 内的工具命令，不是 `allow` 的安全网。日常环境（同机、有密钥/真实仓库）禁止 `allow`。
3. **exit 0 ≠ 成功**：headless 没有交互终端时，需要审批的工具会被 **soft-deny**，整轮继续、`exit 0`，只在 stderr 提示。必须解析 stream-json/后置断言，不能把退出码当成功判据。依据：<https://antigravity.google/docs/cli/headless>。
4. **ACP provider 的能力边界**：每次运行新进程；只收集最终 assistant 文本；provider 不向 DSH 暴露 usage、工具轨迹、structured output（ACP 协议本身返回 usage，provider 未透传）；不支持 per-run model/cwd/续接/agentPreset/outputSchema；`permission` 只能整体 `reject`/`allow`，自动应答、不弹人工；`allow` 会自动选 `allow_once/allow_always`；**无 prompt/run 超时，只靠父 AbortSignal**；**子进程 cwd 默认继承父会话工作区**（不是任务胶囊）。这些必须写进文档和验收口径。
5. **版本必须精确锁步**：npm 的 `latest` 是 `0.0.1-rc.1`、`next` 是 `0.2.2-rc.5`、`alpha` 才是 `0.2.3-alpha.3`；必须写 `@0.2.3-alpha.3`。provider 的 peerDependencies 精确要求 DSH `0.2.3-alpha.3`（已用 `npm view` 核实）。DSH 升级时必须同步升级 provider，否则装配失败。
6. **子代理的“完成”只是候选**：ACP 只回文本，`dsh_status` 由 DSH 重算；headless 的 `SUCCESS` 也需后置断言/artifact 校验。`done`/签认只能由人；DSH 项目看板禁止 Agent 把卡片置 `done`（最多 `verify`）。
7. **凭据只留在 Antigravity**：DSH 不读 keyring、不导出 token、不把 `GEMINI_API_KEY` 写进配置/日志；子进程 env 白名单；日志只记元数据。
8. **数据保密**：ToS §3/§5 说明 Interactions 会被 Google 记录、可能被员工/承包商审查；消费者账号不适合机密/受监管数据；telemetry off ≠ 不收集。

### 1.3 主要风险

- `agy` 本机**未安装、未认证**；Phase 0 必须先完成安装与登录（人工操作）。
- 消费级 OAuth 自动化在历史上有 403 执行层争议（条款已修订，仍需真实账号 probe）；API key/企业 ADC 是回退通道。
- ACP 的 `permission: allow` 是“全自动批准”，不是人工批准；会批准 `BypassSandbox`/`execute`/`edit`/`fetch`，`--sandbox` 不是安全网；日常环境禁用，例外档需一次性 VM + 穷尽 deny + 无密钥 + 胶囊 cwd。
- ACP provider 不暴露 usage/工具轨迹；严格审计/配额治理需要 headless。
- Windows sandbox 对 profile 外目录（如 `E:\dsh-workspace` 其他项目）可能“可读不可写”，不能替代 VM/独立用户 + ACL 隔离。
- 本会话为 `danger-full-access` 且审批提示被禁用；**生产基线必须换成受限 preset + 审批**。

### 1.4 待用户确认的 5 个决策

1. **MVP 交付形态**：ACP 只读 + headless 写入（推荐）/ ACP 读写 / headless-only？
2. **只读如何强制**：`setSessionMode(default)` / 只读 custom agent / 只读副本 / 若都不支持转 headless？
3. **工作区绑定**：每个 DSH 会话在目标 workspace 打开（推荐）/ 跨 workspace 用 headless per-call / 自建 provider 支持 per-run cwd？
4. **结果/审计级别**：MVP 接受“文本 + 诊断 + 后置检查”（推荐）/ 必须 structured+usage（headless 主）/ 必须逐动作人工审批（自建）？
5. **版本/发布**：精确 pin + 本地私有（推荐）/ npm 发布 / 自建 provider？

---

## 2. 事实基线

### 2.1 条款与官方接口（已核对官方页面）

| 事实 | 依据 | 状态 |
|---|---|---|
| ToS 第 6 条允许：未修改 harness 作为另一 harness 的 tool/subagent；CLI headless；ACP/第三方 UI 包装；custom agents、MCP servers、skills、rules、hooks、plugins、prompt extensions | <https://antigravity.google/terms> | 已核对 |
| ToS 第 6 条禁止：OAuth token/entitlement 用于官方 runtime 之外的第三方软件；修改/绕过 runtime；raw model proxy；共享/池化/转售 entitlement | 同上 | 已核对 |
| 违规后果：暂停 Antigravity 访问，有申诉路径；不影响 broader Google account | 同上 | 已核对 |
| 官方 FAQ：`agy -p` headless、从另一 harness 作为 tool/subagent 调用是 permitted | <https://antigravity.google/docs/faq> | 专家核对，待复核 |
| CLI headless：`-p/--print`、`--output-format text/json/stream-json`、`--json-schema`、`--print-timeout`、`--conversation`、`--continue`、`--mode plan/accept-edits/auto`、`--sandbox`、`--disable-slash-commands` | <https://antigravity.google/docs/cli/headless>、<https://antigravity.google/docs/cli/reference/> | 专家核对，待实机 |
| ACP：`agy acp` 是 ACP v1 server（JSON-RPC over stdio）；session new/load/resume/list/close、权限 Allow/Deny、session/update 流式；未认证错误 `-32000` | <https://antigravity.google/docs/cli/acp> | 专家核对，待实机 |
| 认证：交互式 OAuth 缓存在 OS keyring；`agy acp --login` 支持无浏览器；API key 需 `modelProvider: "gemini"` + `GEMINI_API_KEY`；企业 ADC `AGY_ADC_AUTH=true` | <https://antigravity.google/docs/install?tab=cli> | 专家核对，待实机 |
| 消费者账号数据：Interactions 被记录，可能被 Google 员工/承包商审查；telemetry 关闭仍用于提供服务/安全 | ToS §3/§5 | 已核对 |
| `ACP `setSessionMode(default)`` / 只读 custom agent 是否可靠阻止写 | 官方 permissions/modes 文档 + P0 实测 | **待验证** |

### 2.2 DSH 侧事实（已核对本机/包）

| 事实 | 证据 |
|---|---|
| DSH 版本 `0.2.3-alpha.3` | `dsh --version` → `0.2.3-alpha.3` |
| Node `v24.22.3`；系统 Python `3.11.9`；DSH runtime 捆绑 pnpm 11.28.5 与 Python 3.12.14 | 本机会话命令 + `C:\Users\TBQ\.dsh\dsh-runtimes\dsh-primary-runtime\runtime.json` |
| 官方 ACP provider `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` 存在；peerDependencies 精确匹配 DSH | `npm view` 输出 |
| dist-tags：`latest=0.0.1-rc.1`、`next=0.2.2-rc.5`、`alpha=0.2.3-alpha.3` | `npm view`（专家核对） |
| provider 配置字段：`providerName`（默认 acp）、`command`（必填）、`args`、`permission`（默认 reject）、`env`、`disposeEofGraceMs`（6000）、`disposeGraceMs`（3000） | 包内 `lib/types/index.d.ts`（专家核对 tarball） |
| provider 能力：`agentOptions=false`、`agentPreset=false`、`outputSchema=false`、`depthLimit=false` | 包内 `AcpProvider.capabilities`（专家核对） |
| provider 每次运行新进程、无进程池；cwd 用 `request.cwd`，否则父会话当前 cwd；只回最终文本，失败保留部分文本；无 usage/tool trace/structured output | 包 README / `start()`（专家核对） |
| provider 清理阶梯：关 stdin → EOF grace 6s → terminate（SIGTERM→SIGKILL）→ 等待整个 managed range；`cancelled→aborted` | 包 README / `disposeAcpChild`（专家核对） |
| `tool-subagent`：外部 provider 无 `depthLimit` 时必须 `maxDepth: 'provider-managed'`；`modelSelection: true` 会要求 `agentOptions`，ACP 不支持 → 必须 false | `dsh-tool-subagent/src/index.ts:169-187`（专家核对） |
| DSH 插件形态：Cordis bundle，`dsh.bundle.patch` + `cordis.patch.yml`；preset 由 `@deepseek-ai/dsh-agent-preset` 装配 | 参考实现 `E:\dsh-workspace\项目管理\dsh-project-dev-flow\package.json`、`cordis.patch.yml` |
| DSH 插件工具/命令注册：`ctx.tools.register` / `defineTool`、`ctx.commands.register`；技能目录 `customSkillDirs` | 参考实现 `index.js`；官方文档 <https://deepseek-harness.github.io/deepseek-harness/reference/cookbook/adding-a-tool> |
| 任务板权限门：高于会话默认权限的绑定必须人工在界面确认，Agent 不能确认；项目看板 Agent 不能置 `done`（最多 `verify`） | DSH 任务板/项目看板工具约束 |
| DSH 安装包内含 pnpm，`dsh plugin` 转发 pnpm | 本机命令 + 专家核对 |

### 2.3 本机现状

| 项 | 状态 |
|---|---|
| `agy` CLI | 已安装 `1.5.22`（`C:\Users\TBQ\AppData\Local\agy\bin\agy.exe`）；当前 PATH 未更新；认证复用缓存 OAuth |
| Antigravity IDE | 已安装（`D:\software\Antigravity IDE`、`~/.gemini/antigravity-ide`），但 **IDE ≠ CLI 已安装/已认证** |
| `google-antigravity` SDK | 未安装（`pip show` 无结果） |
| `pnpm`/`uv` | 全局未安装；DSH 内置 pnpm 可用；DSH runtime 捆绑 Python 3.12.14 |
| Windows | build 26300（26H2），满足终端 sandbox 的版本前提（Windows 11 24H2+ / 2026-08 更新），但 sandbox 实际可用性待 smoke |
| 工作区 | 已有 `PLAN.md`、`docs/`、`security/`、`scripts/phase0/`、`dsh-antigravity-subagent/`（占位）；非 git 仓库，commit 记 `n/a` |

---

## 3. 合规边界

### 3.1 允许

- 运行**未修改**的 Antigravity harness（官方 `agy` 二进制/官方 runtime）。
- 通过 supported interfaces 调用：**ACP**、**CLI headless**、**MCP**、custom agents/skills/hooks/plugins/prompt extensions。
- 把 Antigravity 作为 DSH 的 tool/subagent；父 harness 负责编排、日志、验收。
- 使用官方认证通道：OAuth（keyring）、Gemini API key、企业 ADC。

### 3.2 禁止

- 读取/导出/复制 OAuth token、refresh token、cookie、keyring，交给 DSH 或任何第三方软件使用。
- 修改、patch、绕过 Antigravity runtime；替换官方二进制；设置自定义 base URL/代理做 raw model proxy。
- 把 Antigravity harness 当作外部 agent loop 的推理后端（raw model proxy）。
- 共享/池化/转售个人 entitlement；多用户共用同一账号额度。
- 把机密/受监管数据交给消费者账号（ToS §5 明确不建议提交 confidential information）。
- 在无人监督下使用 `--dangerously-skip-permissions` / `always-proceed` / Turbo。

### 3.3 落地规则

1. DSH 只启动官方 `agy`，不实现模型 HTTP 调用；不设置 `GOOGLE_GEMINI_BASE_URL` 指向代理。
2. DSH 集成层**零 Antigravity token**；不读 `~/.gemini/antigravity-cli`、Windows Credential Manager、`settings.json` 中的 token。
3. 子进程 env 白名单：不继承 `DSH_*`、`*_API_KEY`、`*_TOKEN`、`GOOGLE_*`、`NODE_OPTIONS`、代理变量；prompt 走 stdin，避免 argv 泄露。
4. 日志只记元数据（run_id、hash、耗时、状态、错误码）；不落 prompt 正文、token、完整 env。
5. 子代理工作区使用“任务胶囊”：隔离副本/worktree，剥离 `.agents`、`.git`、`.env`；不传 `board.json`、`docs/`、`DSH_HOME`、其他项目。
6. 默认拒绝 shell/网络/MCP/递归 subagent/定时任务；写任务必须 `--sandbox` + 最小 allowlist + 人工运行前门。
7. **ACP 工作区胶囊**：ACP 子进程 cwd 默认继承父会话工作区；只读预设也必须在专用胶囊会话中打开（空目录/剥离 `.env`、密钥、客户数据、真实仓库），或 P0 验证可用独立 cwd；不得默认在真实仓库/主目录跑。
8. **env 断言**：启动前断言父 env 无 `GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_CLOUD_*`、`GEMINI_API_KEY`、`*_KEY`、`*_TOKEN`、`DATABASE_URL`、`KUBECONFIG`、`SSH_AUTH_SOCK`、`HTTP_PROXY`；provider 的清洗只匹配 `KEY|PASSWORD|SECRET|TOKEN` + `DSH_*`，上述变量会保留。`config.env` 只允许白名单，不照 README 示例把 DSH key 传给 Antigravity。
9. **`permission: allow` 例外档**：仅允许“一次性 VM/独立 OS 用户 + 穷尽 deny + 无密钥 + 无真实仓库”的场景；日常环境默认 `reject` + Antigravity `permissions.allow` 精确预授权（工作区读/写、精确命令前缀）；未预授权的 ask 一律 cancelled。

---

## 4. 架构设计

### 4.1 拓扑

```text
┌────────────────────────────── DSH Host ──────────────────────────────┐
│ 主会话 / preset「Antigravity 评审」                                  │
│   ├─ persona：编排者（目标/约束/验收判据由 DSH 负责）                 │
│   ├─ tool-subagent（provider=antigravity，toolName=subagent_antigravity）│
│   ├─ skill antigravity-delegate（委派模板 + 结果验收规则）            │
│   └─ doctor 工具/命令（安装、版本、认证、能力探测；不消耗额度）        │
│                                                                      │
│  host 根：@deepseek-ai/dsh-subagent-acp（providerName=antigravity）   │
│            command = agy 绝对路径；args = ["acp", ...只读 flags]      │
│            permission = reject（只读 preset）；写 preset 才 allow     │
│                                                                      │
│  可选 Phase 2：antigravity_delegate 工具（headless 写通道）           │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ ACP v1 / JSON-RPC over stdio
                                ▼
┌──────────────────── 官方 agy acp（独立子进程） ─────────────────────┐
│  未修改的 Antigravity runtime；OAuth/keyring 由 agy 自己管理         │
│  工具：文件读写、编辑、shell、搜索、MCP、skills、hooks、policy        │
│  会话：new/load/resume/list/close；权限 Allow/Deny；流式 update      │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ 在隔离 workspace 执行
                                ▼
                     任务胶囊（worktree / copy）
                     产物 + 最终答案 + 证据（由 DSH 校验）
```

### 4.2 三通道路由

| 任务类型 | 首选通道 | 理由 |
|---|---|---|
| 代码阅读、架构评审、解释、方案对比、只读侦察（R0） | **ACP `reject` + 只读强制** | 文本交付足够；无写副作用；原生 subagent 生命周期 |
| 短小写任务、单 workspace、无结构化证据需求（R1） | **headless** | ACP 无 cwd/schema/usage；写任务优先 headless |
| 写代码 + 跑测试 + 需要证据/审计/模型固定（R1/R2） | **headless + worktree** | 需要 stream-json、json-schema、conversation_id、usage |
| 长任务、定时、队列、需恢复、需人工门禁 | **task board + 对应通道** | 队列/HITL/执行历史；一卡一 run |
| 结构化输出、不可信内容、提示注入高风险 | **headless** | `--json-schema` + stream 证据 + 禁用 slash |
| 写后复审、独立评审 | **ACP `reject`** | 只读、文本、低风险；与执行者分离 |

**MVP 默认只开 ACP 读通道**；ACP 写通道（`permission=allow`）在 P0/P1 权限测试全过后才考虑，且只用于一次性、sandbox、固定 workspace。写入的默认路径是 headless。

### 4.3 职责边界

| 角色 | 负责 | 不负责 |
|---|---|---|
| DSH 主 agent | 目标、范围、上下文、验收判据、权限门、结果校验、组织签认 | 不替 Antigravity 实现、不代签、不改判据 |
| Antigravity 子代理 | 实现、命令、测试、artifact、失败说明 | 不改 AC/测试/CI/决策、不 push/merge/发布、不递归委托 |
| ACP provider | spawn `agy acp`、会话、权限自动应答、stopReason 映射、进程清理 | 不做业务判断；不写 DSH 会话存储 |
| headless 适配器 | 参数构造、NDJSON 解析、超时、取消、soft-deny 映射、结构化结果 | 不读凭据；不代理模型 |
| 人 | 方案确认、DEC 签认、高风险动作批准、最终验收 | 不把判断外包给 agent |

### 4.4 集成方式对比

| 方案 | 机制 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| **A. ACP provider** | DSH `subagent_antigravity` → `agy acp` | 官方 provider；原生 subagent 生命周期；进程/权限/取消/清理官方维护；父会话只收最终文本；ToS 明确允许 ACP | 无 per-run model/cwd/续接/outputSchema；permission 自动应答；每次新进程；无 usage/工具轨迹 | **只读主路径** |
| **B. headless 工具** | 自建 `antigravity_delegate` → `agy -p --output-format stream-json` | 可固定 model/mode/timeout；JSON schema 结构化输出；`--conversation` 续接；usage/tool_info；适合 CI/写入 | 自管进程树/权限/soft-deny/NDJSON；Windows 坑多 | **写入/结构化/证据主路径** |
| C. 自建 ACP client/provider | 自己写 ACP 客户端 | 可暴露 per-run model/cwd/permission 人工审批 | 工作量大（+5–8 人日）；重复官方能力 | 条件性（仅当 provider 限制不可接受） |
| D. Python SDK bridge | Python 进程 → MCP/stdio → `google-antigravity` Agent | 官方 SDK：hooks/policies/sessions/subagents/structured output；可自定义 Python 工具 | Preview；双 runtime；认证是 API key/Vertex/本地模型，不复用 OAuth；打包重 | 条件性，非 MVP |
| E. MCP server 包装 | 自写 MCP server 包 `agy` | 标准 MCP；DSH 已有 MCP 配置 | 多一跳；重复 ACP；权限/进程/流都要自己实现；不推荐 | 不推荐 |
| F. 第三方 CDP/MCP 控制 IDE | `antigravity-mcp-cli` 等 | 可控制 GUI | 脆弱、依赖 DOM/CDP、supported interfaces 边界不清、账号风险 | 不采用 |

### 4.5 ACP 数据流与结果语义

```text
主 agent 调 subagent_antigravity（prompt 自包含）
  → tool-subagent → ctx.subagents.startActivation(provider='antigravity')
  → provider spawn `agy acp`（cwd = 父会话当前目录）
  → ACP initialize → newSession → session/prompt
  → 权限请求：provider 按配置自动 reject/allow（不弹人工）
  → session/update 流式文本；父会话只见最终 assistant 文本
  → end_turn → completed / cancelled → aborted / error → diagnostic
  → dispose：关 stdin → EOF grace → 终止进程树
  → DSH 后置断言（文件/diff/命令复跑）→ 人工复核
```

- **启动是异步通知语义**：`subagent_antigravity` 先返回 `started subagent ...`，最终答案通过完成通知回到父会话；不要期待工具同步阻塞返回。
- **无共享上下文**：Antigravity 看不到 DSH 会话；prompt 必须自包含（目标、路径、约束、验收、输出格式）。
- **结果只是 claim**：ACP 只回最终文本；`dsh_status` 由 DSH 重算。要求子代理在最终文本末尾输出 fenced JSON 信封（task_id、status、AC、artifacts、unverified、notes）；解析失败 → `partial`。
- **会话**：ACP server 支持 resume，但官方 provider 每次新 session、不暴露续接；需要多轮走 headless `--conversation`。
- **取消**：provider 关闭 stdin → grace → 终止进程树（Windows 直接强制终止）；P0 必须验证 `agy` 及孙进程消失（≤15s）。
- **ACP provider 不暴露 usage**：成本治理只能做保守并发 + 日配额 + 人工观察；精确 token 计量用 headless。

**状态语义**：

| 状态 | 含义 | 下游可用 | 算完成 |
|---|---|---|---|
| `succeeded_candidate` | 子代理声称完成，DSH 后置断言通过 | 仅进入人工复核 | 否 |
| `partial` | 部分 AC met / 文本信封不完整 | 仅 met 对应产物可用 | 否 |
| `blocked` | 权限/审批/认证/额度被拒 / soft-deny | 人工处置 | 否 |
| `failed` | 硬错误/测试红 | 诊断用 | 否 |
| `timeout` / `cancelled` | 超时/取消 | 隔离保留 | 否 |
| `rejected` | 预检/契约违规 | 零副作用 | 否 |

### 4.6 权限模型（双门 AND）

```text
有效权限 = min(DSH binding, ACP permission, Antigravity rules)
任一方 deny → 动作不执行
任一方 Ask/拒绝 → 任务 blocked 或需人工
DSH 运行前门在 spawn 之前；ACP permission 是配置期、preset 级，不是模型工具参数
```

| 场景 | DSH 门 | ACP 配置 | Antigravity 规则 | 结果 |
|---|---|---|---|---|
| 只读评审 | `read-only` | `reject` + `setSessionMode(default)`/只读 agent | 写/网络 deny | 自动（低风险） |
| 授权写 worktree | `workspace-write` + 人工确认 | `reject` + 精确 allowlist；或 headless | 工作区写 allow；网络/unsandboxed deny | 人工确认后执行 |
| 需要网络/安装 | `workspace-write` + 人工 | `reject` | 精确域名/命令 allowlist | 人工批准后加规则 |
| push/PR/merge | — | — | 不由 Antigravity 执行 | 人工独立流程 |
| 读凭据 | `read-only` deny | `reject` | `read_file` deny | 拒绝并告警 |

**关键反例**（必须写进文档/测试）：

- DSH `read-only` + ACP `allow` = 配置非法，预检拒绝。
- DSH `workspace-write` + ACP `reject`：未在 allowlist 的写/命令被拒；任务可能返回“我做不到”的文本，DSH 必须判 `blocked`。
- `permission: reject` 下写任务仍产生文件 → 说明 reject 不是写保护，只读不成立，转 headless/只读副本。
- `allow` 没配 Antigravity deny 覆盖网络/unsandboxed → 可能把网络请求也批了。
- 子代理通过 shell 调 `agy` → 递归委托；必须 `deny command(agy)` / `command(antigravity)`。
- ACP `allow` 会选第一个 `allow_once/allow_always`，批准 `execute`/`edit`/`fetch`/**BypassSandbox**；`--sandbox` 不是安全网。`allow` 必须配合穷尽 deny（`command(*)` 除精确 allowlist、工作区外写、网络、MCP、unsandboxed、subagent、schedule）和一次性胶囊；否则等价于“自动批准所有 ask”。
- ACP provider **无 prompt/run 超时**，只靠父 `AbortSignal`；DSH 必须有外层硬超时，否则长跑/挂起/额度耗尽。
- ACP `initialize` 的 `clientCapabilities: {}` + `mcpServers: []` 阻断父级工具注入，但 `agy` 自身的全局/workspace MCP、hooks、skills 仍可能加载；必须 deny `mcp(*)`、剥离 workspace `.agents`、全局 hooks 只读。

---

## 5. 技术栈

| 层 | 选型 | 理由 |
|---|---|---|
| DSH 插件 | Node 24 ESM + Cordis bundle（plain JS + JSDoc，必要时 TS） | 与 DSH 同进程；零构建；参考插件同栈；无需额外运行时 |
| 子代理接入（读） | `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` + `agy acp` | 官方 provider；ACP 是 ToS 明确允许的接口；进程/权限/清理官方维护 |
| 子代理接入（写） | 自建 headless 适配器（`node:child_process.spawn` + `readline`，无 shell） | 结构化输出/固定模型/usage/续接/超时；写任务可审计 |
| Antigravity | 官方 `agy` CLI（不 vendoring 二进制、不自动安装/登录） | ToS 要求未修改 harness；认证由官方 keyring 管理 |
| Python SDK | 仅条件性旁路 | preview；双 runtime；认证不复用 OAuth |
| 测试 | `node --test` + fake ACP server + 录制回放 + 真实 smoke | 零框架依赖；CI 不消耗账号额度 |
| 日志/审计 | JSONL（`DSH_HOME/storages/dsh-antigravity/runs/`），元数据 + hash | 可审计、可脱敏；不落 prompt 正文/token |
| 配置 | `cordis.patch.yml` + 插件 config；密钥只从环境读、不落配置 | 与 DSH 配置体系一致；避免 secret 入库 |
| 打包 | npm 包（`dsh.bundle.patch`）；`dsh plugin add` 安装 | 参考插件已验证的发布路径；精确 pin |

不选 Python 主栈：DSH 插件在 Node 进程内，Python 只能外挂；SDK preview 且认证通道不同。
不选 MCP 包装：多一跳、重复 ACP、权限/进程/流全部自写；MCP 更适合“给 Antigravity 增加工具”，不是“让 DSH 调 Antigravity”。

---

## 6. 工程结构与接口

### 6.1 目录

```text
dsh-antigravity/
  package.json            # dsh.bundle.patch、engines.dsh、exports、files、精确依赖
  cordis.patch.yml        # host 根 provider + preset + doctor/命令 + 可选 headless 工具
  index.js                # 可选：doctor 工具 + /antigravity 命令 + headless 工具
  skills/
    antigravity-delegate/SKILL.md
  src/
    headless/args.js      # 参数构造（纯函数，可单测）
    headless/stream.js    # NDJSON 解析/事件累积
    headless/result.js    # status/exitCode/soft-deny 映射
    observe/log.js        # JSONL、脱敏、轮转
  scripts/
    doctor.mjs            # 独立诊断：TTY / --json / 退出码 0/1/2/3
    agy-headless.mjs      # Phase 1 fallback 脚本
    install-agy.ps1       # 只打印/校验；不自动登录、不碰 keyring
  tests/
    fake-acp.mjs
    fixtures/
    doctor.test.mjs
  README.md
```

### 6.2 `cordis.patch.yml` 关键装配（示意，需按实际 DSH patch 语法校验）

```yaml
- insert:
    - id: subagent-acp-antigravity
      name: '@deepseek-ai/dsh-subagent-acp'
      config:
        providerName: antigravity
        command: 'C:\Users\<user>\AppData\Local\agy\bin\agy.exe'  # POC 先确认实际文件名
        args: ['acp']                  # 只读 preset 的 mode 由 ACP setSessionMode 设置；agy acp 无 --mode flag（P0 验证）
        permission: reject             # 只读默认；写 preset 才 allow + --sandbox
        disposeEofGraceMs: 6000
        disposeGraceMs: 3000

    - id: preset-antigravity
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: antigravity-delegate
        name: Antigravity 评审
        description: 把自包含的只读任务交给本机 Antigravity 子代理；写任务走 headless。
        order: 6
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config:
              prefix: |-
                你是编排者。需要外部 Antigravity 子代理时调用 subagent_antigravity；
                子代理看不到本对话，prompt 必须自包含（目标、约束、验收判据、文件引用）；
                子代理只回最终文本，结果只是候选，必须由你独立校验后才能报告；
                写任务不要走 ACP，改用 headless 工具/脚本。
          - id: tool-subagent-antigravity
            name: '@deepseek-ai/dsh-tool-subagent'
            config:
              provider: antigravity
              toolName: subagent_antigravity
              modelSelection: false      # ACP provider 无 agentOptions
              modelDiscovery: false
              maxDepth: 'provider-managed'  # 外部 provider 无 depthLimit，必须显式
          - id: skill-filesystem
            name: '@deepseek-ai/dsh-skill-filesystem'
            config:
              customSkillDirs:
                - !!js process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:path').dirname(process.getBuiltinModule('node:module').createRequire(baseUrl).resolve('@yourorg/dsh-antigravity/package.json')), 'skills')
          - id: tool-skill
            name: '@deepseek-ai/dsh-tool-skill'
          # 其余基础工具（pwsh/fs/fs-search/jobs/todo/ask-user/web/present）按参考插件补齐
```

- `subagent_antigravity` 由官方 `dsh-tool-subagent` 生成，不是自写工具；不要把同名自定义工具塞进同一 preset。
- provider 必须放在 host 根（preset 选 tool）；web profile 在根上禁用了 `tool-subagent`，preset 内用新 id 是正确做法。
- `customSkillDirs` 用 `baseUrl` + `createRequire(...).resolve(...)` 锚到包路径，不依赖 cwd。
- 所有配置变更后用 `dsh --profile <profile> --dump-config` 验证装配，不能只看 YAML。

### 6.3 工具契约

**`subagent_antigravity`（官方 subagent 工具，ACP provider）**

| 入参 | 说明 |
|---|---|
| `prompt` | 必填，自包含任务说明；子代理看不到父对话 |
| 其他 | 由 `dsh-tool-subagent` 定义；provider 当前不暴露 model/cwd/续接/outputSchema |

约束：
- cwd = 父会话 cwd（`request.cwd` 优先）；没有 per-run cwd 覆盖 → 写任务必须在父会话已切换/隔离的工作区，或走 headless。
- 结果只回最终文本；工具调用/计划不进入父上下文；需要审计时由 DSH 会话日志 + 后置断言承载。
- 失败快速返回（未认证 `-32000`、命令不存在、版本不兼容），不自动重试到超时。

**`antigravity_delegate`（headless 写通道，Phase 1 fallback / Phase 2 工具）**

```text
antigravity_delegate({
  prompt: string,            // 必填，自包含；不得含凭据
  workspace: string,         // 绝对路径；必须在允许根内
  model?: string,            // agy models 的 slug；缺省用 agy 设置
  effort?: "low"|"medium"|"high"|"xhigh"|"max",
  timeoutMs?: number,        // 默认 300s，最大 3600s
  outputSchema?: object,     // 映射到 --json-schema
  conversationId?: string,   // 仅恢复同一 workspace 的既有会话
  allowWrite?: boolean       // 默认 false；写入需显式
})
```

- `mode` 不建议由模型控制（plan/accept-edits 是权限相关）；写入型 mode 由 preset/工具实例固定，避免模型自我提权。
- 结果返回：`{ok,status,conversationId,output,structured,usage,durationMs,exitCode,diagnostic,denied}`。
- soft-deny → `ok:false`/`softDenied:true`；不能记成功。
- 禁止 `--dangerously-skip-permissions`、`--remote-*`、未 allowlist 的 `--add-dir`。

**`antigravity_doctor`（诊断工具/命令）**

| 检查 | 期望 |
|---|---|
| `command` 解析 | config → `AGY_BIN` → `where agy` → 默认路径；输出绝对路径 |
| `agy --version` / `agy acp --help` | 可执行、版本满足、ACP 可用 |
| `agy models`（可选） | 验证登录/列模型；失败区分未登录/额度/网络；不默认跑 `agy -p` |
| provider 装配 | `ctx.subagents` 有 `antigravity`；`dsh --dump-config` 含 provider/tool |
| 安全配置 | `permission=allow` 是否有穷尽 deny + 胶囊 cwd + 无密钥；配置/日志无 token；env 断言 |

错误码：`AGY_NOT_FOUND`、`AGY_NOT_AUTHENTICATED`、`AGY_VERSION_UNSUPPORTED`、`AGY_ACP_UNAVAILABLE`、`AGY_PERMISSION_DENIED`、`AGY_QUOTA_EXHAUSTED`、`AGY_TIMEOUT`、`AGY_CANCELED`、`AGY_PROTOCOL_ERROR`、`AGY_MODEL_UNKNOWN`、`AGY_WORKSPACE_INVALID`、`DSH_PROVIDER_MISSING`、`DSH_VERSION_MISMATCH`。

### 6.4 技能 `antigravity-delegate/SKILL.md`

- 何时用：需要外部 Antigravity 的独立模型/工具/配额；任务能写成自包含 prompt；只读/评审优先。
- 步骤：收集目标/约束/AC/文件引用 → 构造 prompt → 调用 `subagent_antigravity` → 等待完成通知 → 独立校验（文件/diff/命令）→ 报告候选完成 + 证据 + 剩余风险。
- 禁止：把凭据/机密/父会话 transcript 放进 prompt；把子代理自报当验收；在未授权目录写；递归委派。
- 六段结构（何时使用/输入/步骤/输出/停止条件/常见错误），`description` 一句话，`name` 与目录同名。

---

## 7. 开发步骤（量级估算，非承诺）

### Phase 0：可行性 spike（5–7 人日，硬 timebox 7）

| 批次 | 目标/交付物 | 验收判据（命令/观察） | 证据 | 风险 | 人日 |
|---|---|---|---|---|---:|
| P0-A 环境与认证 | 安装 `agy`；完成一次人工 OAuth；保存条款/CLI 文档快照 | `agy --version` exit 0；`agy -p "Reply exactly: AGY_P0_OK" --output-format json` exit 0 且 `.status=SUCCESS`；`agy acp --help` exit 0；快照 SHA256 | 版本/路径、原始 JSON、文档快照、认证通道（不打印 token） | 认证/网络阻塞；安装路径 | 1.0 |
| P0-B ACP 握手 | 用 `@agentclientprotocol/sdk@1.4.0` 或临时 DSH profile 驱动 `agy acp`：initialize → newSession → prompt → final text | wire probe exit 0；`finalText` 含 `ACP_P0_OK`；`stopReason=end_turn`；`sessionId` 非空；协议错误有固定 diagnostic | `p0/acp-wire.jsonl`、`p0/acp-handshake.log` | 协议版本不匹配；Windows stdio | 1.0 |
| P0-C Provider 装配 + 权限 | 临时 DSH_HOME 挂载 provider + `tool-subagent`；验证 `subagent_antigravity`；测 `permission: reject/allow` 与只读强制；构造 `session/request_permission` 观察 options 顺序 | `--dump-config` 含 `providerName: antigravity`、`toolName: subagent_antigravity`；只读任务 final text 非空；**写任务在 reject 下若文件仍出现 → reject 非写保护**；测试 `setSessionMode(default)`/只读 agent 是否可用；断言 `allow` 选中 `allow_once`（若只有 `allow_always` 按全放行例外处理）；sandbox 外命令在 `allow` 下必须被 deny 挡住 | DSH dump、session events、文件存在性、permission options 日志 | **reject 被误当只读**；**allow 批准 BypassSandbox**；`--mode/--agent` 不支持 | 1.5 |
| P0-D 取消/进程树 | 长任务中取消；验证 `aborted`、退出时限、无 orphan、嵌套子进程清理 | 取消后 ≤15s 返回；`Get-CimInstance Win32_Process` 无 `agy` 残留；无嵌套子进程；stopReason=`aborted` | 取消前后进程快照、耗时 | Windows signal 模拟；子进程树漏杀 | 1.0 |
| P0-E CWD/ENV/超时/版本 | 两个 DSH 会话在 A/B 工作区，验证子进程 cwd；env 探针（`GOOGLE_APPLICATION_CREDENTIALS`/`AGY_ADC_AUTH`/`GOOGLE_CLOUD_*`/`GEMINI_API_KEY` 是否保留）；父 AbortSignal 取消长任务；两路并发；OAuth/API key env；精确版本 | cwd 分别等于 A/B；**env 断言：敏感变量不存在或仅显式白名单**；取消后 ≤宽限退出且无孤儿；并发两路不串会话；`npm ls @deepseek-ai/dsh-subagent-acp` 精确 `0.2.3-alpha.3`；`agy` 版本与 ACP SDK 兼容 | cwd 输出、env 探针、取消耗时、并发日志、`npm ls`、版本矩阵 | 无 per-run cwd；env 清洗缺口；无 timeout；peer 不匹配 | 1.5 |
| P0-F headless fallback | `agy -p --output-format json/stream-json --json-schema --print-timeout --conversation`；soft-deny | JSON `status=SUCCESS` 有 conversation_id/response；`structured_output` 符合 schema；写文件被拒但 exit 0 + stderr notice（记录为 blocked 证据）；`--conversation` 二轮命中 | 原始 JSON/NDJSON、stderr、schema | soft-deny 文案不稳定；flag 组合差异 | 1.0 |
| P0-G Decision Pack/G2 | go/no-go（GO-ACP-RO / GO-ACP-RW / GO-HEADLESS / NO-GO）；更新风险与切换阈值 | 报告含事实/假设/待验证；用户 G2 签认；明确 MVP 主路径与 fallback | `p0/poc-report.md`、签认记录 | 结论含糊；范围膨胀 | 0.5–1 |

### Phase 1：MVP（8 人日）

| 批次 | 目标/交付物 | 验收判据 | 证据 | 人日 |
|---|---|---|---|---:|
| P1-A Bundle/Preset 装配 | DSH bundle：精确依赖官方 provider；`cordis.patch.yml` 挂 provider + `tool-subagent`；preset/root 位置按 P0 结论 | `npm ls @deepseek-ai/dsh-subagent-acp` 精确 `0.2.3-alpha.3`；`npm pack --dry-run --json` exit 0；`dsh plugin --profile acp-smoke add <pkg>` exit 0；`--dump-config` 含 provider/tool；卸载后消失；无 `latest` 解析 | pack JSON、dump、安装/卸载日志 | 1.5 |
| P1-B 只读策略/权限 | 默认 `subagent_antigravity` 只读路径；`permission: reject`；写入走 headless 或一次性 `allow` 工作区 | 只读任务：final text 非空、workspace `git status` 干净、无权限 diagnostic；写任务在 reject 下若无强制只读则不得宣称只读；allow 仅一次性工作区通过；配置中无 per-run model/cwd 字段 | DSH session JSONL、permission 行、`git status` | 1.0 |
| P1-C 原生 ACP e2e | 真实 DSH 会话调用 `subagent_antigravity`：只读、写入 fallback、取消、并发、CWD | 只读任务 final text 含预期内容；父会话无子代理工具流；headless 写入在临时工作区创建文件且外部无改动；取消 `aborted` ≤15s 且无 `agy`；两路并发不串会话；A/B 会话 cwd 正确 | DSH session JSONL、final text、文件断言、进程快照 | 2.0 |
| P1-D 失败/诊断 | spawn 失败、initialize/newSession 失败、auth 缺失、协议错、提前退出、permission 拒绝 | 固定 diagnostic：`Subagent failure (provider: ACP; stage: ...; category: ...)`；permission 行含 policy/request/decision；诊断无路径/凭据/任务内容；stopReason 映射正确 | fault fixtures、diagnostic 断言 | 1.0 |
| P1-E headless fallback | `scripts/agy-headless.mjs`：结构化输出、usage、续接、soft-deny；不作为默认工具的替代品 | `node scripts/agy-headless.mjs --task ... --workspace <tmp> --json` exit 0；`.structured_output` 符合 schema；`.usage.total_tokens>0`；`--conversation` 二轮命中；soft-deny 返回 `ok=false/softDenied=true` | headless JSON、usage、soft-deny log | 1.5 |
| P1-F 文档/G3 | 说明 ACP 限制、权限模式、工作区绑定、何时切 headless；MVP 验收报告 | 文档链接检查 exit 0；用户完成一次 ACP 只读 + 一次 headless 写入；G3 签认 | 文档、验收报告、签认 | 1.0 |

**MVP 验收口径**：

- 不再要求 ACP 返回 `structured_output/usage/toolCalls`；这些由 headless 的证据覆盖。
- 不再要求 ACP 续接；第二次 ACP 调用是独立新会话，验收只验证“不串上下文”，续接用 headless `--conversation`。
- 不再要求 per-run model/cwd；工作区以 DSH 会话当前目录为准，跨 workspace 用 headless 或另开会话。
- 写入验收必须区分“ACP reject 是否真的阻止写入”和“headless 显式 gate”；不能把 provider 的 `reject` 当成写保护。

### Phase 2：治理与双轨（6 人日）

- P2-1 headless 正式工具（`antigravity_delegate`）：model/mode/timeout/JSON schema/`--conversation`；NDJSON 解析；soft-deny 映射；POC 数据回放。
- P2-2 并发/队列/取消：ACP 读 2、ACP 写 1/workspace（MVP 全局 1）、headless 2、任务板 2；同 workspace 串行；进程树清理；陈旧锁恢复。
- P2-3 会话/幂等/审计：task_id/idempotency_key、run 目录、JSONL 审计、脱敏、hash chain；ACP 结果 `result_source=acp_text`。
- P2-4 额度/失败注入：429/403/auth/timeout/坏 JSON/大输出/崩溃/取消；错误码稳定；无重试风暴。
- P2-5 治理验收：策略、审计、并发、失败注入逐项人工签认。

### Phase 3：打包/文档/发布（4 人日）

- P3-1 `npm pack`、干净 DSH_HOME 安装/卸载/回滚、Windows junction 安全。
- P3-2 README/INSTALL/AUTH/SECURITY/TROUBLESHOOTING/CHANGELOG。
- P3-3 `verify`/`acceptance`/`release-evidence` 生成证据包；未验证项清单。
- P3-4 可选发布（npm/GitHub Release），仅在 G5 明确批准后。

### 总时点

约 **24 人日**（22–27，另加外部依赖缓冲 ~15%）；Phase 0 5–7、Phase 1 8、Phase 2 6、Phase 3 4。
关键路径：G0 方案确认 → G1 DEC 签认 → P0-A 认证 → P0-B 握手 → P0-C provider/权限 → P0-D 取消 → P0-E 版本 → G2 → P1-A bundle → P1-B 只读 → P1-C e2e → G3 → P2 → G4 → P3 → G5。
若 P0 判定 ACP 不可用转 headless 主路径，Phase 1 +2–3 人日，总量约 26–29。

---

## 7.5 Phase 0 实测结果（2026-12-02）

> 详细证据与文件路径见 `docs/evidence/phase0/P0-REPORT.md`。工作区非 git，commit 记 `n/a`。

- ACP 握手成功：agy `1.5.22` + `@agentclientprotocol/sdk@1.4.0`；`stopReason=end_turn`、finalText `ACP_P0_OK`、exit 0。
- DSH profile 装配成功：临时 `agy-poc` + provider `0.2.3-alpha.3`；`dsh --dump-config` exit 0，含 `subagent_antigravity`。
- **权限矩阵**：default + reject 拦截 edit（文件未写）；accept-edits/auto + reject **写文件且无权限请求**；plan + allow 写 app-data 计划文件、不写工作区。→ 只读必须强制 default 模式 + 胶囊 + 后置断言；ACP 写通道不开放。
- **headless**：`--json-schema` 成功（`structured_output={"ok":true}`）；`--print-timeout 5s` exit 3/`DEADLINE_EXCEEDED`；`--conversation` 恢复成功，`duration_seconds=148.6` 是 agy 会话累计值（墙钟约 37.6s），无 wall-clock meta；写文件测试实际进入 `auto` 自动批准，**default 未测，不能依赖 soft-deny**。
- **阻塞**：DSH 真 e2e `MISSING_CREDENTIAL`（deepseek-official），当场 exit 1（未入库）；Phase 1 前需配置 headless 模型凭据。
- 候选 go/no-go：**`GO-ACP-RO`**（有条件）；不推荐 `GO-ACP-RW`；G2 已签认（2026-12-03）；Phase 1 P1-A 骨架已建。

---

## 8. 验收与证据策略

- 每条“通过”= **命令原文 + exit code + commit + 产物路径**；缺一即“未验证”。
- 证据绑定 `commit + DSH 版本 + agy 版本 + Node/Python 版本 + 配置 hash`；任一变即失效重跑。
- 不存 token/key/完整 env；原始日志脱敏；失败注入的“预期失败”单独标注，不计入通过数。
- 结论只写“候选完成 + 证据链 + 剩余风险”；禁止“100% 完成”。
- 人工判据单列（安装体验、审批体验、结果可读性），不混入自动判据。

MVP 关键判据（计划，未跑）：

1. `npm ls @deepseek-ai/dsh-subagent-acp` 精确 `0.2.3-alpha.3`；`dsh --profile acp-smoke --dump-config` 含 `providerName: antigravity` + `toolName: subagent_antigravity`，无 ERROR。
2. fake ACP 契约测试全绿（成功/取消/权限拒绝/崩溃/协议错）。
3. 真 e2e 只读：`subagent_antigravity` 返回最终文本；父会话不出现子代理工具调用；workspace `git status` 干净。
4. **只读强制**：写任务在 `permission: reject` 下若文件仍出现 → 判定 reject 非写保护，MVP 改 headless 或只读副本；不能宣称只读。
5. headless 写入：临时工作区创建文件，工作区外无改动；`.structured_output` 符合 schema；`usage.total_tokens>0`。
6. headless soft-deny：exit 0 + stderr notice 被映射为 `blocked`/`softDenied`，**不**记成功。
7. 取消：ACP `aborted` ≤15s；`Get-CimInstance Win32_Process` 无 `agy` 残留；下一次委派正常。
8. 未认证：快速失败（`AGY_NOT_AUTHENTICATED`），不挂起、不重试到超时。
9. 文档：从干净状态按 README 完成一次 ACP 只读 + 一次 headless 写入（人工观察）。
10. ACP `allow` 例外档：`session/request_permission` 选中 `allow_once`；sandbox 外命令/BypassSandbox 被穷尽 deny 挡住；若只有 `allow_always` → 按全放行例外，不用于日常环境。
11. env 断言：父 env 无 `GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_CLOUD_*`、`GEMINI_API_KEY`、`*_KEY`、`*_TOKEN`、`DATABASE_URL`、`KUBECONFIG`、`SSH_AUTH_SOCK`、`HTTP_PROXY`；`config.env` 无 DSH key；日志无明文。
12. ACP cwd = 胶囊绝对路径（无 `.env`/密钥/真实仓库），或用户书面接受“父工作区风险”；不得默认在真实仓库跑。
13. ACP 无 provider 超时 → DSH 外层 AbortSignal 取消 ≤宽限，无 `agy` 孤儿；否则只读通道也需外层 watchdog。

---

## 9. 风险登记

| ID | 类别 | 风险 | 缓解 | 触发/止损 |
|---|---|---|---|---|
| ACP-1 | 技术 | `agy acp` 与 `@agentclientprotocol/sdk@1.4.0` 握手不兼容 | P0-B wire probe；失败即 headless；pin agy 版本 | 连续两次失败切 headless |
| ACP-2 | 技术 | provider alpha，peer 精确 `0.2.3-alpha.3`；DSH 升级即断 | `engines.dsh` 精确；依赖精确；锁步升级矩阵；不用 `latest` | 版本不匹配即拒绝装配 |
| ACP-3 | 技术/安全 | **`permission: reject` 被误当只读/写保护** | P0-C 写测试；只读用 `setSessionMode(default)`/只读 agent/只读副本；文档明确“reject 仅权限应答” | 写文件仍出现即转 headless |
| ACP-4 | 技术 | 无 per-run model/cwd/续接/outputSchema | 接受为 MVP 限制；headless 补；多 workspace 另开会话 | 用户强制要求时另立 DEC |
| ACP-5 | 技术/审计 | 只回最终文本；无 usage/工具轨迹 | DSH session + 后置断言为证据；headless 补 structured/usage；严格审计用 headless | 审计不足即切 headless |
| ACP-6 | 技术 | 每次新进程、无池；spawn+握手开销 | P0 测启动成本；限制并发；避免碎任务 | 启动成本过高即合并任务 |
| ACP-7 | 技术 | Windows 取消/进程树清理失败 | P0-D 进程树探针；≤15s 判据；失败切 headless | 出现 orphan 即阻断写通道 |
| ACP-8 | 技术 | provider 清洗凭据，`GEMINI_API_KEY` 可能到不了子进程 | P0-E 测 env；OAuth 优先；必要时显式 `env`；否则 headless | API key lane 不可用即切 OAuth |
| ACP-9 | 技术 | provider 装配冲突（root/preset、modelSelection、maxDepth） | P0-C 配置矩阵；`modelSelection:false`；`maxDepth:'provider-managed'`；`--dump-config` | 装配失败即回退参考配置 |
| ACP-10 | 安全 | `permission: allow` 自动批准 `BypassSandbox`/`execute`/`edit`/`fetch`；`--sandbox` 不是安全网 | 默认 `reject` + 精确预授权；`allow` 仅一次性 VM + 穷尽 deny + 无密钥；P0-C 构造权限 options 断言 | 发现 allow 无 deny 覆盖即阻断 |
| ACP-11 | 安全 | env 清洗只匹配 `KEY/PASSWORD/SECRET/TOKEN` + `DSH_*`；`GOOGLE_APPLICATION_CREDENTIALS`/`AGY_ADC_AUTH`/`GOOGLE_CLOUD_*` 等会保留 | 启动前 env 断言；`config.env` 白名单；不照 README 传 DSH key | 发现敏感 env 保留即阻断 |
| ACP-12 | 安全/隔离 | ACP 子进程 cwd 默认继承父工作区（不是胶囊），只读也可能读写真实仓库 | 专用胶囊会话/空目录；剥离 `.env`/密钥/客户数据；P0 验证独立 cwd | 无法隔离即只读也不在真实仓库跑 |
| ACP-13 | 技术 | provider 无 prompt/run 超时，只靠父 AbortSignal；长跑/挂起/额度耗尽 | DSH 外层硬超时 + AbortSignal；P0-E 取消测试；无 timeout 则仅短任务 | 出现挂起即阻断 |
| ACP-14 | 审计 | ACP `stderr` inherit；无 usage/工具轨迹；日志可能带路径/诊断 | 解析/脱敏 stderr；`--log-file` 受控路径；只把最终文本当 claim；审计用 headless | 日志泄密/审计不足即切 headless |
| T1 | 技术 | headless soft-deny 导致“exit 0 但没干活” | stream-json/stderr 解析；后置文件断言；`softDenied` → blocked | 任一 e2e 假绿即停止修 |
| T2 | 技术 | Windows 进程树残留/孤儿 | provider dispose / headless Job Object / `taskkill /T /F`；P0 验证 | 出现 orphan 即阻断发布 |
| T3 | 技术 | DSH/provider 版本锁步 | `engines.dsh` 范围；doctor 检查；升级同步 | 版本不匹配即拒绝装配 |
| T4 | 技术 | `permission=allow` 自动放行 | 默认 reject；allow 必须 + `--sandbox` + 最小 workspace + 人工运行前门 | 发现无 sandbox 的 allow 即阻断 |
| C1 | 合规 | ToS/FAQ 再变或解释争议 | 快照条款；只用官方接口；不导出 token/不代理/不改 runtime | 条款变化即重评估 |
| C2 | 合规 | 消费级 OAuth 自动化 403 | P0 真实 probe；API key/企业 ADC 回退；不重试风暴 | 一次 403 即切 lane/停 |
| C3 | 合规 | 机密数据被 Google 使用/审查 | 消费者账号不交机密；任务胶囊；企业版/法务；telemetry 设置 | 发现机密数据即停止 |
| S1 | 账号 | Antigravity 访问被 suspend | 合规使用；不共享/转售；专用账号；DSH 可降级 | 发生即停并申诉 |
| Q1 | 额度 | 订阅额度耗尽 | usage ledger（headless）/保守并发；阈值告警；plan 优先；模型/effort 控制 | 阈值即停 |
| P1 | 进度 | Phase 0 认证/网络阻塞 | timebox 7 人日；用户前置；API key 备选 | 超时即 G2 no-go/conditional |
| P2 | 进度 | 范围膨胀到原生 provider/ACP 逐动作审批/多代理 | 非目标清单；新能力必须 DEC + 新阶段 | 不在当前批次做 |
| R1 | 残余 | Windows sandbox 对 profile 外目录可读不可写 | 任务胶囊；独立用户/VM（高机密）；不把 sandbox 当唯一隔离 | 高机密场景必须 VM/独立用户 |
| R2 | 残余 | prompt injection 不可消除 | 外部内容围栏；`--disable-slash-commands`；schema/diff 守卫；抽检 | 发现越权即隔离/复盘 |

---

## 10. 待确认决策（需用户拍板）

### Q1 MVP 交付形态

- **A. 混合（推荐）**：`subagent_antigravity` 做只读/评审；写入/结构化/CI 走 headless。最稳，符合官方 provider 能力边界。
- B. ACP 读写：写入依赖 `permission: allow` + 一次性工作区 + Antigravity 设置；风险高，且 reject 未必挡写。
- C. headless-only：能力完整，但不是原生 subagent；需要自写适配器。

**建议**：A。不确认则 Phase 1 验收对象和插件形态无法冻结。

### Q2 只读如何强制

- A. `ACP `setSessionMode(default)``（若支持）+ `permission: reject`（先测）。
- B. 只读 custom agent（`tools` 仅读、`commandExecutionPolicy: off`）+ provider args 固定。
- C. 两者都测；若都不支持，ACP 只读不成立 → headless 主路径。

**建议**：C（P0-C 实测两者），按结果定；文档不得把 reject 写成只读保证。

### Q3 工作区绑定

- **A. 每个 DSH 会话在目标 workspace 打开；ACP 继承父会话 cwd（推荐）**
- B. ACP 只用于当前会话；跨 workspace 用 headless per-call
- C. 自建 provider 支持 per-run cwd（+5–8 人日）

**建议**：A + B 混合；MVP 不承诺“一个工具调用任意仓库”。

### Q4 结果/审计级别

- **A. MVP 接受：最终/部分文本 + stopReason + safe diagnostic + 后置文件检查（推荐）**
- B. 必须 structured output/usage/工具轨迹 → headless 为主
- C. 必须逐动作人工审批 → 自建 provider/交互桥

**建议**：A + B（headless 覆盖写/证据）；C 只有在强合规需求时。ACP 只读默认档 = `reject` + Antigravity 精确预授权 + 胶囊 cwd；`allow` 仅一次性 VM 例外，日常环境禁用。

### Q5 版本与发布策略

- **A. 精确 pin DSH `0.2.3-alpha.3` + provider `0.2.3-alpha.3`；本地私有 bundle；先不发布（推荐）**
- B. 发布 npm：需要锁步升级矩阵、alpha 版本策略、发布审批
- C. 自建 provider 降低 pin：维护成本高，且不能解决 ACP 协议缺的能力

**建议**：A。另请书面确认：可委派仓库/目录清单；是否禁止机密/受监管数据；G0/G1/G3/G5 签认人是否为你本人。

---

## 11. 已明确不做（非目标）

1. 不导出/复制/代理 Antigravity OAuth token；不做 raw model proxy。
2. 不修改、patch、绕过 Antigravity runtime；不替换官方二进制。
3. MVP 不做自建 ACP 客户端/逐动作人工审批；不做多代理 swarm/teamwork。
4. MVP 不做 Antigravity App/IDE 自动化；只走官方 CLI（ACP 主、headless 备）。
5. 不做多用户、多租户、共享账号、转售/池化 entitlement。
6. 不做自动 commit/push/merge；不做破坏性命令。
7. 不做 GUI 管理台/看板/配额后台。
8. MVP 不做 Python SDK 主路径；不做 MCP server 包装。
9. 不做全模型自动路由；不承诺固定质量/额度。
10. 不在 G5 前发布 npm/市场；不把当前 `danger-full-access` 会话当生产基线。

---

## 12. Phase 0 执行情况（2026-12-02）

- **已执行**：`agy` 安装/认证；ACP 握手；临时 `agy-poc` provider 装配；raw ACP 权限矩阵；外层超时杀进程树；父 env 检查；headless schema/timeout/conversation/写文件。
- **未完成**：DSH 真 e2e（`MISSING_CREDENTIAL`）；provider 层 permission/取消/并发/cwd/env scrub；ACP 协议级 `session/cancel`；条款/CLI 快照；统一 meta/exit。
- **候选结论**：`GO-ACP-RO`（有条件）；G2 已签认（2026-12-03）；Phase 1 P1-A 骨架已建；P1-B~F 未开始。
- 当前工作区包含方案、治理文档、Phase 0 证据、探针脚本与产品占位目录；**未实现产品代码、未发布、未读取/打印凭据**。

---

## 13. 依据索引

**官方**
- Antigravity Additional ToS：<https://antigravity.google/terms>
- CLI headless：<https://antigravity.google/docs/cli/headless>
- CLI reference：<https://antigravity.google/docs/cli/reference/>
- ACP：<https://antigravity.google/docs/cli/acp>
- 认证/安装：<https://antigravity.google/docs/install?tab=cli>、<https://antigravity.google/docs/getting-started?tab=cli>
- 权限/模式/沙箱：<https://antigravity.google/docs/permissions>、<https://antigravity.google/docs/cli/modes>、<https://antigravity.google/docs/sandbox>
- FAQ：<https://antigravity.google/docs/faq>
- SDK：<https://antigravity.google/blog/introducing-google-antigravity-sdk>、<https://antigravity.google/docs/sdk/overview>

**DSH**
- ACP provider：<https://www.npmjs.com/package/@deepseek-ai/dsh-subagent-acp/v/0.2.3-alpha.3>（本会话 `npm view` 核实 0.2.3-alpha.3 与 peer、dist-tags）
- 插件参考实现：`E:\dsh-workspace\项目管理\dsh-project-dev-flow`（package.json、cordis.patch.yml、index.js、skills、scripts）
- DSH 文档：<https://deepseek-harness.github.io/deepseek-harness/reference/cookbook/adding-a-tool>、<https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/skills>、<https://deepseek-harness.github.io/deepseek-harness/reference/cookbook/extension-cookbook>
- 安全威胁模型：`E:\dsh-workspace\将谷歌反重力作为子代理\security\threat-model-v0.1.md`（内容已由安全专家更新到 v0.2，新增 ACP §9、A1-A14 判据；文件名沿用 v0.1.md）

**本会话命令事实**
- `dsh --version` → `0.2.3-alpha.3`；`node --version` → `v24.22.3`；`python --version` → `3.11.9`
- `npm view @deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` → version/peerDependencies/dist-tags 已核对
- `agy` 不在 PATH；`C:\Users\TBQ\AppData\Local\agy\bin` 不存在；`pip show google-antigravity` 无结果

**专家素材**
- `security/threat-model-v0.1.md`（Security Architect，42KB）
- 多代理契约/治理素材（Multi-Agent Systems Architect）
- 实现蓝图上/下篇（Developer Tooling Engineer）
- 阶段/验收/风险素材（Senior Project Manager）
- 架构/ADR 素材（Software Architect）
