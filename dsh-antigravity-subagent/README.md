# dsh-antigravity-subagent

> 把官方未修改的 Google Antigravity（`agy`）作为 DSH 的**只读子代理**接入；写入走 headless 备用通道，不走 ACP。

**状态（2026-12-05，候选）**：ACP 只读真实 e2e 已跑通（候选）；P1-E headless 适配器与 P1-C/P1-D 契约测试已落地（离线测试通过，真实 headless e2e 尚未演示）；干净 profile 安装/卸载复核 exit 0；**G3 未签认、正式验收未完成、未实现发布**，不是生产就绪版本。
G2 已签认（`GO-ACP-RO`）；G1 DEC-001~005 仍为草案。验收报告见 [G3 验收报告](../docs/acceptance/G3.md)，完整门禁与证据见 [docs/status.md](../docs/status.md)。
e2e 证据采集于 agy `1.5.22`；2026-12-05 复核时本机已是 `1.5.23`，正式验收前必须按同一判据复跑。

## 为什么存在

DSH 主会话需要一个独立的第二意见：只读评审、方案对比、仓库侦察。官方 ACP provider 提供了原生的 subagent 生命周期、进程隔离和权限自动应答，但 ACP 通道只回最终文本，不暴露 usage、工具轨迹、cwd、模型选择和续接。因此本插件把两条通道的职责写死：

- **ACP（`subagent_antigravity`）**：只读/评审。结果只是 `claim`，父会话必须独立复核。
- **headless（`scripts/agy-headless.mjs`，P1-E 候选）**：写入、结构化输出、usage、续接。脚本已落地并有离线契约测试，但真实 `agy` 端到端尚未演示；使用前读 [headless fallback 指南](../docs/guides/headless-fallback.md)。

把 ACP 当写通道、把 `permission: reject` 当只读保证，都会越过安全边界；本插件的默认 preset 只开放 ACP 只读，不开放 `allow`。

## 能力边界

| 事项 | ACP（`subagent_antigravity`） | headless（`agy-headless.mjs`，候选） |
|---|---|---|
| 典型用途 | 只读评审、解释、方案对比 | 写入、跑命令、结构化输出、续接 |
| 写入 | 不作为写通道；`reject` 只应答权限请求，不是写保护 | 可写；不传 `--mode` 时遵循 agy 设置（1.5.7+ 常为 auto），不是只读保证；必须胶囊 + 后置断言 |
| 模型 | 固定为 `args` 中的 `gemini-4-hydrogen-high`，不可按次选择 | `--model` / `--effort` 可按次指定 |
| cwd | 父会话当前目录，无 per-run 覆盖 | `--workspace` 绝对目录，成为 child cwd |
| 续接 | 每次调用都是新进程、新会话 | `--conversation` 可恢复（Phase 0 候选；适配器透传，未单独测试） |
| usage | 不暴露给 DSH | envelope 含 `usage`（离线契约测试覆盖） |
| 结构化输出 | 不支持 `outputSchema` | `--json-schema` + 本地 schema 子集校验 |
| 工具轨迹 | 不暴露；父会话只见最终文本 | 解析 stream-json 事件；真实 `agy` 证据尚未归档 |
| 权限 | `reject`/`allow` 自动应答，不弹人工 | mode 决定行为；soft-deny 命中 → `blocked` |
| 超时 | 无 provider 超时，只靠父 AbortSignal | `--timeout` 默认 300s、最大 1h + watchdog 杀进程树 |
| 进程 | 每次运行新进程，无池 | 适配器自管进程树（`shell:false`） |

## 快速开始

### 前置条件

| 项 | 要求 | 检查 |
|---|---|---|
| DSH | `0.2.3-alpha.3`（provider 精确锁步；升级 DSH 必须同步升级 provider） | `dsh --version` |
| Node.js | `^24.22.3 \|\| >=26.13.1` | `node --version` |
| 官方 `agy` | 已安装并完成官方登录；`agy --version`、`agy acp --help` 可用 | `agy --version` / `agy acp --help` |
| 工作区 | 胶囊目录（空目录/副本，剥离 `.env`、密钥、客户数据、真实仓库） | 见下方“只读为什么仍需胶囊” |

`agy` 不在 PATH 时，显式设置：

```powershell
$env:AGY_BIN = "$env:LOCALAPPDATA\agy\bin\agy.exe"
```

