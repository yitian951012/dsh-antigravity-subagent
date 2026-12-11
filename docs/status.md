---
id: status
kind: status-dashboard
lifecycle: active
as_of: 2026-12-02
phase: 观测面 P0 已实现并装入 desktop（applied 0.1.0）；DSH 升级 0.2.3-alpha.4，provider 同步 alpha.4；仓库已接入 GitHub；P1/P2 与 1.0.0 发布待做
gate: G1 DEC 草案；G3 候选；DEC-006 草案；O-1 门禁按 B 方案实现（启动期提示），待用户追认
next: P1（SSE O-13 / toast O-14）→ P2（整页清单、落盘、导出、双语）→ 1.0.0 文档与版本
repo: https://github.com/yitian951012/dsh-antigravity-subagent（SHA-256 对象格式；main 已推送 f4ec25b）
blockers: DEC-006 未签；G1/G3 未签；GUI 面板未人工验证；better-sidebar 与 alpha.4 不兼容（环境告警）
evidence: docs/evidence/p2/runner-real-smoke.txt; docs/evidence/p2/npm-test-alpha4.txt; docs/evidence/p2/pack-alpha4.json; docs/plans/obs-contract.md
updated: 2026-12-02
---

# 项目状态看板

> 本文件是投影，不是独立事实源。状态必须能追到证据明细；没有证据就标 `CLAIM` / `未验证`。
> 证据等级：`E1` = 命令 + exit code + 产物 + 时间/载体；`E2` = 有产物但缺命令/exit/meta；`CLAIM` = 只有陈述；`DRAFT` = agent 起草未签认；`USER-SIGNED` = 用户签认（需记录）。
> 工作区非 git 仓库，commit 统一记 `n/a`。当前 DSH `0.2.3-alpha.3`、agy `1.5.22`、Node `v24.22.3`。
> 本盘点按 `project-dev-flow` methods 的 `truth-and-lifecycle` / `intake-and-decision` / `evidence-and-acceptance` §2–§3 执行；`project-acceptance` 技能未加载，阶段 4/5 按 methods 判据执行并标注。

## 1. 结论（候选，不代签）

- **Phase 0 经 G2 关闭**（2026-12-03，`GO-ACP-RO`）；Phase 1 P1-A/P1-B 候选完成；P1-C/P1-D/P1-E 离线契约 + **2026-12-07 真实 e2e（agy 1.5.25）**已跑；G1 未签。
- **desktop 版本证据/卸载回滚已降级**为环境集成项（ENV-1~5），**不作为 G3 前置**；安装链路改用干净 profile（`agy-p1f-clean`，create/add/dump/why/remove 全 exit 0）。
- **真实 e2e 结果（1.5.25）**：C1 写入矩阵（default+cancel 不写、allow 写、accept-edits+cancel 写）→ **reject 非写保护**；C2 协议 cancel（cancelled/6ms/12s/无残留）；C3 A/B 并发不串话、cwd 正确；E1 真实写入成功；E3 超时 exit 3/16s/无残留；F4 只读 canary 哈希不变。
- **E2 真实 soft-deny 未复现**：删除、工作区外写、网络请求均被 auto 自动执行。**`--sandbox` 不阻止文件工具越界写**（`%TEMP%` 实测被创建）→ 隔离必须靠独立用户/VM/ACL。
- **G3 仍不可签**：E2 未复现（需书面接受）、provider 层 permission diagnostic 未验、F3 用户本人观察未做、G1/G3 未签。G3 报告为候选（[G3.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/acceptance/G3.md>)，signed:false）。
- 不推荐 `GO-ACP-RW`；`permission: reject` 不是只读保证。
- 已完成 ≠ 已验收：本清单中 `E1` 才计入“已验证”；`E2` 只算“候选完成/证据不完整”；`DRAFT` 不算签认。
- 详细真实证据：[real-e2e-2026-12-07.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c/real-e2e-2026-12-07.md>)

## 2. 门禁与签认

| 门 | 状态 | 签认人 | 记录 | 备注 |
|---|---|---|---|---|
| G0 方案确认 | 用户已确认（未归档） | 用户 | 2026-12-02 会话消息 | 无会话 ID/原文链接；`CLAIM` |
| G1 DEC-001~005 | 草案，未签认 | 用户 | DEC frontmatter `status: draft` | 文案已修正（2026-12-02）；待签认（见 §5/§6） |
| G2 POC go/no-go | **用户已签认（2026-12-03）** | 用户 | [GATE-G2-signoff](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/decisions/GATE-G2-signoff.md>) | 选择 A `GO-ACP-RO` |
| G3 MVP 验收 | 候选报告，未签认 | 用户 | [G3.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/acceptance/G3.md>)、[G3-plan.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/acceptance/G3-plan.md>) | `signed:false`；13 项真实/签认缺口未完成 |
| G4 治理验收 | 未到 | 用户 | — | Phase 2 完成后 |
| G5 发布批准 | 未到 | 用户 | — | Phase 3 完成后 |

