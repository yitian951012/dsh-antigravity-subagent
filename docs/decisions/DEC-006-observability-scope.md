---
id: DEC-006
title: 只读观测面（实时可视化 + 登录/配额状态）范围登记
kind: decision
status: signed
date: 2026-12-12
signed_by: 用户
approver: 用户
related: [DEC-001, DEC-003, GATE-G2, G3]
---

# DEC-006 · 只读观测面（实时可视化 + 登录/配额状态）

## 决策（待用户签认）

在现有「ACP 只读通道 + headless 写通道」之外，新增一个**只读观测面**：

1. DSH 前端提供 Antigravity 子代理的实时视图：左侧栏入口 + 主面板，展示 run 状态、工具调用时间线、消息流、（可选）思考片段、上下文用量。
2. 展示 Antigravity 登录态与配额（5 小时 / 周余量），数据源为 `agy usage --json` 与 `agy models`。
3. 观测面**只读**：不提供批准权限、不改模式、不改 ACP 参数、不写文件、不回灌 agent 上下文；唯一控制是「取消」。

## 背景与冲突

- `PLAN.md` §11 明确「不做 GUI 管理台/看板/配额后台」，本需求属**范围扩张**，故先登记本卡。
- `PLAN.md` 曾写「provider 不透传 usage」；实测 ACP 协议层**有** `usage_update{used,size}`，是官方 provider 丢弃。本卡一并修正。
- G1/G3 尚未签认；本观测面不改变既有验收结论，只新增能力。

## 影响面

- 新增：插件内 ACP 客户端（自持会话）、事件缓冲与归一化、宿主只读路由、前端 slot（`sidebar.panellist` + `main`）、配额探针。
- 不改：官方 `dsh-subagent-acp` 包、`subagent_antigravity` 既有语义、`permission: reject` 默认值。
- 安全：事件默认服务端裁剪后下发；思考内容默认不下发。

## 范围外

- 不提供 UI 批准/拒绝权限（避免变成 `allow` 通道）。
- 不做跨 run 的持久回放（如需，另立决策）。
- 不做多用户/远程连接的明细展示（默认仅聚合）。
- 不发布 npm / 不改 G5 结论。

## 判据

- 见 `docs/plans/visualization-plan.md` §7 与 `§6 安全基线`。
- P0 门禁：ACP 事件流实时性（增量到达）判定通过，才进入 UI 开发。

## 签认

- 2026-12-12：用户通过选项确认 **「签认只读观测面」**。
- 同时确认：思考片段**默认不下发、按 run 显式开启**；1.0.0 范围包含 P2（O-15/17/18/19）；交付形态为**本地 bundle 1.0.0 + GitHub**，不发布 npm。
- 观测面限制维持：UI 只读、不批准权限、不改 ACP 参数、不回灌 agent；唯一控制为取消。
