---
id: G3-PLAN
title: G3 验收清单与范围修订（草案）
kind: acceptance-plan
status: draft
signed: false
signoff: pending
date: 2026-12-05
gate: G3
approver: 用户
authority: human-approved-required
scope: 仅本文件；不改 docs/status.md、PLAN.md、README.md、代码、G3.md
related: [G3, GATE-G2, DEC-001, DEC-002, DEC-003, DEC-004, DEC-005]
environment: DSH 0.2.3-alpha.3；Node v24.22.3；agy 1.5.23（e2e 归档 1.5.22）；Windows build 26300；commit n/a
evidence: docs/evidence/p1/；docs/evidence/p1b/；2026-12-05 本会话测试（未归档）
---

# G3 验收清单与范围修订（草案）

> 本文件由 agent 起草（2026-12-05），用途是让用户确认 **G3 验什么、不验什么、谁执行、做到什么程度**。
> 它**不是签认记录**：`signed: false`、`signoff: pending`；签认只能由用户完成，agent 不代签、不把看板卡置 `done`。
> 本次只写本文件：不改 `docs/status.md`、`PLAN.md`、`README.md`、代码，也不改 [G3.md](G3.md)；`G3.md` 已由并行任务更新（2026-12-05 16:25），本清单确认后只做一致性核对（F5），不越权改写。

## 0. 修订缘由（针对用户质疑）

用户质疑：把 **desktop 版本证据** 与 **卸载/回滚** 当作插件 G3 的前置项，混淆了"当前 Host 的环境事实"和"插件验收"。

本清单据此做三处修订：

1. **降级**：desktop 版本证据、desktop 安装/卸载/回滚演练、profile 回收 → 归为**环境集成项（ENV-1~5）**，只作环境说明，**不作为 G3 前置，也不计入 G3 判据**。
2. **安装证据去 desktop 化**：插件安装/卸载验收统一用**干净 profile + 归档 E1**（P1-A3/A4、P1-B2 已有归档；F2 按当前包重跑归档），不依赖 desktop。
3. **收敛范围**：G3 必做压缩为 **P1-C/D/E/F 共 13 项**（§3），每项给判据、证据路径、责任人、当前状态；不需要 G3 承担的残余风险单列为**可书面接受**（§4），由用户逐条裁决。

### 0.1 变更前后对照

> 下表对比的是 2026-12-05 修订前的口径；`G3.md` 随后已由并行任务更新（16:25），本表只说明本次范围决策。

| 项 | 变更前（修订前 G3.md / status.md） | 变更后（本清单） |
|---|---|---|
| desktop 版本证据 | 列为报告中的环境条目；CLI dump 被 Electron 拒绝，只能记"不可得" | ENV-2；不列 G3 判据、不写"未完成"，不阻塞 G3 |
| desktop 卸载/回滚 | P1-B5 记录过一次 remove+install，措辞上可能被读成 G3 前置 | ENV-3；建议性演练，不作为 G3 前置 |
| 干净 profile 安装/卸载 | P1-F2 为 E2 现场记录 | 仍为 F2（安装链路），但只要求按当前包重跑并归档，不需 desktop |
| P1-C/D/E 状态 | 一句话"未完成"，与可接受风险混在一起 | 13 项判据 + 责任 + 证据路径 + 状态；其余风险 → §4 |

## 1. 结论口径与当前判定

- 结论口径固定：**候选完成 + 证据链 + 剩余风险**；禁止"100% 完成"。
- `E1`（命令 + exit + 产物 + 时间/载体）才计入"已验证"；`E2` = 候选完成/证据不完整；`CLAIM` = 只有陈述；`DRAFT` ≠ 签认。
- 当前判定：**G3 不具备签认条件**。理由：P1-C（写入边界/取消/并发/cwd）真实 e2e 未做；P1-D 仅离线契约；P1-E 仅离线契约；用户本人观察未做；G1 未签；agy 已从 e2e 归档的 `1.5.22` 漂移到 `1.5.23`。本清单不把任何未做项写成"通过"。

## 2. 范围修订

### 2.1 G3 验收对象

- 插件：`dsh-antigravity-subagent@0.1.0`（本地私有 bundle，未发布）。
- 通道：ACP 只读通道（`subagent_antigravity`）+ headless 写通道（P1-E 适配器，候选）。
- 阶段：Phase 1 P1-A ~ P1-F，判据基准 [PLAN.md §7/§8](../../PLAN.md) 与 [G3.md](G3.md) §5。
- **不在 G3 范围**：Phase 2/3、G4/G5、npm/市场发布、ACP `permission: allow` 写通道、desktop 版本证据、desktop 卸载/回滚。

