/**
 * Bilingual copy for the Antigravity observation surface (P2 / O-19).
 *
 * This file is the SOURCE OF TRUTH for every user-visible string the panel,
 * the run-list page, the failure toast and the run export produce. It is a
 * plain ESM module: no DOM, no third-party imports, no side effects.
 *
 * The browser bundle (`client/client.js`) is loaded by the Host's Module Loader
 * as a classic script (`window.__ModuleLoader__.load({ factory })`), so it
 * cannot `import` this module, and this phase deliberately ships no bundler
 * step (package.json is owned by another task). The bundle therefore carries a
 * literal mirror of `MESSAGES`; `tests/unit/client-p2.test.mjs` asserts the two
 * tables are deep-equal, so they cannot drift.
 *
 * Contract for every table:
 *   - the same key set in every locale (checked by tests);
 *   - the same `{placeholder}` set in every locale (checked by tests);
 *   - values are plain text, never markup (the UI renders `textContent` only).
 */

export const DEFAULT_LOCALE = 'zh'

export const LOCALES = Object.freeze(['zh', 'en'])

const ZH = {
  /* ---------------------------------------------------------------- shell */
  'panel.brand': '反重力',
  'panel.subtitle': '实时观测',
  'panel.sub':
    '只读通道：不批准权限、不改模式、不写文件；唯一控制是取消。',
  'panel.aria': '反重力运行观测面板',
  'panel.showThoughts': '显示思考',
  'panel.hideThoughts': '隐藏思考',
  'panel.refresh': '刷新',
  'panel.view.list': '运行清单',
  'panel.view.detail': '运行详情',
  'panel.view.aria': '面板视图',
  'nav.tab.title': '运行清单',
  'nav.page.aria': '反重力运行清单',
  'nav.page.title': '运行清单',
  'nav.page.sub': '整页清单：状态 / 标题 / 耗时 / 用量，点一行进入详情。',

  /* ------------------------------------------------------------- run list */
  'list.title': '运行清单',
  'list.aria': '运行清单表格',
  'list.count': '{count} 次运行',
  'list.loading': '读取运行列表…',
  'list.error': '读取运行列表失败',
  'list.retry': '重试',
  'list.empty.title': '暂无运行',
  'list.empty.hint':
    '先用 antigravity_live 工具启动一次只读运行；运行会出现在这里。',
  'list.row.aria': '打开运行 {title} 的详情',
  'list.row.open': '详情',
  'list.col.status': '状态',
  'list.col.title': '标题',
  'list.col.duration': '耗时',
  'list.col.usage': '用量',
  'list.col.tools': '工具',
  'list.col.messages': '消息',
  'list.col.model': '模型',
  'list.col.started': '开始',
  'list.detail.hint': '详情在主面板；清单只读。',
  'list.active': '当前',

  /* --------------------------------------------------------------- detail */
  'detail.empty.title': '选择一次运行',
  'detail.empty.hint': '在运行清单里点一行，或用上面的 run 标签切换。',
  'detail.crash.title': '面板数据残缺，已降级为空态',
  'detail.crash.hint': '渲染异常被捕获，不影响其他面板；可点“刷新”重试。',
  'detail.ending': '运行已结束：{status}',
  'tabs.aria': '运行列表',
  'tab.run': '运行 {suffix}',
  'tab.untitled': '未命名运行',

  /* --------------------------------------------------------- state boxes */
  'state.loading.title': '读取运行列表…',
  'state.loading.hint': '正在向宿主读取 /antigravity/runs。',
  'state.error.title': '读取运行列表失败',
  'state.error.hint':
    '宿主没有回应 /antigravity/runs（路由未注册或未登录）。',
  'state.retry': '重试',
  'state.none.title': '暂无数据',
  'state.empty.title': '暂无运行',
  'state.empty.hint':
    '先用 antigravity_live 工具启动一次只读运行；事件会按 400ms / 3s / 15s 的节奏出现在这里。',
  'state.select.title': '选择一次运行',
  'state.select.hint':
    '上面的 run 标签会在新运行出现时自动切换；也可以手动点选。',
  'state.crash.title': '面板数据残缺，已降级为空态',
  'state.crash.hint': '渲染异常被捕获，不影响其他面板；可点“刷新”重试。',

  /* --------------------------------------------------------------- status */
  'status.starting': '启动中',
  'status.running': '运行中',
  'status.cancelling': '取消中',
  'status.ended': '已结束',
  'status.failed': '失败',
  'status.cancelled': '已取消',
  'status.unknown': '未知状态',

  'field.status': '状态',
  'field.duration': '耗时',
  'field.title': '标题',
  'field.mode': '模式',
  'field.context': '上下文',
  'field.model': '模型',
  'field.writePolicy': '写入策略',
  'field.failure': '失败',
  'field.running': '运行中',
  'field.untitled': '（未命名运行）',
  'statusbar.aria': '运行状态',
  'status.failedNoStage': '运行失败（宿主未提供 stage/category）',
  'warn.mode': '该模式下 permission=reject 不生效，写入未被阻断',

  'fail.AGY_NOT_FOUND': '未找到 agy 可执行文件',
  'fail.spawn_failed': '无法启动 agy',
  'fail.handshake_timeout': 'ACP 握手超时',
  'fail.protocol': 'ACP 协议错误',
  'fail.cancelled': '已取消',
  'fail.timeout': '运行超时',
  'fail.ended': '已结束',
  'fail.generic': '运行失败',

  /* ---------------------------------------------------------------- tools */
  'tools.aria': '工具时间线',
  'tools.title': '工具时间线 · {count}',
  'tools.empty': '这次运行还没有工具调用。',
  'tools.gap': '事件缺口 {count} 条',
  'tools.gapSome': '事件缺口若干条',
  'messages.aria': '消息流',
  'messages.title': '消息流 · {count}',
  'messages.waiting': '等待事件…',
  'messages.empty': '这次运行没有消息正文。',
  'messages.none': '还没有消息。',
  'messages.hint':
    '思考默认折叠：点上方“显示思考”展开。服务端默认不下发思考正文，开启后仍可能只看到占位说明。',
  'messages.thought': '思考',
  'messages.message': '消息',
  'messages.withheld': '（该段思考未下发：服务端按只读策略隐藏）',
  'events.hint': '事件提示：{items}',
  'notice.availableCommands': '可用命令 {count} 条（正文不显示）',
  'notice.unknownUpdate': '未识别事件 {type}（已忽略）',
  'notice.toolWithoutCallId': '收到无 callId 的工具事件（已忽略）',

  'toolStatus.pending': '待定',
  'toolStatus.in_progress': '进行中',
  'toolStatus.completed': '完成',
  'toolStatus.failed': '失败',
  'toolStatus.cancelled': '已取消',
  'toolStatus.unknown': '未知',

  'toolKind.execute': '命令',
  'toolKind.read': '读取',
  'toolKind.edit': '编辑',
  'toolKind.write': '写入',
  'toolKind.delete': '删除',
  'toolKind.move': '移动',
  'toolKind.search': '搜索',
  'toolKind.fetch': '抓取',
  'toolKind.think': '思考',
  'toolKind.task': '任务',
  'toolKind.other': '工具',

  'redact.thought_withheld': '思考未下发',
  'redact.command_text': '命令文本不下发',
  'redact.command_args': '命令参数不下发',
  'redact.input_withheld': '工具输入不下发',
  'redact.output_withheld': '工具输出不下发',
  'redact.file_body': '文件正文不下发',
  'redact.content_withheld': '内容不下发',
  'redact.raw_withheld': '原始帧不下发',
  'redact.bulk_body': '大块正文不下发',
  'redact.secret_pattern': '密钥模式',
  'redact.path_normalized': '路径归一',
  'redact.path_outside_workspace': '越界路径',
  'redact.control_chars': '控制字符',
  'redact.truncated': '截断',
  'redact.detail_dropped': '细节丢弃',
  'redact.unknown': '未标注原因',
  'redact.summary': '{label}×{hits}',

  'toolRow.aria': '展开或折叠工具 {title}',
  'toolRow.callId': '调用 ID',
  'toolRow.kind': '类型 / 状态',
  'toolRow.command': '命令',
  'toolRow.commandText': '命令文本',
  'toolRow.commandNote': '未下发：只保留 argv0 / 参数个数 / 指纹',
  'toolRow.file': '文件',
  'toolRow.locations': '位置',
  'toolRow.input': '输入',
  'toolRow.output': '输出',
  'toolRow.redactions': '脱敏',
  'toolRow.args': '{count} 个参数',
  'toolRow.hash': '指纹 {hash}',
  'toolRow.fallback': '工具调用',
  'toolInput.command': '命令文本未下发（只保留 argv0 / 参数个数 / 指纹）',
  'toolInput.raw': '原始参数 {bytes} 已裁剪',
  'toolInput.fields': '字段：{fields}',
  'toolInput.locations': '位置：{list}',
  'toolInput.none': '—',
  'toolOutput.truncated': '{text} …[已截断]',
  'toolOutput.redacted': '输出已按策略裁剪（原始 {bytes}）',
  'toolOutput.contentCut': '内容已按策略裁剪（原始 {bytes}）',
  'toolOutput.none': '—',

  /* ---------------------------------------------------------------- quota */
  'quota.aria': 'Antigravity 配额',
  'quota.title': '配额',
  'quota.health.ok': '正常',
  'quota.health.unauth': '未登录 / 需验证',
  'quota.health.error': '不可用',
  'quota.window.5h': '5 小时',
  'quota.window.weekly': '本周',
  'quota.remaining': '{window}余量',
  'quota.reset': '重置 {text}',
  'quota.sampled': '采样 {time}',
  'quota.sampledWithError': '采样 {time} · {error}',

  /* ----------------------------------------------------------------- time */
  'time.none': '—',
  'time.soon': '即将重置',
  'time.daysHours': '{days}天{hours}时',
  'time.hoursMinutes': '{hours}时{minutes}分',
  'time.minutesSeconds': '{minutes}分{seconds}秒',
  'time.seconds': '{seconds}秒',
  'time.secondsShort': '{seconds}s',
  'time.minutesShort': '{minutes}m {seconds}s',
  'time.hoursShort': '{hours}h {minutes}m',
  'time.listSep': '、',
  'time.humanSep': '、',

  /* ---------------------------------------------------------------- cancel */
  'cancel.aria': '确认取消运行',
  'cancel.run': '取消运行',
  'cancel.ask': '确认取消这次运行？取消会清理对应进程树。',
  'cancel.back': '返回',
  'cancel.confirm': '确认取消',
  'cancel.busy': '取消中…',
  'cancel.requested': '已请求取消，等待运行收尾',
  'cancel.notAccepted': '宿主未接受取消请求',
  'cancel.failed': '取消请求失败',
  'cancel.failedHttp': '取消失败：HTTP {status}',
  'cancel.readFailed': '取消状态读取失败',

  /* ---------------------------------------------------------------- chip */
  'chip.title': '反重力运行中 · {elapsed} · 点击打开面板',
  'chip.aria': '打开反重力面板（运行中 {elapsed}）',
  'chip.running': '运行中',

  /* ------------------------------------------------------------ transport */
  'transport.sse': '传输：SSE 推送（连续失败 2 次自动降级为轮询）',
  'transport.poll': '传输：轮询（{reason}）',
  'transport.sseOpen': '传输：SSE 推送',
  'transport.pollConnecting': '传输：轮询',
  'transport.reason.nonLoopback': '非 loopback，SSE 可能被代理缓冲',
  'transport.reason.unsupported': '浏览器不支持 EventSource',
  'transport.reason.failed': 'SSE 连续失败，已降级',
  'transport.reason.terminal': '运行已结束，不需要推送',
  'transport.reason.manual': '已手动切回轮询',
  'transport.fallbackNotice': 'SSE 不可用，已降级为轮询（不丢事件：after={after}）',
  'transport.aria': '传输状态',

  'foot.poll':
    '轮询节奏：活跃 {active}ms / 空闲 {idle}ms / 隐藏 {hidden}ms',
  'foot.dedupe': '事件按 seq 去重、after=lastSeq 增量；工具按 callId 合并',
  'foot.pollError': '轮询失败：{message}',
  'poll.readRuns': '读取运行列表失败',
  'poll.readEvents': '读取运行事件失败',
  'poll.failed': '读取失败',
  'http.auth': '宿主鉴权拒绝：当前页面不是已登录会话',
  'http.failed': '取数失败：HTTP {status}',
  'http.notJson': '响应不是 JSON（路由未注册，或返回了页面）',

  /* ---------------------------------------------------------------- export */
  'export.json': '导出 JSON',
  'export.md': '导出 MD',
  'export.aria': '导出运行记录',
  'export.done': '已导出 {filename}',
  'export.failed': '导出失败：{message}',
  'export.error': '导出失败',
  'export.unsupported': '当前环境不支持下载 Blob，已取消导出',
  'export.title': '反重力运行记录',
  'export.generatedAt': '导出时间',
  'export.runId': '运行 ID',
  'export.status': '状态',
  'export.model': '模型',
  'export.mode': '模式',
  'export.startedAt': '开始时间',
  'export.endedAt': '结束时间',
  'export.duration': '耗时',
  'export.usage': '上下文用量',
  'export.counters': '计数（工具 / 消息 / 思考）',
  'export.failure': '失败',
  'export.events': '事件',
  'export.tools': '工具调用',
  'export.messages': '消息',
  'export.thoughts': '思考（仅计数，不下发正文）',
  'export.thoughtCount': '思考事件 {count} 条（按只读策略不导出正文）',
  'export.noThoughts': '无思考事件',
  'export.noMessages': '无消息正文',
  'export.noTools': '无工具调用',
  'export.toolCall': '工具 {index}',
  'export.note': '本文件由面板前端生成；思考正文与命令参数按只读策略不导出。',
  'export.unsupportedFormat': '不支持的导出格式：{format}',

  /* ---------------------------------------------------------------- toast */
  'toast.aria': '反重力运行失败提示',
  'toast.groupAria': '反重力失败提示（{count}）',
  'toast.title': '运行失败',
  'toast.body': '{title} · {reason}',
  'toast.open': '查看该运行',
  'toast.dismiss': '关闭',
  'toast.more': '还有 {count} 条失败',
}