`cordis.patch.yml` 的 `command` 现在按 `AGY_BIN` → Windows `%LOCALAPPDATA%\agy\bin\agy.exe` → PATH 中的 `agy` 回退；非 Windows 仍建议显式设置 `AGY_BIN`（该平台未做真实运行验证）。

### 1. 诊断（不消耗模型额度）

在插件目录执行：

```powershell
node scripts/doctor.mjs --json
```

exit 0 表示 `node` / `dsh` / `agy-path` / `agy-version` / `agy-acp` 全部通过；exit 1 表示有检查失败；exit 2 是用法错误。doctor 只验证可执行性与 ACP 帮助，不验证登录、额度或真实模型调用。

### 2. 在干净 profile 安装

```powershell
$plugin  = 'E:/dsh-workspace/将谷歌反重力作为子代理/dsh-antigravity-subagent'
$profile = 'agy-p1f-clean'

# 创建/替换为一个干净的 headless 模板 profile（会覆盖同名自定义 profile）
dsh --profile $profile --from-default-profile headless --dump-config

dsh plugin --profile $profile add "file:$plugin"
dsh --profile $profile --dump-config |
  Select-String 'providerName: antigravity', 'toolName: subagent_antigravity', 'permission: reject'
dsh plugin --profile $profile why '@deepseek-ai/dsh-subagent-acp'
```

期望：所有命令 exit 0；dump 中出现 `providerName: antigravity`、`toolName: subagent_antigravity`、`permission: reject`；`why` 显示唯一版本 `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3`。

安装时 pnpm 可能打印 peer dependency 警告；以 `why` 的精确版本和 dump 装配结果为准。详细步骤与卸载见 [干净 profile 安装/卸载指南](../docs/guides/install-clean-profile.md)。

### 3. 使用

1. 在 DSH GUI 新建会话，选择 agent preset **`Antigravity 子代理`**（id `antigravity-subagent`），并让会话在胶囊工作区打开。
2. 让主模型调用 `subagent_antigravity`。prompt 必须自包含：目标、绝对路径、只读约束、验收判据、输出格式。子代理看不到父会话。
3. 收到完成通知后，父会话用 `read` / `glob` / `pwsh` 独立复核关键结论与文件哈希；子代理的文本不是验收。
4. 任务需要写入、结构化输出、usage 或续接：停止 ACP，改走 [headless fallback](../docs/guides/headless-fallback.md)。

任务板/定时任务可把卡片钉到该 preset；Agent 不能把卡片置为 `done`，`done` 只能由人在界面确认。

### 4. 卸载

```powershell
dsh plugin --profile agy-p1f-clean remove dsh-antigravity-subagent
dsh --profile agy-p1f-clean --dump-config |
  Select-String 'providerName: antigravity', 'toolName: subagent_antigravity'
```

卸载后上面两条应无输出，dump exit 0。profile 目录本身不会自动删除；需要回收时先确认路径再执行 `Remove-Item -LiteralPath "$env:USERPROFILE\.dsh\profiles\agy-p1f-clean" -Recurse -Force`。

### 5. 当前 Host 的 desktop profile

当前 GUI Host 运行 `desktop` profile，由 Electron 独占管理：`dsh --profile desktop --dump-config` 会被拒绝（`profile "desktop" is managed exclusively by the Electron application`）。这是**预期限制**，不是安装失败；该 profile 的安装走界面/`plugin_manager`。本包不把 desktop 安装当作版本化验收证据，安装验收以干净 profile 为准。

## ACP 限制（必读）

以下行为来自 `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` 的包契约与 Phase 0/P1-B 实测；它们不是 bug，而是本插件的设计前提。

### 只读：`permission: reject` 不是写保护

- provider 只应答 ACP 的 `session/request_permission`：`reject` → `cancelled`，`allow` → 选第一个 `allow_once`/`allow_always`。
- Antigravity 在 `accept-edits` / `auto` 模式下对工作区写入**不会发起权限请求**，此时 `reject` 完全拦不住写。
- provider 的 `session/new` 只发送 `cwd` 和空的 `mcpServers`，**不设置 session mode**；实际模式取决于 ACP server 默认值与 Antigravity 设置。
- 因此只读的使用前提是：default 模式生效 + 胶囊 cwd + 任务后置断言（文件哈希/diff/新增文件）。三步缺一不可；做不到就判 `blocked`，不要宣称只读。
- Phase 0 权限矩阵（原始 ACP client 实测，E2）：default + reject 拦住了 edit；accept-edits/auto + reject 写文件且无权限请求；plan + allow 只写 app-data 计划文件，不写工作区。证据见 [P0 报告](../docs/evidence/phase0/P0-REPORT.md)。

