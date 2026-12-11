# 在干净 profile 中安装/卸载 dsh-antigravity-subagent

**完成后你会得到**：一个独立于当前 Host 的 DSH profile，装上本插件后能通过 `--dump-config` 看到 `providerName: antigravity`、`toolName: subagent_antigravity` 和 `permission: reject`；卸载后这些条目消失。

**为什么用干净 profile**：桌面 Host 的 `desktop` profile 由 Electron 独占管理，CLI 不能 `--dump-config`，也不适合做可重复的安装验收。干净 profile 能证明 bundle 的安装/卸载链路，不污染当前 Host。

## 前置条件

- DSH CLI 可用：`dsh --version` 输出 `0.2.3-alpha.3`。
- Node.js `^24.22.3 || >=26.13.1`：`node --version`。
- 插件目录存在且包含 `cordis.patch.yml`、`package.json`、`index.js`。
- 安装会调用 pnpm（DSH 转发）；本机验证时使用 DSH 自带 pnpm，无需全局安装。

## 步骤 1：准备变量

```powershell
$plugin  = 'E:/dsh-workspace/将谷歌反重力作为子代理/dsh-antigravity-subagent'
$profile = 'agy-p1f-clean'
```

把 `$plugin` 换成你机器上的插件目录绝对路径；路径含中文/空格时保留引号。

## 步骤 2：创建干净 profile

```powershell
dsh --profile $profile --from-default-profile headless --dump-config
```

- 该命令用官方 `headless` 模板创建自定义 profile `<DSH_HOME>/profiles/agy-p1f-clean`，然后打印组合后的配置并退出。
- **注意**：`--from-default-profile` 会**替换**同名自定义 profile。不要对已有的重要 profile 使用；换一个名字即可。
- 期望 exit code `0`。
- `dsh plugin --profile <name> add` 在 profile 缺失时也会初始化，但显式创建能保证拿到干净的模板层。

## 步骤 3：安装 bundle

```powershell
dsh plugin --profile $profile add "file:$plugin"
```

期望 exit code `0`。输出末尾应出现：

```text
dependencies:
+ dsh-antigravity-subagent dsh-antigravity-subagent@file:E:/dsh-workspace/...
Done in ... using pnpm ...
```

安装时可能出现 `[WARN] Issues with peer dependencies found`。这不等于安装失败：provider 的 peer 精确约束由下一步的 `why` 和 `--dump-config` 验证。

## 步骤 4：验证装配

```powershell
dsh --profile $profile --dump-config |
  Select-String 'providerName: antigravity', 'toolName: subagent_antigravity', 'permission: reject'

dsh plugin --profile $profile why '@deepseek-ai/dsh-subagent-acp'
```

期望：

1. `--dump-config` exit 0，至少出现：
   - `providerName: antigravity`
   - `toolName: subagent_antigravity`
   - `permission: reject`
   - preset：`id: antigravity-subagent`、`name: Antigravity 子代理`
2. `why` exit 0，输出唯一版本：

```text
@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3
└─┬ dsh-antigravity-subagent
  └── dsh-profile-agy-p1f-clean (dependencies)

Found 1 version of @deepseek-ai/dsh-subagent-acp
```

`--dump-config` 是静态装配检查，不等于运行时成功；真实 `subagent_antigravity` 调用见 [P1-B e2e 证据](../evidence/p1b/e2e-task-summary.md) 与 [G3 验收报告](../acceptance/G3.md)。

## 步骤 5：卸载

```powershell
dsh plugin --profile $profile remove dsh-antigravity-subagent
```

期望 exit code `0`，输出包含 `- dsh-antigravity-subagent`。profile 本身保留。

## 步骤 6：验证卸载

```powershell
dsh --profile $profile --dump-config |
  Select-String 'providerName: antigravity', 'toolName: subagent_antigravity', 'id: antigravity-subagent'
```

