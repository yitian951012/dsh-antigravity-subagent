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
    const PANEL_LABEL = '反重力'
    const ROUTE_BASE = '/antigravity'
    const POLL_ACTIVE_MS = 400
    const POLL_IDLE_MS = 3000
    const POLL_HIDDEN_MS = 15000
    const QUOTA_POLL_MS = 60000
    const MAX_VIEW_EVENTS = 4000

    const ACTIVE_RUN_STATUSES = ['starting', 'running', 'cancelling']
    const TERMINAL_TOOL_STATUSES = ['completed', 'failed', 'cancelled']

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

    const RUN_STATUS_LABEL = {
      starting: '启动中',
      running: '运行中',
      cancelling: '取消中',
      ended: '已结束',
      failed: '失败',
      cancelled: '已取消'
    }
    const RUN_STATUS_TONE = {
      starting: 'mute',
      running: 'ok',
      cancelling: 'warn',
      ended: 'mute',
      failed: 'err',
      cancelled: 'mute'
    }
    const TOOL_STATUS_LABEL = {
      pending: '待定',
      in_progress: '进行中',
      completed: '完成',
      failed: '失败',
      cancelled: '已取消'
    }
    const TOOL_STATUS_TONE = {
      pending: 'mute',
      in_progress: 'brand',
      completed: 'ok',
      failed: 'err',
      cancelled: 'mute'
    }
    const TOOL_KIND_META = {
      execute: { glyph: '▶', label: '命令', tone: 'brand' },
      read: { glyph: '▤', label: '读取', tone: 'info' },
      edit: { glyph: '✎', label: '编辑', tone: 'warn' },
      write: { glyph: '✎', label: '写入', tone: 'warn' },
      delete: { glyph: '⌫', label: '删除', tone: 'warn' },
      move: { glyph: '⇄', label: '移动', tone: 'mute' },
      search: { glyph: '⌕', label: '搜索', tone: 'info' },
      fetch: { glyph: '⇣', label: '抓取', tone: 'info' },
      think: { glyph: '✧', label: '思考', tone: 'mute' },
      task: { glyph: '▣', label: '任务', tone: 'mute' },
      other: { glyph: '•', label: '工具', tone: 'mute' }
    }
    const REDACTION_LABEL = {
      thought_withheld: '思考未下发',
      command_text: '命令文本不下发',
      command_args: '命令参数不下发',
      input_withheld: '工具输入不下发',
      output_withheld: '工具输出不下发',
      file_body: '文件正文不下发',
      content_withheld: '内容不下发',
      raw_withheld: '原始帧不下发',
      bulk_body: '大块正文不下发',
      secret_pattern: '密钥模式',
      path_normalized: '路径归一',
      path_outside_workspace: '越界路径',
      control_chars: '控制字符',
      truncated: '截断',
      detail_dropped: '细节丢弃'
    }
    const FAILURE_STAGE_LABEL = {
      AGY_NOT_FOUND: '未找到 agy 可执行文件',
      spawn_failed: '无法启动 agy',
      handshake_timeout: 'ACP 握手超时',
      protocol: 'ACP 协议错误',
      cancelled: '已取消',
      timeout: '运行超时',
      ended: '已结束'
    }

    const runStatusLabel = (status) => {
      const key = text(status)
      return Object.hasOwn(RUN_STATUS_LABEL, key) ? RUN_STATUS_LABEL[key] : (key || '未知状态')
    }
    const runStatusTone = (status) => {
      const key = text(status)
      return Object.hasOwn(RUN_STATUS_TONE, key) ? RUN_STATUS_TONE[key] : 'mute'
    }
    const toolStatusLabel = (status) => {
      const key = text(status)
      return Object.hasOwn(TOOL_STATUS_LABEL, key) ? TOOL_STATUS_LABEL[key] : (key || '未知')
    }
    const toolStatusTone = (status) => {
      const key = text(status)
      return Object.hasOwn(TOOL_STATUS_TONE, key) ? TOOL_STATUS_TONE[key] : 'mute'
    }
    const kindMeta = (kind) => {
      const key = text(kind)
      return Object.hasOwn(TOOL_KIND_META, key) ? TOOL_KIND_META[key] : TOOL_KIND_META.other
    }

    /** 只显示宿主真实下发的模式；accept-edits/auto 下不承诺 reject 生效。 */
    function modeWarning(mode) {
      const value = text(mode).trim().toLowerCase()
      if (!value || value === 'default') return ''
      if (/auto|accept|edit|write|full|yolo/.test(value)) {
        return '该模式下 permission=reject 不生效，写入未被阻断'
      }
      return ''
    }

    function failureLabel(failure) {
      const info = obj(failure)
      const stage = text(info.stage)
      const category = text(info.category)
      const label = Object.hasOwn(FAILURE_STAGE_LABEL, stage)
        ? FAILURE_STAGE_LABEL[stage]
        : Object.hasOwn(FAILURE_STAGE_LABEL, category)
          ? FAILURE_STAGE_LABEL[category]
          : (stage || category || '运行失败')
      const message = safeText(info.message)
      return message ? `${label}：${message}` : label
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
            text: '（该段思考未下发：服务端按只读策略隐藏）',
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
      if (value === null) return '—'
      return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`
    }

    function formatBytes(bytes) {
      const value = numberOrNull(bytes)
      if (value === null) return '—'
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
      return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`
    }

    function formatDuration(ms) {
      const value = numberOrNull(ms)
      if (value === null || value < 0) return '—'
      const seconds = Math.floor(value / 1000)
      if (seconds < 60) return `${seconds}s`
      const minutes = Math.floor(seconds / 60)
      const restSeconds = seconds % 60
      if (minutes < 60) return `${minutes}m ${String(restSeconds).padStart(2, '0')}s`
      const hours = Math.floor(minutes / 60)
      const restMinutes = minutes % 60
      return `${hours}h ${String(restMinutes).padStart(2, '0')}m`
    }

    function formatCountdown(ms) {
      const value = numberOrNull(ms)
      if (value === null) return '—'
      if (value <= 0) return '即将重置'
      const seconds = Math.floor(value / 1000)
      const days = Math.floor(seconds / 86400)
      const hours = Math.floor((seconds % 86400) / 3600)
      const minutes = Math.floor((seconds % 3600) / 60)
      const restSeconds = seconds % 60
      if (days > 0) return `${days}天${hours}时`
      if (hours > 0) return `${hours}时${minutes}分`
      if (minutes > 0) return `${minutes}分${restSeconds}秒`
      return `${restSeconds}秒`
    }

    function formatTime(ms) {
      const value = numberOrNull(ms)
      if (value === null) return '—'
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return '—'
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
        label: '5 小时',
        matches: (bucket) => {
          const hay = `${text(bucket.window)} ${text(bucket.id)} ${text(bucket.name)}`
          return /(^|\b)5h\b|five[\s-]*hour/i.test(hay)
        }
      },
      {
        id: 'weekly',
        label: '本周',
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
          label: window.label,
          percent: fraction === null ? '—' : formatQuotaPercent(fraction),
          fraction,
          resetAtMs,
          resetText: resetAtMs === null ? '—' : formatCountdown(resetAtMs - now)
        }
      })
    }

    function quotaHealthText(health) {
      const value = text(health, 'error')
      if (value === 'ok') return '正常'
      if (value === 'unauth') return '未登录 / 需验证'
      return '不可用'
    }

    function collectNotices(events) {
      const seen = new Set()
      const notices = []
      for (const view of arr(events)) {
        if (obj(view).type !== 'notice') continue
        let message = ''
        if (view.noticeCode === 'available_commands') {
          message = `可用命令 ${view.noticeCount === null ? '—' : view.noticeCount} 条（正文不显示）`
        } else if (view.noticeCode === 'unknown_update') {
          message = `未识别事件 ${view.updateType || '—'}（已忽略）`
        } else if (view.noticeCode === 'tool_without_call_id') {
          message = '收到无 callId 的工具事件（已忽略）'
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
        const label = Object.hasOwn(REDACTION_LABEL, why) ? REDACTION_LABEL[why] : why
        parts.push(`${label}×${hits}`)
      }
      return parts.join('、')
    }

    function describeToolInput(tool) {
      const info = obj(tool)
      if (info.command) return '命令文本未下发（只保留 argv0 / 参数个数 / 指纹）'
      const parts = []
      if (info.inputBytes !== null && info.inputBytes !== undefined) {
        parts.push(`原始参数 ${formatBytes(info.inputBytes)} 已裁剪`)
      }
      if (arr(info.inputKeys).length > 0) parts.push(`字段：${arr(info.inputKeys).join('、')}`)
      if (info.locations.length > 0) parts.push(`位置：${info.locations.join('、')}`)
      return parts.length > 0 ? parts.join(' · ') : '—'
    }

    function describeToolOutput(tool) {
      const info = obj(tool)
      if (text(info.outputText)) {
        return safeText(info.outputText) + (info.outputTruncated === true ? ' …[已截断]' : '')
      }
      if (info.outputBytes !== null && info.outputBytes !== undefined) {
        return `输出已按策略裁剪（原始 ${formatBytes(info.outputBytes)}）`
      }
      if (info.contentBytes !== null && info.contentBytes !== undefined) {
        return `内容已按策略裁剪（原始 ${formatBytes(info.contentBytes)}）`
      }
      return '—'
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
            ? '宿主鉴权拒绝：当前页面不是已登录会话'
            : `取数失败：HTTP ${response.status}`
        )
        error.status = response.status
        throw error
      }
      try {
        return await response.json()
      } catch {
        throw new Error('响应不是 JSON（路由未注册，或返回了页面）')
      }
    }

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
      '.agv-chip-label{font-variant-numeric:tabular-nums}'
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
      const elapsed = startedAt === null ? '—' : formatDuration((endedAt === null ? now : endedAt) - startedAt)
      const warning = modeWarning(run.mode)
      const failure = obj(run.failure)
      const failureText =
        text(failure.stage) || text(failure.category)
          ? failureLabel(failure)
          : status === 'failed'
            ? '运行失败（宿主未提供 stage/category）'
            : ''

      return h(
        'section',
        { className: 'agv-statebar', 'aria-label': '运行状态' },
        h(
          Field,
          {
            label: '状态',
            value: h(
              'span',
              { className: 'agv-status-inline' },
              h(Dot, { tone: runStatusTone(status) }),
              h('span', null, runStatusLabel(status))
            )
          }
        ),
        h(Field, { label: '耗时', value: elapsed }),
        h(Field, { label: '标题', value: safeText(run.title) || '（未命名运行）' }),
        h(Field, { label: '模式', value: safeText(run.mode) || '—' }),
        h(Field, {
          label: '上下文',
          value: used !== null && size !== null && size > 0 ? `${used} / ${size} · ${percent}%` : '—'
        }),
        h(Field, { label: '模型', value: safeText(run.model) || '—' }),
        warning ? h(Field, { label: '写入策略', value: warning, tone: 'warn' }) : null,
        failureText ? h(Field, { label: '失败', value: failureText, tone: 'err' }) : null
      )
    }

    function RunTabs(props) {
      const input = obj(props)
      const runs = arr(input.runs)
      const activeId = text(input.activeRunId)
      if (runs.length === 0) return null
      return h(
        'div',
        { className: 'agv-tabs', role: 'tablist', 'aria-label': '运行列表' },
        runs.map((raw) => {
          const run = obj(raw)
          const id = text(run.runId)
          const status = text(run.status, 'starting')
          const title = safeText(run.title) || (id ? `运行 ${id.slice(-8)}` : '未命名运行')
          return h(
            'button',
            {
              key: id || title,
              type: 'button',
              role: 'tab',
              className: 'agv-tab',
              'data-active': id === activeId ? 'true' : 'false',
              'aria-selected': id === activeId ? 'true' : 'false',
              title: `${title} · ${runStatusLabel(status)} · ${id || '—'}`,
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
      const title = safeText(tool.title) || safeText(tool.name) || text(tool.callId, '工具调用')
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
              detailRow('call', '调用 ID', text(tool.callId) || '—'),
              detailRow('kind', '类型 / 状态', `${kind.label} · ${toolStatusLabel(status)}`),
              tool.command
                ? detailRow(
                    'command',
                    '命令',
                    `${command.argv0 || '—'} · ${command.argc === null ? '—' : command.argc} 个参数 · 指纹 ${command.hash || '—'}`
                  )
                : null,
              tool.command
                ? detailRow('command-note', '命令文本', '未下发：只保留 argv0 / 参数个数 / 指纹')
                : null,
              tool.file
                ? detailRow(
                    'file',
                    '文件',
                    `${file.path || '—'}${numberOrNull(file.bytes) === null ? '' : ` · ${formatBytes(file.bytes)}`}`
                  )
                : null,
              arr(tool.locations).length > 0 ? detailRow('locations', '位置', arr(tool.locations).join('、')) : null,
              detailRow('input', '输入', describeToolInput(tool)),
              detailRow('output', '输出', describeToolOutput(tool)),
              redactions.length > 0 ? detailRow('redactions', '脱敏', describeRedactions(redactions)) : null
            )
          : null
      )
    }

    function MessageStream(props) {
      const input = obj(props)
      const blocks = arr(input.blocks)
      if (blocks.length === 0) {
        return h('div', { className: 'agv-empty' }, text(input.emptyText, '还没有消息。'))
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
            h('div', { className: 'agv-msg-k' }, kind === 'thought' ? '思考' : '消息'),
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
      return h(
        'section',
        { className: 'agv-quota', role: 'group', 'aria-label': 'Antigravity 配额' },
        h(
          'div',
          { className: 'agv-quota-head' },
          h('span', null, '配额'),
          h('span', { className: 'agv-quota-health', 'data-tone': healthTone }, quotaHealthText(health))
        ),
        rows.map((row) =>
          h(
            'div',
            { className: 'agv-qrow', key: row.id },
            h('span', { className: 'agv-qk' }, `${row.label}余量`),
            h('span', { className: 'agv-qv' }, row.percent),
            row.fraction === null
              ? null
              : h(
                  'span',
                  { className: 'agv-qbar', 'aria-hidden': 'true' },
                  h('span', { style: { width: `${Math.round(row.fraction * 100)}%` } })
                ),
            h('span', { className: 'agv-qreset' }, `重置 ${row.resetText}`)
          )
        ),
        h(
          'span',
          { className: 'agv-qsample' },
          `采样 ${sampledAt === null ? '—' : formatTime(sampledAt)}${errorNote ? ` · ${errorNote}` : ''}`
        )
      )
    }

    function StateBox(props) {
      const input = obj(props)
      const actions = arr(input.actions)
      return h(
        'div',
        { className: 'agv-state' },
        h('div', { className: 'agv-state-t' }, text(input.title, '暂无数据')),
        text(input.hint) ? h('div', { className: 'agv-state-h' }, safeText(input.hint)) : null,
        actions.length > 0 ? h('div', { className: 'agv-actions' }, actions) : null
      )
    }

    /* ------------------------------------------------------------------ *
     * 主面板：全部状态集中在一个 useState；轮询 / 配额 / 取消都在 effect 里。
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
        reloadTick: 0
      }
    }

    function Panel() {
      const [state, setState] = React.useState(makePanelState)
      const [now, setNow] = React.useState(() => Date.now())
      const [visible, setVisible] = React.useState(() => !isHidden())
      const seqRef = React.useRef({})
      const page = obj(state)
      const activeRunId = text(page.activeRunId)
      const reloadTick = num(page.reloadTick)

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
            if (runsBody.ok === false) throw new Error(text(runsBody.message, '读取运行列表失败'))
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

            if (selected) {
              const after = num(seqRef.current[selected], 0)
              const body = obj(
                await getJson(
                  buildUrl(`${ROUTE_BASE}/runs/${encodeURIComponent(selected)}`, { after }),
                  controller.signal
                )
              )
              if (cancelled) return
              if (body.ok === false) throw new Error(text(body.message, '读取运行事件失败'))
              const events = arr(body.events)
              const lastSeq = maxSeq(events)
              if (lastSeq !== null && lastSeq > after) seqRef.current[selected] = lastSeq
              const gapFlag = body.gap === true || num(body.dropped, 0) > 0
              setState((prev) => {
                const previous = arr(obj(prev.events)[selected])
                const merged = capEvents(mergeRunEvents(previous, events))
                return {
                  ...prev,
                  events: { ...obj(prev.events), [selected]: merged },
                  runs: replaceRun(prev.runs, body.run),
                  gap: { ...obj(prev.gap), [selected]: gapFlag },
                  dropped: { ...obj(prev.dropped), [selected]: num(body.dropped, 0) },
                  pollError: null
                }
              })
              hasActive = hasActive || isRunActive(body.run) || isRunActive(selectedRun)
            }
            delay = computePollDelayMs({ hasActiveRun: hasActive, hidden: isHidden() })
          } catch (error) {
            if (cancelled) return
            const message = text(error && error.message, '读取失败')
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
      }, [activeRunId, reloadTick, visible])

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
              quotaError: text(error && error.message, '读取配额失败')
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

      const runs = arr(page.runs)
      const activeRun = runs.find((run) => text(obj(run).runId) === activeRunId) || null
      const activeEvents = arr(obj(page.events)[activeRunId])
      const toolRows = upsertToolCalls(activeEvents)
      const blocks = buildMessageBlocks(activeEvents, { showThoughts: page.showThoughts === true })
      const gap = obj(page.gap)[activeRunId] === true
      const dropped = num(obj(page.dropped)[activeRunId], 0)
      const notices = collectNotices(activeEvents)
      const canCancel = Boolean(activeRun) && isRunActive(activeRun)
      const expandedTools = obj(page.expandedTools)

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
              cancelError: text(payload.message, `取消失败：HTTP ${response.status}`)
            }))
            return
          }
          setState((prev) => ({
            ...prev,
            cancelBusy: false,
            cancelOpen: false,
            notice: payload.accepted === false ? '宿主未接受取消请求' : '已请求取消，等待运行收尾',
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
            cancelError: text(error && error.message, '取消请求失败')
          }))
        }
      }

      const renderBody = () => {
        if (page.phase === 'loading') {
          return h(StateBox, { title: '读取运行列表…', hint: '正在向宿主读取 /antigravity/runs。' })
        }
        if (page.phase === 'error') {
          return h(StateBox, {
            title: '读取运行列表失败',
            hint: text(page.pollError, '宿主没有回应 /antigravity/runs（路由未注册或未登录）。'),
            actions: [h('button', { key: 'retry', type: 'button', className: 'agv-btn', onClick: refresh }, '重试')]
          })
        }
        if (runs.length === 0) {
          return h(StateBox, {
            title: '暂无运行',
            hint: '先用 antigravity_live 工具启动一次只读运行；事件会按 400ms / 3s / 15s 的节奏出现在这里。'
          })
        }
        if (!activeRun) {
          return h(StateBox, {
            title: '选择一次运行',
            hint: '上面的 run 标签会在新运行出现时自动切换；也可以手动点选。'
          })
        }
        return h(
          'div',
          { className: 'agv-grid' },
          h(
            'section',
            { className: 'agv-col', 'aria-label': '工具时间线' },
            h(
              'div',
              { className: 'agv-sechead' },
              h('span', null, `工具时间线 · ${toolRows.length}`),
              gap ? h('span', { className: 'agv-v', 'data-tone': 'warn' }, `事件缺口 ${dropped || '若干'} 条`) : null
            ),
            toolRows.length === 0
              ? h('div', { className: 'agv-empty' }, '这次运行还没有工具调用。')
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
              ? h(
                  'div',
                  { className: 'agv-hint' },
                  `事件提示：${notices.join('；')}`
                )
              : null
          ),
          h(
            'section',
            { className: 'agv-col', 'aria-label': '消息流' },
            h('div', { className: 'agv-sechead' }, h('span', null, `消息流 · ${blocks.length}`)),
            h(MessageStream, {
              blocks,
              emptyText: activeEvents.length === 0 ? '等待事件…' : '这次运行没有消息正文。'
            }),
            page.showThoughts !== true
              ? h(
                  'div',
                  { className: 'agv-hint' },
                  '思考默认折叠：点上方“显示思考”展开。服务端默认不下发思考正文，开启后仍可能只看到占位说明。'
                )
              : null
          )
        )
      }

      let body
      try {
        body = renderBody()
      } catch (error) {
        body = h(StateBox, {
          title: '面板数据残缺，已降级为空态',
          hint: text(error && error.message, '渲染异常被捕获，不影响其他面板；可点“刷新”重试。'),
          actions: [h('button', { key: 'retry-crash', type: 'button', className: 'agv-btn', onClick: refresh }, '重试')]
        })
      }

      return h(
        'div',
        { className: 'agv-root', role: 'region', 'aria-label': '反重力运行观测面板' },
        h(
          'header',
          { className: 'agv-head' },
          h(
            'div',
            null,
            h('div', { className: 'agv-h1' }, '反重力', h('span', { className: 'agv-h2' }, ' · 实时观测')),
            h('div', { className: 'agv-sub' }, '只读通道：不批准权限、不改模式、不写文件；唯一控制是取消。')
          ),
          h(
            'div',
            { className: 'agv-actions' },
            h(
              'button',
              {
                type: 'button',
                className: 'agv-btn',
                'data-on': page.showThoughts === true ? 'true' : 'false',
                'aria-pressed': page.showThoughts === true ? 'true' : 'false',
                onClick: toggleThoughts
              },
              page.showThoughts === true ? '隐藏思考' : '显示思考'
            ),
            h('button', { type: 'button', className: 'agv-btn', onClick: refresh }, '刷新')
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
                        { className: 'agv-confirm', role: 'group', 'aria-label': '确认取消运行' },
                        h('span', { className: 'agv-confirm-q' }, '确认取消这次运行？取消会清理对应进程树。'),
                        h('button', { type: 'button', className: 'agv-btn', disabled: page.cancelBusy === true, onClick: dismissCancel }, '返回'),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'agv-btn',
                            'data-danger': 'true',
                            disabled: page.cancelBusy === true,
                            onClick: confirmCancel
                          },
                          page.cancelBusy === true ? '取消中…' : '确认取消'
                        )
                      )
                    : h(
                        'button',
                        { type: 'button', className: 'agv-btn', 'data-danger': 'true', onClick: askCancel },
                        '取消运行'
                      )
                  : h('span', { className: 'agv-hint' }, `运行已结束：${runStatusLabel(activeRun.status)}`),
                page.cancelError ? h('div', { className: 'agv-error', role: 'alert' }, text(page.cancelError)) : null
              )
            )
          : null,
        h(QuotaBar, { quota: page.quota, quotaError: page.quotaError, now }),
        h(RunTabs, { runs, activeRunId, onSelect: selectRun }),
        body,
        text(page.notice) ? h('div', { className: 'agv-notice', role: 'status' }, text(page.notice)) : null,
        h(
          'footer',
          { className: 'agv-foot' },
          h('span', null, `轮询节奏：活跃 ${POLL_ACTIVE_MS}ms / 空闲 ${POLL_IDLE_MS}ms / 隐藏 ${POLL_HIDDEN_MS}ms`),
          h('span', null, '事件按 seq 去重、after=lastSeq 增量；工具按 callId 合并'),
          text(page.pollError) ? h('span', { className: 'agv-error' }, `轮询失败：${text(page.pollError)}`) : null
        )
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
      const elapsed = startedAt === null ? '运行中' : formatDuration(snapshot.now - startedAt)
      return h(
        'button',
        {
          type: 'button',
          className: 'agv-chip',
          title: `反重力运行中 · ${elapsed} · 点击打开面板`,
          'aria-label': `打开反重力面板（运行中 ${elapsed}）`,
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

      const openPanel = () => {
        try {
          if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(PANEL_ID)
        } catch {
          /* 宿主没有 layout：chip 保持可见但点击无效果 */
        }
      }

      const releasePanelIfActive = () => {
        try {
          const info =
            layout && layout.panelInfo && typeof layout.panelInfo.getSnapshot === 'function'
              ? obj(layout.panelInfo.getSnapshot())
              : null
          if (info && text(info.activePanelId) === PANEL_ID && typeof layout.selectPanel === 'function') {
            layout.selectPanel(null)
          }
        } catch {
          /* 忽略：卸载路径不因 layout 残缺中断 */
        }
      }

      ctx.effect(() => {
        const stops = []
        const register = (key, options, Component) => {
          try {
            const stop = ctx.slots.inject(key, () => ctx.slots.register(options, Component))
            if (typeof stop === 'function') stops.push(stop)
          } catch {
            try {
              const stop = ctx.slots.register(options, Component)
              if (typeof stop === 'function') stops.push(stop)
            } catch {
              /* 宿主没有该槽位：少一处贡献，不影响其它注册 */
            }
          }
        }

        const offStyles = styles.insert(STYLES)
        if (typeof offStyles === 'function') stops.push(offStyles)

        register(
          'sidebar.panellist',
          { name: 'sidebar.panellist', id: PANEL_ID, order: PANEL_ORDER, label: () => PANEL_LABEL },
          (owner) => h(RowIcon, owner || {})
        )
        register(
          'main',
          { name: 'main', key: PANEL_ID },
          (owner) => h(Panel, owner || {})
        )
        register(
          'conversation.input.left',
          { name: 'conversation.input.left', id: PANEL_ID, order: 20, label: () => PANEL_LABEL },
          (owner) => h(InputChip, { ...(owner || {}), agvOpenPanel: openPanel })
        )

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
      components: { StatusBar, QuotaBar, ToolRow, MessageStream, RunTabs, StateBox }
    }
    return module.exports
  }
})
