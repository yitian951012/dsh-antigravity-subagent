---
id: GATE-G2
title: G2 POC go/no-go 签认
kind: gate
status: signed
date: 2026-12-03
signed_by: 用户
decision: GO-ACP-RO
source: 用户消息「签认 G2，按 GO-ACP-RO 进入 Phase 1，先在 dsh-antigravity-subagent 建插件骨架」
scope: Phase 1 P1-A（插件骨架）
evidence: docs/evidence/phase0/P0-REPORT.md; docs/status.md
---

# G2 签认记录

- 日期：2026-12-03
- 签认人：用户（会话消息，原文见 `source`）
- 选择：`GO-ACP-RO`（ACP 只读通道可用，附条件）
- 约束：ACP `permission: reject` 不是只读保证；只读需 default 模式 + 胶囊 cwd + 后置断言；写入走 headless/worktree；不开放 ACP 写通道。
- 授权范围：仅 Phase 1；G1 DEC-001~005 仍为草案，未因本记录自动签认。
- 下一步：P1-A 骨架（已完成候选）→ P1-B 只读策略/doctor。