期望：**无输出**，`--dump-config` 仍 exit 0。若仍有匹配，说明还有别的 bundle 或手工 patch 引入了同名条目，检查 profile 的 `cordis.patch.yml` 与已安装依赖。

## 当前 Host 的 desktop profile

当前运行中的 Host 使用 `desktop` profile（`C:\Users\<user>\.dsh\profiles\desktop`），由 Electron 独占管理：

```text
$ dsh --profile desktop --dump-config
error: profile "desktop" is managed exclusively by the Electron application
```

这是预期限制，不是安装失败。desktop 的安装走界面/`plugin_manager`，且**不作为本项目的版本化安装证据**；安装验收以本指南的干净 profile 为准。证据记录见 [desktop-install.md](../evidence/p1b/desktop-install.md)（仅作环境说明）。

## 可选：回收 profile

确认不再需要后，先检查路径再删除：

```powershell
$profileDir = Join-Path $env:USERPROFILE '.dsh\profiles\agy-p1f-clean'
Test-Path -LiteralPath $profileDir
Get-ChildItem -LiteralPath $profileDir | Select-Object -First 10
# 确认路径与内容无误后，取消下一行注释再执行：
# Remove-Item -LiteralPath $profileDir -Recurse -Force
```

`Remove-Item` 是破坏性操作；不要在未确认路径时执行，也不要删除 `desktop`/`web`/`headless` 等正式 profile。

## 常见失败

| 现象 | 原因 | 处理 |
|---|---|---|
| `add` 失败，pnpm 无法解析依赖 | 网络/缓存/版本不可用 | 检查 pnpm 输出；确认 `@deepseek-ai/dsh-subagent-acp@0.2.3-alpha.3` 可解析；不要改用 `latest` |
| `--dump-config` 无 `providerName: antigravity` | bundle 未加入 profile 层，或安装到了别的 profile | 确认 `dsh plugin --profile <same-name>`；检查 `dsh.profile.bundles` 与安装目录 |
| `why` 显示多个 provider 版本 | profile 里有其它包依赖不同 provider | 移除冲突依赖；本项目要求唯一 `0.2.3-alpha.3` |
| `dsh --profile desktop --dump-config` 报 Electron 独占 | 桌面 Host 的预期限制 | 用 GUI/plugin_manager；不要把该错误当安装失败 |
| 安装后子代理启动找不到 `agy` | `command` 解析失败 | `node scripts/doctor.mjs --json`；设置 `AGY_BIN`；见 [故障排查](../../dsh-antigravity-subagent/README.md#故障排查) |

## 复核记录（2026-12-05）

本指南的命令在干净 profile `agy-p1f-clean` 上实际执行过。该轮复核的产物未单独归档（本次任务写入范围不含 `docs/evidence/`），因此下表按项目口径属于 **E2（有命令/退出码，无独立产物）**；正式验收应以重新归档的证据为准。

| 命令 | exit |
|---|---:|
| `dsh --profile agy-p1f-clean --from-default-profile headless --dump-config` | 0 |
| `dsh plugin --profile agy-p1f-clean add file:<plugin>` | 0 |
| `dsh --profile agy-p1f-clean --dump-config`（安装后） | 0 |
| `dsh plugin --profile agy-p1f-clean why @deepseek-ai/dsh-subagent-acp` | 0（唯一 `0.2.3-alpha.3`） |
| `dsh plugin --profile agy-p1f-clean remove dsh-antigravity-subagent` | 0 |
| `dsh --profile agy-p1f-clean --dump-config`（卸载后） | 0（0 匹配） |

同日 `node scripts/doctor.mjs --json` exit 0（`agy 1.5.23`）。注意 e2e 证据采集时 `agy` 为 `1.5.22`；版本变化后需重跑验收判据。

## 相关

- [headless fallback](headless-fallback.md)
- [G3 验收报告](../acceptance/G3.md)
- [插件 README](../../dsh-antigravity-subagent/README.md)