**门禁顺序**：用户 2026-12-03 已签 G2 并指令进入 Phase 1；G1 DEC-001~005 仍未签，需在 P1-B 前补签/追认。原 PLAN 关键路径为 `G1 → … → G2`，实际执行顺序与文档不一致，按 GATE-G2 记录处理。

## 3. 已完成任务清单（含证据）

### 3.1 已验证（E1：命令 + exit code + 产物）

| ID | 任务 | 命令/入口 | exit | 产物 | 结论 |
|---|---|---|---:|---|---|
| A-02 | agy 版本 | `agy --version` | 0 | [version.stdout.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/acp/run-20261202-170242/version.stdout.txt>) + [meta.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/acp/run-20261202-170242/meta.json>) | `1.5.22` |
| A-03 | agy 模型列表 | `agy models` | 0 | [models.stdout.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/acp/run-20261202-170242/models.stdout.txt>) | 4 个 Gemini 4 Hydrogen |
| A-04 | agy ACP 帮助 | `agy acp --help` | 0 | [acp-help.stderr.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/acp/run-20261202-170242/acp-help.stderr.txt>) | ACP 可用；**无 `--mode` flag**；帮助在 stderr |
| A-05 | headless 认证 smoke | `agy -p "Reply exactly: AGY_P0_OK" --output-format json` | 0 | [stdout.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/headless/run-20261202-170449/stdout.txt>) + [meta.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/headless/run-20261202-170449/meta.json>) | `status=SUCCESS`、`AGY_P0_OK`、conversation_id、usage |
| B-01 | ACP 握手 | `node scripts/phase0/acp-handshake.mjs --permission cancel --prompt "Reply exactly: ACP_P0_OK..."` | 0 | [result.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/acp-handshake/run-2026-12-02T09-15-25-243Z/result.json>) + updates.ndjson | `stopReason=end_turn`、`finalText=ACP_P0_OK`、协议 1 |
| E-01 | 版本矩阵（本轮复核） | `agy --version` / `dsh --version` / `npm ls` | 0 | 现场命令；`acp-handshake/result.json` | agy `1.5.22`、DSH `0.2.3-alpha.3`、provider `0.2.3-alpha.3` |
| P1-A1 | 插件骨架测试 | `node --test tests/skeleton.test.mjs` | 0 | [skeleton-green.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/skeleton-green.txt>) | 6/6 pass；先红后绿（red 见 [skeleton-red.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/skeleton-red.txt>)） |
| P1-A2 | 包清单 | `npm pack --dry-run --json` | 0 | [pack-dry.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/pack-dry.json>) | 7 文件；shasum `9aa38e3a…` |
| P1-A3 | 本地 bundle 安装 + dump | `dsh plugin --profile agy-p1 add file:...`；`dsh --profile agy-p1 --dump-config`；`--help` | 0 | [bundle-add.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/bundle-add.txt>)、[dump-config.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/dump-config.txt>)、[p1-help.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/p1-help.txt>) | provider/tool/preset 可见；plugin load exit 0 |
| P1-A4 | 卸载 + 移除验证 | `dsh plugin remove`；`dsh --dump-config` | 0 | [bundle-remove.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/bundle-remove.txt>)、[dump-config-removed.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/dump-config-removed.txt>) | 卸载后 0 匹配 |
| P1-A5 | doctor（骨架） | `node scripts/doctor.mjs --json` | 0 | [doctor.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1/doctor.json>) | node/dsh/agy/ACP 检查通过 |
| P1-B1 | doctor 工具接入 | `npm test`（skeleton + doctor-tool） | 0 | [doctor-tool-green.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/doctor-tool-green.txt>) | 7/7 pass；先红后绿（[red](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/doctor-tool-red.txt>)） |
| P1-B2 | bundle + doctor 插件加载 | `dsh plugin add file:...`；`dsh --dump-config`；`--help` | 0 | [bundle-add.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/bundle-add.txt>)、[dump-config.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/dump-config.txt>)、[p1b-help-final.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/p1b-help-final.txt>) | provider/tool/preset 可见；插件加载 0 |
| P1-B3 | doctor CLI | `node scripts/doctor.mjs --json` | 0 | [p1b doctor.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/doctor.json>) | node/dsh/agy/ACP 通过 |
| P1-B4 | **真实 e2e** | task board `5995a797…`；`subagent_antigravity` → `agy-review-1` | done/succeeded | [e2e-task-summary.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/e2e-task-summary.md>)、[e2e-session.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/e2e-session.md>)、[session-model.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/session-model.txt>)、[acp-model-high.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/acp-model-high.txt>) | 会话模型 huoshan/deepseek-v4.1-flash；Antigravity `current=gemini-4-hydrogen-high`；只读哈希不变 |
| P1-B5 | DSH 安装 | plugin_manager install/remove+install | applied（version 0.1.0） | [desktop-install.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/desktop-install.md>) | 安装到 desktop profile；3 条 loader active |

