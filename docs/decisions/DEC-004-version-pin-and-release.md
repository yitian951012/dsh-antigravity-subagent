---
id: DEC-004
title: 精确版本锁步与本地私有发布
kind: decision
status: draft
date: 2026-12-02
authority: human-approved-required
approver: 用户
related: [DEC-001]
---

# DEC-004 · 精确版本锁步与本地私有发布

## 决策

1. 依赖精确写 `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3`；禁止使用 npm `latest`/`next`/范围版本。
2. 插件 `engines.dsh` 锁定 `0.2.3-alpha.3` 范围；DSH 升级时 provider 必须同步升级并跑 P0-B/P0-C 回归。
3. 先交付本地私有 bundle（`dsh plugin add` 本地目录）；npm 发布/G5 单独批准。
4. 不把 `agy` 二进制打包进 npm 包；不 postinstall 下载；不做多用户共享/转售。

## 背景

- `npm view` 核实：`latest=0.0.1-rc.1`、`next=0.2.2-rc.5`、`alpha=0.2.3-alpha.3`；provider peerDependencies 精确要求 DSH 各包 `0.2.3-alpha.3`。
- ToS 禁止共享/池化/转售 entitlement；发布形态影响合规。

## 影响

- 安装文档必须写精确版本；doctor 检查 `npm ls` 与 peer 匹配。
- DSH 升级会破坏装配；需要锁步升级矩阵/回归。
- 本地私有优先；npm 发布需 G5 签认。

## 判据

- `npm ls @deepseek-ai/dsh-subagent-acp` 输出精确 `0.2.3-alpha.3`。
- `dsh --profile <poc> --dump-config` 装配成功；卸载后 provider/tool 消失。
- 无 `latest` 解析；`npm pack --dry-run --json` exit 0。

## 风险与未验证

- provider 为 alpha；DSH 升级即断。
- npm scope/许可证/发布审批待用户决定。

## 2026-12-11 锁步升级（DSH 0.2.3-alpha.3 → alpha.4）

- 桌面运行时自更新到 `dsh 0.2.3-alpha.4`；`@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` 被兼容性门禁拒绝安装（`incompatible-version`）。
- 已把依赖与 `engines.dsh` 同步升级到 `0.2.3-alpha.4`（npm `alpha` tag 已发布）。
- 回归要求：`npm test` 全绿 + 干净 profile 安装 `why` 显示唯一 `0.2.3-alpha.4` + 真实 runner 冒烟。
- 教训：精确 pin 必须随 DSH 自动更新同步；安装失败会**先 remove 再 install**，所以升级窗口内插件可能处于未安装状态。

## 签认

- 2026-12-02 用户确认方案（G0），按推荐选项起草本卡。
- **G1 正式签认待用户完成；agent 不代签。**