### 权限：`allow` 是自动批准，不是人工审批

- `allow` 会自动选择第一个 `allow_once`/`allow_always`，可能批准 `execute`、`edit`、`fetch`、`other`，包括 **BypassSandbox** 请求；`--sandbox` 只约束 sandbox 内的工具命令，不是 `allow` 的安全网。
- DSH 侧不存在“逐动作人工批准”的 ACP 桥；日常环境禁止 `allow`。例外档只允许“一次性 VM/独立用户 + 穷尽 deny + 无密钥 + 无真实仓库”，且需用户书面批准。
- 本包默认 `permission: reject`，不提供 `allow` preset。

### 工作区：cwd 继承父会话，没有 per-run cwd

- 子进程 cwd = `request.cwd`（若提供）否则父会话当前有效目录；provider 无 per-run cwd 参数。
- 只读会话也必须在胶囊目录中打开；不要在真实仓库、主目录或含 `.env`/密钥的目录中运行。
- 跨 workspace 的任务：另开一个在目标目录的 DSH 会话，或走 headless；不要期望一次工具调用切换目录。

### 模型：固定，不可按次选择

- `cordis.patch.yml` 的 `args` 固定 `--model gemini-4-hydrogen-high`；`modelSelection: false`、`modelDiscovery: false`。
- 需要换模型/effort：修改 patch 后重新安装，或走 headless 的 `--model`/`--effort`。不要在运行时向子代理传模型参数。

### 结果：只有最终文本，没有 usage / 工具轨迹 / 结构化输出

- provider 只收集 commit 的 `agent_message_chunk` 文本；thoughts、tool calls、plans 等留在子会话日志，不进入父会话。
- 不暴露 usage、tool trace、`structured_output`；需要审计、配额、结构化结果时走 headless。
- 失败时可能保留部分文本，并返回固定 diagnostic：`Subagent failure (provider: ACP; stage: ...; category: ...)`；不要用 diagnostic 里的路径/凭据做推断。

### 续接：每次都是新会话

- 每次运行新进程、新 ACP session；provider 不暴露 `resume`/`load`，也不支持“追问上一轮”。
- 多轮任务用 headless `--conversation`（Phase 0 候选验证），或把多轮需求合并成一个自包含 prompt。

### 超时与取消：没有 provider 超时

- provider 不提供 prompt/run 超时，只靠父会话的 AbortSignal。
- 取消时 provider 会尽力发送 ACP `session/cancel`，随后走 stdin EOF → grace → 终止进程树；实际取消时延、无孤儿进程、下一次委派是否正常，**尚未在 provider 层验证**。
- 长任务必须由 DSH 外层加硬超时/看门狗；不要把 ACP 当可靠的长任务执行器。

### 进程与环境

- 每次运行新进程、无进程池；启动成本 = spawn + ACP 握手。碎任务会放大成本。
- provider 只做 credential-shaped 环境变量清洗（名称匹配 `KEY`/`PASSWORD`/`SECRET`/`TOKEN` 与 `DSH_*`）；`GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_CLOUD_*`、代理变量等**不保证被清除**。委派前先做父 env 断言；`config.env` 只允许白名单。
- `agentPreset`、`agentOptions`、`outputSchema`、depth cap 都不被 provider 支持；seam 会拒绝依赖这些能力的请求。

## 只读为什么仍需胶囊 + 后置断言

只读不是一项配置，而是一条可被复核的链路：

```text
胶囊 cwd（无密钥/无真实仓库）
  + default 模式（ACP server 默认；本包不显式设置）
  + permission: reject（只拦“会发 ask”的写）
  + 任务前快照 + 任务后哈希/diff 断言
  → 三者任一缺失：判 blocked，改 headless 或只读副本
```

P1-B e2e 的只读结论来自“委派前后 9 个文件长度/SHA256 不变”，属于**后置断言**，不是模式级保证；正式验收仍需补 default 模式断言与胶囊 cwd（见 [G3 未完成项](../docs/acceptance/G3.md)）。

## headless fallback（写入/结构化/续接）

`scripts/agy-headless.mjs` 是 P1-E 的适配器（候选）：调用官方 `agy -p` 的 stream-json 模式，返回一个 JSON envelope。它已通过离线契约测试（fake `agy`），但**真实 `agy` 端到端尚未演示**；测试通过不等于通道验收。

