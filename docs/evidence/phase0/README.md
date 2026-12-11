# Phase 0 证据目录

每次探针运行保存：

```text
docs/evidence/phase0/<probe-id>/
  meta.json        # 时间、命令、exit code、DSH/agy/Node 版本、cwd（脱敏）
  stdout.txt
  stderr.txt
  postcondition.txt/json
```

规则：

- 每条结论 = 命令原文 + exit code + 版本 + 产物路径；工作区非 git，commit 记 `n/a`。
- 不保存 token/key/完整 env/prompt 正文；prompt 只保存 hash 或脱敏副本。
- 失败注入的“预期失败”单独标注，不计入通过数。
- 结论只写“候选完成 + 证据链 + 剩余风险”，禁止“100% 完成”。

探针编号对应 PLAN.md：

- `P0-A` 安装/认证
- `P0-B` ACP 握手
- `P0-C` provider 装配 + 权限
- `P0-D` 取消/进程树
- `P0-E` CWD/ENV/超时/版本
- `P0-F` headless fallback
- `P0-G` POC 报告/go-no-go
