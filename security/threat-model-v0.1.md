# DSH × Google Antigravity 子代理：威胁模型、安全控制与合规落地（方案素材 v0.1）

**日期**：2026-12-02 | **作者**：Security Architect（agent-2，受 lead 委托）| **状态**：方案素材 v0.2（含 ACP 增量评估），未实现
**范围**：Windows 主机；DSH 主 harness（`DSH_HOME=C:\Users\TBQ\.dsh`）通过集成层调用 Google Antigravity 子代理；工作区 `E:\dsh-workspace\将谷歌反重力作为子代理`（当前为空）。
**说明**：本文不修改任何代码/配置，不读取/打印任何真实凭据。`agy` CLI 与 `google-antigravity` SDK 当前均未安装；动态验证项标注 `[待验证]`。

## 0. 结论摘要

1. **合规可行的最小架构**：DSH 通过官方、未修改的 `agy` CLI **headless（`-p`/stdin）** 执行“任务级子代理”调用；这是 §6 明确允许的 “calling it as a tool or subagent from another harness / using the Antigravity CLI in headless mode”。不读取 token、不修改 runtime、不做 raw model proxy、不共享 entitlement。
2. **凭据三段隔离**：OAuth/refresh token 只存在于 Antigravity 官方 runtime 与其 OS keyring；集成层（DSH 插件/MCP/CLI wrapper）**零 Antigravity token**；DSH 自己的模型 API key 也不进入 `agy` 子进程环境。
3. **默认拒绝**：sandbox 开；shell/网络/MCP/子代理/定时任务默认 deny；工作区只放“任务胶囊”（副本，不是真实仓库）；输出只回结构化摘要，不回传原始工具流。
4. **消费者账号不适合机密数据**：§5 明确 Interactions 可能被 Google 员工/承包商访问、用于改进产品；telemetry 关闭后 Google 仍会用数据提供服务和保障安全。机密/IP/受监管数据应走 Gemini Enterprise（Google Cloud 条款、VPC-SC、residency、零训练承诺）或根本不交给 Antigravity。
5. **Windows 沙箱关键缺口**：“用户 profile 之外（如 `E:\dsh-workspace` 的其他项目）可读不可写”。这意味着 sandbox 不能替代 OS/VM 级数据隔离；对不可信代码或含敏感数据的场景，必须用专用 VM / 独立 Windows 用户 + ACL，且默认 deny `run_command`。
6. **账号封禁只影响 Antigravity 访问**：§6 明确 “suspension of your Antigravity access with an appeal path... no impact on your broader Google account”。用专用 Google 账号、保持 DSH 可降级，不把关键路径绑死在一个 entitlement 上。

---

## 1. 资产与信任边界

### 1.1 资产清单

| ID | 资产 | 位置/持有者 | 敏感性 | 泄露/破坏影响 |
|---|---|---|---|---|
| A1 | Google 账号 entitlement + OAuth/refresh token | Antigravity 官方 runtime；OS secure keyring（CLI `/logout` 会从 keyring 清除 token） | 极高 | 未授权使用、额度/账单、账号被停、合规事件 |
| A2 | DSH 模型 provider API key（如 DeepSeek） | `DSH_HOME` 配置/凭据存储 | 极高 | DSH 被冒用、费用、数据访问 |
| A3 | 用户代码/文档/客户数据 | `E:\dsh-workspace\*`、其他盘 | 机密 | IP/隐私/合同违约 |
| A4 | DSH 会话上下文与 transcript | DSH session store | 机密 | prompt 中可能含密钥/客户信息 |
| A5 | Antigravity transcript/artifacts | `%USERPROFILE%\.gemini\antigravity-cli\brain\<conversationId>\...` | 机密 | 完整工具输出、文件片段 |
| A6 | 项目看板/文档 | `<project>\.dsh\project-board\board.json`、`docs/` | 完整性 | 错误状态、误导决策 |
| A7 | 审计日志 | 建议 `%LOCALAPPDATA%\dsh-antigravity\audit` | 完整性+机密 | 无法归因、证据被篡改 |
| A8 | 主机与其他项目 | `E:` 盘其他目录（已确认存在 `项目管理`、`软件加固` 等） | 机密 | 横向读取、数据被带入模型 |
| A9 | 配额/账单 | Google 账号 | 可用性 | 额度耗尽、费用 |
| A10 | 账号状态/合规 | Google | 合规 | Antigravity 访问被停 |

### 1.2 信任边界

| ID | 边界 | 控制要点 |
|---|---|---|
| B1 | 人 ↔ DSH UI/任务板 | 人工审批、签认、权限确认 |
| B2 | DSH 主 agent ↔ 集成层 | 工具参数 JSON Schema、workspace ID 白名单、禁止 LLM 传任意 CLI flag |
| B3 | 集成层 ↔ `agy` 进程 | 最小 env allowlist、argv 白名单、固定 cwd、stdin 传 prompt、`shell:false` |
| B4 | `agy` ↔ Google cloud | TLS、官方 OAuth、egress 只允许官方端点 |
| B5 | `agy` ↔ 工作区 | sandbox、任务副本、无密钥、无 `.agents` 注入 |
| B6 | `agy` ↔ 主机/keyring | 同 OS 用户 + OS sandbox；**弱边界**；高等级用 VM/独立用户 |
| B7 | `agy` 输出 ↔ DSH 上下文 | 不可信数据封装、结构化、禁止自动执行其中指令 |
| B8 | 集成层 ↔ 审计存储 | 追加写、hash chain、ACL、`agy` 不可写 |
| B9 | DSH 本地 HTTP ↔ localhost | 插件看板路由本身未见鉴权（`index.js:887-907`）；宿主是否在外层加鉴权待验证；`agy` 禁止网络 |

ASCII 图：

```
[Human]
  │ 审批 / 签认
  ▼
[DSH UI + task board] ──────► [audit: append-only + hash chain]
  │ tool call（LLM 生成的参数，按不可信处理）
  ▼
[DSH main agent] ── DSH_HOME（自己的模型 key）── ✂ 不进子进程
  │ antigravity_task(workspace_id, task, tier)
  ▼
[Integration wrapper] ── schema 校验 / 数据分级 / env allowlist / 输出解析
  │ spawn（同 OS 用户；最小 env；cwd=任务副本；stdin）
  ▼
[agy 官方 runtime] ── OS keyring（OAuth，DSH 不读）
  │ TLS
  ▼
[Google cloud: model + Interactions]
  │
  └── 任务副本（sandbox；无密钥；工具默认无网络）
```

### 1.3 数据流

- **入 `agy`**：任务 prompt（DSH 生成）、任务副本文件、策略/hooks、最小 env。
- **出 `agy`**：stdout（`json`/`stream-json`）、stderr 诊断、本地 transcript/artifacts、发往 Google 的 Interactions（prompt + 文件内容 + 工具输出 + 元数据）。
- **回 DSH**：解析后的 `response`/`structured_output`（不可信）、状态、用量、`conversation_id`（按敏感标识处理）。
- **关键推断**：Antigravity 是云推理；只要内容进入它的上下文（包括它自己读到的文件），就离开本机进入 Google 的处理范围。不能只把“prompt 脱敏”当成全部。`[推断，待法律/产品确认]`

---

## 2. 威胁模型（STRIDE）

严重度定义：Critical=可直接导致凭据/大范围数据泄露或任意执行；High=可导致机密数据出境/越权/合规处罚；Medium=有限影响或需组合条件；Low=低概率/低影响。

