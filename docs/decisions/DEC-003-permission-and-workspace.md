---
id: DEC-003
title: 权限双门、胶囊工作区与 allow 例外
kind: decision
status: draft
date: 2026-12-02
authority: human-approved-required
approver: 用户
related: [DEC-001, DEC-002]
---

# DEC-003 · 权限双门、胶囊工作区与 allow 例外

## 决策

1. 有效权限 = min(DSH binding, ACP permission, Antigravity rules)；任一方 deny 即不执行。
2. 默认 `permission: reject` + Antigravity `permissions.allow` 精确预授权；`permission: allow` 仅用于“一次性 VM/独立用户 + 穷尽 deny + 无密钥 + 无真实仓库”的例外档。
3. ACP 子进程 cwd 必须是胶囊（空目录/剥离 `.env`、密钥、客户数据、真实仓库）；不得默认在真实仓库/主目录跑。
4. 启动前 env 断言：无 `GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_CLOUD_*`、`GEMINI_API_KEY`、`*_KEY`、`*_TOKEN`、`DATABASE_URL`、`KUBECONFIG`、`SSH_AUTH_SOCK`、`HTTP_PROXY`；`config.env` 白名单。
5. 禁止 `--dangerously-skip-permissions`、`--remote-*`、未 allowlist 的 `--add-dir`；禁止子代理 shell 调 `agy` 递归。

## 背景

- 安全专家审计 provider 源码：`allow` 选第一个 `allow_once/allow_always`，批准 execute/edit/fetch/BypassSandbox；`--sandbox` 只约束 sandbox 内命令，不是 allow 的安全网。
- provider 的 env 清洗只匹配 `KEY|PASSWORD|SECRET|TOKEN` + `DSH_*`；`GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GOOGLE_CLOUD_*` 等会保留。
- ACP cwd 无 per-run 覆盖，默认继承父会话工作区。

## 影响

- 只读预设必须在胶囊会话中打开；`permission: allow` 不进入日常 preset。
- 写任务走 headless + worktree；ACP 写通道仅在 P0/P1 权限测试全过后考虑。
- 日志只记元数据；不落 prompt 正文/token/完整 env。

## 判据

- 写任务在 `reject` 下若文件仍出现 → 判定 reject 非写保护，转 headless/只读副本。
- `allow` 例外：`session/request_permission` 选中 `allow_once`；sandbox 外命令/BypassSandbox 被 deny 挡住。
- env 断言通过；`config.env` 无 DSH key；日志无明文。
- ACP cwd = 胶囊绝对路径（无 `.env`/密钥/真实仓库），或用户书面接受父工作区风险。

## 风险与未验证

- ACP `setSessionMode(default)`/只读 custom agent 是否可靠阻止写，P0-C 实测；`agy acp` 无 `--mode` flag。P0 结果：default+reject 拦截 edit；accept-edits/auto 写文件且无权限请求。
- Windows sandbox 对 profile 外目录可读不可写；不能替代 VM/独立用户。

## P0 实测结果（2026-12-02）

| 场景 | session mode | permission | 写请求 | 工作区文件 |
|---|---|---|---:|---|
| 写文件 | default | cancel | 1（edit） | 不存在 |
| 写文件 | default | allow_once | 1（edit） | 存在 |
| 写文件 | accept-edits | cancel | **0** | **存在** |
| 写文件 | auto | cancel | **0** | **存在** |
| 写文件 | plan | allow_once | 1（execute） | 不存在；plan 写到 `~/.gemini/antigravity-cli/brain/<session>/implementation_plan.md` |

结论：`permission: reject` 只在 `default` 模式下拦截到权限请求；`accept-edits`/`auto` 下写不弹权限，reject 无效。ACP provider 不暴露 mode 配置；只读通道必须强制 `default` 模式 + 胶囊 cwd + 后置断言。证据：`docs/evidence/phase0/acp-*`。

## 2026-12-07 真实 e2e 补充（agy 1.5.25，G2 后实测）

| 场景 | 模式 | 客户端权限应答 | 权限请求 | 工作区文件 |
|---|---|---|---:|---|
| default | default | cancel（reject） | 1（edit） | **未写** |
| default | default | allow_once | 1（edit） | 写入，内容精确 |
| accept-edits | accept-edits | cancel（reject） | **0** | **写入** |

结论（强化原判断）：

1. **`permission: reject` 只在 default 模式有 ask 时有效**；accept-edits/auto 下写文件不产生权限请求，reject 无效。
2. **`--sandbox` 不阻止文件工具写到工作区外**：headless 实测在 `%TEMP%` 成功建文件；sandbox 不是文件系统隔离。
3. headless 进入 `auto` 后，删除、越界写、网络请求均自动执行，**未出现 soft-deny**。
4. 因此 DEC-003 的“胶囊 + sandbox”只能降低爆炸半径；**高机密场景必须独立用户或 VM + 文件系统 ACL**，不能宣称 sandbox 提供隔离。

证据：`docs/evidence/p1c/real-e2e-2026-12-07.md`、`docs/evidence/p1e/real-soft-deny*`。

## 签认

- 2026-12-02 用户确认方案（G0），按推荐选项起草本卡。
- **G1 正式签认待用户完成；agent 不代签。**