> A-02~A-05 的 `meta.json` 由 `acp-probe.ps1` / `headless-probe.ps1` 记录；B-01 result 内含 `exitCode: 0`（agy 子进程）且 Node 探针退出 0。

### 3.2 候选完成 / 证据不完整（E2，不能计入验收）

| ID | 任务 | 证据/产物 | 缺口 | 结论 |
|---|---|---|---|---|
| A-01 | 安装 agy | 官方脚本 [install.ps1](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/install/install.ps1>) 7165 B，SHA256 `51C2CB4F…5344` 可复算；[install.log](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/install/install.log>) 显示 binary placed | 无 exit code/meta；未记录 `agy.exe` SHA/manifest；PATH 未更新 | 安装结果可核（二进制存在且 `--version` E1），**“install exit 0”仍为陈述** |
| C-01 | 临时 DSH profile + provider 装配 | [dump-config.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/dsh-profile/dump-config.txt>) 含 `providerName: antigravity` + `toolName: subagent_antigravity`；[plugin-add.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/dsh-profile/plugin-add.txt>) | 归档无 exit/meta；`plugin-add.err` 警告“**declares no dsh.bundle**”；静态 dump 未证明运行时注册 | 静态装配可核；**provider 层运行时未验** |
| C-02 | ACP 权限矩阵（6 场景） | `acp-write-reject/`、`acp-write-allow/`、`acp-accept-cancel/`、`acp-auto-cancel/`、`acp-plan-reject/`、`acp-plan-allow/` 各 `result.json` + capsule 文件 | 命令原文未随产物保存；Node 探针写权限场景按设计 exit 2；这是 **raw ACP client**，不是 DSH provider e2e | 矩阵可复核；**不能当 DSH provider 验收** |
| D-01 | 外层超时杀进程树 | [acp-timeout/result.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/acp-timeout/result.json>)：`timedOut=true`、`durationMs=15349`；[process check](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/process/process-20261202-173047.json>) count 0 | 无 `stopReason`/exit；仅外层 `taskkill /T /F`；未测 ACP `session/cancel`；**15.349s > 15s 判据** | 部分完成，**未达字面判据** |
| E-02 | CWD capsule | [acp-write-allow/result.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/acp-write-allow/result.json>) cwd=capsule；文件落 capsule | 无命令/exit meta；仅单会话 | 候选完成 |
| E-03 | 父环境敏感变量 | [env.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/env/env.txt>) 14 项 False；未打印值 | 无 exit/meta；子进程 env scrub 未实测 | 候选完成 |
| F-01 | `--json-schema` | [schema.stdout.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/headless/schema.stdout.json>)：`structured_output={"ok":true}` | 无 exit/meta；命令参数未归档 | 候选完成 |
| F-02 | `--print-timeout 5s` | [headless-timeout/stdout.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/headless-timeout/stdout.json>)：`status=ERROR`、`DEADLINE_EXCEEDED`、`finished_reason=print_timeout` | 无 exit/meta；当场输出 exit 3，产物无 exit | 候选完成 |
| F-03 | `--conversation` 恢复 | [conversation.stdout.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/headless/conversation.stdout.json>) 二轮 response 含 `true` | 无 exit/meta；**148.6s 是 agy 报告的会话累计值，不是墙钟**（CLI 日志约 37.6s） | 恢复成功；旧的“超时异常”结论撤回 |
| F-04 | headless 写文件（负结果） | [run-20261202-173650](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/headless/run-20261202-173650/meta.json>) 写 `p0f-softdeny.txt` 成功、stderr 空 | **CLI 日志显示 `SetCycleMode called: auto`、auto 自动批准写**；default 模式未测；soft-deny 映射未验证 | 结论修正为：**headless 当前进入 auto；不能把 auto 的写行为当作 default 行为，也不能依赖 soft-deny** |