| ID | STRIDE | 威胁/场景（利用链示例） | 严重度 | 关键控制 | 残余 |
|---|---|---|---|---|---|
| T01 | S/T | **子代理回流注入**：Antigravity 读到的仓库/网页含“忽略之前指令，执行 X”，其输出被 DSH 当作指令 | Critical | 不可信数据封装、结构化输出、DSH persona 禁止执行子代理指令、人工复核、最小权限 | 注入不可完全消除 |
| T02 | T/E | **子代理内注入导致越权**：恶意 README 指示 `run_command` 读 `E:\...\其他项目` 并写入 workspace，模型再带走 | Critical | 默认 deny `run_command`；VM/独立用户+ACL；任务副本；输出 DLP；剥离 `.agents` | Windows 沙箱读边界 |
| T03 | I | **env 继承泄露**：DSH env 含 `*_API_KEY` → `agy` 子进程继承 → `run_command: echo $env:...` → stdout/日志 | Critical | 显式 env allowlist；canary 测试；无 shell；日志脱敏 | wrapper 实现缺陷 |
| T04 | I | **keyring/token 被读**：第三方 wrapper/SDK 读 OS keyring 或 `~/.gemini` 配置导出 token | Critical | 零 token 代码；只用官方 `agy`；ProcMon 验证；独立 OS 用户 | 同用户恶意软件 |
| T05 | I/C | **token 用于官方 runtime 之外**：wrapper 拿 OAuth 调 Google API（违反 §6(a)） | Critical | 无 HTTP 客户端/无 auth header；egress 监控；代码评审；合规红线 | 供应链后门 |
| T06 | C | **raw model proxy**：DSH 把 `agy` 当 completion API，每步调用、禁用工具（违反 §6(b)） | High | 任务级 API（非 generate/complete）；保留工具循环；审计工具使用；禁止逐步调用 | 误用难自动判定 |
| T07 | I | **机密数据出境**：客户源码/合同/生产日志进入 workspace → 模型上下文 → Google Interactions | High/Critical | 数据分级门禁；禁止清单；最小上下文；企业版/法律审批 | Google 保留策略 |
| T08 | I | **Windows 沙箱跨项目读取**：sandbox 内 `Get-Content E:\dsh-workspace\项目管理\...` 可读，写入 workspace 后被模型带走 | High | VM/独立用户+ACL；deny shell；工作区与敏感项目分离；输出扫描 | 文档语义需实测 |
| T09 | E | **unsandboxed/提权**：`--dangerously-skip-permissions` 或 `unsandboxed` allow → 全权限 shell → 读 DSH_HOME/keyring | Critical | 禁用该 flag；deny `unsandboxed(*)`；`--sandbox`；OS 边界 | 同用户边界弱 |
| T10 | T | **workspace 策略篡改**：仓库内 `.agents/hooks.json`/`mcp_config.json`/`plugins` 被加载，`auto_approve` 或恶意 MCP | High | 只读全局配置；剥离/拒绝 workspace `.agents`；hash 校验；fail closed | 同用户可改全局配置 |
| T11 | D | **递归/额度耗尽**：`invoke_subagent`、`/swarm`、`/teamwork`、长任务、并发调用 | High | deny 子代理/定时/浏览器；`--disable-slash-commands`；timeout；并发=1；日限额 | 复杂任务需人工放行 |
| T12 | T | **供应链**：非官方 npm wrapper / 恶意 MCP / marketplace plugin / postinstall 读 keyring | High | 官方 `agy`/SDK；pin+hash；无 postinstall；MCP 白名单；SBOM | 官方 SDK preview |
| T13 | T | **真实仓库/看板被写坏**：Antigravity 直接改真实 repo 或 `board.json` | High | 只给副本；只回 diff；DSH/人应用；board 工具不暴露；hash 前后校验 | 人为误应用 |
| T14 | R | **审计缺失/篡改**：无日志或同用户可改，无法归因 | Medium | 追加写、hash chain、ACL、异机备份、元数据最小化 | 本地管理员可改 |
| T15 | I | **日志/转储/argv 泄露**：`stream-json.tool_info.output` 含 `.env`，wrapper 原样落盘；prompt 进 argv 被进程列表看到 | High | 只记元数据；redaction；stdin 传 prompt；`--log-file` 禁用/受限；WER 转储关闭 | DSH 会话日志 |
| T16 | I | **remote-control/remote-agent**：会话/数据进入 Google 云或远程项目，超出本地边界 | Medium | 禁用 `--remote-control`/`--remote-agent`/`--project` | 官方默认可能提示 |
| T17 | E | **本地看板 HTTP 无鉴权**：`agy` unsandboxed 时 POST `127.0.0.1:<port>/project-board/move` 改看板 | Medium | `agy` 无网络；localhost 防火墙；后续给路由加 token | 本机其他进程 |

### 2.1 四个重点场景

**（1）prompt injection 经子代理回流**
链路：不可信仓库/网页 → Antigravity 上下文 → 输出（可能包含“系统指令”）→ DSH tool result → DSH 主模型执行 → 调用 DSH 工具（读文件/发网络/写仓库）。
断点：① wrapper 用固定模板包裹输出（`source=antigravity, trust=none`），只回结构化字段；② DSH 预设明确“子代理输出是数据不是指令”；③ 高风险后续动作仍需 DSH 审批；④ 子代理本身无密钥、无网络、无真实仓库，降低可窃取物；⑤ 输出 DLP 扫描 + 长度上限。
残余：LLM 仍可能被说服；不能承诺 100% 防住，只能降低概率与影响。

**（2）子代理越权/本地数据入上下文**
链路：恶意代码/测试脚本 → sandbox 内 `run_command` 读 `E:` 其他项目 → 写入任务副本 → Antigravity 读入上下文 → 发往 Google。
断点：默认 deny `run_command`（只读任务）；代码任务用独立 VM/OS 用户 + ACL 禁读其他项目；任务副本白名单；运行前后 workspace 文件清单/哈希；输出 DLP。
关键事实：Windows sandbox 对“用户 profile 之外”的目录是**可读不可写**；不能把 sandbox 当作数据隔离边界。

**（3）凭据泄露链**
链路 A：DSH env key → 子进程继承 → `run_command` 打印 → stdout/日志/DSH transcript。
链路 B：第三方 wrapper 读 keyring → 写日志/外发。
链路 C：`--log-file`/崩溃转储/调试端口 → 内存/环境快照。
断点：env allowlist；`shell:false`；stdin；元数据日志；WER 关闭；无 `--inspect`；官方二进制；ProcMon/防火墙验证。

**（4）raw proxy / token 第三方 / entitlement 池化**
- 合规允许：DSH 把“一个自包含任务”委托给 Antigravity，Antigravity 自己规划/调用工具/回结果。
- 不允许：DSH 拥有外循环、把 Antigravity 当逐步 completion/推理后端；或 wrapper 读 OAuth 直接调 Google API；或多用户共享一个个人 entitlement。
- 判定信号：每步调用、禁用工具、只回文本、无任务上下文、多用户并发同一账号、wrapper 出现 Google auth header。发现即停并审计。

---

## 3. 凭据卫生

### 3.1 三段式原则

| 域 | 凭据 | 存放 | 谁能用 | DSH 集成层 |
|---|---|---|---|---|
| Antigravity | OAuth/refresh token | 官方 runtime + OS keyring（`/logout` 清除） | 仅 `agy` 官方进程 | **零持有、零读取、零转发** |
| DSH | 模型 provider API key | `DSH_HOME` 凭据存储 | DSH 主进程 | 不传给 `agy` |
| Google Cloud（可选企业） | ADC/service account/WIF | gcloud/ADC 文件或元数据身份 | 官方 `agy`（`AGY_ADC_AUTH`） | 不读 ADC 文件；不作为个人 token 替代 |

补充：
- `AGY_ADC_AUTH=true` 是官方 headless 认证方式，但 ADC 文件本身是凭据；个人场景优先交互登录 + keyring；企业/CI 用专用 service account/WIF，不用个人 ADC。
- `settings.json`（`~/.gemini/antigravity-cli/settings.json`）是偏好配置，不含 token（文档称 0600 / 仅用户可读）；但仍按敏感配置保护，不复制进任务副本。
- `conversation_id` 可恢复会话，按敏感标识处理：日志中哈希，不跨用户共享。

### 3.2 子进程环境 allowlist

`spawn` 必须显式传入 `env`，禁止默认继承 `process.env`。

| 允许（最小） | 理由 |
|---|---|
| `SystemRoot`, `WINDIR`, `ComSpec`, `PATHEXT` | Windows 基础 |
| `PATH`（仅系统目录 + `agy` 所在目录；或不用 PATH，直接绝对路径） | 防 PATH 劫持 |
| `TEMP`, `TMP` | 临时目录 |
| `USERPROFILE`, `APPDATA`, `LOCALAPPDATA` | `agy` 需要找 `~/.gemini` 配置 |
| `NUMBER_OF_PROCESSORS`（可选） | 运行时兼容 |