const EN = {
  /* ---------------------------------------------------------------- shell */
  'panel.brand': 'Antigravity',
  'panel.subtitle': 'Live observation',
  'panel.sub':
    'Read-only channel: no permission grants, no mode changes, no file writes; the only control is cancel.',
  'panel.aria': 'Antigravity run observation panel',
  'panel.showThoughts': 'Show thoughts',
  'panel.hideThoughts': 'Hide thoughts',
  'panel.refresh': 'Refresh',
  'panel.view.list': 'Run list',
  'panel.view.detail': 'Run detail',
  'panel.view.aria': 'Panel view',
  'nav.tab.title': 'Runs',
  'nav.page.aria': 'Antigravity run list',
  'nav.page.title': 'Run list',
  'nav.page.sub':
    'Full-page list: status / title / duration / usage. Click a row for the detail.',
  'list.title': 'Run list',
  'list.aria': 'Run list table',
  'list.count': '{count} runs',
  'list.loading': 'Reading runs…',
  'list.error': 'Could not read the run list',
  'list.retry': 'Retry',
  'list.empty.title': 'No runs yet',
  'list.empty.hint':
    'Start a read-only run with the antigravity_live tool; it shows up here.',
  'list.row.aria': 'Open the detail of run {title}',
  'list.row.open': 'Detail',
  'list.col.status': 'Status',
  'list.col.title': 'Title',
  'list.col.duration': 'Duration',
  'list.col.usage': 'Usage',
  'list.col.tools': 'Tools',
  'list.col.messages': 'Messages',
  'list.col.model': 'Model',
  'list.col.started': 'Started',
  'list.detail.hint': 'The detail lives in the main panel; the list is read-only.',
  'list.active': 'current',
  'detail.empty.title': 'Select a run',
  'detail.empty.hint': 'Pick a row in the run list, or switch with the run tabs above.',
  'detail.crash.title': 'Incomplete panel data — degraded to an empty state',
  'detail.crash.hint': 'The render error was caught; other panels are unaffected. Use Refresh.',
  'detail.ending': 'Run finished: {status}',
  'tabs.aria': 'Run tabs',
  'tab.run': 'Run {suffix}',
  'tab.untitled': 'Untitled run',
  'state.loading.title': 'Reading runs…',
  'state.loading.hint': 'Reading /antigravity/runs from the Host.',
  'state.error.title': 'Could not read the run list',
  'state.error.hint': 'The Host did not answer /antigravity/runs (route missing or not signed in).',
  'state.retry': 'Retry',
  'state.none.title': 'No data',
  'state.empty.title': 'No runs yet',
  'state.empty.hint':
    'Start a read-only run with the antigravity_live tool; events appear here at 400ms / 3s / 15s.',
  'state.select.title': 'Select a run',
  'state.select.hint': 'The run tabs switch automatically when a new run appears; you can also pick one.',
  'state.crash.title': 'Incomplete panel data — degraded to an empty state',
  'state.crash.hint': 'The render error was caught; other panels are unaffected. Use Refresh.',
  'status.starting': 'Starting',
  'status.running': 'Running',
  'status.cancelling': 'Cancelling',
  'status.ended': 'Ended',
  'status.failed': 'Failed',
  'status.cancelled': 'Cancelled',
  'status.unknown': 'Unknown status',
  'field.status': 'Status',
  'field.duration': 'Duration',
  'field.title': 'Title',
  'field.mode': 'Mode',
  'field.context': 'Context',
  'field.model': 'Model',
  'field.writePolicy': 'Write policy',
  'field.failure': 'Failure',
  'field.running': 'running',
  'field.untitled': '(untitled run)',
  'statusbar.aria': 'Run status',
  'status.failedNoStage': 'Run failed (the Host provided no stage/category)',
  'warn.mode': 'permission=reject does not apply in this mode; writes were not blocked',
  'fail.AGY_NOT_FOUND': 'agy executable not found',
  'fail.spawn_failed': 'could not spawn agy',
  'fail.handshake_timeout': 'ACP handshake timed out',
  'fail.protocol': 'ACP protocol error',
  'fail.cancelled': 'cancelled',
  'fail.timeout': 'run timed out',
  'fail.ended': 'ended',
  'fail.generic': 'run failed',
  'tools.aria': 'Tool timeline',
  'tools.title': 'Tool timeline · {count}',
  'tools.empty': 'This run has no tool calls yet.',
  'tools.gap': 'Event gap: {count}',
  'tools.gapSome': 'Event gap: some events',
  'messages.aria': 'Message stream',
  'messages.title': 'Messages · {count}',
  'messages.waiting': 'Waiting for events…',
  'messages.empty': 'This run has no message text.',
  'messages.none': 'No messages yet.',
  'messages.hint':
    'Thoughts are collapsed by default: use Show thoughts above. The server withholds thought text by default; even when shown you may only see a placeholder.',
  'messages.thought': 'Thought',
  'messages.message': 'Message',
  'messages.withheld': '(this thought was withheld: the server hides it under the read-only policy)',
  'events.hint': 'Event notices: {items}',
  'notice.availableCommands': '{count} available commands (body not shown)',
  'notice.unknownUpdate': 'unrecognized event {type} (ignored)',
  'notice.toolWithoutCallId': 'a tool event without a callId arrived (ignored)',
  'toolStatus.pending': 'pending',
  'toolStatus.in_progress': 'running',
  'toolStatus.completed': 'done',
  'toolStatus.failed': 'failed',
  'toolStatus.cancelled': 'cancelled',
  'toolStatus.unknown': 'unknown',
  'toolKind.execute': 'command',
  'toolKind.read': 'read',
  'toolKind.edit': 'edit',
  'toolKind.write': 'write',
  'toolKind.delete': 'delete',
  'toolKind.move': 'move',
  'toolKind.search': 'search',
  'toolKind.fetch': 'fetch',
  'toolKind.think': 'think',
  'toolKind.task': 'task',
  'toolKind.other': 'tool',
  'redact.thought_withheld': 'thought withheld',
  'redact.command_text': 'command text withheld',
  'redact.command_args': 'command args withheld',
  'redact.input_withheld': 'tool input withheld',
  'redact.output_withheld': 'tool output withheld',
  'redact.file_body': 'file body withheld',
  'redact.content_withheld': 'content withheld',
  'redact.raw_withheld': 'raw frame withheld',
  'redact.bulk_body': 'bulk body withheld',
  'redact.secret_pattern': 'secret pattern',
  'redact.path_normalized': 'path normalized',
  'redact.path_outside_workspace': 'path outside workspace',
  'redact.control_chars': 'control characters',
  'redact.truncated': 'truncated',
  'redact.detail_dropped': 'detail dropped',
  'redact.unknown': 'unlabelled reason',
  'redact.summary': '{label}×{hits}',
  'toolRow.aria': 'Expand or collapse tool {title}',
  'toolRow.callId': 'Call ID',
  'toolRow.kind': 'Kind / status',
  'toolRow.command': 'Command',
  'toolRow.commandText': 'Command text',
  'toolRow.commandNote': 'not sent: only argv0 / arg count / hash are kept',
  'toolRow.file': 'File',
  'toolRow.locations': 'Locations',
  'toolRow.input': 'Input',
  'toolRow.output': 'Output',
  'toolRow.redactions': 'Redactions',
  'toolRow.args': '{count} args',
  'toolRow.hash': 'hash {hash}',
  'toolRow.fallback': 'tool call',
  'toolInput.command': 'command text not sent (only argv0 / arg count / hash are kept)',
  'toolInput.raw': 'raw input {bytes} trimmed',
  'toolInput.fields': 'fields: {fields}',
  'toolInput.locations': 'locations: {list}',
  'toolInput.none': '—',
  'toolOutput.truncated': '{text} …[truncated]',
  'toolOutput.redacted': 'output trimmed by policy (raw {bytes})',
  'toolOutput.contentCut': 'content trimmed by policy (raw {bytes})',
  'toolOutput.none': '—',
  'quota.aria': 'Antigravity quota',
  'quota.title': 'Quota',
  'quota.health.ok': 'healthy',
  'quota.health.unauth': 'signed out / verification needed',
  'quota.health.error': 'unavailable',
  'quota.window.5h': '5 hours',
  'quota.window.weekly': 'this week',
  'quota.remaining': '{window} left',
  'quota.reset': 'resets {text}',
  'quota.sampled': 'sampled {time}',
  'quota.sampledWithError': 'sampled {time} · {error}',
  'time.none': '—',
  'time.soon': 'resets shortly',
  'time.daysHours': '{days}d {hours}h',
  'time.hoursMinutes': '{hours}h {minutes}m',
  'time.minutesSeconds': '{minutes}m {seconds}s',
  'time.seconds': '{seconds}s',
  'time.secondsShort': '{seconds}s',
  'time.minutesShort': '{minutes}m {seconds}s',
  'time.hoursShort': '{hours}h {minutes}m',
  'time.listSep': ', ',
  'time.humanSep': ', ',
  'cancel.aria': 'Confirm cancelling the run',
  'cancel.run': 'Cancel run',
  'cancel.ask': 'Cancel this run? It tears down the matching process tree.',
  'cancel.back': 'Back',
  'cancel.confirm': 'Cancel it',
  'cancel.busy': 'Cancelling…',
  'cancel.requested': 'Cancel requested; waiting for the run to wind down',
  'cancel.notAccepted': 'The Host did not accept the cancel request',
  'cancel.failed': 'The cancel request failed',
  'cancel.failedHttp': 'cancel failed: HTTP {status}',
  'cancel.readFailed': 'could not read the cancel status',
  'chip.title': 'Antigravity running · {elapsed} · click to open the panel',
  'chip.aria': 'Open the Antigravity panel (running {elapsed})',
  'chip.running': 'running',
  'transport.sse': 'Transport: SSE push (two consecutive failures fall back to polling)',
  'transport.poll': 'Transport: polling ({reason})',
  'transport.sseOpen': 'Transport: SSE push',
  'transport.pollConnecting': 'Transport: polling',
  'transport.reason.nonLoopback': 'not loopback, a proxy may buffer SSE',
  'transport.reason.unsupported': 'this browser has no EventSource',
  'transport.reason.failed': 'SSE kept failing, so it was downgraded',
  'transport.reason.terminal': 'the run finished; no push needed',
  'transport.reason.manual': 'switched back to polling manually',
  'transport.fallbackNotice': 'SSE unavailable — fell back to polling (no loss: after={after})',
  'transport.aria': 'Transport status',
  'foot.poll': 'Polling: active {active}ms / idle {idle}ms / hidden {hidden}ms',
  'foot.dedupe': 'Events dedupe by seq, fetched with after=lastSeq; tools merge by callId',
  'foot.pollError': 'Polling failed: {message}',
  'poll.readRuns': 'Could not read the run list',
  'poll.readEvents': 'Could not read the run events',
  'poll.failed': 'Read failed',
  'http.auth': 'The Host refused the session: this page is not signed in',
  'http.failed': 'Request failed: HTTP {status}',
  'http.notJson': 'The response is not JSON (route missing, or a page was returned)',
  'export.json': 'Export JSON',
  'export.md': 'Export MD',
  'export.aria': 'Export the run record',
  'export.done': 'Exported {filename}',
  'export.failed': 'Export failed: {message}',
  'export.error': 'Export failed',
  'export.unsupported': 'This environment cannot download a Blob; the export was skipped',
  'export.title': 'Antigravity run record',
  'export.generatedAt': 'Exported at',
  'export.runId': 'Run ID',
  'export.status': 'Status',
  'export.model': 'Model',
  'export.mode': 'Mode',
  'export.startedAt': 'Started',
  'export.endedAt': 'Ended',
  'export.duration': 'Duration',
  'export.usage': 'Context usage',
  'export.counters': 'Counters (tools / messages / thoughts)',
  'export.failure': 'Failure',
  'export.events': 'Events',
  'export.tools': 'Tool calls',
  'export.messages': 'Messages',
  'export.thoughts': 'Thoughts (count only, no text)',
  'export.thoughtCount': '{count} thought events (text is withheld under the read-only policy)',
  'export.noThoughts': 'no thought events',
  'export.noMessages': 'no message text',
  'export.noTools': 'no tool calls',
  'export.toolCall': 'Tool {index}',
  'export.note': 'Generated by the panel; thought text and command args are not exported under the read-only policy.',
  'export.unsupportedFormat': 'Unsupported export format: {format}',
  'toast.aria': 'Antigravity run failure toast',
  'toast.groupAria': 'Antigravity failure toasts ({count})',
  'toast.title': 'Run failed',
  'toast.body': '{title} · {reason}',
  'toast.open': 'Open this run',
  'toast.dismiss': 'Dismiss',
  'toast.more': '{count} more failures',
}

