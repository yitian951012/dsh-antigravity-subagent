---
id: DEC-001
title: ACP 只读通道作为默认子代理接入
kind: decision
status: draft
date: 2026-12-02
authority: human-approved-required
approver: 用户
related: [DEC-003, DEC-004]
---

# DEC-001 · ACP 只读通道作为默认子代理接入

## 决策

采用 DSH 官方 ACP provider `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` + 官方未修改的 `agy acp`，作为只读/评审子代理的默认通道；DSH 工具名 `subagent_antigravity`。

## 背景

- Antigravity Additional ToS 第 6 条（2026-11-30 修订）明确允许“把未修改的 Antigravity harness 作为另一 harness 的 tool/subagent”“via agent client protocol”。
- DSH 已有官方 ACP provider，peerDependencies 精确匹配当前 DSH `0.2.3-alpha.3`；进程/权限应答/取消/清理由 provider 负责。

## 选项与取舍

- **A. ACP provider（选中）**：原生 subagent 生命周期；代码量最小；父会话只收最终文本。
- B. headless 工具：可控 model/cwd/schema/usage，但需自管进程与权限；定位为写通道（DEC-002）。
- C. 自建 ACP client/provider：可逐动作审批，成本 +5–8 人日；条件性。
- D. MCP 包装：多一跳、重复 ACP 能力；不采用。

## 影响

- 只读任务默认走 `subagent_antigravity`；写任务不进入 ACP。
- 父会话只收到最终文本；证据由 DSH 后置断言/独立复验承担。
- 需要 `maxDepth: 'provider-managed'`、`modelSelection: false`、`modelDiscovery: false`。

## 判据

- `dsh --profile <poc> --dump-config` 含 `providerName: antigravity` 与 `toolName: subagent_antigravity`，无 ERROR。
- 真 e2e 只读：返回最终文本；父会话无子代理工具流；workspace `git status` 干净。
- 取消：`aborted` ≤15s；无 `agy` 残留进程。

## 风险与未验证

- `permission: reject` 不是只读保证；只读模式通过 ACP `setSessionMode(default)`（`agy acp` 无 `--mode` flag）；是否可靠，P0-C 实测（default+reject 拦截 edit，accept-edits/auto 写文件）。
- ACP 子进程 cwd 默认继承父工作区；只读也需胶囊会话。
- provider 不向 DSH 暴露 usage/结构化；严格审计走 headless。
- 取消：P0 实测外层 kill 15.349s（字面超 15s）；ACP 协议级 `session/cancel`/provider dispose 未验。

## 签认

- 2026-12-02 用户确认方案（G0），按推荐选项起草本卡。
- **G1 正式签认待用户完成；agent 不代签。**