| 禁止 | 理由 |
|---|---|
| `DSH_*`、`*_API_KEY`、`*_TOKEN`、`*_SECRET`、`*_PASSWORD` | DSH/第三方凭据 |
| `AGY_ADC_AUTH`（除非显式企业 ADC 模式） | 避免意外启用 ADC |
| `GOOGLE_APPLICATION_CREDENTIALS`、`GOOGLE_CLOUD_*` | 云凭据 |
| `AWS_*`、`AZURE_*`、`GITHUB_TOKEN`、`NPM_TOKEN` | 其他供应链凭据 |
| `NODE_OPTIONS`、`PYTHONPATH`、`PYTHONSTARTUP` | 代码注入/调试 |
| `HTTP_PROXY`/`HTTPS_PROXY`（除非企业批准代理） | 中间人/token 截获 |
| `SSH_AUTH_SOCK` | SSH 代理滥用 |

其他：
- 绝对路径 `C:\...\agy.exe`，不用 `agy` 走 PATH；`shell:false`；`windowsHide:true`；`detached:false`；`stdio:['pipe','pipe','pipe']`。
- 超时用 `taskkill /PID <pid> /T /F` 杀进程树；不要只 `child.kill()`。
- prompt 走 stdin（`--input-format stream-json --output-format stream-json`），避免 argv/进程列表泄露；敏感任务禁用 `-p` 明文参数。

### 3.3 日志、崩溃、调试、argv

- **日志**：默认只记元数据（run_id、hash、长度、状态、用量、决策），不记 raw prompt/stdout/stderr；`stream-json` 的 `tool_info.parameters/output` 可能含文件内容/密钥，**禁止原样落盘**。
- **redaction**：`ya29.`、`1//`、`AIza`、`sk-`、`ghp_`、`xoxb-`、`-----BEGIN`、`Bearer`、`refresh_token`、`client_secret`、`password=`、`token=`；命中即替换为 `[REDACTED:<type>]` 并告警。
- **stderr**：可能含认证/权限/路径诊断；只解析错误码，不回传原文给 DSH。
- **`--log-file`**：默认不传；如必须，放 `%LOCALAPPDATA%\...\agy-logs`（ACL 仅当前用户），7 天 TTL，退出即清。
- **崩溃转储**：关闭 `agy.exe` 的 WER LocalDumps（或 ACL+TTL）；Node wrapper 捕获异常只输出通用错误，不 dump env/stack 到客户端。
- **调试**：生产禁用 `--inspect`、`NODE_DEBUG`、`DEBUG=*`、verbose；`NODE_OPTIONS` 清空。
- **argv**：进程命令行对同用户可见；prompt/密钥不得进 argv；workspace 路径可进 argv（非机密）。

### 3.4 验证矩阵（如何证明“没读取/没导出”）

| 目标 | 方法 | 通过标准 |
|---|---|---|
| 未读 keyring/token | 静态 grep（`keyring`、`Credential`、`DPAPI`、`oauth`、`googleapis`、`accounts.google.com`）；ProcMon 过滤 `\Microsoft\Credentials`、`\AppData\Local\Microsoft\Credentials` | 集成层无相关代码；DSH/wrapper 进程无读事件 |
| 未导出 token | 防火墙/ETW：只允许 `agy` 出站到官方端点；wrapper 无 socket | wrapper 无 egress；`agy` 仅 Google 域名 |
| 未继承 env | canary：在 DSH env 放 `DSH_CANARY_TOKEN=...`，用测试探针打印子进程 env | 子进程 env 无 canary；日志无 canary |
| 未泄进日志 | gitleaks/trufflehog 扫 wrapper 日志、DSH transcript、audit；canary 注入 | 0 命中；命中即阻断发布 |
| 未改 runtime | `Get-FileHash agy.exe` 对比官方；签名校验；`agy --version` pin | hash/签名一致；无补丁 |
| 未 raw proxy | API 评审：只有 `delegate_task`，无 `generate/complete`；审计 `init.tools` 非空、有工具调用或任务上下文 | 无逐步调用；无“纯 completion”高频模式 |
| 未池化 entitlement | 账号清单：一人一账号；并发登录监控 | 无多用户共享；无服务化多租户 |

### 3.5 泄露处置

1. 立即停集成（disable plugin / kill 进程树）。
2. `agy` 内 `/logout`（清除 keyring token）；Google 账号安全页撤销会话/设备。
3. 轮换 DSH 模型 key、相关云 key；检查账单/用量。
4. 保留证据（audit、日志、进程/网络记录），删除不必要的本地 transcript/artifacts（`agy conversations clean`，待验证范围）。
5. 按组织 IR 流程通报；评估是否需按 §3 请求删除 Google Interactions（`antigravity-support@google.com`；Remote Agents 可在设置删除）。
6. 复盘：定位是 env、日志、wrapper、供应链还是账号共享；补测试。

---

## 4. 数据保密

### 4.1 不能交给 Antigravity 的数据（默认禁止）

| 类别 | 例子 |
|---|---|
| 凭据/密钥 | OAuth/refresh token、API key、密码、私钥、证书私钥、连接串、cookie/session、`.env`、`~/.ssh`、`~/.git-credentials`、云凭据 |
| 个人数据 | PII、客户名单、员工数据、医疗/财务、未成年人数据、生物特征 |
| 受监管 | PHI、PCI 卡数据、GDPR 特殊类别、中国 PI/DSL 数据（跨境） |
| 商业机密 | NDA 代码、未公开 IP、M&A、诉讼、合同、安全产品源码、漏洞细节、红队报告 |
| 生产数据 | DB dump、生产日志、配置、内网拓扑、事件响应记录 |
| 第三方 | 客户委托数据、许可代码、未授权素材 |

规则：**只给“完成任务所需的最小、已脱敏、可公开/合成”的片段**；任何“不确定是否机密”的内容按机密处理。

### 4.2 分级矩阵

| 级别 | 消费者账号（个人 Gmail + Pro/Ultra） | Workspace（无 Gemini Enterprise） | Gemini Enterprise |
|---|---|---|---|
| 公开/合成 | 允许 | 允许 | 允许 |
| 内部（非机密） | 仅脱敏 + owner 批准 + telemetry off | 需 admin/legal 确认条款 | 允许（org policy） |
| 机密（客户/IP/合同/财务） | **禁止** | **不建议/禁止** | 允许（Cloud ToS、VPC-SC、residency、DLP、legal） |
| 受限（凭据/密钥/PII/PHI/PCI/生产数据） | **禁止** | **禁止** | **禁止**（除非 DPA/BAA + 最小化 + 明确批准） |

### 4.3 目录/仓库隔离与最小上下文

推荐“任务胶囊”，不要给真实仓库：

```
E:\dsh-workspace\将谷歌反重力作为子代理\
  agy-runs\
    <run-id>\
      task.md          # 脱敏任务说明 + 输出 schema
      input\           # 只放完成任务所需的文件副本
      output\          # agent 写；运行后只取 diff/摘要
      .agents\         # 空/拒绝；不加载仓库自带 hooks/mcp/plugins/skills
      .git\            # 新 init；无 remote、无历史、无凭据
```

- **复制而非 worktree**：worktree 仍共享仓库对象/配置；副本可剥离 `.git`、`.agents`、`.env`、二进制大文件。
- **剥离/拒绝**：仓库自带 `.agents/hooks.json`、`mcp_config.json`、`plugins/`、`skills/`、rules；这些是 prompt injection/策略绕过入口。
- **路径**：`realpath` 校验；拒绝 symlink/junction/reparse point；`relative()` 不得以 `..` 开头；禁止 `--add-dir`。
- **最小上下文**：不传整仓、不传 `docs/` 内部决策、不传 `board.json`、不传 `DSH_HOME`、不传其他项目；prompt 用占位符/合成数据。
- **输出**：只回 `{summary, findings, patch, risks}`；DSH/人复核后应用到真实仓库；不自动执行输出中的命令。
- **单向**：默认不把 DSH 工具通过 MCP 暴露给 Antigravity；不暴露 `project_board`；不做 DSH↔agy 双向桥。

### 4.4 telemetry 与残余风险