export const MESSAGES = Object.freeze({
  zh: Object.freeze(ZH),
  en: Object.freeze(EN)
})

const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g

/** Normalize any Host/browser locale tag to a table we ship. */
export function normalizeLocale(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!raw) return DEFAULT_LOCALE
  if (raw === 'zh' || raw.startsWith('zh-') || raw.startsWith('zh_')) return 'zh'
  if (raw === 'en' || raw.startsWith('en-') || raw.startsWith('en_')) return 'en'
  return DEFAULT_LOCALE
}

/** Pick the first locale we ship from a candidate list (Host locale, <html lang>, ...). */
export function pickLocale(candidates) {
  const list = Array.isArray(candidates) ? candidates : [candidates]
  for (const candidate of list) {
    const raw = typeof candidate === 'string' ? candidate.trim().toLowerCase() : ''
    if (!raw) continue
    if (raw === 'zh' || raw.startsWith('zh-') || raw.startsWith('zh_')) return 'zh'
    if (raw === 'en' || raw.startsWith('en-') || raw.startsWith('en_')) return 'en'
  }
  return DEFAULT_LOCALE
}

/** True when both tables carry this key with a non-empty string. */
export function hasKey(key) {
  const name = typeof key === 'string' ? key : ''
  if (!name) return false
  for (const locale of LOCALES) {
    const table = MESSAGES[locale]
    if (typeof table[name] !== 'string' || table[name] === '') return false
  }
  return true
}