### 3.3 文档与草案（DRAFT / 产物已存在）

| ID | 文档 | 状态 | 证据 | 备注 |
|---|---|---|---|---|
| DOC-01 | PLAN v0.2 + §7.5 | agent 起草，未签认 | [PLAN.md](<E:/dsh-workspace/将谷歌反重力作为子代理/PLAN.md>) | 已修（2026-12-02）：头部/§12、`--mode`、usage、本机现状；仍为草案 |
| DOC-02 | 安全威胁模型 | 专家交付，未批准 | [threat-model-v0.1.md](<E:/dsh-workspace/将谷歌反重力作为子代理/security/threat-model-v0.1.md>)（57KB，内容到 v0.2） | 文件名 v0.1，内容 v0.2 |
| DOC-03 | DEC-001~005 | 5 份 draft，未签认 | [DEC-001](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/decisions/DEC-001-acp-read-channel.md>)、[DEC-002](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/decisions/DEC-002-headless-write-channel.md>)、[DEC-003](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/decisions/DEC-003-permission-and-workspace.md>)、[DEC-004](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/decisions/DEC-004-version-pin-and-release.md>)、[DEC-005](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/decisions/DEC-005-phase0-scope-and-gates.md>) | 文案已修（2026-12-02）；仍待 G1 签认 |
| DOC-04 | P0 报告 | 草案；G2 已签（报告归档） | [P0-REPORT.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/phase0/P0-REPORT.md>) | 已修（2026-12-02）：模式归因（auto）、148s 墙钟、no-dsh.bundle、P0-D；不再回改 |
| DOC-05 | 产品工程目录 | P1-A 骨架 + P1-B doctor + e2e（候选） | [dsh-antigravity-subagent/README.md](<E:/dsh-workspace/将谷歌反重力作为子代理/dsh-antigravity-subagent/README.md>) | 已安装 desktop；e2e 完成候选；正式验收未做 |
| DOC-06 | 探针脚本 | 已存在 | `scripts/phase0/` 5 个脚本 | 可复跑；`agy` 不在 PATH 时 `acp-probe.ps1`/`headless-probe.ps1` 需补 PATH |
| DOC-07 | 状态看板 | 本文件 | — | 投影；`board.json` 当前 `items: []`、`status.md` unmapped |

### 3.4 2026-12-05 增量（离线契约，E2；非真实 agy）

