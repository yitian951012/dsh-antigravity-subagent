---
name: antigravity-delegate
description: 把自包含的只读/评审任务委派给本机 Antigravity；写入任务不得走 ACP。
whenToUse: 需要外部 Antigravity 作为第二意见或只读评审，且任务能写成自包含 prompt 时。
disable-model-invocation: false
---

# Antigravity 只读委派

## 何时使用

- 需要独立的第二意见、只读代码评审、方案对比、仓库侦察。
- 任务可以写成自包含 prompt，不需要父会话上下文，不需要多轮追问。
- 当前 DSH 会话在目标 workspace/胶囊中打开；有可用的 Antigravity 认证与额度。

不适用：写代码/跑测试/发布、需要 per-run 模型固定、结构化输出、`--conversation` 续接、逐动作人工审批。写入走 headless，不走 ACP。

## 输入

- 目标：一句话说明要评审/分析什么。
- 范围：绝对路径或仓库名；只读，不写文件。
- 约束：只读、禁止网络/安装/破坏性命令、输出格式、语言。
- 验收判据：可观察/可复核的 1–3 条。
- 输出：摘要 + 证据（文件/行号/命令）+ 未验证项。

不得放入：OAuth token、keyring、API key、`.env`、客户数据、父会话 transcript、其他项目路径。

## 步骤

1. 构造自包含 prompt：目标、绝对路径、只读约束、验收判据、输出格式；要求子代理不要写文件。
2. 调用 `subagent_antigravity`（DSH 原生 subagent 工具）；等待完成通知，不要假设同步返回。
3. 把返回文本当作 `claim`，不当作验收：用 DSH 自己的命令/文件读取复核关键结论。
4. 检查 workspace 是否被写入（`git status` 或目录快照）；有写入则判 `blocked`，不报告成功。
5. 输出候选结论：摘要 + 证据 + 未验证 + 剩余风险；需要人工签认的单独列出。

## 输出

- `status`：`succeeded_candidate` / `partial` / `blocked` / `failed`。
- `evidence`：命令 + exit code + 文件路径/行号；无证据的结论标 `unverified`。
- `write_check`：工作区是否干净（或明确说明只读失败）。
- `residual_risks`：权限/额度/上下文/模型不确定性。

## 停止条件

- 未认证、额度耗尽、`permission` 拒绝、ACP 协议错误：停止并报告，不重试到超时。
- 子代理尝试写文件/执行命令：停止，判 `blocked`；不要改配置放行。
- 返回文本与 DSH 复核结果冲突：停止，人工裁决；不取平均、不投票。
- 任务需要写入/结构化/续接：停止，改用 headless 通道。

## 常见错误

- 把 ACP `permission: reject` 当成只读保证：它只在 default 模式发 ask；accept-edits/auto 可能直接写。
- 把子代理最终文本当成已验证结论；父会话没有工具轨迹/usage，必须自己复核。
- 让 ACP 子代理写文件/跑命令；ACP 写通道未开放。
- 在真实仓库/主目录跑只读：必须胶囊 cwd；否则子代理可能读写真实项目。
- 把凭据/机密/父会话 transcript 塞进 prompt。
- 假设子代理记得上一轮：每次都是新会话；续接走 headless `--conversation`。