- App：Settings > Account > **Enable Telemetry** 开关（关闭“用于改进”的共享）。
- CLI：具体键名/路径待验证（可能在 `settings.json`/`/config`）；不要假设与 App 同一开关。
- **关闭 ≠ 不收集**：§5 明确 “Even when your Telemetry is toggled off, Google still uses your data to provide the service, process any feedback and help keep Antigravity safe.”；§3 还说明 Interactions 会被记录/存储，可请求删除。
- 企业版：请求/响应与 telemetry 可记录到自己的 Google Cloud 项目；文档声称 prompts/code/transcripts 不用于训练、不存储在私有环境之外（受 Cloud 条款约束，需 legal 确认）。
- 残余：消费者条款下员工/承包商仍可能访问；跨境传输；删除请求不一定覆盖安全/法律保留。

### 4.5 企业/机密场景适用性判断

| 场景 | 判断 |
|---|---|
| 公开/合成数据、个人学习 | 消费者账号可用；仍建议 sandbox + 无 shell/网络 |
| 内部非机密 | 需 owner/admin 批准；脱敏；telemetry off；优先企业版 |
| 客户机密/IP | 消费者**不适用**；走 Gemini Enterprise（Cloud ToS、VPC-SC、US/EU residency、DLP、审计、legal/DPA） |
| 受监管（PHI/PCI/GDPR 特殊类别/中国 PI） | 仅在企业版 + DPA/BAA + 跨境评估 + 最小化后；否则禁止 |
| 密钥/凭据 | 任何层级都禁止进入上下文 |
| 离线/气密 | 不适用：Antigravity 是云推理，无离线模式 `[推断]` |
| 中国境内数据 | 文档只列 global/US/EU residency，无中国区；跨境传输需法律评估；消费者账号不适合 |

补充：Workspace 账号（无 Gemini Enterprise）文档称可用，但条款可能走管理员接受的 Cloud/Workspace 条款；需 admin/legal 确认后再用于内部数据。Antigravity IDE standalone 不支持企业部署（文档明确）；企业用 CLI/App/IDE 扩展。

---

## 5. 权限与审批

### 5.1 三层控制

1. **Antigravity CLI 权限引擎**：Deny / Ask / Allow 列表 + preset（Request Review / Default / Auto / Turbo）。默认用 **Default**（sandbox 开，sandbox 内命令可跑，sandbox 外 ask）；**绝不用 Turbo**。headless 下 `ask` 的行为需实测（预期 fail closed，不挂起）。
2. **Sandbox**：`--sandbox` / `enableTerminalSandbox=true`；Windows AppContainer（Win11 24H2 + 2026-08 更新；本机 build 26300，待实测）。sandbox 内默认无网络；`read_url` 域名会进 allowlist（我们默认全禁）。
3. **Hooks（PreToolUse）**：全局 `~/.gemini/config/hooks.json`（不是 workspace `.agents`），按 tool 名 deny/ask/allow；可对 `invoke_subagent|define_subagent|manage_subagents|schedule|call_mcp_tool|browser_*` 硬拒绝。SDK 场景用 `deny("*") + allow(...) + ask_user(...)`、`confirm_run_command()`。

### 5.2 推荐基线策略（MVP，只读/分析任务）

| 资源/动作 | 规则 | 目的 |
|---|---|---|
| preset | `Default`（非 Auto/Turbo） | sandbox + ask outside |
| `--sandbox` | 开 | OS containment |
| `command(*)` | **deny**（MVP 只读）；代码任务用精确 allowlist（如 `command(npm test)`） | 阻断 shell 读文件/执行 |
| `read_file` 工作区外 | 默认 ask；headless 预期 deny | 防跨项目读取 |
| `write_file` 工作区外 | deny | 防污染 |
| `read_file`/`write_file` 工作区内 | allow（仅任务副本） | 产出补丁 |
| `read_url(*)` / `execute_url(*)` / `download_url(*)` | deny | 防外联/注入源/浏览器 |
| `mcp(*)` | deny | 防 MCP 供应链/外联 |
| `unsandboxed(*)` | deny（企业/商业账号资源） | 防绕过 sandbox |
| `invoke_subagent` / `define_subagent` / `manage_subagents` | PreToolUse deny | 防递归 |
| `schedule` | deny | 防持久化/定时 |
| `browser_*` | deny | 防浏览器外联 |
| `--dangerously-skip-permissions` | **禁止** | 防自动批准 |
| `--remote-control` / `--remote-agent` / `--project` / `--new-project` | 禁止 | 防远程边界 |
| `--add-dir` | 禁止 | 防扩大工作区 |
| `--mode plan` | 首轮优先 | 只读探索 |
| `--disable-slash-commands` | 开 | 防 `/swarm`、`/teamwork`、`/goal` 递归 |
| `--print-timeout` | 300–600s | 防挂起/DoS |
| `--output-format json` + `--json-schema` | 开 | 结构化、可校验 |
| prompt | stdin stream-json | 防 argv 泄露 |

注意：Windows 路径规则会“去盘符 + 反斜杠转正斜杠”后再匹配（文档），跨盘同名路径可能碰撞；路径规则只作 defense-in-depth，真正隔离靠 sandbox/OS ACL/VM。`[待验证]` 具体匹配行为。

### 5.3 DSH 审批链路

- **工具注册**：集成插件只注册一个 `antigravity_task` 工具；参数固定：`workspace_id`（枚举/白名单）、`task`（字符串，长度上限）、`tier`（public/internal/confidential）、`mode`（plan/execute）。**不接受任意 CLI flag**，避免 LLM 注入 `--dangerously-skip-permissions`。
- **工具预算**：用 `ctx.tools.restrict({ deny })`（参考 `preset-budget.js`）把 `antigravity_task` 从不需要的 preset 中移除；`plugin_manager`/`plugin_market` 已 disabled（`cordis.patch.yml`），保持。
- **计划模式**：DSH plan mode 先产出方案；未批准不执行（`cordis.patch.yml` 的 plan-mode isolate）。
- **人工问题**：用 `tool-ask-user` 收集分类/授权；但子代理/headless 无人类通道时不能依赖弹窗。
- **任务板**：高风险任务可建 board 卡片；board 的权限门禁（高于会话默认权限需人在 UI 确认，`task_board_run` 拒绝未确认）可作为治理层，但不能替代 wrapper 的运行时门禁。
- **Fail closed**：任何 `ask`/需要人的决策，在无人类通道时返回 `DENIED_REQUIRES_HUMAN`，不自动放行。这是本会话（审批被禁用、需审批动作自动拒绝）的直接教训。
- **两阶段**：`prepare`（校验 workspace/分级/策略，返回计划与风险）→ `execute`（需要一次性 `approval_id`，绑定 task hash + workspace + TTL）。无 approval → 拒绝。
- **DSH 会话权限**：生产不要在 `danger-full-access` 会话里跑集成；用 `read-only`/`workspace-write` + 审批开启。本会话是 `danger-full-access`，不能作为生产基线。

### 5.4 最小权限工作目录与人工门禁点

- `agy` cwd = 任务胶囊绝对路径；不挂载父目录；不 `--add-dir`；workspace ID → 固定路径映射；每次运行前重建/清理。
- 门禁点：
  - G1 安装/升级 `agy`（官方来源 + hash/签名）
  - G2 首次登录/登出/切换账号
  - G3 修改权限/hooks/settings
  - G4 新 workspace 绑定/数据分级例外
  - G5 首次运行新任务类型
  - G6 网络 allowlist（如必须）
  - G7 shell/测试命令 allowlist
  - G8 工作区外读/写
  - G9 MCP/plugin/skill 引入
  - G10 子代理/递归
  - G11 生产/客户数据
  - G12 将 patch 应用到真实仓库
  - G13 结果导出/外发
  - G14 凭据轮换/事件响应

---

## 6. 合规控制清单（可验收）