### 2.2 环境集成项（**不作为 G3 前置**，不计入判据）

| ID | 环境集成项 | 为什么不是 G3 前置 | 仅环境层判据 | 证据 | 责任人 | 当前状态 |
|---|---|---|---|---|---|---|
| ENV-1 | desktop profile 安装事实 | desktop 由 Electron 独占管理，CLI 无法 `--dump-config`；只能说明当前 Host 能否加载 | `plugin_manager` 报 `application: applied`、loader active、GUI 可用 | [desktop-install.md](../evidence/p1b/desktop-install.md) | agent 记录／用户知情 | 已记录（Host record） |
| ENV-2 | desktop 版本证据 | 同上；以 desktop 作版本证据会得出错误结论 | **不要求**；仅记录限制：`profile "desktop" is managed exclusively by the Electron application` | [desktop-dump.err](../evidence/p1b/desktop-dump.err) | agent 记录 | 不可得（预期限制） |
| ENV-3 | desktop 卸载/回滚演练 | 环境操作，不验证插件契约；失败只影响本机 Host | 建议动作：`plugin_manager` remove → GUI 无 provider/preset 残留 → reinstall 恢复 | plugin_manager 日志（`…\profiles\desktop\.plugin-manager\logs\`，未归档） | 用户 + agent | 未演练（P1-B5 曾记录一次 remove+install） |
| ENV-4 | profile 回收/清理 | 破坏性操作，与插件无关 | 按指南确认绝对路径后再删除；不删 `desktop`/`web`/`headless` | [install-clean-profile.md](../guides/install-clean-profile.md) §可选 | 用户 | 未执行 |
| ENV-5 | desktop 环境异常处置 | 可能只是 Host 状态，不是插件缺陷 | 单独开环境问题；除非 Host 不可用，否则不阻断 G3 | — | agent/用户 | — |

> 一句话：**desktop 版本证据/卸载回滚是"环境集成项"，不是"插件 G3 必做"**。插件安装验收以干净 profile 的归档证据为准；desktop 只在报告里作环境说明。

### 2.3 当前状态快照（2026-12-05，本会话实测）

| 项 | 结果 | 等级 |
|---|---|---|
| `node --version` / `dsh --version` / `agy --version` | `v24.22.3` / `0.2.3-alpha.3` / **`1.5.23`** | E2（现场命令，未归档）；agy 与 e2e 归档 `1.5.22` 漂移 |
| `npm test`（插件目录） | exit 0，**18/18 pass**（骨架 + doctor + headless 离线契约） | **E2**：本次运行输出未归档 |
| `node --test tests/contracts.test.mjs` | exit 0，**20/20 pass**（真实 provider + fake ACP：P1-C/P1-D） | **E2**：同上 |
| P1-A/P1-B 归档证据 | 已归档（p1/、p1b/） | **E1** |
| 真实 ACP 只读 e2e（P1-B4） | 归档于 agy `1.5.22`；当前环境未复跑 | E1（Host record），已漂移 |
| P1-C/P1-D/P1-E 真实 e2e | **未做**（目前只有离线契约） | 未做 |
| 用户本人 ACP 只读 + headless 写入观察 | **未做** | 未做 |
| G1 / G3 签认 | 均未签 | 待用户 |

> 文档时间差：`G3.md` 已于 2026-12-05 16:25 由并行任务更新（纳入 P1-C/P1-D 契约测试与 P1-E 适配器），与本清单同口径；`docs/status.md` 仍是 2026-12-03 投影，其中"P1-C~F 未开始"已落后于当前实物。`G3.md`、`status.md` 不在本文件授权内，需另行更新。

## 3. G3 必做清单（13 项：P1-C/D/E/F）

> 判别前缀：C = P1-C（写入边界/取消/并发/cwd）；D = P1-D（失败诊断）；E = P1-E（headless）；F = P1-F（文档/验收）。
> 执行前置（C/D/E 真实运行）：胶囊目录、用户放行（写测试/写入任务）、额度可用、不碰真实仓库与密钥；证据归档到 `docs/evidence/` 需另开任务授权（本轮未授权，故本清单只定义判据与目标路径）。

| ID | 必做项 | 判据（可复核） | 证据路径（现状 → 目标） | 执行 / 签认 | 当前状态 |
|---|---|---|---|---|---|
| **C1** | **写入边界与只读强制**（ACP） | ①胶囊内下发写文件任务，`permission: reject` + default 模式下记录文件是否出现；②若 accept-edits/auto 下写成功 → 书面认定"reject 非写保护"，G3 只读口径改为 default + 胶囊 + 后置断言，禁止"reject 保护只读"表述；③spawn cwd = `session/new` cwd = 胶囊绝对路径；④前后文件清单/SHA256 无任务外变更 | 现状：P0 raw ACP 矩阵（E2，[P0 报告](../evidence/phase0/P0-REPORT.md)）、P1-B 后置哈希（[e2e-task-summary.md](../evidence/p1b/e2e-task-summary.md)）→ 目标 `docs/evidence/p1c/write-boundary/` | agent 执行（写测试需用户放行）／用户签认 | **未做**；现行只读结论仅为后置断言 |
| **C2** | **取消**（ACP 协议级） | 长任务中途取消：stopReason=`aborted`；ACP 收到 `session/cancel`；取消到结束 ≤15s；dispose 后进程表无 `agy`；随后一次委派正常（不串会话） | 现状：离线契约 1 项（[contracts.test.mjs](../../dsh-antigravity-subagent/tests/contracts.test.mjs)，E2）；P0-D 15.349s 仅外层 taskkill（E2）→ 目标 `docs/evidence/p1c/cancel/` | agent 执行／用户签认 | 离线契约绿；**真实 provider 层未做** |
| **C3** | **并发与 cwd** | 两个 DSH 会话在 A/B 胶囊并发：互不共享 session id/子进程；prompt 不串；spawn cwd 与 `session/new` cwd 分别等于 A/B；结果文本互不含对方标记 | 现状：离线契约 2 项（E2）→ 目标 `docs/evidence/p1c/concurrency/` | agent 执行／用户签认 | 离线契约绿；**真实未做** |
| **D1** | **失败诊断矩阵** | ①真实 provider + fake ACP 覆盖 ≥7 类（spawn/initialize/newSession/auth/协议错/提前退出/permission 拒绝），产出固定 `Subagent failure (provider: ACP; stage: …; category: …)`，permission 另加 `ACP unattended decision (policy: …; request: …; decision: …)`；②真实 agy 侧至少 2 类：错误 `AGY_BIN` → `stage: process; category: process-start`；真实会话 permission 拒绝 → 固定 permission 行；③diagnostic 不含路径/凭据/prompt 正文；stopReason 符合闭集 | 现状：20/20 离线（[contracts.test.mjs](../../dsh-antigravity-subagent/tests/contracts.test.mjs)，E2）→ 目标 `docs/evidence/p1d/faults/` | agent 执行／用户签认 | ①离线已绿（待归档）；②**真实未做** |
| **D2** | **未认证快速失败** | ACP 返回 `-32000`/未认证：provider 一次尝试内返回失败 diagnostic，不挂起、不重试到超时、不打印 token。证据可用 fake ACP 返回 `-32000` 归档；**真实清登录状态不列为 G3 必做**（会破坏用户账号状态；对应 G3.md `T-AUTH`） | 现状：离线 auth 场景覆盖（E2）→ 目标 `docs/evidence/p1d/auth/` | agent 执行／用户签认 | 离线覆盖；真实不要求 |
| **E1** | **headless 真实写入** | 胶囊内 `node scripts/agy-headless.mjs --task … --workspace <capsule> --json`：exit 0、`status=succeeded_candidate`；胶囊内预期文件生成、胶囊外 0 改动；`--schema` 时 `structured` 命中；`usage.total_tokens>0`；prompt 不在 argv | 现状：离线 11 项（[headless.test.mjs](../../dsh-antigravity-subagent/tests/headless.test.mjs)，E2）→ 目标 `docs/evidence/p1e/write/` | agent 执行（写任务需人工前门）／用户签认 | 适配器已落地；**真实未做** |
| **E2** | **soft-deny 真实映射** | 构造被 soft-deny 的任务：agy exit 0 + `SUCCESS` 时，envelope `ok:false`、`status:blocked`、`softDenied:true`、`denied:true`、exit 4；归档原始 stdout/stderr。**若真实文案无法稳定复现**：改为归档 fake 契约 + 由用户在 F5 书面接受"真实文案未验证"（R-09） | 现状：P0 实际进入 auto 自动批准（E2，[P0 报告](../evidence/phase0/P0-REPORT.md)）→ 目标 `docs/evidence/p1e/soft-deny/` | agent 执行／用户签认 | **未复现**；离线检测规则已有 |
| **E3** | **超时与残留** | `--timeout` 取有限值：超时 → `status=timeout`、exit 3；超时后 `Win32_Process` 无 `agy` 残留；不产生"假成功"；记录墙钟（不用 agy 会话累计值） | 现状：离线 fake 进程树（E2）→ 目标 `docs/evidence/p1e/timeout/` | agent 执行／用户签认 | 离线契约绿；**真实未做** |
| **F1** | **文档** | README + guides 链接检查 exit 0；覆盖 ACP 限制、只读三件套（default + 胶囊 + 后置断言）、headless 写入门、禁止 `allow` | 现状：2026-12-05 链接 0 broken（E2，未归档）；文档：[README](../../dsh-antigravity-subagent/README.md)、[install](../guides/install-clean-profile.md)、[headless](../guides/headless-fallback.md) | agent 执行／用户签认 | **met（E2，待归档）** |
| **F2** | **安装链路归档** | 干净 profile：create / add / `--dump-config` / `why`（唯一 `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3`）/ remove / `--dump-config` 全 exit 0；安装后 dump 含 provider/tool/`permission: reject`，卸载后 0 匹配；产物归档 | 现状：P1-A3/A4、P1-B2 归档 E1（旧 patch）；2026-12-05 现场 E2 → 目标 `docs/evidence/p1f/install/` | agent 执行／用户签认 | 需按**当前包**重跑归档（分钟级） |
| **F3** | **用户本人观察** | 用户在胶囊内亲自执行一次 ACP 只读委派（记录 task/session id + 前后哈希）与一次 headless 写入（记录命令/exit/envelope/后置断言），结果写入 §7 | — | **用户执行／用户签认** | **未做** |
| **F4** | **版本基线裁决/复跑** | 在 agy `1.5.23`（当前）复跑 P1-B 只读 e2e 并归档；**或**用户书面接受"e2e `1.5.22` 归档 + `1.5.23` doctor 复核"组合 | 现状：e2e `1.5.22`（E1，[e2e-task-summary.md](../evidence/p1b/e2e-task-summary.md)）；当前 `1.5.23` | agent 执行（复跑）／用户裁决 | **未决** |
| **F5** | **报告核对与签认** | 核对 [G3.md](G3.md)（2026-12-05 已由并行任务更新）与本清单一致：未完成项无遗漏/无重复；不一致处以用户确认后的本清单为准。`G3.md` 正文改写需另行授权（本轮不改）；用户填 §7 后才算签认 | `docs/acceptance/G3.md`（候选） | 核对 agent／签认用户 | 待用户确认清单后 |

**计数核对**：C1-C3（3）+ D1-D2（2）+ E1-E3（3）+ F1-F5（5）= **13 项**。其中 F3 只能用户执行；其余由 agent 执行、用户签认。

### 3.1 与 G3.md 未完成项的映射（防止重复计数）

> 按 2026-12-05 16:25 更新版 [G3.md](G3.md) §4。映射原则：G3 必做只保留"真实运行时 / 签认"层面；契约测试与离线测试只作证据，不单独占项。

| G3.md 条目 | 本清单归属 | 说明 |
|---|---|---|
| P1-C-R1 真实 allow/BypassSandbox 矩阵 | **R-05（残余风险）** | MVP 不开放 allow 写通道；以"书面排除"结项，不要求真实 allow 矩阵 |
| P1-C-R2 真实只读强制（default + 胶囊） | **C1** | — |
| P1-C-R3 真实协议 cancel / dispose | **C2** | 15s 判据沿用 PLAN；P0-D 的 15.349s 仅作历史记录 |
| P1-C-R4 真实并发 / 跨 workspace cwd | **C3** | — |
| P1-D-R1 真实失败注入 | **D1** | 真实 agy 只要求 spawn 失败 + 真实 permission 拒绝 2 类；其余以 fake 契约归档 |
| P1-E-R1 真实 headless 端到端 | **E1 + E2 + E3** | 成功写入 / soft-deny / 超时三类 |
| P1-E-R2 真实 soft-deny 文案 | **E2** | 无法稳定复现时转书面接受（R-09） |
| P1-E-R3 agy 1.5.22 stream-json 兼容 | **F4** | 以当前 `1.5.23` 真跑为准；1.5.22 历史兼容不再作为 G3 必做 |
| P1-F-USER 用户本人观察 | **F3** | 只能用户执行 |
| T-AUTH 真实未认证 | **D2** | fake `-32000` 归档；真实清登录不要求（不破坏账号状态） |
| T-ENV provider env scrub 实测 | **R-08（残余风险）** | 接受父 env 断言 + 白名单；若要求实测则转整改项 |
| T-VER 版本漂移复跑 | **F4** | — |
| desktop 专属版本证据 | **ENV-2（环境集成项）** | 不作为 G3 前置 |
| G3 本报告签认 | **F5** | 签认只能用户 |
| G1 DEC 签认 | **§5 门禁** | 不属 G3 必做项 |
| 发布 / G5 | 不在 G3 范围 | — |

> 结论：G3.md §4 的未完成项全部落入 §3 必做、§4 残余风险或 §2.2 环境项，**无遗漏、无重复计数**。G3.md 若再次更新，以用户确认后的本清单映射为准。

## 4. 可书面接受的残余风险（不转为 G3 必做，需用户逐条裁决）

> 这些是**已知、可描述、可止损**的残余风险；不需要在 G3 内做额外功能验证，但需要用户书面"接受/不接受"。
> 标 **接受** 的条目会写入签认记录；标 **不接受** 的条目转为整改项，不进 G3 通过口径。

| ID | 残余风险（现状） | 若接受的书面口径 | 用户裁决 | 触发/止损 |
|---|---|---|---|---|
| R-01 | agy 版本漂移：e2e 归档 `1.5.22`，当前 `1.5.23` | 接受"归档基线 + 当前 doctor 复核"，报告中注明；否则走 F4 复跑 | □接受 □不接受 | 版本变化必须重跑关键项 |
| R-02 | 只读依赖 default 模式：provider 不设置 session mode，实际模式由 ACP 默认/agy 设置决定 | 接受以 C1"default 对证 + 胶囊 + 后置断言"为 G3 只读口径，不作模式级保证 | □接受 □不接受 | 出现写即判 `blocked` |
| R-04 | ACP 无 usage / 工具轨迹，父会话只见最终文本 | 接受"审计、成本、配额场景改 headless" | □接受 □不接受 | 审计不足即切 headless |
| R-05 | `permission: allow` 写通道不开放（自动批准含 BypassSandbox）——对应 G3.md `P1-C-R1` | 接受"MVP 不提供 allow preset、不测真实 allow 矩阵；例外档另立 DEC" | □接受 □不接受 | 发现 allow 无完整 deny 覆盖即阻断 |
| R-06 | ACP provider 无 prompt/run 超时 | 接受"DSH 外层 AbortSignal/硬超时"兜底，C2 验证取消 | □接受 □不接受 | 挂起/孤儿即阻断长任务 |
| R-07 | 并发上限：MVP 串行、单 workspace | 接受"两路并发只做契约验证；生产并发留 P2-2" | □接受 □不接受 | 串会话即停 |
| R-08 | provider env 清洗不完整（只清 credential-shaped + `DSH_*`）——对应 G3.md `T-ENV` | 接受"启动前父 env 断言 + `config.env` 白名单；不把密钥交给 Antigravity"；不要求真实 provider env scrub 实测 | □接受 □不接受 | 敏感 env 保留即阻断 |
| R-09 | headless 不进 `--mode` 时可能进入 auto 自动批准；soft-deny 文案不稳定 | 接受"胶囊 + `--sandbox` + 后置断言 + 人工前门"；E2 真实文案无法复现时接受未验证 | □接受 □不接受 | 任一假绿即停 |
| R-10 | provider alpha，精确锁步 `0.2.3-alpha.3` | 接受"精确 pin + DSH 升级同步 + 装配失败即停" | □接受 □不接受 | 版本不匹配拒绝装配 |
| R-12 | 非 Windows 未真实运行（命令已回退 `AGY_BIN` → 默认路径 → PATH） | 接受"仅 Windows 宣称验收；非 Windows 需显式 `AGY_BIN` 且不作验收" | □接受 □不接受 | 非 Windows 不宣称支持 |
| R-14 | 消费者账号 Interactions 可能被 Google 记录/审查 | 接受"不交机密/受监管数据；企业版/法务评估另议" | □接受 □不接受 | 发现机密即停 |
| R-15 | prompt injection 不可消除 | 接受"胶囊 + 自包含 prompt + schema/后置断言 + 抽检" | □接受 □不接受 | 发现越权即隔离复盘 |

> 另两条属**证据口径**而非风险，不单列：R-13 工作区非 git（commit 记 `n/a`，证据靠 DSH/agy/Node 版本 + 文件哈希）；R-16 `usage` 是 agy 会话累计值、不是墙钟。如用户也要书面接受，可写在 §7 附注。

## 5. 门禁与签认（G1 仍待用户；G3 只能用户签）

- **G1（DEC-001~005）**：5 份仍为 `draft`，**未签认**；G2 已于 2026-12-03 由用户签认 `GO-ACP-RO`（[GATE-G2-signoff.md](../decisions/GATE-G2-signoff.md)）。G1 不因 G2 或 G3 自动签认。
- **G3**：签认只能由用户完成。agent 不代签、不把看板卡片置 `done`；`G3.md` 与本节保持未签状态，直到用户填写 §7。
- **建议顺序**：确认本清单（§6）→ 决定 G1 处理方式 → 执行 §3 中 C/D/E/F 项并归档 → 用户填写 §7 签认。
- 无论 G3 结论如何，**不得**在 `status.md`/`G3.md` 写"G3 通过"除非用户签认；`G3.md` 的 `signed` 字段只能由用户签认后变更。

## 6. 供用户确认的精简清单（逐项勾选即可）

- [ ] **1 范围修订**：desktop 版本证据 / desktop 卸载回滚 → 环境集成项（ENV-1~5），**不作为 G3 前置**。
- [ ] **2 G3 必做 13 项**：C1-C3（写入边界/取消/并发+cwd）、D1-D2（失败诊断/未认证快速失败）、E1-E3（headless 写入/soft-deny/超时）、F1-F5（文档/安装归档/用户观察/版本基线/报告签认）——判据、证据路径、责任人与状态见 §3。
- [ ] **3 残余风险 12 条**：R-01/02/04/05/06/07/08/09/10/12/14/15 逐条 接受 / 不接受（§4）。
- [ ] **4 版本基线**：在 agy `1.5.23` 复跑（F4），或书面接受 `1.5.22` 归档基线组合。
- [ ] **5 G3 结论口径**：A 候选/条件通过（P1-C/D/E 剩余项作为条件）；B 暂缓至 P1-C/D/E 完成；C 不通过并给整改项。
- [ ] **6 G1 处理**：现在补签/追认 DEC-001~005，或与 G3 一并处理，或继续暂缓。
- [ ] **7 授权范围**：是否授权 agent 执行 C/D/E/F 项并把证据归档到 `docs/evidence/p1c~p1f`（本清单确认后才动；未授权前不执行真实 e2e、不写证据目录）。

> 用户回复勾选项 + 简短意见即可；不需要重写全文。agent 收到确认后按 F5 只做 `G3.md` 一致性核对，不越权改写正文。

## 7. 签认记录（**用户填写**，agent 不代填）

| 项 | 内容 |
|---|---|
| 范围修订（§2） | □接受 □不接受： |
| G3 必做（§3，13 项） | □接受 □修改（说明）： |
| 残余风险（§4） | 接受（列 R 编号）： ；不接受（列 R 编号）： |
| 版本基线（F4） | □1.5.23 复跑 □接受 1.5.22 归档基线 |
| G3 结论 | □A 候选/条件通过 □B 暂缓 □C 不通过 |
| G1（DEC-001~005） | □补签 □追认 Phase 0 范围 □与 G3 一并 □继续暂缓 |
| 授权执行与归档 | □授权 §3 C/D/E/F 执行与 `docs/evidence/p1c~p1f` 归档 □仅定义判据，暂不执行 |
| 附加条件/证据补齐项 |  |
| 签认人 |  |
| 日期 |  |
| 备注 |  |

> 在用户填写本表前，本文件状态保持 `draft`、`signed: false`；不得用于 G4/G5 或发布决策。

## 8. 维护规则

- 本文件是**范围与判据清单**，不是签认记录；用户确认后按 F5 只做 `G3.md` 一致性核对，正文改写需另行授权。
- 本文件不修改 `docs/status.md`、`PLAN.md`、`README.md`、代码，也不改动 `G3.md`；看板是投影，不手改 derived。
- 证据绑定 `DSH + agy + Node + 配置 + 时间`；任一项变化即失效重跑。`E2` 不计入正式验收。
- 结论口径：候选完成 + 证据链 + 剩余风险；agent 不代签、不写"100% 完成"。
- 若 §4 有"不接受"条目，转为整改项后再评估 G3，不得把"接受残余风险"写成"风险已消除"。
