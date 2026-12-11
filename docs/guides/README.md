# 使用指南

面向开发者的操作手册。每篇指南只解决一类任务；背景、限制与状态以 [插件 README](../../dsh-antigravity-subagent/README.md) 和 [G3 验收报告](../acceptance/G3.md) 为准。

| 指南 | 用途 | 状态 |
|---|---|---|
| [在干净 profile 中安装/卸载](install-clean-profile.md) | 用 CLI 创建干净 profile、安装 bundle、验证装配、卸载并确认移除 | 2026-12-05 已复核（exit 0）；desktop 仅作当前 Host 说明 |
| [headless fallback](headless-fallback.md) | 写入、结构化输出、usage、续接的 `agy-headless.mjs` 契约与安全流程 | P1-E 适配器已落地（离线测试 11/11）；**真实 `agy` e2e 未演示**，不是正式验收对象 |

相关文档：

- [插件 README](../../dsh-antigravity-subagent/README.md)：能力边界、ACP 限制、快速开始、故障排查。
- [G3 验收报告](../acceptance/G3.md)：已完成/未完成、证据链、剩余风险、签认状态。
- [项目状态看板](../status.md)：门禁与证据明细（投影，不是独立事实源）。
- [决策登记](../decisions/)：DEC-001~005（草案）与 G2 签认。

> 本目录的指南不替代验收。任何“已完成”结论必须能追到证据；没有证据就标 `CLAIM`/未验证。Agent 不代签。