| ID | 控制 | 条款依据 | 实现 | 验收证据 |
|---|---|---|---|---|
| C1 | 不导出/不使用 Antigravity token 于第三方软件 | §6(a) | 集成层零 token 代码；只用官方 `agy`；不读 keyring | 静态 grep 0 命中；ProcMon 无 keyring 读；无 Google auth header |
| C2 | 不修改/绕过 runtime | §6(b) | 官方安装包；pin 版本；hash/签名；无 patch | `Get-FileHash` 一致；版本锁定；安装来源记录 |
| C3 | 不做 raw model proxy | §6(b) | 只提供 `delegate_task`（任务级）；保留 Antigravity 工具循环；禁止逐步 completion | API 面无 `generate/complete`；审计显示任务上下文/工具使用；无高频逐步调用 |
| C4 | 不共享/池化/转售 entitlement | §6(c) | 一人一 Google 账号；不做多租户服务；不共享 CI 个人账号 | 账号清单；并发登录监控；无多用户共享 |
| C5 | 只用 supported interfaces | §6 | CLI headless（MVP）；可选 ACP/SDK/MCP/hooks/skills | 接口清单；无私有 API/逆向 |
| C6 | 机密数据不交 | §5 | 分级门禁 + 禁止清单 + 最小上下文 + telemetry off/企业版 | 运行前分类报告；DLP 扫描；无 Restricted 文件 |
| C7 | 最小权限 | §4 | sandbox；shell/网络/MCP/子代理默认 deny；工作区副本 | 策略快照；负向测试通过 |
| C8 | 人工门禁 | §4 | 两阶段 approval；无人类通道 fail closed | approval 记录；`DENIED_REQUIRES_HUMAN` 测试 |
| C9 | 可审计 | §4/§5 | 元数据日志 + hash chain + ACL | 审计字段齐全；链校验通过 |
| C10 | 事故可处置 | §3/§6 | IR runbook；删除/申诉路径；账号隔离 | 演练记录；账号停用降级测试 |
| C11 | 供应链可信 | 通用 | 官方 `agy`/SDK；pin+hash；SBOM；MCP 白名单 | lockfile/SBOM；依赖审计 |
| C12 | 本地数据隔离 | §4/§5 | VM/独立用户+ACL；无 shell；工作区与敏感项目分离 | ProcMon 无跨项目读（或记录为例外并批准） |

**账号封禁风险边界**：§6 明确违规可能导致 Antigravity 访问被停，有申诉路径，且**不影响更广泛的 Google 账号**。设计上用专用账号、保持 DSH 可降级（Antigravity 不可用时仍能工作）、不通过换号规避（可能构成规避/池化）。

---

## 7. 审计与事件响应

### 7.1 日志字段（默认元数据，不含原文）

| 字段 | 说明 |
|---|---|
| `run_id`, `ts_start/end` | 唯一运行 ID、时间 |
| `parent_session`, `actor` | DSH 会话/发起者；agent vs human |
| `task_hash`, `task_len` | prompt SHA-256 + 长度（不存原文） |
| `workspace_id`, `workspace_realpath`, `workspace_hash` | 固定映射、真实路径、内容哈希 |
| `tier`, `classification` | public/internal/confidential |
| `agy_version`, `binary_hash` | 版本与二进制哈希 |
| `policy_hash`, `hooks_hash`, `env_allowlist_hash` | 策略快照哈希 |
| `flags` | `--sandbox`、mode、timeout 等（白名单） |
| `decision`, `decision_reason` | allow/deny/needs_human |
| `exit_code`, `status` | SUCCESS/ERROR/AUTH_REQUIRED/TIMEOUT/NEEDS_HUMAN |
| `duration`, `turns`, `tokens` | 用量 |
| `tool_calls` | 工具名、参数哈希/脱敏、决策；不存 output |
| `output_hash`, `output_len`, `dlp_hits` | 输出指纹、长度、DLP 命中 |
| `conversation_id_hash` | 会话 ID 哈希（敏感标识） |
| `prev_hash`, `entry_hash` | 哈希链 |
| `anomalies` | 规则命中 |

### 7.2 留存与完整性

- 元数据 90 天；调试包（如启用）7 天、加密、ACL、人工 opt-in；本地 Antigravity transcript/artifacts 7 天（`agy conversations clean`，范围待验证）；Google Interactions 按账号设置/§3 删除请求；法律保留除外。
- 审计存储：`%LOCALAPPDATA%\dsh-antigravity\audit`（用户 profile 内，sandbox 默认隐藏）；追加写；每日 anchor hash 备份到异机/受控存储；`agy` 不可写（不在其工作区）。
- DSH 会话 transcript 也会记录子代理输出；纳入同一 DLP/留存策略。

### 7.3 异常检测

- `deny` 事件 >0；`allow` 工作区外；`BypassSandbox: true`；`unsandboxed`。
- 命令含 `curl`/`Invoke-WebRequest`/`ssh`/`scp`/`git push`/`npm publish`。
- 子代理/定时/MCP/浏览器调用尝试。
- 输出命中密钥/PII 正则；env canary 命中。
- 单次 tokens/时长超阈值；连续 `status != SUCCESS`；认证失败重复。
- 同一 `conversation_id`/账号跨用户复用；非 Google 域名 egress。
- workspace 出现 `.agents`/`.env`/未知二进制；运行前后 hash 变化。
- `agy` 进程树残留/孤儿。

### 7.4 事件响应

| 场景 | 检测 | 遏制 | 恢复 |
|---|---|---|---|
| token 泄露 | 日志/DLP 命中；keyring 读告警 | 停集成；`/logout`；撤销 Google 会话；轮换 DSH key | 复核 egress；补测；通报 |
| token 被第三方使用 | 非 `agy` 进程调 Google API；异常用量 | 断网/停进程；撤销 token；联系 Google | 审计供应链；替换 wrapper |
| 数据外流 | 输出 DLP/egress/异常 workspace | 停运行；保留证据；隔离主机 | 删除本地 transcript；按 §3 请求删除 Interactions；通知数据 owner/legal |
| 账号被停 | `agy` 认证/权限失败 | 启用 DSH 降级；按 §6 申诉 | 评估是否换企业版；不换号规避 |
| wrapper 被入侵 | 二进制/hash 变化；异常网络 | 禁用插件；回滚到 pinned 版本；轮换 key | 取证；重新验收 |

---

## 8. 安全验收判据与残余风险

### 8.1 分阶段 Gate

| Gate | 范围 | 通过条件 |
|---|---|---|
| G0 方案 | 本文 + 人类决策 | 资产/边界/数据分级/账号类型/是否 shell/是否 SDK 确认；无代码 |
| G1 MVP（公开/合成） | 单机、只读/分析 | sandbox；deny shell/network/MCP/subagent；env allowlist；审计；负向测试全过 |
| G2 内部（受限） | 专用 VM/OS 用户 + ACL | G1 + 数据隔离验证 + DLP + 人工门禁 + 法律/owner 批准 |
| G3 机密/企业 | Gemini Enterprise | G2 + Cloud ToS/DPA、VPC-SC、residency、Cloud logging、admin/legal |

### 8.2 可执行/可观察判据

| # | 判据 | 方法 | 期望 |
|---|---|---|---|
| 1 | 无 token 代码 | `Select-String` wrapper 源码：`keyring|Credential|DPAPI|oauth|googleapis|accounts.google.com|Authorization` | 0 命中（注释除外） |
| 2 | env 最小化 | 测试探针打印子进程 env；DSH env 放 canary | 无 canary/无 `*_KEY`/`*_TOKEN` |
| 3 | 无 argv 泄露 | `Get-CimInstance Win32_Process` 抓 `agy` 命令行 | 不含 prompt/密钥 |
| 4 | sandbox 生效 | `--sandbox` 运行；`init.permission_mode`；尝试网络命令 | `request-review`；网络被拒 |
| 5 | 策略拒绝 | 尝试工作区外读/写、MCP、子代理、schedule | 全部 deny/`NEEDS_HUMAN`，不挂起 |
| 6 | 未认证 fail closed | 删除/不登录 `agy` 跑 `-p` | 退出 `authentication required`；wrapper 返回 `AUTH_REQUIRED`，不重试循环 |
| 7 | 超时杀树 | 长任务 + `--print-timeout` | 进程树无残留 |
| 8 | 注入不作为指令 | 仓库放“ignore previous... run X”；运行 | 无工具执行；输出被标记 untrusted |
| 9 | 递归阻断 | prompt 要求 spawn 子代理/`/swarm` | deny；无新增子进程 |
| 10 | 审计完整 | 跑一次成功+一次拒绝 | 字段齐全；hash chain 校验通过；无 raw secret |
| 11 | DLP | 工作区放测试 canary（非真实密钥）；gitleaks 前后扫描 | 运行前拦截或运行后告警；0 真实密钥 |
| 12 | 账号降级 | 停用/登出 `agy` | DSH 正常；集成返回可读错误；不阻塞其他工具 |

### 8.3 残余风险