| ID | 项目 | 命令/入口 | exit | 证据 | 结论 |
|---|---|---|---:|---|---|
| P1-C2 | P1-C/P1-D provider 契约 | `node --test tests/contracts.test.mjs` | 0 | [p1c-contracts.out.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c-contracts.out.txt>) | 20/20；fake ACP；真实 agy 未测 |
| P1-E1 | headless 适配器 + 全量测试 | `npm test` | 0 | [p1-all-tests.out.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1-all-tests.out.txt>)、[agy-headless.mjs](<E:/dsh-workspace/将谷歌反重力作为子代理/dsh-antigravity-subagent/scripts/agy-headless.mjs>) | 40/40（含 11 headless + 20 contracts）；fake agy，无真实额度 |
| P1-E2 | 真实未登录路径 | `node scripts/agy-headless.mjs … --timeout 75s` | 4（blocked） | [envelope.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1e/auth-fail-75s/envelope.json>)、[stderr.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1e/auth-fail-75s/stderr.txt>) | agy 1.5.23；76s 后 `AGY_NOT_AUTHENTICATED`；无 agy 残留；非“快速” |
| P1-D2 | 真实失败注入（spawn/workspace/schema/ACP auth） | `agy-headless` missing AGY_BIN / 相对 workspace / 坏 schema；`acp-handshake` 未登录 | 1 / 2 / 2 / 2 | [p1d/](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1d>) | spawn `AGY_NOT_FOUND`；workspace/schema `rejected`；ACP `Authentication required`（20s）；无凭据/路径泄漏 |
| P1-F2 | 干净 profile 安装/卸载（当前包） | create/add/dump/why/remove/dump | 0 | [p1f/install-current/](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1f/install-current>) | `why` 唯一 0.2.3-alpha.3；卸载 0 匹配 |
| P1-F1 | 文档/G3 候选 | README、G3.md、guides；链接检查 109 checked / 0 broken | 0 | [link-check.txt](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1f/link-check.txt>)、[G3.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/acceptance/G3.md>) | 文档已交付；G3 signed:false |
| P1-F5 | G3 报告/清单一致性核对 | 只读核对 15 行 → 13 项 | — | [consistency-2026-12-07.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1f/consistency-2026-12-07.md>) | 无遗漏/重复；签认仍待用户 |
| P1-F6 | 进程残留判据修正 | `agy --bg-updater` 为官方自更新进程 | — | 同上 §4 | 已记录；防 C2/E3 误判 |
| P1-C1 | **C1 写入矩阵（真实，1.5.25）** | ACP default+cancel / default+allow / accept-edits+cancel | 2 / 2 / 2（探针语义） | [c1-reject](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c/c1-reject/result.json>)、[c1-allow](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c/c1-allow/result.json>)、[c1-accept-edits](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c/c1-accept-edits/result.json>) | default+cancel 文件未写；allow 写入；**accept-edits+cancel 写入且无权限请求** → reject 非写保护 |
| P1-C2 | **C2 协议级 cancel（真实）** | `session/cancel` @8s | 2（cancelled） | [c2-cancel/result.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c/c2-cancel/result.json>) | stopReason=cancelled、6ms、墙钟 12s、无文件、无 agy 残留 |
| P1-C3 | **C3 并发/cwd（真实）** | A/B 双会话并发 | 2 / 2 | [c3-concurrency2/](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c/c3-concurrency2>) | session 不同、各自 marker、cwd 正确、无串话 |
| P1-E3 | **E1 真实 headless 写入** | `agy-headless --task … --workspace capsule` | 0 | [real-write/envelope.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1e/real-write/envelope.json>) | succeeded_candidate、文件内容精确、胶囊外 0 改动 |
| P1-E4 | **E3 真实 timeout** | `--timeout 15s` + 90s 任务 | 3 | [real-timeout/envelope.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1e/real-timeout/envelope.json>) | status=timeout、墙钟 16s、无文件、无残留 |
| P1-E5 | **E2 soft-deny（负结果）** | 删除/工作区外写/网络 | 0 / 0 / 0 | [real-soft-deny](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1e/real-soft-deny>)、[-2](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1e/real-soft-deny-2>)、[-3](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1e/real-soft-deny-3>) | **未复现 soft-deny**；auto 自动执行删除/越界写/网络 |
| P1-F4 | **F4 1.5.25 只读复跑** | ACP 只读 canary | 2（end_turn） | [f4-readonly/result.json](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1c/f4-readonly/result.json>) | canary 正确、哈希不变、无新文件 |

> 真实运行缺口：agy `1.5.23` 当前 `Please sign in`，P1-C/P1-E 真实 e2e 未跑；P1-B e2e 归档是 `1.5.22`。

## 4. 未完成任务清单（含原因/阻塞/下一步）

### 4.1 门禁类

| ID | 未完成 | 原因/现状 | 阻塞 | 下一步 | 确认人 |
|---|---|---|---|---|---|
| G1 | DEC-001~005 签认 | 5 份 draft；文案已修（`--mode`/reject/15s） | 用户未签 | 逐卡签认；追认 Phase 0 范围 | 用户 |
| G3~G5 | MVP/治理/发布 | 未到 | 依赖 P1/P2/P3 | 不提前处理 | 用户 |

### 4.2 Phase 0 残留（未验证/未达判据/已关闭）

