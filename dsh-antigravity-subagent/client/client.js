window.__ModuleLoader__.load({
  id: 'dsh-antigravity-subagent',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement

    const PLUGIN_ID = 'dsh-antigravity-subagent'
    const PANEL_ID = 'antigravity'
    const PANEL_ORDER = 12
    const RUNS_PAGE_ID = 'antigravity-runs'
    const RUNS_PAGE_ORDER = 13
    const ROUTE_BASE = '/antigravity'
    const POLL_ACTIVE_MS = 400
    const POLL_IDLE_MS = 3000
    const POLL_HIDDEN_MS = 15000
    const QUOTA_POLL_MS = 60000
    const MAX_VIEW_EVENTS = 4000
    /** O-13: after this many consecutive SSE opens that never delivered, poll. */
    const SSE_FAILURE_LIMIT = 2
    const TOAST_LIMIT = 3
    const DEFAULT_LOCALE = 'zh'

    const ACTIVE_RUN_STATUSES = ['starting', 'running', 'cancelling']
    const TERMINAL_TOOL_STATUSES = ['completed', 'failed', 'cancelled']

    /* ------------------------------------------------------------------ *
     * i18n (O-19). `client/i18n.mjs` is the source of truth; the Module
     * Loader runs this bundle as a classic script, so the table is mirrored
     * below. tests/unit/client-p2.test.mjs asserts the mirror is deep-equal,
     * so the two can never drift.
     * ------------------------------------------------------------------ */
    const MESSAGES = {
      zh: {
        'panel.brand': '反重力',
        'panel.subtitle': '实时观测',
        'panel.sub': '只读通道：不批准权限、不改模式、不写文件；唯一控制是取消。',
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
        'list.title': '运行清单',
        'list.aria': '运行清单表格',
        'list.count': '{count} 次运行',
        'list.loading': '读取运行列表…',
        'list.error': '读取运行列表失败',
        'list.retry': '重试',
        'list.empty.title': '暂无运行',
        'list.empty.hint': '先用 antigravity_live 工具启动一次只读运行；运行会出现在这里。',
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
        'detail.empty.title': '选择一次运行',
        'detail.empty.hint': '在运行清单里点一行，或用上面的 run 标签切换。',
        'detail.crash.title': '面板数据残缺，已降级为空态',
        'detail.crash.hint': '渲染异常被捕获，不影响其他面板；可点“刷新”重试。',
        'detail.ending': '运行已结束：{status}',
        'tabs.aria': '运行列表',
        'tab.run': '运行 {suffix}',
        'tab.untitled': '未命名运行',
        'state.loading.title': '读取运行列表…',
        'state.loading.hint': '正在向宿主读取 /antigravity/runs。',
        'state.error.title': '读取运行列表失败',
        'state.error.hint': '宿主没有回应 /antigravity/runs（路由未注册或未登录）。',
        'state.retry': '重试',
        'state.none.title': '暂无数据',
        'state.empty.title': '暂无运行',
        'state.empty.hint': '先用 antigravity_live 工具启动一次只读运行；事件会按 400ms / 3s / 15s 的节奏出现在这里。',
        'state.select.title': '选择一次运行',
        'state.select.hint': '上面的 run 标签会在新运行出现时自动切换；也可以手动点选。',
        'state.crash.title': '面板数据残缺，已降级为空态',
        'state.crash.hint': '渲染异常被捕获，不影响其他面板；可点“刷新”重试。',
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
        'messages.hint': '思考默认折叠：点上方“显示思考”展开。服务端默认不下发思考正文，开启后仍可能只看到占位说明。',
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
        'chip.title': '反重力运行中 · {elapsed} · 点击打开面板',
        'chip.aria': '打开反重力面板（运行中 {elapsed}）',
        'chip.running': '运行中',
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
        'foot.poll': '轮询节奏：活跃 {active}ms / 空闲 {idle}ms / 隐藏 {hidden}ms',
        'foot.dedupe': '事件按 seq 去重、after=lastSeq 增量；工具按 callId 合并',
        'foot.pollError': '轮询失败：{message}',
        'poll.readRuns': '读取运行列表失败',
        'poll.readEvents': '读取运行事件失败',
        'poll.failed': '读取失败',
        'http.auth': '宿主鉴权拒绝：当前页面不是已登录会话',
        'http.failed': '取数失败：HTTP {status}',
        'http.notJson': '响应不是 JSON（路由未注册，或返回了页面）',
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
        'toast.aria': '反重力运行失败提示',
        'toast.groupAria': '反重力失败提示（{count}）',
        'toast.title': '运行失败',
        'toast.body': '{title} · {reason}',
        'toast.open': '查看该运行',
        'toast.dismiss': '关闭',
        'toast.more': '还有 {count} 条失败',
      },
      en: {
        'panel.brand': 'Antigravity',
        'panel.subtitle': 'Live observation',
        'panel.sub': 'Read-only channel: no permission grants, no mode changes, no file writes; the only control is cancel.',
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
        'nav.page.sub': 'Full-page list: status / title / duration / usage. Click a row for the detail.',
        'list.title': 'Run list',
        'list.aria': 'Run list table',
        'list.count': '{count} runs',
        'list.loading': 'Reading runs…',
        'list.error': 'Could not read the run list',
        'list.retry': 'Retry',
        'list.empty.title': 'No runs yet',
        'list.empty.hint': 'Start a read-only run with the antigravity_live tool; it shows up here.',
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
        'state.empty.hint': 'Start a read-only run with the antigravity_live tool; events appear here at 400ms / 3s / 15s.',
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
        'messages.hint': 'Thoughts are collapsed by default: use Show thoughts above. The server withholds thought text by default; even when shown you may only see a placeholder.',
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
    }

    const SUPPORTED_LOCALES = ['zh', 'en']
    const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g

    function normalizeLocale(value) {
      const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
      if (raw === 'zh' || raw.startsWith('zh-') || raw.startsWith('zh_')) return 'zh'
      if (raw === 'en' || raw.startsWith('en-') || raw.startsWith('en_')) return 'en'
      return DEFAULT_LOCALE
    }

    /** First supported locale from the Host locale, <html lang> or navigator. */
    function pickLocale(candidates) {
      const list = Array.isArray(candidates) ? candidates : [candidates]
      for (const candidate of list) {
        const raw = typeof candidate === 'string' ? candidate.trim().toLowerCase() : ''
        if (!raw) continue
        if (raw === 'zh' || raw.startsWith('zh-') || raw.startsWith('zh_')) return 'zh'
        if (raw === 'en' || raw.startsWith('en-') || raw.startsWith('en_')) return 'en'
      }
      return DEFAULT_LOCALE
    }

    function translate(locale, key, params) {
      const name = typeof key === 'string' ? key : ''
      const table = MESSAGES[normalizeLocale(locale)] || MESSAGES[DEFAULT_LOCALE]
      const template = typeof table[name] === 'string' ? table[name] : name
      if (template === name || template.indexOf('{') < 0) return template
      const values = params && typeof params === 'object' ? params : {}
      return template.replace(PLACEHOLDER, (match, field) =>
        Object.hasOwn(values, field) && values[field] !== undefined && values[field] !== null
          ? String(values[field])
          : match
      )
    }

    /** The live locale of this activation: a thunk keeps labels fresh. */
    const localeState = { value: DEFAULT_LOCALE }

    function currentLocale() {
      return localeState.value
    }

    function setLocale(value) {
      const next = normalizeLocale(value)
      if (next !== localeState.value) localeState.value = next
      return localeState.value
    }

    const t = (key, params) => translate(localeState.value, key, params)

    /** Slot `label` must be a thunk: the Host re-reads it on locale switches. */
    const labelThunk = (key) => () => t(key)

    /** Host locale service if this activation has one (never assumed). */
    function readLocaleServices(ctx) {
      const services = []
      try {
        if (ctx && typeof ctx.get === 'function') {
          const service = ctx.get('locale')
          if (service) services.push(service)
        }
      } catch {
        /* 宿主没有 locale 服务 */
      }
      try {
        if (ctx && ctx.locale) services.push(ctx.locale)
      } catch {
        /* 同上 */
      }
      return services
    }

    function localeFromService(service) {
      try {
        if (!service) return ''
        if (typeof service.get === 'function') {
          const value = service.get()
          if (typeof value === 'string') return value
        }
        if (typeof service.current === 'string') return service.current
        if (typeof service.locale === 'string') return service.locale
        if (typeof service.value === 'string') return service.value
      } catch {
        /* 残缺的 locale 服务不参与判定 */
      }
      return ''
    }

    /** Browser hints are only read when a document exists (Node tests stay zh). */
    function browserLocaleHint() {
      try {
        if (typeof document === 'undefined' || !document) return ''
        const lang = document.documentElement && document.documentElement.lang
        if (typeof lang === 'string' && lang) return lang
        if (typeof navigator !== 'undefined' && navigator && typeof navigator.language === 'string') {
          return navigator.language
        }
      } catch {
        /* 无 DOM 环境 */
      }
      return ''
    }

    /** Resolve the locale now and (if the Host allows) follow later switches. */
    function syncLocale(ctx) {
      const services = readLocaleServices(ctx)
      const candidates = services.map(localeFromService).filter(Boolean)
      candidates.push(browserLocaleHint())
      return setLocale(pickLocale(candidates))
    }

    /** Subscribe to the Host locale when it exposes one; returns a disposer. */
    function watchLocale(ctx, onChange) {
      const stops = []
      for (const service of readLocaleServices(ctx)) {
        try {
          if (typeof service.subscribe === 'function') {
            const stop = service.subscribe(() => {
              syncLocale(ctx)
              if (typeof onChange === 'function') onChange(currentLocale())
            })
            if (typeof stop === 'function') stops.push(stop)
          }
        } catch {
          /* 订阅失败不致命 */
        }
      }
      return () => {
        for (const stop of stops.reverse()) {
          try {
            stop()
          } catch {
            /* 忽略 */
          }
        }
        stops.length = 0
      }
    }

    /* ------------------------------------------------------------------ *
     * 安全取值：契约里的每条数据都可能残缺，面板任何取值为空都不得抛。
     * ------------------------------------------------------------------ */
    const arr = (value) => (Array.isArray(value) ? value : [])
    const obj = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
    const text = (value, fallback) => {
      if (typeof value === 'string') return value
      if (typeof value === 'number' && Number.isFinite(value)) return String(value)
      return typeof fallback === 'string' ? fallback : ''
    }
    const numberOrNull = (value) => {
      if (value === null || value === undefined || value === '') return null
      const parsed = Number(value)
      return Number.isFinite(parsed) ? parsed : null
    }
    /** Run timestamps may arrive as epoch ms or ISO; display must tolerate both. */
    const timestampOrNull = (value) => {
      const numeric = numberOrNull(value)
      if (numeric !== null) return numeric
      if (typeof value === 'string') {
        const parsed = Date.parse(value)
        return Number.isFinite(parsed) ? parsed : null
      }
      return null
    }
    const num = (value, fallback) => {
      const parsed = numberOrNull(value)
      return parsed === null ? (typeof fallback === 'number' ? fallback : 0) : parsed
    }

    /** 纯文本渲染的前置清洗：去控制符/双向字符，只产出文本节点，不解析标记。 */
    function safeText(value) {
      const raw = text(value)
      if (!raw) return ''
      return raw
        .replace(/\r\n?/g, '\n')
        .replace(/[\u2028\u2029]/g, '\n')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
        .replace(/[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD\u180E]/g, '')
    }

    const isRunActive = (run) => ACTIVE_RUN_STATUSES.includes(text(obj(run).status))
    const isHidden = () => {
      try {
        if (typeof document === 'undefined' || !document) return false
        return document.visibilityState === 'hidden' || document.hidden === true
      } catch {
        return false
      }
    }

    /** Status/kind/redaction vocabulary lives in i18n; only codes stay here. */
    const RUN_STATUS_KEYS = {
      starting: 'status.starting',
      running: 'status.running',
      cancelling: 'status.cancelling',
      ended: 'status.ended',
      failed: 'status.failed',
      cancelled: 'status.cancelled'
    }
    const RUN_STATUS_TONE = {
      starting: 'mute',
      running: 'ok',
      cancelling: 'warn',
      ended: 'mute',
      failed: 'err',
      cancelled: 'mute'
    }
    const TOOL_STATUS_KEYS = {
      pending: 'toolStatus.pending',
      in_progress: 'toolStatus.in_progress',
      completed: 'toolStatus.completed',
      failed: 'toolStatus.failed',
      cancelled: 'toolStatus.cancelled'
    }
    const TOOL_STATUS_TONE = {
      pending: 'mute',
      in_progress: 'brand',
      completed: 'ok',
      failed: 'err',
      cancelled: 'mute'
    }
    const TOOL_KIND_META = {
      execute: { glyph: '▶', labelKey: 'toolKind.execute', tone: 'brand' },
      read: { glyph: '▤', labelKey: 'toolKind.read', tone: 'info' },
      edit: { glyph: '✎', labelKey: 'toolKind.edit', tone: 'warn' },
      write: { glyph: '✎', labelKey: 'toolKind.write', tone: 'warn' },
      delete: { glyph: '⌫', labelKey: 'toolKind.delete', tone: 'warn' },
      move: { glyph: '⇄', labelKey: 'toolKind.move', tone: 'mute' },
      search: { glyph: '⌕', labelKey: 'toolKind.search', tone: 'info' },
      fetch: { glyph: '⇣', labelKey: 'toolKind.fetch', tone: 'info' },
      think: { glyph: '✧', labelKey: 'toolKind.think', tone: 'mute' },
      task: { glyph: '▣', labelKey: 'toolKind.task', tone: 'mute' },
      other: { glyph: '•', labelKey: 'toolKind.other', tone: 'mute' }
    }
    const REDACTION_KEYS = {
      thought_withheld: 'redact.thought_withheld',
      command_text: 'redact.command_text',
      command_args: 'redact.command_args',
      input_withheld: 'redact.input_withheld',
      output_withheld: 'redact.output_withheld',
      file_body: 'redact.file_body',
      content_withheld: 'redact.content_withheld',
      raw_withheld: 'redact.raw_withheld',
      bulk_body: 'redact.bulk_body',
      secret_pattern: 'redact.secret_pattern',
      path_normalized: 'redact.path_normalized',
      path_outside_workspace: 'redact.path_outside_workspace',
      control_chars: 'redact.control_chars',
      truncated: 'redact.truncated',
      detail_dropped: 'redact.detail_dropped'
    }
    const FAILURE_KEYS = {
      AGY_NOT_FOUND: 'fail.AGY_NOT_FOUND',
      spawn_failed: 'fail.spawn_failed',
      handshake_timeout: 'fail.handshake_timeout',
      protocol: 'fail.protocol',
      cancelled: 'fail.cancelled',
      timeout: 'fail.timeout',
      ended: 'fail.ended'
    }

    const runStatusLabel = (status) => {
      const key = text(status)
      return Object.hasOwn(RUN_STATUS_KEYS, key) ? t(RUN_STATUS_KEYS[key]) : (key || t('status.unknown'))
    }
    const runStatusTone = (status) => {
      const key = text(status)
      return Object.hasOwn(RUN_STATUS_TONE, key) ? RUN_STATUS_TONE[key] : 'mute'
    }
    const toolStatusLabel = (status) => {
      const key = text(status)
      return Object.hasOwn(TOOL_STATUS_KEYS, key) ? t(TOOL_STATUS_KEYS[key]) : (key || t('toolStatus.unknown'))
    }
    const toolStatusTone = (status) => {
      const key = text(status)
      return Object.hasOwn(TOOL_STATUS_TONE, key) ? TOOL_STATUS_TONE[key] : 'mute'
    }
    const kindMeta = (kind) => {
      const key = text(kind)
      const meta = Object.hasOwn(TOOL_KIND_META, key) ? TOOL_KIND_META[key] : TOOL_KIND_META.other
      return { glyph: meta.glyph, tone: meta.tone, label: t(meta.labelKey) }
    }

    /** 只显示宿主真实下发的模式；accept-edits/auto 下不承诺 reject 生效。 */
    function modeWarning(mode) {
      const value = text(mode).trim().toLowerCase()
      if (!value || value === 'default') return ''
      if (/auto|accept|edit|write|full|yolo/.test(value)) return t('warn.mode')
      return ''
    }

    function failureLabel(failure) {
      const info = obj(failure)
      const stage = text(info.stage)
      const category = text(info.category)
      const label = Object.hasOwn(FAILURE_KEYS, stage)
        ? t(FAILURE_KEYS[stage])
        : Object.hasOwn(FAILURE_KEYS, category)
          ? t(FAILURE_KEYS[category])
          : (stage || category || t('fail.generic'))
      const message = safeText(info.message)
      return message ? `${label}: ${message}` : label
    }

    /* ------------------------------------------------------------------ *
     * 轮询参数：活跃 400ms / 空闲 3s / 面板不可见 15s。隐藏优先级最高。
     * ------------------------------------------------------------------ */
    function computePollDelayMs(input) {
      const options = obj(input)
      if (options.hidden === true) return POLL_HIDDEN_MS
      return options.hasActiveRun === true ? POLL_ACTIVE_MS : POLL_IDLE_MS
    }

    function chooseRunId(runs, currentId) {
      const list = arr(runs)
      const current = text(currentId)
      if (current && list.some((run) => text(obj(run).runId) === current)) return current
      const active = list.find(isRunActive)
      if (active) return text(active.runId)
      return list.length > 0 ? text(obj(list[0]).runId) : null
    }

    /* ------------------------------------------------------------------ *
     * 事件视图：路由可能下发 envelope（{v,kind,payload,redactions}），也可能
     * 直接下发 normalize 产出（{type,...}）。两条形态都收敛到同一份视图。
     * ------------------------------------------------------------------ */
    function toEventView(raw) {
      const input = obj(raw)
      if (input.__agvView === true) return input
      const envelope = input.payload !== undefined && typeof input.kind === 'string'
      const payload = envelope ? obj(input.payload) : input
      const sourceType = envelope ? text(input.kind) : text(input.type)
      const type = sourceType === 'unknown' ? 'notice' : sourceType
      const view = {
        __agvView: true,
        seq: numberOrNull(input.seq),
        t: numberOrNull(input.t),
        type,
        sessionId: text(input.sessionId),
        text: '',
        withheld: payload.withheld === true,
        chunks: numberOrNull(payload.chunks),
        bytes: numberOrNull(payload.bytes),
        used: numberOrNull(payload.used),
        size: numberOrNull(payload.size),
        fraction: numberOrNull(payload.fraction),
        metaKey: '',
        metaValue: undefined,
        noticeCode: '',
        noticeCount: null,
        updateType: '',
        redactions: arr(input.redactions)
          .filter((entry) => entry && typeof entry === 'object')
          .map((entry) => ({
            field: text(entry.field),
            why: text(entry.why),
            hits: num(entry.hits, 0)
          }))
      }

      if (type === 'message' || type === 'thought') {
        view.text = safeText(payload.text)
      } else if (type === 'usage') {
        if (view.fraction === null && view.used !== null && view.size !== null && view.size > 0) {
          view.fraction = Math.min(1, view.used / view.size)
        }
      } else if (type === 'meta') {
        view.metaKey = text(payload.key)
        view.metaValue = payload.value
      } else if (type === 'notice') {
        view.noticeCode = text(payload.code) || text(payload.sourceKind)
        view.noticeCount = numberOrNull(payload.count)
        view.updateType = safeText(payload.updateType)
      } else if (type === 'tool') {
        view.tool = toToolView(payload)
      }
      return view
    }

    function toToolView(payload) {
      const data = obj(payload)
      const command = obj(data.command)
      const file = obj(data.file)
      const output = obj(data.output)
      const hasCommand = Boolean(text(command.argv0) || numberOrNull(command.argc) !== null || text(command.hash))
      const hasFile = Boolean(text(file.path)) || numberOrNull(file.bytes) !== null
      return {
        callId: text(data.callId),
        name: text(data.name),
        kind: text(data.kind),
        title: safeText(data.title),
        status: text(data.status),
        contentBytes: numberOrNull(data.contentBytes),
        contentCount: numberOrNull(data.contentCount),
        inputBytes: numberOrNull(data.inputBytes) !== null ? numberOrNull(data.inputBytes) : numberOrNull(data.rawInputBytes),
        outputBytes: numberOrNull(data.outputBytes) !== null
          ? numberOrNull(data.outputBytes)
          : numberOrNull(data.rawOutputBytes),
        inputKeys: arr(data.inputKeys).map((key) => text(key)).filter(Boolean),
        command: hasCommand
          ? {
              argv0: safeText(command.argv0),
              argc: numberOrNull(command.argc),
              hash: safeText(command.hash)
            }
          : null,
        file: hasFile ? { path: safeText(file.path), bytes: numberOrNull(file.bytes) } : null,
        locations: arr(data.locations).map((entry) => text(entry)).filter(Boolean),
        outputText: safeText(output.text),
        outputTruncated: output.truncated === true
      }
    }

    function stringifySafe(value) {
      if (value === undefined || value === null) return ''
      if (typeof value === 'string') return value
      if (typeof value === 'number' || typeof value === 'boolean') return String(value)
      try {
        return JSON.stringify(value)
      } catch {
        return ''
      }
    }

    function eventKey(view) {
      if (Number.isFinite(view.seq)) return `seq:${view.seq}`
      if (view.type === 'tool') {
        return `tool:${view.tool.callId}|${view.tool.name}|${view.tool.status}|${view.tool.title}`
      }
      if (view.type === 'message' || view.type === 'thought') {
        return `${view.type}:${view.text}`
      }
      if (view.type === 'usage') return `usage:${view.used}/${view.size}`
      return `${view.type}:${view.metaKey}:${stringifySafe(view.metaValue)}:${view.noticeCode}:${view.noticeCount}`
    }

    /** 按 seq 去重后合并；无 seq 的旧夹具事件保持插入顺序（排序是稳定排序）。 */
    function mergeRunEvents(existing, incoming) {
      const seen = new Set()
      const merged = []
      const all = [...arr(existing), ...arr(incoming)]
      for (const raw of all) {
        let view
        try {
          view = toEventView(raw)
        } catch {
          continue
        }
        if (!view || !view.type) continue
        const key = eventKey(view)
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(view)
      }
      merged.sort((left, right) => {
        if (Number.isFinite(left.seq) && Number.isFinite(right.seq) && left.seq !== right.seq) {
          return left.seq - right.seq
        }
        return 0
      })
      return merged
    }

    function maxSeq(events) {
      let max = null
      for (const event of arr(events)) {
        const seq = numberOrNull(obj(event).seq)
        if (seq !== null && (max === null || seq > max)) max = seq
      }
      return max
    }

    function capEvents(events) {
      const list = arr(events)
      return list.length > MAX_VIEW_EVENTS ? list.slice(list.length - MAX_VIEW_EVENTS) : list
    }

    function replaceRun(runs, patch) {
      const target = obj(patch)
      const id = text(target.runId)
      if (!id) return arr(runs)
      return arr(runs).map((run) => (text(obj(run).runId) === id ? { ...obj(run), ...target } : run))
    }

    function toolStatusRank(status) {
      const value = text(status)
      if (TERMINAL_TOOL_STATUSES.includes(value)) return 2
      if (value === 'in_progress') return 1
      if (value === 'pending') return 0
      return -1
    }

    function pickToolStatus(previous, incoming) {
      if (!incoming) return previous || ''
      if (!previous) return incoming
      if (toolStatusRank(previous) === 2) return previous
      const nextRank = toolStatusRank(incoming)
      if (nextRank < 0) return previous
      if (nextRank < toolStatusRank(previous)) return previous
      return incoming
    }

    /** 工具时间线：同一 callId 只一行；终态不因迟到的 pending 帧回退。 */
    function upsertToolCalls(events) {
      const order = []
      const byKey = new Map()
      for (const raw of arr(events)) {
        let view
        try {
          view = toEventView(raw)
        } catch {
          continue
        }
        if (!view || !view.tool) continue
        const tool = view.tool
        const key = tool.callId || `${tool.name || 'tool'}@${view.seq === null ? order.length : view.seq}`
        const previous = byKey.get(key)
        if (!previous) {
          byKey.set(key, {
            ...tool,
            key,
            seq: view.seq,
            t: view.t,
            redactions: view.redactions
          })
          order.push(key)
          continue
        }
        const next = { ...previous }
        for (const field of [
          'name',
          'kind',
          'title',
          'contentBytes',
          'contentCount',
          'inputBytes',
          'outputBytes',
          'outputText',
          'outputTruncated'
        ]) {
          const value = tool[field]
          if (value !== null && value !== undefined && value !== '') next[field] = value
        }
        if (tool.callId) next.callId = tool.callId
        if (tool.command) next.command = tool.command
        if (tool.file) next.file = tool.file
        if (tool.locations.length > 0) next.locations = tool.locations
        if (tool.inputKeys.length > 0) next.inputKeys = tool.inputKeys
        next.status = pickToolStatus(previous.status, tool.status)
        if (view.seq !== null) next.seq = view.seq
        if (view.t !== null) next.t = view.t
        if (view.redactions.length > 0) next.redactions = view.redactions
        byKey.set(key, next)
      }
      return order.map((key) => byKey.get(key))
    }

    /** 消息流：连续 message 的 chunk 拼成一段；思考默认不参与，但会切断消息合并。 */
    function buildMessageBlocks(events, options) {
      const showThoughts = obj(options).showThoughts === true
      const blocks = []
      let previousKind = ''
      for (const raw of arr(events)) {
        let view
        try {
          view = toEventView(raw)
        } catch {
          continue
        }
        if (!view || (view.type !== 'message' && view.type !== 'thought')) continue
        if (view.type === 'thought' && !showThoughts) {
          previousKind = 'thought'
          continue
        }
        if (view.withheld) {
          blocks.push({
            kind: view.type,
            text: t('messages.withheld'),
            withheld: true,
            chunks: 1,
            firstSeq: view.seq,
            lastSeq: view.seq
          })
          previousKind = view.type
          continue
        }
        const value = safeText(view.text)
        if (!value) continue
        const last = blocks[blocks.length - 1]
        if (last && previousKind === view.type && last.kind === view.type && last.withheld !== true) {
          last.text += value
          last.chunks += 1
          last.lastSeq = view.seq
        } else {
          blocks.push({
            kind: view.type,
            text: value,
            withheld: false,
            chunks: 1,
            firstSeq: view.seq,
            lastSeq: view.seq
          })
        }
        previousKind = view.type
      }
      return blocks
    }

    /* ------------------------------------------------------------------ *
     * 展示格式：所有数值缺失一律 —，绝不让“失败”长成 0。
     * ------------------------------------------------------------------ */
    function formatQuotaPercent(fraction) {
      const value = numberOrNull(fraction)
      if (value === null) return t('time.none')
      return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`
    }

    function formatBytes(bytes) {
      const value = numberOrNull(bytes)
      if (value === null) return t('time.none')
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
      return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`
    }

    function formatDuration(ms) {
      const value = numberOrNull(ms)
      if (value === null || value < 0) return t('time.none')
      const seconds = Math.floor(value / 1000)
      if (seconds < 60) return t('time.secondsShort', { seconds })
      const minutes = Math.floor(seconds / 60)
      const restSeconds = seconds % 60
      if (minutes < 60) {
        return t('time.minutesShort', { minutes, seconds: String(restSeconds).padStart(2, '0') })
      }
      const hours = Math.floor(minutes / 60)
      const restMinutes = minutes % 60
      return t('time.hoursShort', { hours, minutes: String(restMinutes).padStart(2, '0') })
    }

    function formatCountdown(ms) {
      const value = numberOrNull(ms)
      if (value === null) return t('time.none')
      if (value <= 0) return t('time.soon')
      const seconds = Math.floor(value / 1000)
      const days = Math.floor(seconds / 86400)
      const hours = Math.floor((seconds % 86400) / 3600)
      const minutes = Math.floor((seconds % 3600) / 60)
      const restSeconds = seconds % 60
      if (days > 0) return t('time.daysHours', { days, hours })
      if (hours > 0) return t('time.hoursMinutes', { hours, minutes })
      if (minutes > 0) return t('time.minutesSeconds', { minutes, seconds: restSeconds })
      return t('time.seconds', { seconds: restSeconds })
    }

    function formatTime(ms) {
      const value = numberOrNull(ms)
      if (value === null) return t('time.none')
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return t('time.none')
      const pad = (part) => String(part).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    function bucketResetMs(bucket) {
      const info = obj(bucket)
      const direct = numberOrNull(info.resetAtMs)
      if (direct !== null) return direct
      const iso = text(info.resetAt)
      if (!iso) return null
      const parsed = Date.parse(iso)
      return Number.isFinite(parsed) ? parsed : null
    }

    const QUOTA_WINDOWS = [
      {
        id: '5h',
        labelKey: 'quota.window.5h',
        matches: (bucket) => {
          const hay = `${text(bucket.window)} ${text(bucket.id)} ${text(bucket.name)}`
          return /(^|\b)5h\b|five[\s-]*hour/i.test(hay)
        }
      },
      {
        id: 'weekly',
        labelKey: 'quota.window.weekly',
        matches: (bucket) => {
          const hay = `${text(bucket.window)} ${text(bucket.id)} ${text(bucket.name)}`
          return /weekly|week/i.test(hay)
        }
      }
    ]

    function quotaRows(quota, nowMs) {
      const payload = obj(quota)
      const buckets = arr(payload.buckets).map(obj)
      const health = text(payload.health) || (buckets.length > 0 ? 'ok' : 'error')
      const now = num(nowMs, Date.now())
      return QUOTA_WINDOWS.map((window) => {
        const bucket = buckets.find(window.matches) || null
        const fraction = health === 'ok' && bucket ? numberOrNull(bucket.remainingFraction) : null
        const resetAtMs = bucket ? bucketResetMs(bucket) : null
        return {
          id: window.id,
          label: t(window.labelKey),
          percent: fraction === null ? t('time.none') : formatQuotaPercent(fraction),
          fraction,
          resetAtMs,
          resetText: resetAtMs === null ? t('time.none') : formatCountdown(resetAtMs - now)
        }
      })
    }

    function quotaHealthText(health) {
      const value = text(health, 'error')
      if (value === 'ok') return t('quota.health.ok')
      if (value === 'unauth') return t('quota.health.unauth')
      return t('quota.health.error')
    }

    function collectNotices(events) {
      const seen = new Set()
      const notices = []
      for (const view of arr(events)) {
        if (obj(view).type !== 'notice') continue
        let message = ''
        if (view.noticeCode === 'available_commands') {
          message = t('notice.availableCommands', {
            count: view.noticeCount === null ? t('time.none') : view.noticeCount
          })
        } else if (view.noticeCode === 'unknown_update') {
          message = t('notice.unknownUpdate', { type: view.updateType || t('time.none') })
        } else if (view.noticeCode === 'tool_without_call_id') {
          message = t('notice.toolWithoutCallId')
        }
        if (!message || seen.has(message)) continue
        seen.add(message)
        notices.push(message)
      }
      return notices.slice(-3)
    }

    function describeRedactions(redactions) {
      const list = arr(redactions)
      if (list.length === 0) return ''
      const groups = new Map()
      for (const entry of list) {
        const why = text(obj(entry).why, 'unknown')
        const hits = Math.max(1, num(obj(entry).hits, 1))
        groups.set(why, (groups.get(why) || 0) + hits)
      }
      const parts = []
      for (const [why, hits] of groups) {
        const label = Object.hasOwn(REDACTION_KEYS, why) ? t(REDACTION_KEYS[why]) : why
        parts.push(t('redact.summary', { label, hits }))
      }
      return parts.join(t('time.listSep'))
    }

    function describeToolInput(tool) {
      const info = obj(tool)
      if (info.command) return t('toolInput.command')
      const parts = []
      if (info.inputBytes !== null && info.inputBytes !== undefined) {
        parts.push(t('toolInput.raw', { bytes: formatBytes(info.inputBytes) }))
      }
      if (arr(info.inputKeys).length > 0) {
        parts.push(t('toolInput.fields', { fields: arr(info.inputKeys).join(t('time.listSep')) }))
      }
      if (arr(info.locations).length > 0) {
        parts.push(t('toolInput.locations', { list: arr(info.locations).join(t('time.listSep')) }))
      }
      return parts.length > 0 ? parts.join(' · ') : t('toolInput.none')
    }

    function describeToolOutput(tool) {
      const info = obj(tool)
      if (text(info.outputText)) {
        const value = safeText(info.outputText)
        return info.outputTruncated === true ? t('toolOutput.truncated', { text: value }) : value
      }
      if (info.outputBytes !== null && info.outputBytes !== undefined) {
        return t('toolOutput.redacted', { bytes: formatBytes(info.outputBytes) })
      }
      if (info.contentBytes !== null && info.contentBytes !== undefined) {
        return t('toolOutput.contentCut', { bytes: formatBytes(info.contentBytes) })
      }
      return t('toolOutput.none')
    }

    /* ------------------------------------------------------------------ *
     * 裸 fetch：路由相对 document.baseURI 解析（与参考插件同形）。
     * ------------------------------------------------------------------ */
    function buildUrl(path, params) {
      const origin =
        typeof document !== 'undefined' && document && document.baseURI
          ? document.baseURI
          : 'http://127.0.0.1/'
      const url = new URL(String(path || '').replace(/^\/+/, ''), origin)
      for (const [key, value] of Object.entries(obj(params))) {
        if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
      }
      return url.toString()
    }

    async function getJson(url, signal) {
      const response = await fetch(url, { signal, cache: 'no-store', headers: { accept: 'application/json' } })
      if (!response.ok) {
        const error = new Error(
          response.status === 401 || response.status === 403
            ? t('http.auth')
            : t('http.failed', { status: response.status })
        )
        error.status = response.status
        throw error
      }
      try {
        return await response.json()
      } catch {
        throw new Error(t('http.notJson'))
      }
    }

    /* ------------------------------------------------------------------ *
     * 传输（O-13）：优先 EventSource 消费 `/runs/:id/events?after=seq`；
     * 非 loopback（代理可能缓冲）或连续失败 2 次则降级为现有轮询。
     * 两条通道共用一个 seq 游标 + mergeRunEvents 去重，切换不丢不重。
     * ------------------------------------------------------------------ */
    function isLoopbackHost(hostname) {
      const host = String(hostname || '')
        .trim()
        .toLowerCase()
        .replace(/^\[/, '')
        .replace(/\]$/, '')
        .replace(/\.$/, '')
      if (!host) return false
      if (host === 'localhost' || host === '::1' || host === '0:0:0:0:0:0:0:1') return true
      if (host.endsWith('.localhost')) return true
      return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
    }

    function browserHost() {
      try {
        if (typeof location !== 'undefined' && location && typeof location.hostname === 'string') {
          return location.hostname
        }
      } catch {
        /* 无 location：按非 loopback 处理，直接轮询 */
      }
      return ''
    }

    function hasEventSource() {
      try {
        return typeof EventSource === 'function'
      } catch {
        return false
      }
    }

    /**
     * Which channel to use. A disabled run (too many SSE failures) never
     * retries: flapping between transports is worse than a stable poll. A
     * terminal run needs no push either — one poll fetches its tail.
     */
    function transportDecision(input) {
      const options = obj(input)
      if (options.disabled === true) return { mode: 'poll', reason: 'transport.reason.failed' }
      if (options.hasEventSource !== true) {
        return { mode: 'poll', reason: 'transport.reason.unsupported' }
      }
      if (options.loopback !== true) return { mode: 'poll', reason: 'transport.reason.nonLoopback' }
      if (options.runActive === false) return { mode: 'poll', reason: 'transport.reason.terminal' }
      return { mode: 'sse', reason: '' }
    }

    /** The seq cursor after one batch: monotonic, never moves backwards. */
    function advanceCursor(cursor, runId, events) {
      const id = text(runId)
      const previous = id ? num(obj(cursor)[id], 0) : 0
      const last = maxSeq(events)
      return last !== null && last > previous ? last : previous
    }

    function mergeBatch(previous, incoming) {
      return capEvents(mergeRunEvents(previous, incoming))
    }

    /** A frame may be a page `{run,events,...}`, an array, a single event, or `{done:true}`. */
    function parseSsePayload(raw) {
      let payload = raw
      if (typeof raw === 'string') {
        const trimmed = raw.trim()
        if (!trimmed) return null
        try {
          payload = JSON.parse(trimmed)
        } catch {
          return null
        }
      }
      if (Array.isArray(payload)) return { events: payload, done: false }
      const data = obj(payload)
      if (Object.keys(data).length === 0) return null
      if (data.done === true || data.end === true || data.finished === true) {
        return { events: [], done: true, run: data.run }
      }
      if (data.ok === false) return null
      if (Array.isArray(data.events)) {
        return {
          events: data.events,
          run: data.run,
          gap: data.gap === true,
          dropped: num(data.dropped, 0),
          lastSeq: numberOrNull(data.lastSeq),
          done: false
        }
      }
      if (typeof data.type === 'string' || typeof data.kind === 'string') {
        return { events: [data], done: false, lastSeq: numberOrNull(data.seq) }
      }
      return null
    }

    /**
     * EventSource adapter. Takes an injectable `EventSourceImpl` so the only
     * transport the tests cannot fake is the real network.
     * Returns `{ close, stats }`; `close` is idempotent.
     */
    function createSseTransport(input) {
      const options = obj(input)
      const Impl = options.EventSourceImpl
      const urlFor = typeof options.urlFor === 'function' ? options.urlFor : () => ''
      const onFrame = typeof options.onFrame === 'function' ? options.onFrame : () => undefined
      const onFallback = typeof options.onFallback === 'function' ? options.onFallback : () => undefined
      const onFailure = typeof options.onFailure === 'function' ? options.onFailure : () => undefined
      const onOpen = typeof options.onOpen === 'function' ? options.onOpen : () => undefined
      const maxFailures = Math.max(1, num(options.maxFailures, SSE_FAILURE_LIMIT))
      let after = num(options.after, 0)
      let failures = 0
      let frames = 0
      let source = null
      let closed = false

      const teardown = () => {
        if (!source) return
        const current = source
        source = null
        try {
          current.close()
        } catch {
          /* 关闭失败不阻塞降级 */
        }
      }

      const finish = (reason) => {
        if (closed) return
        closed = true
        teardown()
        onFallback({ reason, failures, after })
      }

      const failed = (reason) => {
        if (closed) return
        failures += 1
        onFailure({ reason, failures, after })
        teardown()
        if (failures >= maxFailures) {
          finish(reason)
          return
        }
        open()
      }

      const handleData = (raw) => {
        if (closed) return
        const frame = parseSsePayload(raw)
        if (!frame) {
          failed('parse')
          return
        }
        if (frame.done === true) {
          closed = true
          teardown()
          if (typeof options.onDone === 'function') options.onDone(frame)
          return
        }
        frames += 1
        failures = 0
        const last = maxSeq(frame.events)
        if (last !== null && last > after) after = last
        if (frame.lastSeq !== null && frame.lastSeq > after) after = frame.lastSeq
        onFrame({ ...frame, after })
      }

      const open = () => {
        if (closed) return
        if (typeof Impl !== 'function') {
          finish('unsupported')
          return
        }
        let url = ''
        try {
          url = String(urlFor(after) || '')
        } catch {
          url = ''
        }
        if (!url) {
          finish('no_url')
          return
        }
        try {
          source = new Impl(url)
        } catch {
          source = null
          failed('construct')
          return
        }
        const handle = source
        handle.onmessage = (event) => handleData(obj(event).data)
        handle.onerror = () => failed('error')
        handle.onopen = () => {
          failures = 0
          onOpen({ after })
        }
        try {
          if (typeof handle.addEventListener === 'function') {
            for (const name of ['done', 'end', 'closed']) {
              handle.addEventListener(name, () => {
                if (closed) return
                closed = true
                teardown()
                if (typeof options.onDone === 'function') options.onDone({ events: [], done: true })
              })
            }
            // Control frame from the Host: the cursor fell out of the retained
            // window. Flag the gap but NEVER jump the cursor — the replayed
            // events for this batch are still on the wire right after it.
            handle.addEventListener('gap', (event) => {
              if (closed) return
              let data = {}
              try {
                data = JSON.parse(String(obj(event).data || '{}'))
              } catch {
                data = {}
              }
              failures = 0
              frames += 1
              onFrame({
                events: [],
                run: undefined,
                gap: true,
                dropped: num(obj(data).dropped, 0),
                lastSeq: null,
                after
              })
            })
            handle.addEventListener('hello', (event) => {
              if (closed) return
              let data = {}
              try {
                data = JSON.parse(String(obj(event).data || '{}'))
              } catch {
                data = {}
              }
              failures = 0
              onOpen({ after, hello: true, status: text(obj(data).status) })
            })
          }
        } catch {
          /* 命名事件只是优化，缺失不影响主通道 */
        }
      }

      open()

      return {
        close() {
          if (closed) return
          closed = true
          teardown()
        },
        stats() {
          return { failures, frames, after, closed }
        }
      }
    }

    /* ------------------------------------------------------------------ *
     * 面板外的一次性失败提示（O-14）：选中 run 的跨组件通道。
     * ------------------------------------------------------------------ */
    function createRunSelectionBus() {
      let pending = null
      const listeners = new Set()
      return {
        focus(runId) {
          const id = text(runId)
          if (!id) return ''
          pending = id
          for (const listener of [...listeners]) {
            try {
              listener(id)
            } catch {
              /* 单个订阅者失败不影响其它订阅者 */
            }
          }
          return pending
        },
        consume() {
          const id = pending
          pending = null
          return id
        },
        subscribe(listener) {
          if (typeof listener !== 'function') return () => undefined
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        }
      }
    }

    const selectionBus = createRunSelectionBus()

    /* ------------------------------------------------------------------ *
     * 样式：只用 --dsw-alias-* 语义 token。Module Loader lane 没有宿主级
     * `styles` 符号，这里实现同名 `styles.insert(css)`：一个 <style>、一个
     * disposer、卸载即移除，语义与宿主动态包的 styles.insert 一致。
     * ------------------------------------------------------------------ */
    function createStyles() {
      const tags = new Set()
      return {
        insert(css) {
          if (typeof css !== 'string') throw new TypeError('styles.insert(css) needs a CSS string')
          if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function' || !document.head) {
            return () => {}
          }
          const tag = document.createElement('style')
          try {
            tag.dataset.plugin = PLUGIN_ID
          } catch {
            /* 忽略：老浏览器 dataset 不可写 */
          }
          tag.textContent = css
          if (typeof document.head.appendChild === 'function') document.head.appendChild(tag)
          else if (typeof document.head.append === 'function') document.head.append(tag)
          tags.add(tag)
          return () => {
            tags.delete(tag)
            try {
              if (tag.parentNode) tag.parentNode.removeChild(tag)
            } catch {
              /* 忽略 */
            }
          }
        },
        dispose() {
          for (const tag of tags) {
            try {
              if (tag.parentNode) tag.parentNode.removeChild(tag)
            } catch {
              /* 忽略 */
            }
          }
          tags.clear()
        },
        get count() {
          return tags.size
        }
      }
    }

    const styles = createStyles()

    const STYLES = [
      '.agv-root{position:relative;height:100%;display:flex;flex-direction:column;gap:10px;padding:16px 20px 18px;',
      'background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);overflow:auto;',
      'font:13px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif}',
      '.agv-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}',
      '.agv-h1{font-size:19px;font-weight:650;line-height:1.3}',
      '.agv-h2{font-size:12px;font-weight:400;color:var(--dsw-alias-label-secondary)}',
      '.agv-sub{margin-top:4px;font-size:11.5px;color:var(--dsw-alias-label-secondary);max-width:760px}',
      '.agv-actions{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap}',
      '.agv-btn{border:1px solid var(--dsw-alias-border-l2);border-radius:7px;padding:5px 10px;',
      'font:inherit;font-size:11.5px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer}',
      '.agv-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}',
      '.agv-btn[data-on=true]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);',
      'background:var(--dsw-alias-bg-layer-2)}',
      '.agv-btn[data-danger=true]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}',
      '.agv-btn:disabled{opacity:.55;cursor:not-allowed}',
      '.agv-statusrow{display:flex;align-items:stretch;gap:10px;flex-wrap:wrap}',
      '.agv-statebar{flex:1;min-width:min(100%,520px);display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));',
      'gap:8px 16px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;',
      'background:var(--dsw-alias-bg-layer-1)}',
      '.agv-field{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.agv-k{font-size:10px;line-height:1.3;color:var(--dsw-alias-label-secondary)}',
      '.agv-v{font-size:12px;font-weight:600;line-height:1.35;overflow-wrap:anywhere}',
      '.agv-v[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}',
      '.agv-v[data-tone=err]{color:var(--dsw-alias-state-error-primary);font-weight:500}',
      '.agv-status-inline{display:inline-flex;align-items:center;gap:6px}',
      '.agv-dot{width:7px;height:7px;border-radius:50%;flex:none;display:inline-block;background:var(--dsw-alias-label-secondary)}',
      '.agv-dot[data-tone=ok]{background:var(--dsw-alias-state-success-primary)}',
      '.agv-dot[data-tone=err]{background:var(--dsw-alias-state-error-primary)}',
      '.agv-dot[data-tone=warn]{background:var(--dsw-alias-state-warn-primary)}',
      '.agv-dot[data-tone=brand]{background:var(--dsw-alias-brand-primary)}',
      '.agv-dot[data-tone=info]{background:var(--dsw-alias-state-business-primary)}',
      '.agv-cancel{display:flex;flex-direction:column;justify-content:center;gap:6px;flex:none;max-width:360px}',
      '.agv-confirm{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;',
      'border:1px solid var(--dsw-alias-state-error-primary);border-radius:9px;background:var(--dsw-alias-bg-layer-1);',
      'font-size:11.5px;line-height:1.45}',
      '.agv-confirm-q{flex:1;min-width:150px}',
      '.agv-error{font-size:11px;line-height:1.45;color:var(--dsw-alias-state-error-primary)}',
      '.agv-notice{font-size:11px;line-height:1.45;color:var(--dsw-alias-brand-primary)}',
      '.agv-tabs{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px}',
      '.agv-tab{display:inline-flex;align-items:center;gap:6px;flex:none;max-width:280px;padding:5px 9px;',
      'border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);',
      'color:var(--dsw-alias-label-primary);font:inherit;font-size:11.5px;cursor:pointer}',
      '.agv-tab:hover{background:var(--dsw-alias-bg-layer-2)}',
      '.agv-tab[data-active=true]{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}',
      '.agv-tab-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;font-weight:600}',
      '.agv-tab-meta{white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:10.5px}',
      '.agv-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start}',
      '@media (max-width:900px){.agv-grid{grid-template-columns:minmax(0,1fr)}}',
      '.agv-col{display:flex;flex-direction:column;gap:8px;min-width:0;padding:10px 12px;',
      'border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.agv-sechead{display:flex;align-items:center;justify-content:space-between;gap:8px;',
      'font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
      '.agv-tools{display:flex;flex-direction:column;gap:4px;max-height:min(52vh,520px);overflow:auto}',
      '.agv-tool{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2)}',
      '.agv-tool[data-open=true]{border-color:var(--dsw-alias-border-l2)}',
      '.agv-tool-head{display:flex;align-items:center;gap:7px;width:100%;padding:6px 8px;border:0;',
      'background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:8px}',
      '.agv-tool-head:hover{background:var(--dsw-alias-bg-layer-1)}',
      '.agv-glyph{width:18px;height:18px;flex:none;display:inline-flex;align-items:center;justify-content:center;',
      'border-radius:5px;background:var(--dsw-alias-bg-layer-1);font-size:11px;line-height:1}',
      '.agv-glyph[data-tone=brand]{color:var(--dsw-alias-brand-primary)}',
      '.agv-glyph[data-tone=ok]{color:var(--dsw-alias-state-success-primary)}',
      '.agv-glyph[data-tone=err]{color:var(--dsw-alias-state-error-primary)}',
      '.agv-glyph[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}',
      '.agv-glyph[data-tone=info]{color:var(--dsw-alias-state-business-primary)}',
      '.agv-glyph[data-tone=mute]{color:var(--dsw-alias-label-secondary)}',
      '.agv-tool-name{flex:1;min-width:0;font-size:11.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.agv-tool-kind{flex:none;font-size:10px;color:var(--dsw-alias-label-secondary)}',
      '.agv-badge{flex:none;font-size:9.5px;line-height:1.5;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;',
      'padding:0 5px;color:var(--dsw-alias-label-secondary)}',
      '.agv-badge[data-tone=ok]{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}',
      '.agv-badge[data-tone=err]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}',
      '.agv-badge[data-tone=warn]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}',
      '.agv-badge[data-tone=brand]{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.agv-tool-body{display:flex;flex-direction:column;gap:4px;padding:7px 9px 9px;',
      'border-top:1px solid var(--dsw-alias-border-l1)}',
      '.agv-row{display:grid;grid-template-columns:56px minmax(0,1fr);gap:8px;font-size:10.5px;line-height:1.5}',
      '.agv-row-k{color:var(--dsw-alias-label-secondary)}',
      '.agv-row-v{overflow-wrap:anywhere;white-space:pre-wrap}',
      '.agv-msgs{display:flex;flex-direction:column;gap:8px;max-height:min(58vh,620px);overflow:auto;padding-right:2px}',
      '.agv-msg{padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}',
      '.agv-msg[data-kind=thought]{background:transparent;border-style:dashed;color:var(--dsw-alias-label-secondary)}',
      '.agv-msg-k{font-size:9.5px;line-height:1.4;color:var(--dsw-alias-label-secondary);margin-bottom:2px}',
      '.agv-msg-t{font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.agv-empty{padding:10px 2px;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}',
      '.agv-hint{font-size:10.5px;line-height:1.5;color:var(--dsw-alias-label-secondary)}',
      '.agv-quota{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:8px 12px;',
      'border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:11px}',
      '.agv-quota-head{display:flex;align-items:center;gap:6px;font-weight:600}',
      '.agv-quota-health{font-weight:400;color:var(--dsw-alias-label-secondary)}',
      '.agv-quota-health[data-tone=ok]{color:var(--dsw-alias-state-success-primary)}',
      '.agv-quota-health[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}',
      '.agv-quota-health[data-tone=err]{color:var(--dsw-alias-state-error-primary)}',
      '.agv-qrow{display:flex;align-items:center;gap:7px}',
      '.agv-qk{color:var(--dsw-alias-label-secondary)}',
      '.agv-qv{font-weight:650;font-variant-numeric:tabular-nums}',
      '.agv-qbar{width:64px;height:4px;border-radius:99px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}',
      '.agv-qbar>span{display:block;height:100%;background:var(--dsw-alias-brand-primary)}',
      '.agv-qreset{color:var(--dsw-alias-label-secondary);white-space:nowrap}',
      '.agv-qsample{margin-left:auto;color:var(--dsw-alias-label-secondary);font-size:10px}',
      '.agv-foot{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:10.5px;',
      'color:var(--dsw-alias-label-secondary);padding-top:2px}',
      '.agv-state{display:flex;flex-direction:column;align-items:center;gap:8px;padding:22px 16px;',
      'border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;text-align:center}',
      '.agv-state-t{font-size:12.5px;font-weight:600}',
      '.agv-state-h{max-width:620px;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-secondary)}',
      '.agv-chip{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 8px;flex:none;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;',
      'color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;white-space:nowrap}',
      '.agv-chip:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.agv-chip:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.agv-chip-dot{color:var(--dsw-alias-state-success-primary);font-size:9px;line-height:1}',
      '.agv-chip-label{font-variant-numeric:tabular-nums}',
      '.agv-page{gap:12px}',
      '.agv-listpage{display:flex;flex-direction:column;gap:8px;min-width:0}',
      '.agv-listwrap{display:flex;flex-direction:column;overflow:auto;border:1px solid var(--dsw-alias-border-l1);',
      'border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.agv-listhead,.agv-listrow{display:grid;grid-template-columns:110px minmax(0,1.5fr) 90px minmax(0,1fr) 56px 64px minmax(0,1fr) 78px 64px;',
      'gap:8px;align-items:center;padding:7px 10px;font-size:11.5px;line-height:1.45;min-width:640px}',
      '.agv-listhead{border-bottom:1px solid var(--dsw-alias-border-l1);font-size:10.5px;',
      'color:var(--dsw-alias-label-secondary);font-weight:600;position:sticky;top:0;',
      'background:var(--dsw-alias-bg-layer-2)}',
      '.agv-listrow{border-bottom:1px solid var(--dsw-alias-border-l1);cursor:pointer;background:transparent;',
      'color:var(--dsw-alias-label-primary);text-align:left}',
      '.agv-listrow:last-child{border-bottom:0}',
      '.agv-listrow:hover{background:var(--dsw-alias-bg-layer-2)}',
      '.agv-listrow:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:-1px}',
      '.agv-listrow[data-active=true]{background:var(--dsw-alias-bg-layer-2)}',
      '.agv-listcell{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}',
      '.agv-liststatus{display:inline-flex;align-items:center;gap:6px}',
      '.agv-listtitle{font-weight:600}',
      '.agv-listopen{color:var(--dsw-alias-brand-primary);text-align:right}',
      '.agv-toasts{position:fixed;right:16px;bottom:16px;z-index:40;display:flex;flex-direction:column;gap:8px;',
      'max-width:min(420px,calc(100vw - 32px));font:13px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",system-ui,sans-serif}',
      '.agv-toast{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:10px;',
      'border:1px solid var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-base);',
      'color:var(--dsw-alias-label-primary)}',
      '.agv-toast-t{font-size:12px;font-weight:650;color:var(--dsw-alias-state-error-primary)}',
      '.agv-toast-b{font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}',
      '.agv-toast-a{display:flex;gap:8px;justify-content:flex-end}',
      '.agv-toast-more{font-size:10.5px;color:var(--dsw-alias-label-secondary);text-align:right}'
    ].join('')

    /* ------------------------------------------------------------------ *
     * 原子组件：无 hooks、无副作用，任何 props 都不抛。
     * ------------------------------------------------------------------ */
    function Dot(props) {
      const tone = text(obj(props).tone, 'mute')
      return h('span', { className: 'agv-dot', 'data-tone': tone, 'aria-hidden': 'true' })
    }

    function RowIcon(owner) {
      const props = obj(owner)
      const size = num(props.size, 16) || 16
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.25,
          strokeLinecap: 'round',
          'aria-hidden': 'true',
          focusable: 'false'
        },
        h('circle', { cx: 8, cy: 8, r: 5.4 }),
        h('circle', { cx: 8, cy: 8, r: 1.7, fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M8 1.2v1.6M8 13.2v1.6M1.2 8h1.6M13.2 8h1.6' })
      )
    }

    function Field(props) {
      const input = obj(props)
      return h(
        'div',
        { className: 'agv-field' },
        h('span', { className: 'agv-k' }, text(input.label)),
        h('span', { className: 'agv-v', 'data-tone': text(input.tone) }, input.value)
      )
    }

    function StatusBar(props) {
      const input = obj(props)
      const run = obj(input.run)
      const status = text(run.status, 'starting')
      const usage = obj(run.usage)
      const used = numberOrNull(usage.used)
      const size = numberOrNull(usage.size)
      const percent = used !== null && size !== null && size > 0 ? Math.round((used / size) * 100) : null
      const startedAt = timestampOrNull(run.createdAt) !== null ? timestampOrNull(run.createdAt) : timestampOrNull(run.startedAt)
      const endedAt = timestampOrNull(run.endedAt)
      const now = num(input.now, Date.now())
      const elapsed = startedAt === null ? t('time.none') : formatDuration((endedAt === null ? now : endedAt) - startedAt)
      const warning = modeWarning(run.mode)
      const failure = obj(run.failure)
      const failureText =
        text(failure.stage) || text(failure.category)
          ? failureLabel(failure)
          : status === 'failed'
            ? t('status.failedNoStage')
            : ''

      return h(
        'section',
        { className: 'agv-statebar', 'aria-label': t('statusbar.aria') },
        h(
          Field,
          {
            label: t('field.status'),
            value: h(
              'span',
              { className: 'agv-status-inline' },
              h(Dot, { tone: runStatusTone(status) }),
              h('span', null, runStatusLabel(status))
            )
          }
        ),
        h(Field, { label: t('field.duration'), value: elapsed }),
        h(Field, { label: t('field.title'), value: safeText(run.title) || t('field.untitled') }),
        h(Field, { label: t('field.mode'), value: safeText(run.mode) || t('time.none') }),
        h(Field, {
          label: t('field.context'),
          value: used !== null && size !== null && size > 0 ? `${used} / ${size} · ${percent}%` : t('time.none')
        }),
        h(Field, { label: t('field.model'), value: safeText(run.model) || t('time.none') }),
        warning ? h(Field, { label: t('field.writePolicy'), value: warning, tone: 'warn' }) : null,
        failureText ? h(Field, { label: t('field.failure'), value: failureText, tone: 'err' }) : null
      )
    }

    function RunTabs(props) {
      const input = obj(props)
      const runs = arr(input.runs)
      const activeId = text(input.activeRunId)
      if (runs.length === 0) return null
      return h(
        'div',
        { className: 'agv-tabs', role: 'tablist', 'aria-label': t('tabs.aria') },
        runs.map((raw) => {
          const run = obj(raw)
          const id = text(run.runId)
          const status = text(run.status, 'starting')
          const title =
            safeText(run.title) || (id ? t('tab.run', { suffix: id.slice(-8) }) : t('tab.untitled'))
          return h(
            'button',
            {
              key: id || title,
              type: 'button',
              role: 'tab',
              className: 'agv-tab',
              'data-active': id === activeId ? 'true' : 'false',
              'aria-selected': id === activeId ? 'true' : 'false',
              title: `${title} · ${runStatusLabel(status)} · ${id || t('time.none')}`,
              onClick: () => {
                if (typeof input.onSelect === 'function') input.onSelect(id)
              }
            },
            h(Dot, { tone: runStatusTone(status) }),
            h('span', { className: 'agv-tab-title' }, title),
            h('span', { className: 'agv-tab-meta' }, runStatusLabel(status))
          )
        })
      )
    }

    function ToolRow(props) {
      const input = obj(props)
      const tool = obj(input.tool)
      const open = input.open === true
      const kind = kindMeta(tool.kind)
      const status = text(tool.status, 'pending')
      const title = safeText(tool.title) || safeText(tool.name) || text(tool.callId, t('toolRow.fallback'))
      const redactions = arr(tool.redactions)
      const command = obj(tool.command)
      const file = obj(tool.file)

      const detailRow = (key, label, value) =>
        h(
          'div',
          { className: 'agv-row', key },
          h('span', { className: 'agv-row-k' }, label),
          h('span', { className: 'agv-row-v' }, value)
        )

      return h(
        'div',
        { className: 'agv-tool', 'data-open': open ? 'true' : 'false' },
        h(
          'button',
          {
            type: 'button',
            className: 'agv-tool-head',
            'aria-expanded': open ? 'true' : 'false',
            'aria-label': t('toolRow.aria', { title }),
            onClick: () => {
              if (typeof input.onToggle === 'function') input.onToggle(text(input.rowKey))
            }
          },
          h('span', { className: 'agv-glyph', 'data-tone': kind.tone, 'aria-hidden': 'true' }, kind.glyph),
          h('span', { className: 'agv-tool-name' }, title),
          h('span', { className: 'agv-tool-kind' }, kind.label),
          h('span', { className: 'agv-badge', 'data-tone': toolStatusTone(status) }, toolStatusLabel(status))
        ),
        open
          ? h(
              'div',
              { className: 'agv-tool-body' },
              detailRow('call', t('toolRow.callId'), text(tool.callId) || t('time.none')),
              detailRow('kind', t('toolRow.kind'), `${kind.label} · ${toolStatusLabel(status)}`),
              tool.command
                ? detailRow(
                    'command',
                    t('toolRow.command'),
                    `${command.argv0 || t('time.none')} · ${t('toolRow.args', {
                      count: command.argc === null ? t('time.none') : command.argc
                    })} · ${t('toolRow.hash', { hash: command.hash || t('time.none') })}`
                  )
                : null,
              tool.command ? detailRow('command-note', t('toolRow.commandText'), t('toolRow.commandNote')) : null,
              tool.file
                ? detailRow(
                    'file',
                    t('toolRow.file'),
                    `${file.path || t('time.none')}${
                      numberOrNull(file.bytes) === null ? '' : ` · ${formatBytes(file.bytes)}`
                    }`
                  )
                : null,
              arr(tool.locations).length > 0
                ? detailRow('locations', t('toolRow.locations'), arr(tool.locations).join(t('time.listSep')))
                : null,
              detailRow('input', t('toolRow.input'), describeToolInput(tool)),
              detailRow('output', t('toolRow.output'), describeToolOutput(tool)),
              redactions.length > 0 ? detailRow('redactions', t('toolRow.redactions'), describeRedactions(redactions)) : null
            )
          : null
      )
    }

    function MessageStream(props) {
      const input = obj(props)
      const blocks = arr(input.blocks)
      if (blocks.length === 0) {
        return h('div', { className: 'agv-empty' }, text(input.emptyText, t('messages.none')))
      }
      return h(
        'div',
        { className: 'agv-msgs' },
        blocks.map((raw, index) => {
          const block = obj(raw)
          const kind = block.kind === 'thought' ? 'thought' : 'message'
          return h(
            'div',
            { className: 'agv-msg', 'data-kind': kind, key: `msg-${index}-${text(block.firstSeq)}` },
            h(
              'div',
              { className: 'agv-msg-k' },
              kind === 'thought' ? t('messages.thought') : t('messages.message')
            ),
            h('div', { className: 'agv-msg-t' }, safeText(block.text))
          )
        })
      )
    }

    function QuotaBar(props) {
      const input = obj(props)
      const quota = obj(input.quota)
      const health = text(quota.health) || (arr(quota.buckets).length > 0 ? 'ok' : 'error')
      const rows = quotaRows(quota, num(input.now, Date.now()))
      const sampledAt = timestampOrNull(quota.sampledAt)
      const errorNote = text(input.quotaError).slice(0, 120)
      const healthTone = health === 'ok' ? 'ok' : health === 'unauth' ? 'warn' : 'err'
      const sampledText = sampledAt === null ? t('time.none') : formatTime(sampledAt)
      return h(
        'section',
        { className: 'agv-quota', role: 'group', 'aria-label': t('quota.aria') },
        h(
          'div',
          { className: 'agv-quota-head' },
          h('span', null, t('quota.title')),
          h('span', { className: 'agv-quota-health', 'data-tone': healthTone }, quotaHealthText(health))
        ),
        rows.map((row) =>
          h(
            'div',
            { className: 'agv-qrow', key: row.id },
            h('span', { className: 'agv-qk' }, t('quota.remaining', { window: row.label })),
            h('span', { className: 'agv-qv' }, row.percent),
            row.fraction === null
              ? null
              : h(
                  'span',
                  { className: 'agv-qbar', 'aria-hidden': 'true' },
                  h('span', { style: { width: `${Math.round(row.fraction * 100)}%` } })
                ),
            h('span', { className: 'agv-qreset' }, t('quota.reset', { text: row.resetText }))
          )
        ),
        h(
          'span',
          { className: 'agv-qsample' },
          errorNote
            ? t('quota.sampledWithError', { time: sampledText, error: errorNote })
            : t('quota.sampled', { time: sampledText })
        )
      )
    }

    function StateBox(props) {
      const input = obj(props)
      const actions = arr(input.actions)
      return h(
        'div',
        { className: 'agv-state' },
        h('div', { className: 'agv-state-t' }, text(input.title, t('state.none.title'))),
        text(input.hint) ? h('div', { className: 'agv-state-h' }, safeText(input.hint)) : null,
        actions.length > 0 ? h('div', { className: 'agv-actions' }, actions) : null
      )
    }

    /* ------------------------------------------------------------------ *
     * O-15：整页运行清单。列表本身就是详情入口，行内给出状态/标题/耗时/用量。
     * ------------------------------------------------------------------ */
    function runTitle(run, fallbackSuffix) {
      const info = obj(run)
      const id = text(info.runId)
      return (
        safeText(info.title) ||
        (id ? t('tab.run', { suffix: id.slice(-(fallbackSuffix || 8)) }) : t('tab.untitled'))
      )
    }

    function runElapsedText(run, now) {
      const info = obj(run)
      const startedAt =
        timestampOrNull(info.createdAt) !== null ? timestampOrNull(info.createdAt) : timestampOrNull(info.startedAt)
      const endedAt = timestampOrNull(info.endedAt)
      if (startedAt === null) return t('time.none')
      return formatDuration((endedAt === null ? num(now, Date.now()) : endedAt) - startedAt)
    }

    function runUsageText(run) {
      const usage = obj(obj(run).usage)
      const used = numberOrNull(usage.used)
      const size = numberOrNull(usage.size)
      if (used === null || size === null || size <= 0) return t('time.none')
      return `${used} / ${size} · ${Math.round((used / size) * 100)}%`
    }

    /** Hook-free so the P2 test can render it against fixtures. */
    function RunListTable(props) {
      const input = obj(props)
      const runs = arr(input.runs)
      const activeId = text(input.activeRunId)
      const now = num(input.now, Date.now())
      const headers = [
        t('list.col.status'),
        t('list.col.title'),
        t('list.col.duration'),
        t('list.col.usage'),
        t('list.col.tools'),
        t('list.col.messages'),
        t('list.col.model'),
        t('list.col.started')
      ]
      return h(
        'div',
        {
          className: 'agv-listwrap',
          role: 'table',
          'aria-label': t('list.aria'),
          'aria-rowcount': runs.length + 1
        },
        h(
          'div',
          { className: 'agv-listhead', role: 'row' },
          headers.map((label) => h('span', { className: 'agv-listh', key: label, role: 'columnheader' }, label)),
          h('span', { className: 'agv-listh', role: 'columnheader' }, t('list.row.open'))
        ),
        runs.map((raw) => {
          const run = obj(raw)
          const id = text(run.runId)
          const status = text(run.status, 'starting')
          const title = runTitle(run)
          const counters = obj(run.counters)
          const startedAt =
            timestampOrNull(run.createdAt) !== null ? timestampOrNull(run.createdAt) : timestampOrNull(run.startedAt)
          return h(
            'div',
            {
              key: id || title,
              className: 'agv-listrow',
              role: 'row',
              'data-active': id === activeId ? 'true' : 'false',
              tabIndex: 0,
              'aria-label': t('list.row.aria', { title }),
              onClick: () => {
                if (typeof input.onSelect === 'function') input.onSelect(id)
              },
              onKeyDown: (event) => {
                const key = text(obj(event).key)
                if (key !== 'Enter' && key !== ' ') return
                if (typeof obj(event).preventDefault === 'function') obj(event).preventDefault()
                if (typeof input.onSelect === 'function') input.onSelect(id)
              }
            },
            h(
              'span',
              { className: 'agv-listcell agv-liststatus', role: 'cell' },
              h(Dot, { tone: runStatusTone(status) }),
              h('span', null, runStatusLabel(status))
            ),
            h('span', { className: 'agv-listcell agv-listtitle', role: 'cell', title }, title),
            h('span', { className: 'agv-listcell', role: 'cell' }, runElapsedText(run, now)),
            h('span', { className: 'agv-listcell', role: 'cell' }, runUsageText(run)),
            h('span', { className: 'agv-listcell', role: 'cell' }, String(num(counters.toolCalls, 0))),
            h('span', { className: 'agv-listcell', role: 'cell' }, String(num(counters.messages, 0))),
            h('span', { className: 'agv-listcell', role: 'cell' }, safeText(run.model) || t('time.none')),
            h('span', { className: 'agv-listcell', role: 'cell' }, startedAt === null ? t('time.none') : formatTime(startedAt)),
            h(
              'span',
              { className: 'agv-listcell agv-listopen', role: 'cell' },
              id === activeId ? t('list.active') : t('list.row.open')
            )
          )
        })
      )
    }

    /** Minimal DOM fallback for hosts without a `shell.overlay` slot (O-14). */
    function mountDomFailureToast(doc, view, handlers) {
      if (!doc || typeof doc.createElement !== 'function') return () => undefined
      const options = obj(view)
      const host =
        (doc.body && typeof doc.body.appendChild === 'function' && doc.body) ||
        (typeof doc.querySelector === 'function' ? doc.querySelector('body') : null)
      if (!host) return () => undefined
      const card = doc.createElement('div')
      card.setAttribute('role', 'alert')
      card.setAttribute('aria-label', t('toast.aria'))
      card.setAttribute('data-plugin', PLUGIN_ID)
      card.setAttribute('data-agv-toast', '1')
      const title = doc.createElement('div')
      title.textContent = t('toast.title')
      const body = doc.createElement('div')
      body.textContent = t('toast.body', {
        title: text(options.title) || t('tab.untitled'),
        reason: text(options.reason) || t('fail.generic')
      })
      const open = doc.createElement('button')
      open.type = 'button'
      open.textContent = t('toast.open')
      open.addEventListener('click', () => {
        if (typeof obj(handlers).onOpen === 'function') obj(handlers).onOpen(text(options.runId))
      })
      const dismiss = doc.createElement('button')
      dismiss.type = 'button'
      dismiss.textContent = t('toast.dismiss')
      dismiss.addEventListener('click', () => {
        if (typeof obj(handlers).onDismiss === 'function') obj(handlers).onDismiss()
        if (card.parentNode) card.parentNode.removeChild(card)
      })
      card.appendChild(title)
      card.appendChild(body)
      card.appendChild(open)
      card.appendChild(dismiss)
      host.appendChild(card)
      return () => {
        try {
          if (card.parentNode) card.parentNode.removeChild(card)
        } catch {
          /* 忽略：卸载路径不因 DOM 残缺中断 */
        }
      }
    }

    /**
     * Which failures deserve a toast: terminal `failed` runs not announced yet.
     * Pure so the test can pin the "no duplicate toast, never spam" rule.
     */
    function collectFailureToasts(runs, announced) {
      const seen = announced instanceof Set ? announced : new Set(arr(announced))
      const list = arr(runs)
        .map(obj)
        .filter((run) => text(run.status) === 'failed' && !seen.has(text(run.runId)))
      const picked = list.slice(0, TOAST_LIMIT)
      return {
        toasts: picked.map((run) => ({
          runId: text(run.runId),
          title: runTitle(run),
          reason: text(obj(run.failure).stage) || text(obj(run.failure).category) || t('fail.generic')
        })),
        more: Math.max(0, list.length - picked.length)
      }
    }

    /* ------------------------------------------------------------------ *
     * O-18：导出运行记录。前端生成 Blob 下载，不含思考正文与命令参数。
     * ------------------------------------------------------------------ */
    const EXPORT_EVENT_FIELDS = ['seq', 't', 'type', 'sessionId', 'text', 'withheld', 'chunks', 'bytes', 'used', 'size', 'fraction']

    function isSensitiveToolField(key) {
      return /^(command|commandText|rawInput|rawContent|inputContent|outputContent|content)$/i.test(String(key || ''))
    }

    /** Strip thought text and command args from an event view before export. */
    function sanitizeExportEvent(event) {
      const input = obj(event)
      const view = input.__agvView === true ? input : toEventView(input)
      if (view.type === 'thought') {
        return { seq: numberOrNull(view.seq), t: numberOrNull(view.t), type: 'thought', withheld: true }
      }
      const out = {}
      for (const field of EXPORT_EVENT_FIELDS) {
        if (view[field] === undefined || view[field] === null) continue
        if (field === 'text' && view.type !== 'message') continue
        out[field] = field === 'text' ? safeText(view[field]) : view[field]
      }
      if (view.type === 'tool') {
        // Accept both the route envelope view and a raw normalized frame.
        const nested = obj(input.tool)
        const tool = Object.keys(nested).length > 0 ? nested : obj(view.tool)
        const clean = {
          callId: text(tool.callId) || text(view.callId),
          name: text(tool.name) || text(view.name),
          kind: text(tool.kind) || text(view.kind),
          title: safeText(tool.title) || safeText(view.title),
          status: text(tool.status) || text(view.status),
          inputBytes: numberOrNull(tool.inputBytes),
          outputBytes: numberOrNull(tool.outputBytes),
          file: tool.file ? { path: safeText(obj(tool.file).path), bytes: numberOrNull(obj(tool.file).bytes) } : null
        }
        out.tool = clean
      }
      return out
    }

    function sanitizeExportRun(run) {
      const info = obj(run)
      return {
        runId: text(info.runId),
        title: safeText(info.title),
        status: text(info.status),
        mode: safeText(info.mode),
        model: safeText(info.model),
        usage: info.usage === null || info.usage === undefined ? null : {
          used: numberOrNull(obj(info.usage).used),
          size: numberOrNull(obj(info.usage).size)
        },
        counters: {
          toolCalls: num(obj(info.counters).toolCalls, 0),
          messages: num(obj(info.counters).messages, 0),
          thoughts: num(obj(info.counters).thoughts, 0)
        },
        createdAt: timestampOrNull(info.createdAt),
        endedAt: timestampOrNull(info.endedAt),
        lastSeq: numberOrNull(info.lastSeq)
      }
    }

    function exportFilename(run, format, nowMs) {
      const id = text(obj(run).runId).replace(/[^a-zA-Z0-9_-]/g, '').slice(-16) || 'run'
      const stamp = new Date(num(nowMs, Date.now())).toISOString().replace(/[:.]/g, '-').slice(0, 19)
      return `antigravity-${id}-${stamp}.${format === 'md' ? 'md' : 'json'}`
    }

    /**
     * Build the export payload. Returns `{ filename, mime, content }`; the
     * download step is separate so this stays testable without a DOM.
     */
    function buildRunExport(input) {
      const options = obj(input)
      const format = text(options.format, 'json').toLowerCase() === 'md' ? 'md' : 'json'
      const run = sanitizeExportRun(options.run)
      const events = arr(options.events).map(sanitizeExportEvent)
      const now = num(options.now, Date.now())
      const filename = exportFilename(run, format, now)
      const tools = upsertToolCalls(arr(options.events)).map((tool) => ({
        callId: text(tool.callId),
        name: text(tool.name),
        kind: text(tool.kind),
        title: safeText(tool.title),
        status: text(tool.status),
        inputBytes: numberOrNull(tool.inputBytes),
        outputBytes: numberOrNull(tool.outputBytes)
      }))
      const messages = buildMessageBlocks(arr(options.events), { showThoughts: false })
        .filter((block) => block.kind === 'message')
        .map((block) => safeText(block.text))
      const thoughtCount = events.filter((event) => event.type === 'thought').length
      if (format === 'json') {
        return {
          filename,
          mime: 'application/json',
          content: JSON.stringify(
            {
              schema: 'dsh-antigravity-run/1',
              exportedAt: now,
              note: t('export.note'),
              run,
              summary: { tools: tools.length, messages: messages.length, thoughtEvents: thoughtCount },
              events
            },
            null,
            2
          )
        }
      }
      const lines = [
        `# ${t('export.title')}`,
        '',
        `- ${t('export.generatedAt')}: ${new Date(now).toISOString()}`,
        `- ${t('export.runId')}: ${run.runId || t('time.none')}`,
        `- ${t('export.status')}: ${runStatusLabel(run.status)}`,
        `- ${t('export.model')}: ${run.model || t('time.none')}`,
        `- ${t('export.mode')}: ${run.mode || t('time.none')}`,
        `- ${t('export.startedAt')}: ${run.createdAt === null ? t('time.none') : new Date(run.createdAt).toISOString()}`,
        `- ${t('export.endedAt')}: ${run.endedAt === null ? t('time.none') : new Date(run.endedAt).toISOString()}`,
        `- ${t('export.duration')}: ${
          run.createdAt === null ? t('time.none') : formatDuration((run.endedAt === null ? now : run.endedAt) - run.createdAt)
        }`,
        `- ${t('export.usage')}: ${
          run.usage === null || run.usage.used === null || run.usage.size === null
            ? t('time.none')
            : `${run.usage.used} / ${run.usage.size}`
        }`,
        `- ${t('export.counters')}: ${run.counters.toolCalls} / ${run.counters.messages} / ${run.counters.thoughts}`,
        '',
        `## ${t('export.tools')}`,
        ''
      ]
      if (tools.length === 0) lines.push(t('export.noTools'))
      for (const tool of tools) {
        lines.push(
          `- ${tool.title || tool.name || t('toolRow.fallback')} · ${kindMeta(tool.kind).label} · ${toolStatusLabel(
            tool.status
          )}${tool.callId ? ` · ${tool.callId}` : ''}`
        )
      }
      lines.push('', `## ${t('export.messages')}`, '')
      if (messages.length === 0) lines.push(t('export.noMessages'))
      for (const message of messages) lines.push(message, '')
      lines.push('', `## ${t('export.thoughts')}`, '')
      lines.push(thoughtCount === 0 ? t('export.noThoughts') : t('export.thoughtCount', { count: thoughtCount }))
      lines.push('', `> ${t('export.note')}`, '')
      return { filename, mime: 'text/markdown', content: lines.join('\n') }
    }

    /** Blob download. Missing DOM/Blob is reported, never thrown (O-18). */
    function downloadTextFile(doc, payload) {
      const file = obj(payload)
      try {
        if (typeof doc === 'undefined' || !doc || typeof Blob !== 'function') return false
        if (typeof doc.createElement !== 'function') return false
        const blob = new Blob([text(file.content)], { type: text(file.mime, 'application/octet-stream') })
        const href = typeof URL !== 'undefined' && URL && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(blob)
          : ''
        if (!href) return false
        const anchor = doc.createElement('a')
        anchor.href = href
        anchor.download = text(file.filename, 'antigravity-run.json')
        anchor.style.display = 'none'
        const host = (doc.body && typeof doc.body.appendChild === 'function' && doc.body) || null
        if (!host) {
          if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(href)
          return false
        }
        host.appendChild(anchor)
        anchor.click()
        if (anchor.parentNode) anchor.parentNode.removeChild(anchor)
        if (typeof setTimeout === 'function') setTimeout(() => URL.revokeObjectURL(href), 0)
        else URL.revokeObjectURL(href)
        return true
      } catch {
        return false
      }
    }

    /* ------------------------------------------------------------------ *
     * O-14：面板未打开也要看到的失败提示（`shell.overlay`）。
     * ------------------------------------------------------------------ */
    function FailureToast(props) {
      const input = obj(props)
      const [snapshot, setSnapshot] = React.useState(() => ({ runs: [], now: Date.now() }))
      const [toasts, setToasts] = React.useState(() => [])
      const [more, setMore] = React.useState(0)
      const [dismissed, setDismissed] = React.useState(() => new Set())
      const announced = React.useRef(new Set())
      const openPanelFor = React.useCallback(
        (runId) => {
          selectionBus.focus(runId)
          if (typeof input.agvOpenPanel === 'function') input.agvOpenPanel(runId)
        },
        [input.agvOpenPanel]
      )

      React.useEffect(() => {
        let cancelled = false
        let timer = null
        const controller = new AbortController()
        const tick = async () => {
          if (cancelled) return
          let delay = POLL_IDLE_MS
          try {
            const body = obj(await getJson(buildUrl(`${ROUTE_BASE}/runs`), controller.signal))
            if (cancelled) return
            const runs = arr(body.runs).filter((run) => run && typeof run === 'object')
            setSnapshot({ runs, now: Date.now() })
            delay = computePollDelayMs({ hasActiveRun: runs.some(isRunActive), hidden: isHidden() })
          } catch {
            if (cancelled) return
            delay = computePollDelayMs({ hasActiveRun: false, hidden: isHidden() })
          }
          if (!cancelled) timer = setTimeout(tick, delay)
        }
        tick()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          try {
            controller.abort()
          } catch {
            /* 忽略 */
          }
        }
      }, [])

      // Announce each failed run exactly once per page session — inside an
      // effect, so a StrictMode double render cannot swallow the toast.
      React.useEffect(() => {
        const model = collectFailureToasts(arr(snapshot.runs), announced.current)
        setMore(model.more)
        if (model.toasts.length === 0) return
        for (const toast of model.toasts) announced.current.add(toast.runId)
        setToasts((prev) => [...prev, ...model.toasts].slice(-TOAST_LIMIT))
      }, [snapshot.runs])

      const visible = toasts.filter((toast) => !dismissed.has(toast.runId))
      if (visible.length === 0) return null

      const dismiss = (runId) => {
        setDismissed((prev) => new Set([...prev, runId]))
        setToasts((prev) => prev.filter((toast) => toast.runId !== runId))
      }

      return h(
        'div',
        { className: 'agv-toasts', role: 'region', 'aria-label': t('toast.groupAria', { count: visible.length }) },
        visible.map((toast) =>
          h(
            'div',
            { className: 'agv-toast', role: 'alert', key: toast.runId },
            h('div', { className: 'agv-toast-t' }, t('toast.title')),
            h(
              'div',
              { className: 'agv-toast-b' },
              t('toast.body', { title: toast.title, reason: toast.reason })
            ),
            h(
              'div',
              { className: 'agv-toast-a' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'agv-btn',
                  onClick: () => {
                    openPanelFor(toast.runId)
                    dismiss(toast.runId)
                  }
                },
                t('toast.open')
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'agv-btn',
                  onClick: () => dismiss(toast.runId)
                },
                t('toast.dismiss')
              )
            )
          )
        ),
        more > 0 ? h('div', { className: 'agv-toast-more' }, t('toast.more', { count: more })) : null
      )
    }

    /* ------------------------------------------------------------------ *
     * 主面板：全部状态集中在一个 useState；轮询 / SSE / 配额 / 取消在 effect 里。
     * O-15 起主面板退化为详情，运行清单是独立整页（也可在面板内切换）。
     * ------------------------------------------------------------------ */
    function makePanelState() {
      return {
        phase: 'loading',
        runs: [],
        activeRunId: null,
        events: {},
        gap: {},
        dropped: {},
        pollError: null,
        quota: null,
        quotaError: null,
        showThoughts: false,
        expandedTools: {},
        cancelOpen: false,
        cancelBusy: false,
        cancelError: null,
        notice: '',
        view: 'detail',
        transportNotice: '',
        reloadTick: 0
      }
    }

    function Panel(props) {
      const input = obj(props)
      const [state, setState] = React.useState(makePanelState)
      const [now, setNow] = React.useState(() => Date.now())
      const [visible, setVisible] = React.useState(() => !isHidden())
      const [, setLocaleVersion] = React.useState(() => currentLocale())
      const seqRef = React.useRef({})
      const sseDisabledRef = React.useRef({})
      const page = obj(state)
      const activeRunId = text(page.activeRunId)
      const reloadTick = num(page.reloadTick)
      const runs = arr(page.runs)
      const activeRun = runs.find((run) => text(obj(run).runId) === activeRunId) || null
      const decision = transportDecision({
        hasEventSource: hasEventSource(),
        loopback: isLoopbackHost(browserHost()),
        disabled: Boolean(activeRunId) && sseDisabledRef.current[activeRunId] === true,
        runActive: activeRun ? isRunActive(activeRun) : true
      })
      const transportMode = decision.mode

      React.useEffect(() => {
        syncLocale(input.agvContext)
        setLocaleVersion(currentLocale())
        return watchLocale(input.agvContext, (next) => setLocaleVersion(next))
      }, [])

      React.useEffect(() => {
        if (typeof document === 'undefined' || !document || typeof document.addEventListener !== 'function') {
          return undefined
        }
        const onChange = () => setVisible(!isHidden())
        document.addEventListener('visibilitychange', onChange)
        return () => document.removeEventListener('visibilitychange', onChange)
      }, [])

      React.useEffect(() => {
        if (visible !== true) return undefined
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
      }, [visible])

      React.useEffect(() => {
        setState((prev) => ({ ...prev, cancelOpen: false, cancelError: null }))
      }, [activeRunId])

      // 提示点「查看该运行」时直达：总线把 runId 交给已挂载的面板。
      React.useEffect(() => {
        const select = (runId) => {
          if (!text(runId)) return
          setState((prev) => ({
            ...prev,
            activeRunId: text(runId),
            view: 'detail',
            cancelOpen: false,
            cancelError: null,
            notice: ''
          }))
        }
        const unsubscribe = selectionBus.subscribe(select)
        const pending = selectionBus.consume()
        if (pending) select(pending)
        return unsubscribe
      }, [])

      /** 两条通道共用：推进游标 + 按 seq 去重合并 + 用 run 摘要覆盖标签页。 */
      const applyEventBatch = (runId, batch) => {
        const id = text(runId)
        if (!id) return 0
        const events = arr(obj(batch).events)
        const payload = obj(batch)
        seqRef.current[id] = advanceCursor(seqRef.current, id, events)
        const lastSeq = numberOrNull(payload.lastSeq)
        if (lastSeq !== null && lastSeq > num(seqRef.current[id], 0)) seqRef.current[id] = lastSeq
        const gapFlag = payload.gap === true || num(payload.dropped, 0) > 0
        setState((prev) => {
          const previous = arr(obj(prev.events)[id])
          const merged = mergeBatch(previous, events)
          return {
            ...prev,
            events: { ...obj(prev.events), [id]: merged },
            runs: payload.run ? replaceRun(prev.runs, payload.run) : prev.runs,
            gap: { ...obj(prev.gap), [id]: gapFlag },
            dropped: { ...obj(prev.dropped), [id]: num(payload.dropped, 0) },
            pollError: null
          }
        })
        return num(seqRef.current[id], 0)
      }

      // 运行列表 + 当前 run 的事件增量：一次 tick 内串行，结束后按活跃/空闲/隐藏排下一拍。
      React.useEffect(() => {
        let cancelled = false
        let timer = null
        const controller = new AbortController()

        const schedule = (delay) => {
          if (cancelled) return
          timer = setTimeout(tick, delay)
        }

        const tick = async () => {
          if (cancelled) return
          let hasActive = false
          let delay = POLL_IDLE_MS
          try {
            const runsBody = obj(await getJson(buildUrl(`${ROUTE_BASE}/runs`), controller.signal))
            if (cancelled) return
            if (runsBody.ok === false) throw new Error(text(runsBody.message, t('poll.readRuns')))
            const runs = arr(runsBody.runs).filter((run) => run && typeof run === 'object')
            hasActive = runs.some(isRunActive)
            const selected = chooseRunId(runs, activeRunId)
            const selectedRun = runs.find((run) => text(obj(run).runId) === selected) || null

            setState((prev) => ({
              ...prev,
              phase: 'ready',
              runs,
              activeRunId: selected,
              pollError: null
            }))

            // SSE 通道负责事件；轮询只保留列表/状态，避免双份流量。
            if (selected && transportMode !== 'sse') {
              const after = num(seqRef.current[selected], 0)
              const body = obj(
                await getJson(
                  buildUrl(`${ROUTE_BASE}/runs/${encodeURIComponent(selected)}`, { after }),
                  controller.signal
                )
              )
              if (cancelled) return
              if (body.ok === false) throw new Error(text(body.message, t('poll.readEvents')))
              applyEventBatch(selected, {
                events: body.events,
                run: body.run,
                gap: body.gap,
                dropped: body.dropped,
                lastSeq: body.lastSeq
              })
              hasActive = hasActive || isRunActive(body.run) || isRunActive(selectedRun)
            } else if (selectedRun) {
              hasActive = hasActive || isRunActive(selectedRun)
            }
            delay = computePollDelayMs({ hasActiveRun: hasActive, hidden: isHidden() })
          } catch (error) {
            if (cancelled) return
            const message = text(error && error.message, t('poll.failed'))
            setState((prev) => ({
              ...prev,
              phase: arr(prev.runs).length > 0 ? 'ready' : 'error',
              pollError: message
            }))
            delay = computePollDelayMs({ hasActiveRun: true, hidden: isHidden() })
          }
          schedule(delay)
        }

        tick()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          try {
            controller.abort()
          } catch {
            /* 忽略 */
          }
        }
      }, [activeRunId, reloadTick, visible, transportMode])

      // O-13：SSE 优先。隐藏时主动断开（省连接），回到前台按 after=游标续接。
      React.useEffect(() => {
        if (transportMode !== 'sse' || !activeRunId || visible !== true) return undefined
        let cancelled = false
        // Coalesce single-event frames into one render per ~100ms window.
        let pending = []
        let flushTimer = null
        const flush = () => {
          if (pending.length === 0) return
          const events = pending
          pending = []
          applyEventBatch(activeRunId, { events, gap: false, dropped: 0, lastSeq: null })
        }
        const scheduleFlush = () => {
          if (flushTimer !== null) return
          flushTimer = setTimeout(() => {
            flushTimer = null
            if (!cancelled) flush()
          }, 100)
          if (flushTimer && typeof flushTimer.unref === 'function') flushTimer.unref()
        }
        const transport = createSseTransport({
          EventSourceImpl: hasEventSource() ? EventSource : null,
          urlFor: (after) =>
            buildUrl(`${ROUTE_BASE}/runs/${encodeURIComponent(activeRunId)}/events`, { after }),
          after: num(seqRef.current[activeRunId], 0),
          maxFailures: SSE_FAILURE_LIMIT,
          onFrame: (frame) => {
            if (cancelled) return
            const events = arr(obj(frame).events)
            if (events.length > 0) {
              pending.push(...events)
              scheduleFlush()
            }
            if (obj(frame).gap === true) {
              flush()
              applyEventBatch(activeRunId, { events: [], gap: true, dropped: obj(frame).dropped, lastSeq: null })
            }
            if (obj(frame).run) {
              flush()
              applyEventBatch(activeRunId, { events: [], run: obj(frame).run, gap: false, dropped: 0, lastSeq: null })
            }
          },
          onFallback: ({ reason, after }) => {
            if (cancelled) return
            // 降级后不再回切：来回抖动比稳定轮询更糟。
            sseDisabledRef.current[activeRunId] = true
            setState((prev) => ({
              ...prev,
              transportNotice: t('transport.fallbackNotice', { after }),
              reloadTick: num(prev.reloadTick) + 1
            }))
            if (reason === 'parse' || reason === 'error') {
              setState((prev) => ({ ...prev, pollError: null }))
            }
          }
        })
        return () => {
          cancelled = true
          if (flushTimer !== null) clearTimeout(flushTimer)
          flushTimer = null
          flush()
          transport.close()
        }
      }, [activeRunId, transportMode, visible, reloadTick])

      // 配额：宿主侧 TTL 300s；面板按 60s 拉一次，隐藏时暂停。
      React.useEffect(() => {
        let cancelled = false
        const controller = new AbortController()
        const load = async () => {
          try {
            const body = obj(await getJson(buildUrl(`${ROUTE_BASE}/quota`), controller.signal))
            if (cancelled) return
            // The quota route answers HTTP 200 with `ok:false` when the sample is
            // unauth/error; that is still a valid payload (the panel shows —).
            setState((prev) => ({ ...prev, quota: body, quotaError: null }))
          } catch (error) {
            if (cancelled) return
            setState((prev) => ({
              ...prev,
              quota: null,
              quotaError: text(error && error.message, t('quota.health.error'))
            }))
          }
        }
        load()
        const timer = setInterval(() => {
          if (!isHidden()) load()
        }, QUOTA_POLL_MS)
        return () => {
          cancelled = true
          clearInterval(timer)
          try {
            controller.abort()
          } catch {
            /* 忽略 */
          }
        }
      }, [reloadTick, visible])

      const activeEvents = arr(obj(page.events)[activeRunId])
      const toolRows = upsertToolCalls(activeEvents)
      const blocks = buildMessageBlocks(activeEvents, { showThoughts: page.showThoughts === true })
      const gap = obj(page.gap)[activeRunId] === true
      const dropped = num(obj(page.dropped)[activeRunId], 0)
      const notices = collectNotices(activeEvents)
      const canCancel = Boolean(activeRun) && isRunActive(activeRun)
      const expandedTools = obj(page.expandedTools)
      const view = page.view === 'list' ? 'list' : 'detail'

      const refresh = () =>
        setState((prev) => ({
          ...prev,
          reloadTick: num(prev.reloadTick) + 1,
          cancelOpen: false,
          cancelError: null,
          notice: ''
        }))

      const selectRun = (id) => {
        if (!text(id)) return
        setState((prev) => ({ ...prev, activeRunId: text(id), cancelOpen: false, notice: '' }))
      }

      const openRunFromList = (id) => {
        selectRun(id)
        setState((prev) => ({ ...prev, view: 'detail' }))
      }

      const showView = (next) =>
        setState((prev) => ({ ...prev, view: next === 'list' ? 'list' : 'detail' }))

      const openRunsPage = () => {
        if (input.agvHasRunsPage === true && typeof input.agvOpenRunsPage === 'function') {
          try {
            input.agvOpenRunsPage()
            return
          } catch {
            /* 宿主整页不可用：退回面板内清单 */
          }
        }
        showView('list')
      }

      const toggleThoughts = () =>
        setState((prev) => ({ ...prev, showThoughts: prev.showThoughts !== true }))

      const toggleTool = (key) => {
        if (!text(key)) return
        setState((prev) => {
          const expandedToolsNext = { ...obj(prev.expandedTools) }
          expandedToolsNext[key] = expandedToolsNext[key] !== true
          return { ...prev, expandedTools: expandedToolsNext }
        })
      }

      const doExport = (format) => {
        if (!activeRun) return
        let payload = null
        try {
          payload = buildRunExport({
            run: activeRun,
            events: activeEvents,
            format,
            now: Date.now()
          })
          const ok = downloadTextFile(typeof document === 'undefined' ? null : document, payload)
          setState((prev) => ({
            ...prev,
            notice: ok ? t('export.done', { filename: payload.filename }) : t('export.unsupported')
          }))
        } catch (error) {
          setState((prev) => ({
            ...prev,
            notice: t('export.failed', { message: text(error && error.message, t('export.error')) })
          }))
        }
      }

      const askCancel = () => setState((prev) => ({ ...prev, cancelOpen: true, cancelError: null }))

      const dismissCancel = () => setState((prev) => ({ ...prev, cancelOpen: false, cancelError: null }))

      const confirmCancel = async () => {
        const runId = text(page.activeRunId)
        if (!runId) return
        setState((prev) => ({ ...prev, cancelBusy: true, cancelError: null }))
        try {
          const response = await fetch(buildUrl(`${ROUTE_BASE}/runs/${encodeURIComponent(runId)}/cancel`), {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'X-DSH-Action': 'cancel' },
            body: '{}',
            cache: 'no-store'
          })
          let body = null
          try {
            body = await response.json()
          } catch {
            body = null
          }
          const payload = obj(body)
          if (!response.ok || payload.ok === false) {
            setState((prev) => ({
              ...prev,
              cancelBusy: false,
              cancelError: text(payload.message, t('cancel.failedHttp', { status: response.status }))
            }))
            return
          }
          setState((prev) => ({
            ...prev,
            cancelBusy: false,
            cancelOpen: false,
            notice: payload.accepted === false ? t('cancel.notAccepted') : t('cancel.requested'),
            runs: arr(prev.runs).map((run) =>
              text(obj(run).runId) === runId && isRunActive(run)
                ? { ...obj(run), status: 'cancelling' }
                : run
            ),
            reloadTick: num(prev.reloadTick) + 1
          }))
        } catch (error) {
          setState((prev) => ({
            ...prev,
            cancelBusy: false,
            cancelError: text(error && error.message, t('cancel.failed'))
          }))
        }
      }

      const renderListBody = () => {
        if (page.phase === 'loading') {
          return h(StateBox, { title: t('state.loading.title'), hint: t('state.loading.hint') })
        }
        if (page.phase === 'error') {
          return h(StateBox, {
            title: t('state.error.title'),
            hint: text(page.pollError, t('state.error.hint')),
            actions: [h('button', { key: 'retry', type: 'button', className: 'agv-btn', onClick: refresh }, t('state.retry'))]
          })
        }
        if (runs.length === 0) {
          return h(StateBox, { title: t('state.empty.title'), hint: t('state.empty.hint') })
        }
        return h(
          'div',
          { className: 'agv-listpage' },
          h(
            'div',
            { className: 'agv-sechead' },
            h('span', null, t('list.count', { count: runs.length })),
            h('span', { className: 'agv-hint' }, t('list.detail.hint'))
          ),
          h(RunListTable, { runs, activeRunId, now, onSelect: openRunFromList })
        )
      }

      const renderDetailBody = () => {
        if (page.phase === 'loading') {
          return h(StateBox, { title: t('state.loading.title'), hint: t('state.loading.hint') })
        }
        if (page.phase === 'error') {
          return h(StateBox, {
            title: t('state.error.title'),
            hint: text(page.pollError, t('state.error.hint')),
            actions: [h('button', { key: 'retry', type: 'button', className: 'agv-btn', onClick: refresh }, t('state.retry'))]
          })
        }
        if (runs.length === 0) {
          return h(StateBox, { title: t('state.empty.title'), hint: t('state.empty.hint') })
        }
        if (!activeRun) {
          return h(StateBox, {
            title: t('state.select.title'),
            hint: t('state.select.hint'),
            actions: [h('button', { key: 'list', type: 'button', className: 'agv-btn', onClick: openRunsPage }, t('panel.view.list'))]
          })
        }
        return h(
          'div',
          { className: 'agv-grid' },
          h(
            'section',
            { className: 'agv-col', 'aria-label': t('tools.aria') },
            h(
              'div',
              { className: 'agv-sechead' },
              h('span', null, t('tools.title', { count: toolRows.length })),
              gap
                ? h(
                    'span',
                    { className: 'agv-v', 'data-tone': 'warn' },
                    dropped ? t('tools.gap', { count: dropped }) : t('tools.gapSome')
                  )
                : null
            ),
            toolRows.length === 0
              ? h('div', { className: 'agv-empty' }, t('tools.empty'))
              : h(
                  'div',
                  { className: 'agv-tools' },
                  toolRows.map((tool, index) =>
                    h(ToolRow, {
                      key: tool.key || `tool-${index}`,
                      rowKey: tool.key || `tool-${index}`,
                      tool,
                      open: expandedTools[tool.key] === true,
                      onToggle: toggleTool
                    })
                  )
                ),
            notices.length > 0
              ? h('div', { className: 'agv-hint' }, t('events.hint', { items: notices.join(t('time.listSep')) }))
              : null
          ),
          h(
            'section',
            { className: 'agv-col', 'aria-label': t('messages.aria') },
            h('div', { className: 'agv-sechead' }, h('span', null, t('messages.title', { count: blocks.length }))),
            h(MessageStream, {
              blocks,
              emptyText: activeEvents.length === 0 ? t('messages.waiting') : t('messages.empty')
            }),
            page.showThoughts !== true ? h('div', { className: 'agv-hint' }, t('messages.hint')) : null
          )
        )
      }

      let body
      try {
        body = view === 'list' ? renderListBody() : renderDetailBody()
      } catch (error) {
        body = h(StateBox, {
          title: t('state.crash.title'),
          hint: text(error && error.message, t('state.crash.hint')),
          actions: [
            h('button', { key: 'retry-crash', type: 'button', className: 'agv-btn', onClick: refresh }, t('state.retry'))
          ]
        })
      }

      const transportLabel =
        transportMode === 'sse'
          ? t('transport.sseOpen')
          : t('transport.poll', {
              reason: t(decision.reason || 'transport.pollConnecting')
            })

      return h(
        'div',
        { className: 'agv-root', role: 'region', 'aria-label': t('panel.aria') },
        h(
          'header',
          { className: 'agv-head' },
          h(
            'div',
            null,
            h(
              'div',
              { className: 'agv-h1' },
              t('panel.brand'),
              h('span', { className: 'agv-h2' }, ` · ${t('panel.subtitle')}`)
            ),
            h('div', { className: 'agv-sub' }, t('panel.sub'))
          ),
          h(
            'div',
            { className: 'agv-actions', role: 'group', 'aria-label': t('panel.view.aria') },
            h(
              'button',
              {
                type: 'button',
                className: 'agv-btn',
                'data-on': view === 'list' ? 'true' : 'false',
                'aria-pressed': view === 'list' ? 'true' : 'false',
                onClick: openRunsPage
              },
              t('panel.view.list')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'agv-btn',
                'data-on': view === 'detail' ? 'true' : 'false',
                'aria-pressed': view === 'detail' ? 'true' : 'false',
                onClick: () => showView('detail')
              },
              t('panel.view.detail')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'agv-btn',
                'data-on': page.showThoughts === true ? 'true' : 'false',
                'aria-pressed': page.showThoughts === true ? 'true' : 'false',
                onClick: toggleThoughts
              },
              page.showThoughts === true ? t('panel.hideThoughts') : t('panel.showThoughts')
            ),
            h('button', { type: 'button', className: 'agv-btn', onClick: refresh }, t('panel.refresh')),
            h(
              'button',
              {
                type: 'button',
                className: 'agv-btn',
                disabled: !activeRun,
                onClick: () => doExport('json')
              },
              t('export.json')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'agv-btn',
                disabled: !activeRun,
                onClick: () => doExport('md')
              },
              t('export.md')
            )
          )
        ),
        activeRun
          ? h(
              'div',
              { className: 'agv-statusrow' },
              h(StatusBar, { run: activeRun, now }),
              h(
                'div',
                { className: 'agv-cancel' },
                canCancel
                  ? page.cancelOpen === true
                    ? h(
                        'div',
                        { className: 'agv-confirm', role: 'group', 'aria-label': t('cancel.aria') },
                        h('span', { className: 'agv-confirm-q' }, t('cancel.ask')),
                        h(
                          'button',
                          { type: 'button', className: 'agv-btn', disabled: page.cancelBusy === true, onClick: dismissCancel },
                          t('cancel.back')
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'agv-btn',
                            'data-danger': 'true',
                            disabled: page.cancelBusy === true,
                            onClick: confirmCancel
                          },
                          page.cancelBusy === true ? t('cancel.busy') : t('cancel.confirm')
                        )
                      )
                    : h(
                        'button',
                        { type: 'button', className: 'agv-btn', 'data-danger': 'true', onClick: askCancel },
                        t('cancel.run')
                      )
                  : h('span', { className: 'agv-hint' }, t('detail.ending', { status: runStatusLabel(activeRun.status) })),
                page.cancelError ? h('div', { className: 'agv-error', role: 'alert' }, text(page.cancelError)) : null
              )
            )
          : null,
        h(QuotaBar, { quota: page.quota, quotaError: page.quotaError, now }),
        h(RunTabs, { runs, activeRunId, onSelect: selectRun }),
        body,
        text(page.transportNotice)
          ? h('div', { className: 'agv-notice', role: 'status' }, text(page.transportNotice))
          : null,
        text(page.notice) ? h('div', { className: 'agv-notice', role: 'status' }, text(page.notice)) : null,
        h(
          'footer',
          { className: 'agv-foot' },
          h(
            'span',
            null,
            t('foot.poll', { active: POLL_ACTIVE_MS, idle: POLL_IDLE_MS, hidden: POLL_HIDDEN_MS })
          ),
          h('span', { 'aria-label': t('transport.aria') }, transportLabel),
          h('span', null, t('foot.dedupe')),
          text(page.pollError)
            ? h('span', { className: 'agv-error' }, t('foot.pollError', { message: text(page.pollError) }))
            : null
        )
      )
    }

    /** Poll `/runs` for hosts without `shell.overlay` and mount one DOM card. */
    function createDomFailureToasts(doc, options) {
      const opts = obj(options)
      const onOpen = typeof opts.onOpen === 'function' ? opts.onOpen : () => undefined
      if (!doc || typeof doc.createElement !== 'function') return () => undefined
      let disposed = false
      let timer = null
      let cardDispose = null
      const announced = new Set()
      const dismissed = new Set()

      const mount = (toast) => {
        if (cardDispose) return
        cardDispose = mountDomFailureToast(
          doc,
          { runId: toast.runId, title: toast.title, reason: toast.reason },
          {
            onOpen,
            onDismiss: () => {
              dismissed.add(toast.runId)
              if (cardDispose) cardDispose()
              cardDispose = null
            }
          }
        )
      }

      const tick = async () => {
        if (disposed) return
        try {
          const body = obj(await getJson(buildUrl(`${ROUTE_BASE}/runs`), null))
          const runs = arr(body.runs).filter((run) => run && typeof run === 'object')
          const model = collectFailureToasts(runs, announced)
          for (const toast of model.toasts) announced.add(toast.runId)
          const fresh = model.toasts.find((toast) => !dismissed.has(toast.runId))
          if (fresh) mount(fresh)
        } catch {
          /* 读不到列表就静默：面板本身会报错，弹层不该重复报 */
        }
        if (!disposed) {
          timer = setTimeout(tick, POLL_IDLE_MS)
          // Node (unit tests) must not be kept alive by this fallback loop.
          if (timer && typeof timer.unref === 'function') timer.unref()
        }
      }

      tick()
      return () => {
        disposed = true
        if (timer !== null) clearTimeout(timer)
        if (cardDispose) cardDispose()
        cardDispose = null
      }
    }

    /* ------------------------------------------------------------------ *
     * O-15：`sidebar.nav.tab` 整页清单（宿主没有该槽位时面板内清单仍可用）。
     * ------------------------------------------------------------------ */
    function RunsPage(props) {
      const input = obj(props)
      const [snapshot, setSnapshot] = React.useState(() => ({ runs: [], now: Date.now(), error: '' }))
      const [, setLocaleVersion] = React.useState(() => currentLocale())

      React.useEffect(() => {
        syncLocale(input.agvContext)
        setLocaleVersion(currentLocale())
        return watchLocale(input.agvContext, (next) => setLocaleVersion(next))
      }, [])

      React.useEffect(() => {
        let cancelled = false
        let timer = null
        const controller = new AbortController()
        const tick = async () => {
          if (cancelled) return
          let delay = POLL_IDLE_MS
          try {
            const body = obj(await getJson(buildUrl(`${ROUTE_BASE}/runs`), controller.signal))
            if (cancelled) return
            const runs = arr(body.runs).filter((run) => run && typeof run === 'object')
            setSnapshot((prev) => ({ ...prev, runs, now: Date.now(), error: '' }))
            delay = computePollDelayMs({ hasActiveRun: runs.some(isRunActive), hidden: isHidden() })
          } catch (error) {
            if (cancelled) return
            setSnapshot((prev) => ({ ...prev, error: text(error && error.message, t('poll.failed')) }))
            delay = computePollDelayMs({ hasActiveRun: false, hidden: isHidden() })
          }
          if (!cancelled) timer = setTimeout(tick, delay)
        }
        tick()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          try {
            controller.abort()
          } catch {
            /* 忽略 */
          }
        }
      }, [])

      const openRun = (runId) => {
        if (!text(runId)) return
        selectionBus.focus(runId)
        if (typeof input.agvOpenPanel === 'function') {
          input.agvOpenPanel(runId)
        }
      }

      return h(
        'div',
        { className: 'agv-root agv-page', role: 'region', 'aria-label': t('nav.page.aria') },
        h(
          'header',
          { className: 'agv-head' },
          h(
            'div',
            null,
            h('div', { className: 'agv-h1' }, t('nav.page.title')),
            h('div', { className: 'agv-sub' }, t('nav.page.sub'))
          ),
          h(
            'div',
            { className: 'agv-actions' },
            h('span', { className: 'agv-hint' }, t('list.count', { count: arr(snapshot.runs).length }))
          )
        ),
        text(snapshot.error) ? h('div', { className: 'agv-error', role: 'alert' }, text(snapshot.error)) : null,
        arr(snapshot.runs).length === 0
          ? h(StateBox, { title: t('list.empty.title'), hint: t('list.empty.hint') })
          : h(RunListTable, {
              runs: arr(snapshot.runs),
              activeRunId: '',
              now: snapshot.now,
              onSelect: openRun
            }),
        h('div', { className: 'agv-hint' }, t('foot.dedupe'))
      )
    }

    /* ------------------------------------------------------------------ *
     * P1：会话输入框左侧 chip。有运行中 run 才出现，点击打开本面板。
     * ------------------------------------------------------------------ */
    function InputChip(props) {
      const input = obj(props)
      const openPanel = typeof input.agvOpenPanel === 'function' ? input.agvOpenPanel : () => undefined
      const [snapshot, setSnapshot] = React.useState(() => ({ active: null, now: Date.now() }))
      const hasActive = Boolean(snapshot.active)

      React.useEffect(() => {
        let cancelled = false
        let timer = null
        const controller = new AbortController()
        const tick = async () => {
          if (cancelled) return
          let delay = POLL_IDLE_MS
          try {
            const body = obj(await getJson(buildUrl(`${ROUTE_BASE}/runs`), controller.signal))
            if (cancelled) return
            const runs = arr(body.runs).filter((run) => run && typeof run === 'object')
            const active = runs.find(isRunActive) || null
            setSnapshot({ active, now: Date.now() })
            delay = computePollDelayMs({ hasActiveRun: Boolean(active), hidden: isHidden() })
          } catch {
            if (cancelled) return
            setSnapshot((prev) => ({ ...prev, active: null, now: Date.now() }))
            delay = computePollDelayMs({ hasActiveRun: false, hidden: isHidden() })
          }
          if (!cancelled) timer = setTimeout(tick, delay)
        }
        tick()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          try {
            controller.abort()
          } catch {
            /* 忽略 */
          }
        }
      }, [])

      React.useEffect(() => {
        if (!hasActive) return undefined
        const timer = setInterval(() => setSnapshot((prev) => ({ ...prev, now: Date.now() })), 1000)
        return () => clearInterval(timer)
      }, [hasActive])

      if (!snapshot.active) return null
      const startedAt =
        timestampOrNull(snapshot.active.createdAt) !== null
          ? timestampOrNull(snapshot.active.createdAt)
          : timestampOrNull(snapshot.active.startedAt)
      const elapsed = startedAt === null ? t('chip.running') : formatDuration(snapshot.now - startedAt)
      return h(
        'button',
        {
          type: 'button',
          className: 'agv-chip',
          title: t('chip.title', { elapsed }),
          'aria-label': t('chip.aria', { elapsed }),
          onClick: openPanel
        },
        h('span', { className: 'agv-chip-dot', 'aria-hidden': 'true' }, '●'),
        h('span', { className: 'agv-chip-label' }, elapsed)
      )
    }

    /* ------------------------------------------------------------------ *
     * 注册：全部资源由 ctx.effect 拥有；卸载时先释放当前面板再撤注册。
     * ------------------------------------------------------------------ */
    function apply(ctx) {
      let layout = null
      try {
        if (typeof ctx.inject === 'function') {
          ctx.inject(['layout'], (scoped) => {
            layout = (scoped && scoped.layout) || null
          })
        }
      } catch {
        layout = null
      }

      const openPanel = (runId) => {
        try {
          if (text(runId)) selectionBus.focus(runId)
          if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(PANEL_ID)
        } catch {
          /* 宿主没有 layout：chip 保持可见但点击无效果 */
        }
      }

      const openRunsPage = () => {
        try {
          if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(RUNS_PAGE_ID)
        } catch {
          /* 宿主没有整页槽位：面板内清单兜底 */
        }
      }

      const releasePanelIfActive = () => {
        try {
          const info =
            layout && layout.panelInfo && typeof layout.panelInfo.getSnapshot === 'function'
              ? obj(layout.panelInfo.getSnapshot())
              : null
          if (!info) return
          const active = text(info.activePanelId)
          if ((active === PANEL_ID || active === RUNS_PAGE_ID) && typeof layout.selectPanel === 'function') {
            layout.selectPanel(null)
          }
        } catch {
          /* 忽略：卸载路径不因 layout 残缺中断 */
        }
      }

      ctx.effect(() => {
        const stops = []
        /** Returns true when the slot really exists on this Host. */
        const register = (key, options, Component) => {
          try {
            const stop = ctx.slots.inject(key, () => ctx.slots.register(options, Component))
            if (typeof stop === 'function') stops.push(stop)
            return true
          } catch {
            try {
              const stop = ctx.slots.register(options, Component)
              if (typeof stop === 'function') stops.push(stop)
              return true
            } catch {
              /* 宿主没有该槽位：少一处贡献，不影响其它注册 */
              return false
            }
          }
        }

        const offStyles = styles.insert(STYLES)
        if (typeof offStyles === 'function') stops.push(offStyles)

        syncLocale(ctx)
        const offLocale = watchLocale(ctx, () => undefined)
        if (typeof offLocale === 'function') stops.push(offLocale)

        register(
          'sidebar.panellist',
          { name: 'sidebar.panellist', id: PANEL_ID, order: PANEL_ORDER, label: labelThunk('panel.brand') },
          (owner) => h(RowIcon, owner || {})
        )
        register(
          'conversation.input.left',
          { name: 'conversation.input.left', id: PANEL_ID, order: 20, label: labelThunk('panel.brand') },
          (owner) => h(InputChip, { ...(owner || {}), agvOpenPanel: openPanel })
        )

        // O-15：整页运行清单。宿主没有这两个槽位时注册是空操作，面板内清单兜底。
        const navTabRegistered = register(
          'sidebar.nav.tab',
          { name: 'sidebar.nav.tab', id: RUNS_PAGE_ID, order: RUNS_PAGE_ORDER, label: labelThunk('nav.tab.title') },
          (owner) => h(RowIcon, owner || {})
        )
        const runsPageRegistered = register(
          'sidebar.page',
          { name: 'sidebar.page', key: RUNS_PAGE_ID },
          (owner) => h(RunsPage, { ...(owner || {}), agvContext: ctx, agvOpenPanel: openPanel })
        )

        register(
          'main',
          { name: 'main', key: PANEL_ID },
          (owner) =>
            h(Panel, {
              ...(owner || {}),
              agvContext: ctx,
              agvOpenRunsPage: openRunsPage,
              // Only offer the整页 jump when the Host really renders that page;
              // otherwise the button switches to the in-panel list instead of
              // selecting a panel id nothing renders.
              agvHasRunsPage: runsPageRegistered && navTabRegistered,
              agvOpenPanel: openPanel
            })
        )

        // O-14：失败提示必须能盖在整个壳层上，因此注册到 shell.overlay。
        const overlayRegistered = register(
          'shell.overlay',
          { name: 'shell.overlay', id: PANEL_ID, order: 40, label: labelThunk('toast.aria') },
          (owner) => h(FailureToast, { ...(owner || {}), agvOpenPanel: openPanel })
        )
        // `inject` may stay pending forever on a Host without the slot: only a
        // registration that actually landed counts as live.
        let overlayLive = overlayRegistered
        if (overlayLive) {
          try {
            if (typeof ctx.slots.entriesOfSlot === 'function') {
              overlayLive = ctx.slots
                .entriesOfSlot('shell.overlay')
                .some((entry) => text(obj(obj(entry).options).id) === PANEL_ID)
            }
          } catch {
            overlayLive = true
          }
        }
        if (!overlayLive) {
          // 最小 DOM 弹层：宿主没有 overlay 槽位时仍能看到失败摘要。
          try {
            const doc = typeof document === 'undefined' ? null : document
            const dispose = createDomFailureToasts(doc, { onOpen: openPanel })
            if (typeof dispose === 'function') stops.push(dispose)
          } catch {
            /* DOM 也缺失：放弃提示，不影响面板 */
          }
        }

        return () => {
          releasePanelIfActive()
          for (let index = stops.length - 1; index >= 0; index -= 1) {
            try {
              stops[index]()
            } catch {
              /* 忽略 */
            }
          }
          styles.dispose()
        }
      })
    }

    exports.apply = apply
    exports.inject = ['slots']
    exports.name = PLUGIN_ID
    exports.computePollDelayMs = computePollDelayMs
    exports.__test = {
      computePollDelayMs,
      chooseRunId,
      mergeRunEvents,
      upsertToolCalls,
      buildMessageBlocks,
      formatQuotaPercent,
      formatBytes,
      formatDuration,
      formatCountdown,
      quotaRows,
      modeWarning,
      describeRedactions,
      // O-19 / O-15 / O-14 / O-18 / O-13 surfaces, all pure enough to test.
      messages: MESSAGES,
      locales: SUPPORTED_LOCALES,
      defaultLocale: DEFAULT_LOCALE,
      translate,
      normalizeLocale,
      pickLocale,
      currentLocale,
      setLocale,
      t,
      isLoopbackHost,
      transportDecision,
      advanceCursor,
      mergeBatch,
      parseSsePayload,
      createSseTransport,
      createRunSelectionBus,
      runTitle,
      runElapsedText,
      runUsageText,
      collectFailureToasts,
      mountDomFailureToast,
      sanitizeExportEvent,
      sanitizeExportRun,
      buildRunExport,
      exportFilename,
      components: {
        StatusBar,
        QuotaBar,
        ToolRow,
        MessageStream,
        RunTabs,
        StateBox,
        RunListTable,
        FailureToast,
        RunsPage,
        Panel
      }
    }
    return module.exports
  }
})