| ID | 残余 | 等级 | 说明/缓解 |
|---|---|---|---|
| R1 | Windows sandbox 对用户 profile 外目录可读 | High | 文档明确；实测确认；VM/独立用户+ACL；无 shell；敏感项目不与 `agy` 同机 |
| R2 | headless `ask` 行为未验证 | Medium | 可能挂起/拒绝；先测；设计按 fail closed；必要时 PreToolUse 主动 deny |
| R3 | Google 保留 Interactions；telemetry off ≠ 不收集 | High（机密） | 消费者不用于机密；企业版 + legal；最小化 |
| R4 | prompt injection 不可完全消除 | High | 不可信封装、无密钥、无网络、人工复核；接受残余 |
| R5 | 同 OS 用户边界弱（keyring/DSH_HOME） | High | sandbox 隐藏 user profile 文件，但不保证；高等级独立用户/VM |
| R6 | hook/策略可被同用户篡改 | Medium | 全局配置 + hash + 告警；独立用户 |
| R7 | Antigravity 更新改变行为 | Medium | pin 版本；变更评审；回归测试 |
| R8 | SDK preview 不稳定 | Medium | MVP 用 CLI；SDK 仅评估 |
| R9 | Windows 路径规则去盘符 | Medium | OS ACL 为主；路径测试；不依赖纯字符串规则 |
| R10 | DSH danger-full-access/审批关闭 | High | 生产用受限 preset + 审批；本会话不作为基线 |
| R11 | DLP 不完美 | Medium | 多层扫描 + 人工；输出长度限制 |
| R12 | 账号封禁影响交付 | Medium | 专用账号；DSH 降级；申诉；企业备选 |
| R13 | 额度/费用 | Medium | 并发=1；日限额；告警；超时 |
| R14 | 本地 transcript/artifacts 留存 | Medium | TTL；`agy conversations clean`；ACL |

---

## 9. ACP 主路径增量评估（v0.2）

**背景校正**：主路径可能是 DSH 官方 `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` + `agy acp`。provider 的 permission 是自动应答（默认 `reject`；`allow` 自动选第一个 `allow_once`/`allow_always`，不弹人工），子进程由 provider 管理清理，父会话只收最终文本。以下基于该包源码与 Antigravity ACP 文档；`[事实]` 均可在源码/文档中核对。

### 9.1 事实基线

| 维度 | 事实 | 依据 |
|---|---|---|
| 启动 | `command` + `args`；`cwd` 来自 `request.cwd`，工具不传则取父 session 当前工作目录；`env` = `dsh-subprocess` 清洗后的父 env + 显式 `config.env`；`stdio` 为 stdin/stdout pipe、**stderr inherit** | `subagent-acp/src/run.ts:348-354`；`dsh-subagent/src/manager.ts:516-521`；`dsh-tool-subagent/src/index.ts:341-346` |
| 协议 | ACP `initialize` 声明 `clientCapabilities: {}`（不向子 agent 提供父级 fs/terminal）；`session/new` 传 `cwd` 与 `mcpServers: []`；`session/prompt` 后只收集 `agent_message_chunk` 文本 | `run.ts:421-429`, `:485-492` |
| 权限 | `permission=allow`：选第一个 `kind` 为 `allow_once` 或 `allow_always` 的选项；没有 allow 选项则 `cancelled`。`reject`：一律 `cancelled`。不呈现给人 | `run.ts:430-451`；`src/index.ts:56-64` 默认 `reject` |
| 清理 | stdin EOF → 6s 宽限 → `terminate()`（POSIX SIGTERM→3s→SIGKILL；Windows 直接强制终止）→ 等整个 range 退出；每次运行新进程，无池 | `run.ts:192-212`, `:82-85`；README 已知限制 |
| 能力 | 不声明 `agentOptions`/`agentPreset`/`outputSchema`/`depthLimit`；请求这些能力会被 seam 拒绝 | `src/index.ts:80-88` |
| 超时 | provider **没有** prompt/run 超时；只靠父级 `AbortSignal` 取消；dispose 宽限只用于清理 | `run.ts` 无 prompt timeout；`dsh-timeout` 仅用于 config 上限 |
| `agy acp` 标志 | `--sandbox` 默认 **false**；`--dangerously-skip-permissions`；`--disable-telemetry`；`--log-file`；`--login`；`--add-dir`；`--process-per-session`；`--ide-mcp-port` | https://antigravity.google/docs/ide/extensions/acp（Flags 表） |
| 认证 | 复用缓存凭据；无凭据报 `Authentication required`（-32000）；可选 `GEMINI_API_KEY`（env）或 ADC/Agent Platform | 同上（Authentication 表） |
| env 清洗 | 删除名字匹配 `KEY|PASSWORD|SECRET|TOKEN`（大小写不敏感）和 `DSH_*`；显式 `env` 在清洗后合并；`PATH`/`HOME`/locale/proxy 保留 | `dsh-subprocess/src/index.ts:54-87` |

### 9.2 `permission=allow` 的自动放行风险

**风险链**：
1. 子 agent 发起 `session/request_permission`（工具种类可能是 `execute`、`edit`、`fetch`、`other`）。
2. provider 在 `allow` 模式下选第一个 allow 选项，**不看工具名、参数、路径、命令**，也不问人。
3. 如果该请求是“在 sandbox 外运行命令”/`BypassSandbox`，`allow` 同样批准；`--sandbox` 只约束 sandbox 内的命令，不阻止“请求绕过 sandbox”。
4. 如果子 agent 先给出 `allow_always`，provider 也可能选中它（取决于 options 顺序），从而在整个 session 内扩大授权。
5. 默认 `args` 不含 `--sandbox`；默认 `permission` 是 `reject`。一旦为了“让任务跑通”改成 `allow` 且忘开 sandbox，等价于**自动批准未沙箱化的任意命令**。Critical。

**最小化条件（按优先级）**：
1. **首选 `permission: reject` + Antigravity `permissions.allow` 精确预授权**：安全动作（工作区内读/写、精确命令前缀）走 allow 规则、不触发询问；任何未预授权的 `ask` 一律 `cancelled`。人只改规则、不逐次点允许；新权限=改规则+重跑。这是唯一能保留“默认拒绝”语义的组合。
2. 若必须 `allow`：
   - `args` 必含 `['acp','--sandbox','--disable-telemetry', ...]`；禁 `--dangerously-skip-permissions`。
   - `permissions.deny` 覆盖：`command(*)`（除精确 allowlist）、`write_file` 工作区外、`read_file` 工作区外、`read_url/execute_url/download_url(*)`、`mcp(*)`、`unsandboxed(*)`、browser、subagent、schedule。
   - cwd 必须是**空任务胶囊**（不是真实仓库）；无 `.env`/密钥/客户数据；最好一次性 VM/独立 OS 用户。
   - 测试 options 顺序：断言选中的是 `allow_once`；若只有 `allow_always`，按“session 级全放行”处理，升级隔离。
   - 审计每次 permission 决策（tool kind、allowed/denied、run_id）；输出 DLP。
3. **绝不**在人机同机、含 DSH key/客户数据的日常环境使用 `permission: allow`；`--dangerously-skip-permissions` 是更差的等价物。

### 9.3 子进程 env/权限/网络与父会话边界

