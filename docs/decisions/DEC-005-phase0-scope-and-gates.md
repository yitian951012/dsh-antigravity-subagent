---
id: DEC-005
title: Phase 0 范围、判据与 go/no-go
kind: decision
status: draft
date: 2026-12-02
authority: human-approved-required
approver: 用户
related: [DEC-001, DEC-002, DEC-003, DEC-004]
---

# DEC-005 · Phase 0 范围、判据与 go/no-go

## 决策

Phase 0 是可行性 spike（硬 timebox 7 人日），只做安装/认证、ACP 握手、provider 装配+权限、取消/进程树、CWD/ENV/超时/版本、headless fallback 探针与 POC 报告；不实现产品、不发布、不改用户全局设置。

## 范围

- 允许：安装官方 `agy`（用户操作/授权）、一次人工登录、临时 DSH profile、临时 npm 依赖/venv、只读探针、临时工作区写测试。
- 禁止：修改用户真实仓库/全局 DSH web profile、读/导出 token、`--dangerously-skip-permissions`、raw proxy、修改 Antigravity runtime、发布。

## go/no-go 判据

- `agy --version` exit 0；`agy -p "Reply exactly: AGY_P0_OK" --output-format json` exit 0 且 `status=SUCCESS`。
- `agy acp --help` exit 0；ACP initialize/newSession/prompt 返回最终文本。
- 临时 profile `--dump-config` 含 provider/tool，无 ERROR。
- **写任务在 `reject` 下是否仍产生文件**：决定 ACP 只读是否成立。
- 取消：外层 kill 15.349s（字面超 15s，容差待用户裁决）、无 `agy` 孤儿；ACP 协议级 cancel 未验；env 断言通过；精确版本 `0.2.3-alpha.3`。
- headless 写文件：P0 实测进入 `auto` 自动批准；default 未测；soft-deny 映射待验证；不能作为写保护。

## 结论选项

`GO-ACP-RO`（ACP 只读可用）、`GO-ACP-RW`（ACP 写可用，需额外例外）、`GO-HEADLESS`（ACP 不可用转 headless）、`NO-GO`。

## P0 结果（2026-12-02）

- ACP 握手、provider 装配、权限矩阵、外层超时杀进程树、headless schema/timeout 已完成。
- 候选结论：`GO-ACP-RO`（有条件）；`GO-ACP-RW` 不支持。
- 2026-12-03 用户签认 G2，选择 `GO-ACP-RO`（记录：`GATE-G2-signoff.md`）；Phase 0 经 G2 关闭。
- 未完成：DSH 真 e2e（`MISSING_CREDENTIAL`）、ACP 协议级 cancel、并发、provider env scrub 实测。
- G2 待用户签认；未进入 Phase 1。

## 签认

- G2 POC go/no-go 由用户签认；agent 只起草报告与证据。2026-12-03 用户签认 `GO-ACP-RO`。
- 2026-12-02 用户确认方案（G0），按推荐选项起草本卡。
- **G1 正式签认待用户完成；agent 不代签。**
