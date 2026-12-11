# Phase 1 P1-B 证据目录

- `doctor-tool-red.txt`：doctor 工具接入前测试（失败，exit 1）。
- `doctor-tool-green.txt`：接入后 `npm test`（7/7 pass，exit 0）。
- `pack-dry-p1b.json`：`npm pack --dry-run --json`（exit 0）。
- `doctor.json`：`node scripts/doctor.mjs --json`（exit 0）。
- `bundle-add.txt` / `dump-config.txt` / `p1b-help.txt`：产品 bundle 安装、装配、插件加载。
- `e2e-cred-check*.jsonl`：headless 模型凭据检查（历史；最终 e2e 走 desktop Host，不依赖该 lane）。
- `subagent-e2e-blocked.jsonl`：早期 headless 尝试，模型调用前被 `MISSING_CREDENTIAL` 阻断。
- `e2e-task-summary.md`：**P1-B 真实 e2e 结果**（task 5995… / session 886b… / subagent_antigravity → agy-review-1 / model high / 只读哈希不变）。
- `e2e-session.md`：e2e 会话的 tool calls 与子代理 closing message。
- `session-model.txt`：会话模型 `huoshan/deepseek-v4.1-flash`。
- `acp-model-high.txt`：Antigravity ACP 日志 `current=gemini-4-hydrogen-high`。
- `desktop-install.md`：plugin_manager 安装到 desktop profile（`application: applied`）。
- `desktop-dump.err`：desktop profile 被 Electron 独占管理的拒绝（预期限制，不是安装失败）。

约束：不保存 token/key/prompt 正文。P1-B 结论：**doctor + 真实只读 e2e 候选成功**；正式验收/G3 未做。