```powershell
node scripts/agy-headless.mjs --task "<自包含 prompt>" --workspace "<绝对目录>" --json
```

- 必填 `--task` / `--workspace`（绝对且存在，成为 child cwd）；prompt 走 stdin（stream-json user event），不进入 argv；`spawn` + `shell:false`。
- `--mode` 只接受 `accept-edits` / `auto` / `plan`；**不传 `--mode` 就不向 agy 传该 flag**，遵循 agy 自身 `agentMode` 设置（1.5.7+ 常为 auto，**不是只读保证**）。没有 `default` 值；`--mode default` 会被 preflight 拒绝（exit 2）。
- exit 码：`0` succeeded_candidate（仍只是证据）/ `1` failed / `2` rejected / `3` timeout / `4` blocked（认证、额度、权限、soft-deny）/ `130` cancelled。
- `ok:true` 只表示“可作候选证据”；**必须**用文件/diff/命令做后置断言。
- soft-deny 命中时即使 agy `SUCCESS` + exit 0，也映射为 `ok:false`、`status:blocked`、`denied:true`、`softDenied:true`、exit 4。
- envelope 的 `usage` 是 agy **会话累计**用量，不是本轮墙钟；`exitCode` 是 agy 子进程退出码，wrapper 的退出码按 status 映射。
- 写任务仍然必须：胶囊/worktree + `--sandbox`（默认开启）+ 显式后置断言 + `--timeout` + 人工运行前门；禁止 `--dangerously-skip-permissions`、`--remote-*`、未 allowlist 的 `--add-dir`。

完整参数、结果契约、真实运行待补项与手动 `agy -p` 兜底见 [headless fallback 指南](../docs/guides/headless-fallback.md)。

## 故障排查

| 症状 | 可能原因 | 处理 |
|---|---|---|
| doctor `agy-path` 失败 / `AGY_NOT_FOUND` | `agy` 未安装或不在 PATH | 按官方安装器安装；设置 `AGY_BIN` 或把 `%LOCALAPPDATA%\agy\bin` 加入 PATH |
| 子代理启动失败，diagnostic 为 `stage: process; category: process-start` | `command` 解析不到可执行文件；PATH 中没有 `agy`，或非 Windows 未设置 `AGY_BIN` | 设置 `AGY_BIN`，或把 `agy` 加入 PATH；`command` 已按 `AGY_BIN` → Windows 默认路径 → PATH 回退 |
| headless `status:rejected`，exit 2 | 参数非法（相对/不存在的 workspace、坏 schema、`--mode default`） | 按 diagnostic 的 Fix 修正；`--mode` 只能用 `accept-edits`/`auto`/`plan`，或省略以遵循 agy 设置 |
| headless `status:timeout`，exit 3 | 超过 `--timeout`（默认 300s，最大 1h） | 提高 timeout、拆分任务；确认无 `agy` 残留后重跑 |
| headless `status:blocked`，exit 4 | 认证/额度/权限拒绝，或 soft-deny | 区分 `denied`/`softDenied`；补 agy 权限规则或先登录；不要把 blocked 当成功 |
| `dsh --profile desktop --dump-config` 被拒绝 | desktop profile 由 Electron 独占管理 | 属预期限制；用 GUI/plugin_manager；安装验收改用干净 profile |
| 子代理失败 `stage: initialize` / `new-session` | `agy` 版本不兼容、未登录、ACP 不可用 | 跑 `agy --version`、`agy acp --help`；完成官方登录（ACP 可用 `agy acp --login`）；检查 Host diagnostic |
| 返回文本为空或只有部分内容 | `stopReason` 为 `max-tokens`/`refusal`/`error`，或任务太大 | 拆分任务；检查 stopReason；需要完整证据时走 headless |
| 子代理“只读”任务却出现文件变更 | session mode 不是 default；reject 没有拦住写 | 立即判 `blocked`，记录 diff/哈希；改用胶囊副本/headless，不要继续宣称只读 |
| 父会话看不到 usage / 工具轨迹 | ACP provider 能力限制 | 属预期；审计/成本场景改 headless |
| 无法追问上一轮 | 每次调用是新会话 | 用 headless `--conversation`，或合并成单轮 prompt |
| 无法按次选模型 | 模型固定在 patch 的 `args` | 修改 patch 后重装，或走 headless |
| 委派挂起/长跑不返回 | provider 无超时 | 由 DSH 外层 AbortSignal/硬超时兜底；取消等不到就终止进程树并记录 |
| DSH 升级后装配失败 | provider alpha，peer 精确锁步 | 同步升级 DSH 与 `@deepseek-ai/dsh-subagent-acp`；不要用 `latest`/范围版本 |
| 安装时 pnpm 报 peer 警告 | provider 的 peer 约束 | 跑 `dsh plugin --profile <p> why '@deepseek-ai/dsh-subagent-acp'`，确认精确 `0.2.3-alpha.3`；跑 `pnpm peers check` 看详情 |