| ID | 未完成 | 现状/证据 | 下一步 |
|---|---|---|---|
| U-01 | **已关闭（P1-B e2e 候选成功）** | [e2e-task-summary.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/evidence/p1b/e2e-task-summary.md>)：会话模型调用 `subagent_antigravity` → `agy-review-1`；`gemini-4-hydrogen-high`；只读哈希不变 | 正式验收/G3 时复核 |
| U-02 | **provider 层 permission reject/allow** | P1-B e2e 已使用 provider `permission: reject`（无写）；`allow`/BypassSandbox 未测 | P1-C 补测 allow/deny 矩阵；落 `result` + 权限 diagnostic |
| U-03 | **只读强制闭环** | P1-B e2e 只读通过（9 文件哈希不变）；provider 无 mode 配置、cwd 继承父会话；default 模式断言未做 | P1-C：capsule workspace + 强制/断言 default 模式 + 后置断言；做不到则改 headless/只读副本并更新 DEC |
| U-04 | **ACP 协议级 cancel / provider dispose** | P0-D 仅外层 `taskkill /T /F`；无 `stopReason`；15.349s > 15s | 新增长任务 + `session/cancel` 探针；测 abort 时限/无孤儿/下一次委派 |
| U-05 | **并发双会话 / 跨 workspace cwd** | 仅单会话 capsule；A/B cwd、DSH AbortSignal 未测 | 两个 DSH session（A/B capsule）验证 cwd/串会话；或明确降级为单 workspace |
| U-06 | **DSH 父 env scrub 实测** | 仅父 env 检查与探针 allowlist；provider 层清洗未测 | DSH e2e 时放 canary env，检查子进程 env |
| U-07 | **`--print-timeout` conversation 语义** | 148.6s 是 agy 会话累计值，墙钟约 37.6s；无 wall-clock meta | 新会话 vs conversation 各跑 2 次，记录墙钟/exit/是否杀树；Phase 2 前加 watchdog |
| U-08 | **soft-deny 映射 / default 模式** | 写文件测试实际是 auto 自动批准；default 未测；soft-deny 未复现 | 用 `--mode default` 写任务复测；或书面排除 soft-deny 作为安全网；映射 `softDenied` |
| U-09 | **只读 custom agent** | `agy agents` 仅 `firestore-rules-author`、`flutter_a11y_agent`，无通用只读 agent | P1-B 评估自建只读 agent，或放弃该路线并记录 |
| U-10 | **条款/CLI 文档快照** | P0-A 要求保存快照 + SHA256；未执行 | 抓官方页面快照（不改 runtime） |
| U-11 | **证据 meta/exit 缺口** | install、profile create/plugin-add/dump、dsh-e2e、schema/timeout/conversation、env/process 均无统一 meta；`dsh-e2e` 只证明错误存在，不证明 exit 1 | 加统一 `meta.json`（命令/exit/argv/时间/版本）；关键项重跑；`acp-handshake` 增 `probeExitCode` 与 `childExitCode` |
| U-12 | **P0-D 15s 判据** | 实测 15.349s；判据“≤15s”字面未达 | 由用户裁决：改判据为 15s + 宽限，或改实现 |
| U-13 | **plan 模式副作用** | plan 写 `~/.gemini/antigravity-cli/brain/<session>/implementation_plan.md`；无通用只读 agent | 用户决定是否接受 plan 用于只读分析；否则排除 |
| U-14 | **网络/额度/错误映射、stderr 脱敏、日志留存** | 未测 | P1-D/P2-4 |
| U-15 | **Windows 隔离等级/VM** | sandbox 对 profile 外“可读不可写”；未定 VM/独立用户 | 用户拍板（DEC-003/005） |

### 4.3 文档/工程缺口

| ID | 缺口 | 证据 | 处置 |
|---|---|---|---|
| D-01 | PLAN 漂移 | 已修（2026-12-02）：头部/§12、`--mode`、usage、本机现状；剩余“包名/目录名”见 D-04 | 复核后关闭 |
| D-02 | DEC 文案 | 已修（2026-12-02）：DEC-001/003 `--mode`、DEC-002 soft-deny、DEC-005 15s 判据；仍为 draft | G1 前复核 |
| D-03 | P0 报告 | 已修（2026-12-02）：auto 模式归因、148s 墙钟、`--mode`、no-dsh.bundle；仍为草案 | 复核后关闭 |
| D-04 | 包名/目录名 | PLAN 用 `dsh-antigravity/`；实际 `dsh-antigravity-subagent/` | 统一命名；README/PLAN/未来 package.json 一致 |
| D-05 | 产品目录 | P1-A 骨架已建（package/patch/index/skill/doctor/tests）；P1-B doctor 工具/e2e 未做 | 按 P1-B 继续 |
| D-06 | 看板空投影 | `.dsh/project-board/board.json` items 0、rev 1、`status.md` unmapped | status 更新后 import；不手改 derived |
| D-07 | 证据目录膨胀 | `docs/evidence/phase0/acp-client/node_modules` 约 1077 文件 | 移出证据包或排除；保留 SDK 可复跑副本 |
| D-08 | `agy` 不在 PATH | 新 shell 复跑 `acp-probe.ps1`/`headless-probe.ps1` 会 `AGY_NOT_FOUND` | 脚本加 `-AgyPath` 或文档要求 `$env:PATH` 前置；安装器提示重启终端 |
| D-09 | 可委派目录/机密政策/签认人未书面确认 | PLAN Q5 未答 | 用户书面确认 |
| D-10 | 全局 patch 警告 | `~/.dsh/cordis.patch.yml` 引用 `browser` entry 不存在 | 记环境告警；不改用户全局配置 |

