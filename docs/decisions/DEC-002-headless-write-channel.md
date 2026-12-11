---
id: DEC-002
title: headless 写通道作为写入/结构化/证据路径
kind: decision
status: draft
date: 2026-12-02
authority: human-approved-required
approver: 用户
related: [DEC-001, DEC-003]
---

# DEC-002 · headless 写通道

## 决策

写入、结构化输出、CI、需要 usage/工具轨迹/续接的任务，走 `agy -p --output-format stream-json --json-schema --sandbox` 的 headless 适配器（Phase 1 fallback 脚本，Phase 2 正式工具 `antigravity_delegate`）；使用独立 worktree/任务胶囊。

## 背景

- ACP provider 不支持 per-run model/cwd、outputSchema、usage、工具轨迹、续接；写任务若只走 ACP，会在隔离、证据、审计、成本治理上失守。
- headless 的 `--json-schema`、`--conversation`、`--print-timeout`、`--sandbox` 可补齐。
- P0 实测：headless 写文件测试进入 `auto` 模式并自动批准写；不能依赖 soft-deny。写任务必须运行前门 + worktree + 后置断言；soft-deny 映射待验证。

## 选项与取舍

- **A. 自建 headless 适配器（选中）**：能力完整；需自管进程树/NDJSON/超时/取消。
- B. ACP 写：`permission: allow` 自动批准所有 ask（含 BypassSandbox），日常环境禁止。
- C. Python SDK bridge：preview、双 runtime、认证不复用 OAuth；条件性。

## 影响

- 写任务默认不进入 ACP；写入需显式 `allowWrite`/人工运行前门。
- 结果契约包含 `conversationId`、`usage`、`tool_info`、`softDenied`、`exitCode`、`diagnostic`。
- 证据绑定 commit + DSH/agy/Node 版本；工作区非 git 时 commit 记 `n/a`。

## 判据

- `agy -p` JSON `status=SUCCESS` 且有 `conversation_id`/`response`。
- `--json-schema` 的 `structured_output` 符合 schema。
- 写任务在临时 worktree 创建文件，工作区外无改动。
- soft-deny 映射待验证；P0 未观察到（auto 模式自动批准）；不能作为写保护。

## 风险与未验证

- Windows 进程树/引号/长 prompt；prompt 走 stdin 避免 argv。
- `--print-timeout` 到期行为、退出码、取消映射待实测。

## 签认

- 2026-12-02 用户确认方案（G0），按推荐选项起草本卡。
- **G1 正式签认待用户完成；agent 不代签。**
