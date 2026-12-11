# dsh-antigravity-subagent

把 **Google Antigravity（官方 `agy` CLI）** 作为 **DSH** 的只读子智能体接入，并提供一个可在 DSH 前端实时观察运行的「反重力」面板。

> 当前版本：**0.1.0（观测面 P0 已落地）**。G1/G3/DEC-006 尚未签认；本仓库是候选实现，不是正式验收版本。

## 这个项目解决什么

- DSH 主会话需要独立第二意见：只读评审、方案对比、仓库侦察。
- 官方 ACP provider 只把最终文本交给父会话，看不到工具调用、思考、上下文用量 → 本插件自持 ACP 会话，把事件归一化后送到前端面板。
- 写入不走 ACP：ACP 只读通道默认 `permission: reject`；写入走 headless 适配器 + 胶囊/worktree。

## 组成

| 部分 | 路径 | 说明 |
|---|---|---|
| 插件 | [`dsh-antigravity-subagent/`](dsh-antigravity-subagent/) | DSH Cordis bundle：provider 装配、`subagent_antigravity`、`antigravity_live`、doctor、headless 适配器 |
| 观测面 | `dsh-antigravity-subagent/lib/` + `client/client.js` | ACP 事件 → 归一化 → 脱敏 → 只读路由 → 左侧栏面板 |
| 方案与决策 | [`docs/plans/`](docs/plans/)、[`docs/decisions/`](docs/decisions/) | 计划任务书、接口契约、DEC-001~006 |
| 验收与状态 | [`docs/acceptance/`](docs/acceptance/)、[`docs/status.md`](docs/status.md) | G3 候选报告、当前进度 |
| 证据 | [`docs/evidence/`](docs/evidence/) | 真实 ACP / headless / 时序 / 失败注入的原始产物 |
| 安全 | [`security/threat-model-v0.1.md`](security/threat-model-v0.1.md) | 威胁模型 v0.2 |

## 快速开始

前置：DSH `0.2.3-alpha.4`（provider 精确锁步）、Node `>=24.22.3`、官方 `agy` 已安装并登录。

```powershell
# 1) 诊断（只读，不消耗额度）
cd dsh-antigravity-subagent
node scripts/doctor.mjs --json

# 2) 安装到 DSH profile
dsh plugin --profile desktop add 'file:E:/path/to/dsh-antigravity-subagent'

# 3) 在 DSH 会话里让 agent 调用 antigravity_live 起一个只读任务，
#    左侧栏「反重力」面板会实时显示状态、工具时间线、消息流与配额。
```

## 能力边界（重要）

- `permission: reject` **只在 `default` 模式**有效；`accept-edits`/`auto` 下写文件不会弹权限请求。
- `--sandbox` **不阻止文件工具写到工作区外**（已实测），隔离必须靠独立用户/VM/ACL。
- headless 进入 `auto` 后，删除/网络请求会自动执行，**不能依赖 soft-deny** 作为安全网。
- 观测面只读：不批准权限、不改模式、不回灌 agent 上下文；唯一控制是取消。
- 思考片段默认不下发；工具参数与文件正文默认不展示。

## 开发

```powershell
cd dsh-antigravity-subagent
npm test          # 195 cases
npm run pack:dry  # 打包清单
```

## 许可证

Apache-2.0（见 [LICENSE](LICENSE)）。