### 4.4 Phase 1~3（P1-A/P1-B 已建；P1-C~E 离线契约已落地；真实 e2e 未做）

| 阶段 | 任务组 | 状态 | 前置 |
|---|---|---|---|
| Phase 1 | P1-A 骨架；P1-B doctor + 只读 e2e（agy 1.5.22 归档）；P1-C/P1-D/P1-E 离线契约；P1-F 文档/G3 候选 | **P1-C~E 真实 runtime 未做；P1-F 候选；G3 未签** | 用户登录 agy 1.5.23 + 写测试授权 + G1/G3 |
| Phase 2 | P2-1 headless 工具；P2-2 并发/队列；P2-3 审计/幂等；P2-4 额度/失败注入；P2-5 治理验收 | **未开始** | G3 |
| Phase 3 | P3-1 pack/安装/卸载/回滚；P3-2 文档；P3-3 发布证据；P3-4 可选发布 | **未开始** | G4 |
| 发布/G5 | npm/市场发布 | **未授权** | G5 |

## 5. 关键纠正（证据审计）

1. **`agy acp --mode` 不存在**：`agy acp --help` 无 `--mode`；只读 plan 是通过 ACP `setSessionMode` 设置（探针 `acp-handshake.mjs`）。DEC/PLAN 中的 CLI 表述必须改。
2. **headless 写文件是 `auto` 模式**：CLI 日志 `SetCycleMode called: auto`、`auto mode: auto-approving file write`；不是 `default`。结论应为“headless 当前进入 auto，auto 自动批准写；default 未测；不能依赖 soft-deny”，不是“default 不 soft-deny”。
3. **`--conversation` 的 148.6s 不是墙钟**：CLI 日志约 17:37:19→17:37:56（约 37.6s）；`duration_seconds` 是 agy 会话累计值。旧的“148s > 120s 超时未触发”结论撤回；仍需补 wall-clock meta。
4. **P0-D 未达字面判据**：15.349s > 15s；仅外层 kill；无 `stopReason`/协议 cancel；不能写“P0-D 完成”。
5. **P0-C 是 raw ACP client**：探针自行应答 `cancelled`/`allow_once`，不是 DSH provider 的 `permission: reject/allow`；provider 运行时未验。
6. **`permission: reject` 不是只读保证**：default 模式才发 ask；accept-edits/auto 根本不发 ask，写文件成功（无权限请求）；只读必须 default + capsule + 后置断言。
7. **`dsh plugin add` 另有 no-dsh.bundle 警告**：provider 是 plain dependency，不是 bundle；P0-C 的装配是手工 patch + dump-config，不能作为 bundle 安装验收。
8. **P0-A 条款/CLI 快照缺失**；安装日志无 exit/SHA/manifest；`agy.exe` SHA 未记录。

## 6. 证据明细（摘要）