/**
 * Translate one key. Unknown keys fall back to the raw key so a missing string
 * is visible (tests forbid unknown keys) instead of silently rendering ''.
 * Placeholders that received no value keep their `{name}` form.
 */
export function t(key, params, locale) {
  const name = typeof key === 'string' ? key : ''
  const table = MESSAGES[normalizeLocale(locale)] || MESSAGES[DEFAULT_LOCALE]
  const template = typeof table[name] === 'string' ? table[name] : name
  if (template === name || !template.includes('{')) return template
  const values = params && typeof params === 'object' ? params : {}
  return template.replace(PLACEHOLDER, (match, field) =>
    Object.hasOwn(values, field) && values[field] !== undefined && values[field] !== null
      ? String(values[field])
      : match
  )
}

/** A translator bound to a live locale getter (used by the panel). */
export function createTranslator(getLocale) {
  const read = typeof getLocale === 'function' ? getLocale : () => DEFAULT_LOCALE
  return (key, params) => t(key, params, read())
}

/**
 * A `label` thunk for a slot registration: the Host re-reads it whenever the
 * locale changes, so the label must be resolved at call time, not at
 * registration time.
 */
export function labelThunk(key, getLocale) {
  const tr = createTranslator(getLocale)
  return () => tr(key)
}

/** Keys present in one table but not the other (empty = complete). */
export function keyDiff(left = DEFAULT_LOCALE, right = 'en') {
  const a = MESSAGES[normalizeLocale(left)] || {}
  const b = MESSAGES[normalizeLocale(right)] || {}
  const onlyLeft = Object.keys(a).filter((key) => !Object.hasOwn(b, key))
  const onlyRight = Object.keys(b).filter((key) => !Object.hasOwn(a, key))
  return { onlyLeft, onlyRight }
}

/** The `{placeholders}` of one key, sorted, so tests can compare locales. */
export function placeholdersOf(key, locale = DEFAULT_LOCALE) {
  const table = MESSAGES[normalizeLocale(locale)] || {}
  const value = table[key]
  if (typeof value !== 'string') return []
  const found = []
  value.replace(PLACEHOLDER, (_match, field) => {
    found.push(field)
    return _match
  })
  return found.sort()
}