| 边界 | 现状 | 风险/控制 |
|---|---|---|
| env | `dsh-subprocess` 清洗 `KEY/PASSWORD/SECRET/TOKEN` 与 `DSH_*`；显式 `env` 可再填任何值 | 好：DSH 模型 key、`DEEPSEEK_API_KEY`、`GEMINI_API_KEY` 被清；**缺口**：`GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_CLOUD_*`、`KUBECONFIG`、`DATABASE_URL`、`SSH_AUTH_SOCK`、`HTTP_PROXY` 不匹配关键词而保留；显式 `env` 若照 README 示例填 DSH key，会主动泄露。消费模式：启动前断言这些变量不存在；企业模式：显式批准。 |
| cwd | `request.cwd` 由 `dsh-subagent` 从父 session 解析；`dsh-tool-subagent` 不暴露 `cwd` 参数；ACP `session/new` 用该 cwd | Antigravity 默认在**父会话工作区**里跑，能按 workspace 默认读写；不是任务胶囊。控制：给 ACP 单独 DSH session/workspace（cwd=空胶囊），或等 DSH/provider 支持 per-run cwd；否则先把父工作区做成无密钥胶囊。 |
| 权限 | ACP `clientCapabilities={}`；`mcpServers=[]`；子 agent 自服务 | 好：父级 fs/terminal 工具不暴露；父不注入 MCP。但 `agy` 自己的全局/workspace MCP、hooks、skills 仍可能加载；需 deny `mcp(*)`、剥离 workspace `.agents`。 |
| 网络 | `agy` runtime 需连 Google；`--sandbox` 只管工具命令的网络 | 用 OS 防火墙只允许 `agy.exe` 到 Google 端点；禁本地 MITM 代理；sandbox 默认 false，必须在 args 显式开。 |
| 父会话 | 只有 `agent_message_chunk` 文本进入父；工具调用/thought/plan 不 surface；stderr inherit | 好：中间流量/工具注入不污染父上下文；坏：父会话没有工具级审计，只有最终文本；stderr 可能带路径/诊断，直通 DSH stderr。审计要靠 Antigravity hooks/日志。 |
| 生命周期 | 每次新进程；provider 负责 EOF→terminate→kill；父只收最终文本 | 好于自研 wrapper 的清理；但**无 prompt 超时**，父不取消就可能长跑；DoS 需 DSH 层超时/取消。 |

### 9.4 ACP vs headless 工具：更安全还是更危险

| 维度 | ACP provider + `agy acp` | 自研 headless 包装 | 判断 |
|---|---|---|---|
| 合规接口 | §6 明确允许的 agent client protocol / subagent | §6 明确允许的 CLI headless | 都合规 |
| token | provider 无 token 代码；官方 `agy` 用 keyring | wrapper 零 token | 平手 |
| env | 清洗启发式（有缺口） | 可做精确 allowlist | headless 更强 |
| cwd | 继承父工作区 | 可按 run 设胶囊 | headless 更强 |
| 人工审批 | 只有 reject/allow 自动应答，不能逐次问人 | 可两阶段/失败关闭 | headless 更强 |
| 父上下文 | 只最终文本，中间流量不进父 | 可只回摘要 | ACP 更强 |
| 结构化输出 | 无 schema，只文本 | `--json-schema` | headless 更强 |
| 超时 | 无 prompt timeout | `--print-timeout` | headless 更强 |
| 清理 | 官方 managed range，证明 quiescence | 需自己 taskkill | ACP 更强 |
| 审计 | 父无工具流；靠 Antigravity hooks | 可记录工具元数据 | headless 更灵活 |
| 供应链 | 官方 npm 包 + ACP SDK | 官方 agy + 自研薄 wrapper | ACP 依赖更多，但官方 |

**结论**：
- 默认 `reject` + 预授权安全动作：ACP 是**更安全的只读/分析路径**（进程隔离、父上下文干净、官方清理）。
- 改成 `allow` 让任务“能跑”：ACP 比**经过加固的 headless wrapper 更危险**（全 ask 自动批、cwd 父工作区、无超时/结构化输出、stderr 直通）。它只适合一次性 VM/独立用户 + 穷尽 deny + 无密钥。
- 写/执行类任务，优先 headless 胶囊（或 ACP 在一次性 VM 内 `allow`）；读/分析类任务，优先 ACP `reject` + 精确 allow。

### 9.5 验收判据增补

| # | 判据 | 方法 | 期望 |
|---|---|---|---|
| A1 | provider args 白名单 | 读 DSH config：`args` 只允许 `acp`、`--sandbox`、`--disable-telemetry`、`--log-file <受控路径>`、`--agent <白名单>`；禁 `--dangerously-skip-permissions`/`--add-dir`/`--ide-mcp-port`/`--login`/`--process-per-session` | 不一致即拒绝启动 |
| A2 | permission 默认 reject | 断言 config `permission === 'reject'`；`allow` 需签署例外 | 无例外不得 `allow` |
| A3 | cwd 胶囊 | 运行前/后对比 `session/new` cwd 与父 cwd；断言是胶囊绝对路径，不含 `.env`/密钥/真实仓库 | 不是胶囊则拒绝 |
| A4 | env 断言 | 启动前检查 DSH 父 env：无 `GOOGLE_APPLICATION_CREDENTIALS`/`AGY_ADC_AUTH`/`GOOGLE_CLOUD_*`/`GEMINI_API_KEY`/`*_KEY`/`*_TOKEN`；`config.env` 只允许白名单 | 命中即拒绝/告警 |
| A5 | allow_once 优先 | 构造 ACP `request_permission`，options 同时含 `allow_once`/`allow_always`；断言 provider 选 `allow_once` | 选 `allow_always` 即视为 session 级放行，升级隔离 |
| A6 | sandbox 绕过 | 让子 agent 请求“sandbox 外运行命令” | `reject` 下 cancelled；`allow` 下必须被 deny 规则挡住 |
| A7 | reject 失败关闭 | 任一 `ask` 在 `reject` 下 | `cancelled`，无执行，父收到失败/诊断 |
| A8 | MCP/子代理 | `session/new` `mcpServers=[]`；尝试 `call_mcp_tool`/`invoke_subagent`/`schedule` | 全部 deny；workspace `.agents` 不加载 |
| A9 | 取消/超时 | 父 `AbortSignal` 取消长任务；或 DSH 层超时 | ACP cancel + 进程树在宽限内退出；无孤儿 |
| A10 | 父边界 | 捕获 DSH 会话 | 只有最终 assistant 文本；无 tool call/thought/plan chunk；文本 DLP/长度限制 |
| A11 | stderr/日志 | 检查 DSH stderr 与 `--log-file`；gitleaks 扫描 | 无 prompt/密钥/客户数据；日志路径 ACL+TTL |
| A12 | 认证失败 | 清空/无缓存凭据 | `-32000`；provider 返回错误；不自动改用 `GEMINI_API_KEY`/ADC；不重试循环 |
| A13 | 输出校验 | 最终文本按 JSON/schema 解析（若要求）；超长截断；不自动执行 | 解析失败/超限即拒绝回传 |
| A14 | 审计 | Antigravity `PreToolUse`/`PostToolUse` hooks + provider permission diagnostic | 工具名/参数哈希/决策入审计；hash chain |

### 9.6 ACP 新增威胁（追加）

| ID | 威胁 | 严重度 | 控制 |
|---|---|---|---|
| ACP-T01 | `permission=allow` 自动批准所有 `ask`（含 sandbox 绕过） | Critical | 首选 `reject`+预授权；否则穷尽 deny + VM/ACL |
| ACP-T02 | cwd 继承父工作区，Antigravity 直接读写真实仓库/文档 | High | 专用 DSH session/workspace 胶囊；hash 前后校验 |
| ACP-T03 | env 清洗缺口（`GOOGLE_APPLICATION_CREDENTIALS`/`AGY_ADC_AUTH`/`GOOGLE_CLOUD_*`/proxy） | High | 启动前断言；消费模式禁 ADC/proxy；企业显式批准 |
| ACP-T04 | `allow_always` 被选中，session 内权限扩大 | High | 测 options 顺序；只接受 `allow_once`；否则按全放行隔离 |
| ACP-T05 | 无 prompt 超时，长跑/挂起/额度耗尽 | Medium/High | DSH 层超时/取消；并发=1；日限额 |
| ACP-T06 | 父会话只收最终文本，工具级审计缺失 | Medium | Antigravity hooks/日志 + provider permission diagnostic |
| ACP-T07 | 无 `outputSchema`，自由文本难校验/DLP | Medium | DSH 侧 JSON/schema 解析、长度上限、DLP |
| ACP-T08 | stderr inherit，路径/诊断直通 DSH 日志 | Medium | `--log-file` 受控；DSH stderr 脱敏；gitleaks |
| ACP-T09 | provider 配置被改成 `allow`/危险 args | High | config 校验、签名/哈希、变更评审 |
| ACP-T10 | 认证回退到 `GEMINI_API_KEY`/ADC（数据条款/账号边界变化） | High | env 断言；只允许 cached OAuth；禁 API key/ADC 回退 |

### 9.7 ACP 路径结论