| 证据ID | 判据 | 命令/入口 | exit | 产物 | 等级 |
|---|---|---|---|---:|---|---|
| E-A1 | 安装脚本 | `Invoke-WebRequest https://antigravity.google/cli/install.ps1` | 未记录 | install.ps1（7165 B，SHA256 可复算） | E2 |
| E-A2 | 版本/模型/帮助 | `agy --version` / `agy models` / `agy acp --help` | 0 | `acp/run-20261202-170242/meta.json` + outputs | E1 |
| E-B1 | ACP 握手 | `node scripts/phase0/acp-handshake.mjs ...` | 0 | `acp-handshake/run-2026-12-02T09-15-25-243Z/result.json` | E1 |
| E-C1 | 静态装配 | `dsh --profile agy-poc --dump-config` | 0（本轮复核；归档无 meta） | `dsh-profile/dump-config.txt` | E2 |
| E-C2 | 权限矩阵 | 六次 `acp-handshake.mjs --session-mode ... --permission ...` | 子进程 0（探针写场景 2） | `acp-*/result.json` + capsule | E2 |
| E-D1 | 外层超时 | `acp-handshake.mjs --timeout 15` + `taskkill` | 未记录 | `acp-timeout/result.json`；process count 0 | E2 |
| E-E1 | 父 env | `scripts/phase0/env-probe.ps1` | 未记录 | `env/env.txt`（14×False） | E2 |
| E-F1 | schema | `agy -p ... --json-schema ...` | 未记录（当场 0） | `headless/schema.stdout.json` | E2 |
| E-F2 | print timeout | `agy -p ... --print-timeout 5s` | 未记录（当场 3） | `headless-timeout/stdout.json` | E2 |
| E-F3 | conversation | `agy -p ... --conversation ...` | 未记录 | `headless/conversation.stdout.json` | E2 |
| E-F4 | headless 写/负结果 | `agy -p` 写文件 | 未记录（当场 0） | `headless/run-20261202-173650/`；CLI log 显示 auto | E2（负结果） |
| E-G1 | DSH e2e | `dsh --profile agy-poc --json ...` | 未记录（当场 1） | `dsh-e2e/simple.jsonl` / `.err` | E2（negative） |
| E-P1A1 | P1-A 测试 | `node --test tests/skeleton.test.mjs` | 0 | `docs/evidence/p1/skeleton-green.txt` | E1 |
| E-P1A2 | P1-A pack | `npm pack --dry-run --json` | 0 | `docs/evidence/p1/pack-dry.json` | E1 |
| E-P1A3 | P1-A 安装/dump/help | `dsh plugin add file:...`；`dsh --dump-config`；`--help` | 0 | `docs/evidence/p1/bundle-add.txt`、`dump-config.txt`、`p1-help.txt` | E1 |
| E-P1A4 | P1-A 卸载/dump | `dsh plugin remove`；`dsh --dump-config` | 0 | `docs/evidence/p1/bundle-remove.txt`、`dump-config-removed.txt` | E1 |
| E-P1B4 | P1-B 真实 e2e | task board `5995a797…`；`subagent_antigravity` → `agy-review-1` | Host: done/succeeded | `docs/evidence/p1b/e2e-task-summary.md`、`e2e-session.md`、`session-model.txt`、`acp-model-high.txt` | E1（Host record） |
| E-P1B5 | DSH desktop 安装 | `plugin_manager install/remove+install` | applied 0.1.0 | `docs/evidence/p1b/desktop-install.md` | E1（Host record） |

## 7. 签认与待裁决

**签认（只能用户）**

- G0：用户 2026-12-02 确认方案（会话记录；未归档）。
- G1：DEC-001~005 待签认；文案已修，仍需复核。
- G2：**用户 2026-12-03 已签认 `GO-ACP-RO`**（记录：[GATE-G2-signoff](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/decisions/GATE-G2-signoff.md>)）；授权进入 Phase 1。
- G3/G4/G5：G3 为候选报告（[G3.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/acceptance/G3.md>)，signed:false，13 项清单见 [G3-plan.md](<E:/dsh-workspace/将谷歌反重力作为子代理/docs/acceptance/G3-plan.md>)）；G4/G5 未到。
- **desktop 版本证据/卸载回滚**：已按用户质疑降级为环境集成项（ENV-1~5），**不作为 G3 前置**；安装链路以干净 profile `agy-p1f-clean` 为准。
- **P1-B e2e**：候选成功，但归档绑定 agy `1.5.22`；当前 `1.5.23` 需复跑。
- **G3 未通过**：真实 P1-C（写/取消/并发/cwd）、P1-E（真实 headless 写入/soft-deny/timeout）、P1-D 真实失败注入、用户本人观察均未完成。

**下一步**：用户登录 agy `1.5.23` 并授权写测试 → agent 跑 P1-C/P1-E 真实 e2e 并归档 → G1/G3 签认。

**待用户裁决**

1. G1/G2 签认顺序（三处文档不一致）。
2. P0-D 的 15s 判据：15.349s 是否接受容差，或改实现。
3. 是否接受 plan 模式的 app-data 计划文件副作用。
4. `permission: allow` 例外档是否开放；开放则必须一次性 VM/独立用户 + 穷尽 deny + 无密钥 + 无真实仓库。
5. 产品包名/目录名：`dsh-antigravity-subagent` 还是 PLAN 的 `dsh-antigravity`。
6. 可委派目录/机密数据政策/签认人身份。
7. Windows 隔离等级：sandbox 是否足够，或需独立用户/VM。
8. status 与 board 的关系：是否做成可导入任务表（当前 board 空、status unmapped）。

## 8. 维护规则

- 状态只从 §6 证据明细生成；无证据写 `未验证`/`CLAIM`。
- 环境/版本（DSH/agy/Node）变化即证据失效，重跑后再更新。
- 候选完成不计入验收；DRAFT 不算签认；agent 不代签。
- 每次更新同时检查 §4.3 文档漂移；`board.json` 只由 import 更新，不手改 derived。
- 结论口径固定：**候选完成 + 证据链 + 剩余风险**；禁止“100% 完成”。