## 安全与合规

- 只调用官方、未修改的 `agy`；不导出/复制 OAuth token、refresh token、cookie、keyring；不做 raw model proxy；不修改/绕过 runtime。
- prompt 里不放凭据、`.env`、客户数据、父会话 transcript、其他项目路径；子代理只回最终文本，但这不代表内容可信。
- 只读任务使用胶囊 cwd；写入任务使用 worktree + 人工运行前门；日志只记元数据，不落 prompt 正文/token。
- 消费者账号的 Interactions 可能被 Google 记录/审查；不要把机密/受监管数据交给消费者账号。
- 当前会话若为 `danger-full-access`，不能当作生产基线；生产应使用受限 preset + 审批。

## 测试与版本

```powershell
npm test                                  # 18/18：骨架 + doctor + headless 适配器（fake agy）
node --test tests/contracts.test.mjs      # 20/20：ACP provider 契约（fake ACP，P1-C/P1-D）
npm run doctor                            # 同 scripts/doctor.mjs
npm run pack:dry                          # 检查 npm 包内容
```

测试是静态/契约级验证，**不证明真实 e2e**：headless 测试用 fake `agy`，contracts 用 fake ACP child，均不消耗 Antigravity 额度。真实 ACP 只读 e2e 的证据见 [P1-B e2e 摘要](../docs/evidence/p1b/e2e-task-summary.md)；真实 headless 写入尚未演示。

版本锁步：provider `0.2.3-alpha.3`；`engines.dsh` 为 `>=0.2.3-alpha.3 <0.3.0-0`；`agy` e2e 基线 `1.5.22`（2026-12-05 本机 `1.5.23` 仅 doctor 与 `--input-format stream-json` 帮助复核；1.5.22 的 stream-json 支持依 changelog 推断，未现场跑）。任意版本变化都要重跑验收判据并重新归档证据。

## 目录结构

```text
dsh-antigravity-subagent/
  package.json                # dsh.bundle.patch、精确 provider 依赖、engines
  cordis.patch.yml            # ACP provider + doctor 插件 + preset + 基础工具
  index.js                    # antigravity_doctor 工具（只读）
  skills/antigravity-delegate/SKILL.md
  scripts/doctor.mjs          # CLI 诊断（--json；exit 0/1/2）
  scripts/doctor-lib.mjs
  scripts/agy-headless.mjs    # P1-E headless 适配器（候选）
  tests/skeleton.test.mjs
  tests/doctor-tool.test.mjs
  tests/headless.test.mjs     # 适配器离线契约（fake agy）
  tests/contracts.test.mjs    # ACP provider 契约（fake ACP，P1-C/P1-D）
  tests/fake-acp.mjs
  tests/fixtures/             # fake agy / provider harness / peer doubles
  README.md
```

## 治理链接

- 方案：[PLAN.md](../PLAN.md)
- 状态：[docs/status.md](../docs/status.md)
- G3 验收报告：[docs/acceptance/G3.md](../docs/acceptance/G3.md)
- 安装卸载：[docs/guides/install-clean-profile.md](../docs/guides/install-clean-profile.md)
- headless：[docs/guides/headless-fallback.md](../docs/guides/headless-fallback.md)
- 决策：[docs/decisions/](../docs/decisions/)（G2 已签：[GATE-G2-signoff.md](../docs/decisions/GATE-G2-signoff.md)；G1 DEC 仍为草案）
- 证据：[docs/evidence/phase0/](../docs/evidence/phase0/)、[docs/evidence/p1/](../docs/evidence/p1/)、[docs/evidence/p1b/](../docs/evidence/p1b/)
- 技能：[skills/antigravity-delegate/SKILL.md](skills/antigravity-delegate/SKILL.md)
- 安全：[security/threat-model-v0.1.md](../security/threat-model-v0.1.md)