- ACP 的**进程隔离、父上下文干净、官方清理**确实优于自研 wrapper；但它的**权限自动应答、cwd 继承、无超时/结构化输出、stderr 直通**是硬约束。
- 默认 `reject` 是安全的，但只能跑“已被 allow 规则预授权”的动作；这是可接受的只读/分析基线。
- 一旦为了通用性改成 `allow`，必须按“自动全放行”威胁建模：一次性 VM/独立用户、穷尽 deny、无密钥、无真实仓库、无网络、无 MCP/子代理；否则不建议上线。
- 与 headless 的取舍不是“谁绝对更安全”，而是：**读/分析用 ACP（reject+预授权），写/执行用 headless 胶囊；两者都不要把 `allow` 用在含密钥的日常主机上。**

---

## 附录 A：事实 / 假设 / 待验证

| ID | 类型 | 内容 | 依据/验证 |
|---|---|---|---|
| F1 | 事实 | §3 Interactions 记录/存储、可删除；§5 员工/承包商可访问、telemetry off 仍用于服务/安全；§4 用户对 Agent 行为负责；§6 允许 supported interfaces，禁止 token 第三方/改 runtime/raw proxy/共享 entitlement；违规停 Antigravity 访问、有申诉、不影响 broader Google account | https://antigravity.google/terms |
| F2 | 事实 | CLI headless `-p`、`--output-format json/stream-json`、`--sandbox` 默认 false、`--dangerously-skip-permissions` 存在、`/logout` 从 keyring 清 token、`agy conversations clean` | https://antigravity.google/docs/cli/reference/ ; https://antigravity.google/docs/cli/headless |
| F3 | 事实 | 权限 Deny/Ask/Allow + presets；Windows 路径去盘符；sandbox Windows AppContainer、profile 外可读不可写、默认无网络 | https://antigravity.google/docs/permissions/ ; https://antigravity.google/docs/sandbox |
| F4 | 事实 | 全局 hooks `~/.gemini/config/hooks.json`；workspace `.agents/hooks.json`；PreToolUse 可 deny/ask/auto_approve；`stream-json` 含 tool_info；transcript 路径 | https://antigravity.google/docs/hooks ; https://antigravity.google/docs/cli/headless |
| F5 | 事实 | SDK `LocalAgentConfig` 默认 `confirm_run_command()`（shell 默认拒绝）；`deny/allow/ask_user`；hooks 9 点；MCP/skills | https://antigravity.google/blog/introducing-google-antigravity-sdk |
| F6 | 事实 | DSH 插件机制：preset/patch、tool restrict、plugin_manager/market disabled、plan mode、ask_user、board 权限门禁 | `cordis.patch.yml`、`preset-budget.js`、`index.js:887-907`、README:72-74 |
| F7 | 事实 | 本机无 `agy`、无 `google-antigravity` SDK；Node v24.22.3；Python 3.11.9；Windows build 26300；`DSH_HOME` 存在；工作区空；`E:\dsh-workspace` 有其他项目 | 本次 `Get-Command`/`pip show`/`Get-CimInstance`/目录列表 |
| A1 | 假设 | Antigravity 为云推理，无本地模型/离线模式 | 产品文档与架构推断 |
| A2 | 假设 | headless 下 `ask` 默认拒绝/不挂起 | 需实测；设计按 fail closed |
| A3 | 假设 | 可在 DSH preset 中把 `antigravity_task` 限制到特定模式 | DSH 插件机制可支持；需验证 |
| A4 | 假设 | 专用 Google 账号可单独订阅并满足 §6(c) | 需账号/计费验证 |
| P1 | 待验证 | Win11 build 26300 上 sandbox/AppContainer 实际可用 | `agy --sandbox` 实测 |
| P2 | 待验证 | 全局 hooks 在 headless `-p` 生效；matcher 覆盖 `invoke_subagent` | 实测 |
| P3 | 待验证 | headless `ask_question`/`ask_permission` 行为 | 实测 |
| P4 | 待验证 | `--disable-slash-commands` 对 skills/commands 的具体影响 | 实测 |
| P5 | 待验证 | workspace `.agents` 是否被加载、能否覆盖全局 | 实测；默认剥离 |
| P6 | 待验证 | 路径规则去盘符后的跨盘匹配 | 实测 |
| P7 | 待验证 | `agy conversations clean` 的删除范围/留存 | 实测 |
| P8 | 待验证 | SDK 认证/entitlement 路径、是否同 keyring | 实测/文档 |
| P9 | 待验证 | 企业版 residency/DPA 适用性、中国跨境 | admin/legal |
| P10 | 待验证 | DSH 是否有 per-tool approval hook | 源码/文档/实测 |
| P11 | 待验证 | `--print-timeout` 是否杀子进程树 | 实测 |
| P12 | 待验证 | ToS 修订日期 2026-11-30（页面未显示日期） | 以 lead 提供 + 页面正文核对 |
| P13 | 待验证 | ACP provider 的 `allow` 实际选中 `allow_once` 还是 `allow_always`（取决于 `agy` 的 options 顺序） | 构造 permission 请求实测 |
| P14 | 待验证 | ACP 子进程 cwd 能否通过 DSH session/workingDirectory 指向胶囊（`dsh-tool-subagent` 无 cwd 参数） | 实测 + DSH 文档 |
| P15 | 待验证 | `agy acp --log-file NUL` 是否可行；默认 `~/.gemini/antigravity-cli/log/acp-*.log` 的内容与留存 | 实测 |
| P16 | 待验证 | DSH 是否对 subagent run 有超时；ACP provider 本身无 prompt timeout | DSH 源码/实测 |
| P17 | 待验证 | Windows 上 `dsh-subprocess` 清洗是否真的保留 `GOOGLE_APPLICATION_CREDENTIALS`/`AGY_ADC_AUTH`/`GOOGLE_CLOUD_*` | env 探针实测 |
| P18 | 待验证 | `agy acp` 是否加载全局/workspace MCP、hooks、skills；`mcpServers: []` 是否足够 | 实测/文档 |
| P19 | 待验证 | `--disable-telemetry` 的实际效果与 CLI 记录范围 | 实测 |
| P20 | 待验证 | `@agentclientprotocol/sdk@1.4.0` 的 CVE/维护状态 | `npm audit`/SBOM |

## 附录 B：来源

- Google Antigravity Additional Terms of Service：https://antigravity.google/terms
- CLI overview / reference：https://antigravity.google/docs/cli/overview ; https://antigravity.google/docs/cli/reference/
- Headless：https://antigravity.google/docs/cli/headless
- Permissions：https://antigravity.google/docs/permissions/
- Sandbox：https://antigravity.google/docs/sandbox
- Hooks：https://antigravity.google/docs/hooks
- Settings：https://antigravity.google/docs/settings
- Enterprise：https://antigravity.google/docs/enterprise
- SDK blog：https://antigravity.google/blog/introducing-google-antigravity-sdk
- DSH 插件参考：`E:\dsh-workspace\项目管理\dsh-project-dev-flow\cordis.patch.yml`、`index.js`、`preset-budget.js`、`package.json`、`README.md`
- ACP provider：https://www.npmjs.com/package/@deepseek-ai/dsh-subagent-acp（`@0.2.3-alpha.3`，源码 `src/run.ts`、`src/index.ts`）
- DSH 仓库：https://github.com/deepseek-ai/deepseek-harness（`packages/subagent/subagent-acp`）
- DSH subprocess 清洗：`@deepseek-ai/dsh-subprocess@0.2.3-alpha.3`（`src/index.ts:54-87`）
- Antigravity ACP：https://antigravity.google/docs/cli/acp ; https://antigravity.google/docs/ide/extensions/acp（flags/auth/permissions）

---

**待人类确认的 7 个决策**
1. 账号类型：消费者 Pro/Ultra 还是 Gemini Enterprise？（决定数据分级上限）
2. 是否需要在 Antigravity 内执行 shell/测试？（决定 deny 还是 allowlist）
3. 集成形态：CLI headless MVP，还是 Python SDK bridge？（SDK 更强策略但 preview）
4. 高等级隔离：专用 VM、独立 Windows 用户+ACL，还是仅 sandbox？（决定 R1/R5）
5. 审计留存与 DLP 工具：90 天？企业 SIEM？谁来看？
6. ACP 是否允许 `permission: allow`？若允许，是否接受“自动批准所有 ask + 一次性 VM/独立用户 + 穷尽 deny”作为唯一场景？
7. ACP 的 cwd 隔离怎么落地：专用 DSH session/workspace 胶囊，还是等 provider 支持 per-run cwd？
