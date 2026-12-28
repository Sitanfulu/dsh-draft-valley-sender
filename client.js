// dsh-draft-valley-sender / Client half.
//
// Watches sessions that hold an unsent composer draft — every blank draft
// session ("草稿会话"), the currently viewed session, and any other existing
// session whose draft is saved in this browser's localStorage — lets the user
// put a draft in a 谷时段 auto-send queue, and when the current pricing phase
// is 谷时段 (off-peak) submits that draft through DSH's own composer input
// pipeline (`conversation.input.for(...).submit()`): references, slash
// commands and attachments go through exactly the same path as pressing Enter
// in that session. Queued session ids persist in this browser's localStorage;
// the queue is processed one message at a time and only while this page is open.
//
// Peak / off-peak rules come from the Host RPC channel (which reads the
// dsh-cost-meter ledger's global schedule). Nothing is dispatched until a rule
// has been read successfully; if the rule cannot be read or cost-meter has
// peak pricing switched off, the queue is paused and the panel says so.

window.__ModuleLoader__.load({
  id: 'dsh-draft-valley-sender',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'draft-valley-sender'
    const SOURCE = 'draftValleySender'
    const CHANNEL = '/draft-valley-sender'
    const STORAGE_KEY = 'dsh.draft-valley-sender.v1'
    const TICK_MS = 5000
    const RULE_REFRESH_MS = 60000
    const RULE_RETRY_MS = 15000
    const RULE_RPC_TIMEOUT_MS = 8000
    const SETTLE_GRACE_MS = 1500
    const SEND_TIMEOUT_MS = 180000
    const RESULT_VISIBLE_MS = 12000
    const ORPHAN_GRACE_MS = 10000
    const MAX_PREVIEW = 80
    const CONVERSATION_STORE_PREFIX = 'dsh.conversation.'

    // ── locale ────────────────────────────────────────────────────────────
    const ZH = {
      'title': '谷时自动发送',
      'badge.valley': '谷时段',
      'badge.peak': '峰时段',
      'badge.loading': '读取规则…',
      'badge.unavailable': '规则不可用',
      'badge.disabled': '峰谷计价已关闭',
      'status.valleyIdle': '当前为谷时段，加入队列的草稿会立即发送',
      'status.valleyBusy': '当前为谷时段，正在发送排队的草稿',
      'status.peak': '当前为峰时段 · 还有 {time} 到谷时段',
      'status.noNext': '当前无法确定下一次谷时段，已排队的草稿不会发送',
      'status.loading': '正在读取峰谷规则…',
      'status.unavailable': '无法读取峰谷规则，自动发送已暂停（会定期重试）',
      'status.disabled': '费用统计已关闭峰谷计价，自动发送已暂停',
      'rule.source.cost-meter': '规则来源：费用统计插件（全局峰时设置）',
      'rule.source.default': '规则来源：内置 DeepSeek 峰谷规则',
      'send': '谷时发送',
      'sendNow': '立即发送',
      'retry': '重试',
      'cancel': '取消排队',
      'sending': '发送中…',
      'sendTitle': '加入谷时发送队列：到谷时段自动发送这条草稿',
      'sendNowTitle': '当前已是谷时段：立即通过该会话的输入框发送这条草稿',
      'retryTitle': '重新加入谷时发送队列（会清除上次失败提示）',
      'cancelTitle': '取消这条草稿的谷时自动发送',
      'sendingTitle': '该会话正在提交草稿，请稍候',
      'aria.send': '加入谷时发送队列：{preview}',
      'aria.sendNow': '立即发送草稿：{preview}',
      'aria.retry': '重试发送草稿：{preview}',
      'aria.cancel': '取消谷时发送：{preview}',
      'aria.sending': '正在发送草稿：{preview}',
      'aria.open': '打开草稿会话：{preview}',
      'current': '当前会话',
      'rowLabel': '草稿：{preview}',
      'attachOnly': '{count} 个附件',
      'attachAppend': '（另有 {count} 个附件）',
      'emptyDraft': '（空草稿）',
      'emptyDraftTitle': '草稿已为空，无法重试；可点左侧打开该会话重新填写后再加入队列',
      'success': '已发送：{preview}',
      'successUntitled': '已发送',
      'failure.row': '上次发送失败：{reason}',
      'error.timeout': '发送结果未确认，请打开该会话核对；若未发出，可稍后重新排队',
      'error.gone': '草稿会话已不可用',
      'error.generic': '请查看该会话输入框中的错误提示',
      'error.attachmentsLost': '草稿的附件已丢失或减少，未自动发送；请核对后重新加入队列',
      'duration.dhm': '{d}天{h}小时{m}分钟',
      'duration.hm': '{h}小时{m}分钟',
      'duration.h': '{h}小时',
      'duration.m': '{m}分钟',
      'duration.soon': '不到1分钟',
    }
    const EN = {
      'title': 'Send drafts off-peak',
      'badge.valley': 'Off-peak',
      'badge.peak': 'Peak',
      'badge.loading': 'Reading rule…',
      'badge.unavailable': 'Rule unavailable',
      'badge.disabled': 'Peak pricing off',
      'status.valleyIdle': 'Off-peak now: queued drafts are sent immediately',
      'status.valleyBusy': 'Off-peak now: sending a queued draft',
      'status.peak': 'Peak now · off-peak starts in {time}',
      'status.noNext': 'The next off-peak period is unknown, so queued drafts will not be sent',
      'status.loading': 'Reading the peak schedule…',
      'status.unavailable': 'The peak schedule is unavailable; auto-send is paused and will retry',
      'status.disabled': 'Peak pricing is turned off in Cost meter, so auto-send is paused',
      'rule.source.cost-meter': 'Rule source: Cost meter plugin (global peak hours)',
      'rule.source.default': 'Rule source: built-in DeepSeek peak schedule',
      'send': 'Send off-peak',
      'sendNow': 'Send now',
      'retry': 'Retry',
      'cancel': 'Unqueue',
      'sending': 'Sending…',
      'sendTitle': 'Queue this draft to be sent automatically during off-peak hours',
      'sendNowTitle': 'Off-peak now: send this draft immediately through its session composer',
      'retryTitle': 'Queue this draft again (clears the last failure notice)',
      'cancelTitle': 'Stop automatic off-peak sending for this draft',
      'sendingTitle': 'This session is submitting the draft; please wait',
      'aria.send': 'Queue draft for off-peak sending: {preview}',
      'aria.sendNow': 'Send draft now: {preview}',
      'aria.retry': 'Retry sending draft: {preview}',
      'aria.cancel': 'Cancel off-peak sending: {preview}',
      'aria.sending': 'Sending draft: {preview}',
      'aria.open': 'Open draft session: {preview}',
      'current': 'Current session',
      'rowLabel': 'Draft: {preview}',
      'attachOnly': '{count} attachments',
      'attachAppend': ' (+{count} attachments)',
      'emptyDraft': '(empty draft)',
      'emptyDraftTitle': 'The draft is empty, so it cannot be retried; open the session, write it again and queue it',
      'success': 'Sent: {preview}',
      'successUntitled': 'Sent',
      'failure.row': 'Last send failed: {reason}',
      'error.timeout': 'Send result unconfirmed; open the session to check, and queue again later if it was not sent',
      'error.gone': 'The draft session is no longer available',
      'error.generic': 'See the error notice in that session’s composer',
      'error.attachmentsLost': 'Attachments were lost or reduced; nothing was sent automatically. Review the draft and queue it again.',
      'duration.dhm': '{d}d {h}h {m}m',
      'duration.hm': '{h}h {m}m',
      'duration.h': '{h}h',
      'duration.m': '{m}m',
      'duration.soon': 'less than a minute',
    }

    const identity = snapshot => snapshot

    // ── peak / off-peak schedule (identical copy of lib/schedule.js) ─────
    const HOUR_MS = 60 * 60 * 1000
    const DAY_MS = 24 * HOUR_MS
    const BEIJING_OFFSET_MS = 8 * HOUR_MS
    const DEFAULT_PEAK_WINDOWS = [
      { start: 1, end: 4 },
      { start: 6, end: 10 },
    ]
    const DEFAULT_PEAK_HOLIDAYS = [
      '2026-09-25', '2026-09-26', '2026-09-27',
      '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
      '2026-10-05', '2026-10-06', '2026-10-07',
    ]
    const SCHEDULES = ['deepseek', 'daily', 'utc-weekdays', 'ollama', 'volcengine']
    const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

    function validWindow(window) {
      if (window === null || typeof window !== 'object') return false
      const { start, end } = window
      return Number.isFinite(start) && Number.isFinite(end)
        && start >= 0 && start < 24 && end > 0 && end <= 24 && start !== end
    }

    function validDateKey(value) {
      if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
      const parsed = new Date(value + 'T00:00:00Z')
      return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    }

    function defaultRule() {
      return {
        source: 'default',
        peakEnabled: true,
        peakWindows: DEFAULT_PEAK_WINDOWS.map(window => ({ start: window.start, end: window.end })),
        peakHolidays: [...DEFAULT_PEAK_HOLIDAYS],
        peakSchedule: 'deepseek',
      }
    }

    function normalizeRule(raw) {
      const source = raw !== null && typeof raw === 'object' && raw.source === 'cost-meter' ? 'cost-meter' : 'default'
      const windows = raw !== null && typeof raw === 'object' && Array.isArray(raw.peakWindows)
        && raw.peakWindows.length > 0 && raw.peakWindows.every(validWindow)
        ? raw.peakWindows.map(window => ({ start: Number(window.start), end: Number(window.end) }))
        : DEFAULT_PEAK_WINDOWS.map(window => ({ start: window.start, end: window.end }))
      const peakSchedule = raw !== null && typeof raw === 'object' && SCHEDULES.includes(raw.peakSchedule)
        ? raw.peakSchedule
        : 'deepseek'
      let peakHolidays
      if (raw !== null && typeof raw === 'object' && raw.peakHolidays === null) {
        peakHolidays = []
      } else if (raw !== null && typeof raw === 'object' && Array.isArray(raw.peakHolidays)) {
        peakHolidays = raw.peakHolidays.filter(validDateKey)
      } else {
        peakHolidays = peakSchedule === 'deepseek' || peakSchedule === 'volcengine' ? [...DEFAULT_PEAK_HOLIDAYS] : []
      }
      const peakEnabled = !(raw !== null && typeof raw === 'object' && raw.peakEnabled === false)
      return { source, peakEnabled, peakWindows: windows, peakHolidays, peakSchedule }
    }

    function phaseAt(rule, atMs) {
      const schedule = rule.peakSchedule ?? 'deepseek'
      const ms = Number(atMs)
      if (!Number.isFinite(ms)) return 'peak'
      const beijing = new Date(ms + BEIJING_OFFSET_MS)
      const utc = new Date(ms)
      const weekday = schedule === 'ollama' || schedule === 'utc-weekdays' ? utc.getUTCDay() : beijing.getUTCDay()
      if (schedule !== 'daily' && (weekday === 0 || weekday === 6)) return 'offpeak'
      const date = beijing.toISOString().slice(0, 10)
      if (Array.isArray(rule.peakHolidays) && rule.peakHolidays.includes(date)) return 'offpeak'
      const hour = utc.getUTCHours() + utc.getUTCMinutes() / 60
        + utc.getUTCSeconds() / 3600 + utc.getUTCMilliseconds() / 3600000
      for (const window of rule.peakWindows ?? []) {
        if (window.start < window.end
          ? hour >= window.start && hour < window.end
          : hour >= window.start || hour < window.end) return 'peak'
      }
      return 'offpeak'
    }

    function nextSwitchAt(rule, atMs) {
      const current = phaseAt(rule, atMs)
      let cursor = Math.ceil((atMs + 1) / 60000) * 60000
      const limit = atMs + 15 * DAY_MS
      while (cursor <= limit) {
        if (phaseAt(rule, cursor) !== current) {
          let low = cursor - 60000
          let high = cursor
          while (high - low > 1) {
            const middle = Math.floor((low + high) / 2)
            if (phaseAt(rule, middle) === current) low = middle
            else high = middle
          }
          return high
        }
        cursor += 60000
      }
      return null
    }

    function untilNextSwitch(rule, atMs) {
      const next = nextSwitchAt(rule, atMs)
      return next === null ? Infinity : Math.max(0, next - atMs)
    }

    function formatDuration(ms, t) {
      if (!(ms > 0)) return ''
      if (ms <= 60000) return t('duration.soon')
      const totalMinutes = Math.ceil(ms / 60000)
      const days = Math.floor(totalMinutes / 1440)
      const hours = Math.floor((totalMinutes % 1440) / 60)
      const minutes = totalMinutes % 60
      if (days > 0) return t('duration.dhm', { d: days, h: hours, m: minutes })
      if (hours > 0) return minutes > 0 ? t('duration.hm', { h: hours, m: minutes }) : t('duration.h', { h: hours })
      return t('duration.m', { m: minutes })
    }

    // ── tiny snapshot store ───────────────────────────────────────────────
    function createStateSource(initial) {
      let value = initial
      let signature = JSON.stringify(initial)
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: (next) => {
          const nextSignature = JSON.stringify(next)
          if (nextSignature === signature) return
          value = next
          signature = nextSignature
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const EMPTY_STATE = Object.freeze({
      now: 0,
      ruleStatus: 'loading',
      phase: null,
      nextAt: null,
      ruleSource: 'default',
      rows: [],
      inflightId: null,
      lastResult: null,
      queuedCount: 0,
    })

    // ── styles (host theme tokens only) ───────────────────────────────────
    const STYLES = [
      '.dvs-wrap{display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-width:0;}',
      '.dvs-panel{display:flex;flex-direction:column;gap:4px;min-width:0;margin-top:6px;padding:6px 0 2px;border-top:1px solid var(--dsw-alias-border-l1,transparent);}',
      '.dvs-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 8px;min-width:0;}',
      '.dvs-title{display:inline-flex;align-items:center;gap:5px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);}',
      '.dvs-icon{flex:none;display:block;}',
      '.dvs-badge{flex:none;padding:0 6px;border-radius:9px;font-size:11px;line-height:17px;white-space:nowrap;}',
      '.dvs-badge-valley{color:var(--dsw-alias-state-success-primary);background-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);}',
      '.dvs-badge-peak,.dvs-badge-warn{color:var(--dsw-alias-state-warn-primary);background-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent);}',
      '.dvs-status{padding:0 8px;font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary);}',
      '.dvs-list{display:flex;flex-direction:column;gap:2px;min-width:0;max-height:min(220px,34vh);overflow-y:auto;overscroll-behavior:contain;}',
      '.dvs-item{display:flex;flex-direction:column;gap:0;min-width:0;padding:0 4px 2px 8px;}',
      '.dvs-session{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:1px 0 0;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary);}',
      '.dvs-row{display:flex;align-items:center;gap:4px;min-width:0;min-height:32px;}',
      '.dvs-preview{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:none;border-radius:4px;background:transparent;padding:0;text-align:left;font:inherit;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);cursor:pointer;}',
      '.dvs-preview:hover{color:var(--dsw-alias-brand-primary);}',
      '.dvs-preview:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.dvs-btn{flex:none;height:26px;padding:0 8px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1,transparent);border-radius:6px;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer;}',
      '.dvs-btn:hover:not(:disabled){background-color:var(--dsw-alias-bg-layer-2);}',
      '.dvs-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px;}',
      '.dvs-btn:disabled{opacity:0.6;cursor:default;}',
      '.dvs-btn-queued{color:var(--dsw-alias-label-secondary);}',
      '.dvs-row-error{padding:0 2px 4px 0;font-size:11px;line-height:16px;color:var(--dsw-alias-state-error-primary);word-break:break-word;}',
      '.dvs-result{padding:0 8px 2px;font-size:12px;line-height:17px;color:var(--dsw-alias-state-success-primary);}',
      '.dvs-source{padding:0 8px 2px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);}',
    ].join('')

    function ClockIcon() {
      return h('svg', {
        className: 'dvs-icon',
        width: 12,
        height: 12,
        viewBox: '0 0 12 12',
        fill: 'none',
        'aria-hidden': true,
      },
        h('circle', { cx: 6, cy: 6, r: 4.6, stroke: 'currentColor', strokeWidth: 1.2 }),
        h('path', {
          d: 'M6 3.5V6l1.7 1.05',
          stroke: 'currentColor',
          strokeWidth: 1.2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function reasonText(reason, t) {
      if (reason === 'timeout') return t('error.timeout')
      if (reason === 'gone') return t('error.gone')
      if (reason === 'attachmentsLost') return t('error.attachmentsLost')
      return reason !== '' && typeof reason === 'string' ? reason : t('error.generic')
    }

    // ── sidebar list ──────────────────────────────────────────────────────
    function ValleySenderRows(props) {
      const { wide, children, useValleySender, toggleValleySend, openSession, t } = props
      const state = useValleySender(identity)
      if (!wide) return children
      const { rows, phase, nextAt, now, ruleSource, ruleStatus, lastResult, queuedCount, inflightId } = state
      if (rows.length === 0 && queuedCount === 0 && lastResult === null) return children

      const ready = ruleStatus === 'ready'
      const isValley = ready && phase === 'offpeak'
      let badge
      let badgeClass = 'dvs-badge '
      let status
      if (!ready) {
        if (ruleStatus === 'loading') {
          badge = t('badge.loading')
          status = t('status.loading')
        } else if (ruleStatus === 'disabled') {
          badge = t('badge.disabled')
          badgeClass += 'dvs-badge-warn'
          status = t('status.disabled')
        } else {
          badge = t('badge.unavailable')
          badgeClass += 'dvs-badge-warn'
          status = t('status.unavailable')
        }
      } else {
        badge = isValley ? t('badge.valley') : t('badge.peak')
        badgeClass += isValley ? 'dvs-badge-valley' : 'dvs-badge-peak'
        if (isValley) status = inflightId !== null ? t('status.valleyBusy') : t('status.valleyIdle')
        else if (nextAt !== null) status = t('status.peak', { time: formatDuration(nextAt - now, t) })
        else status = t('status.noNext')
      }
      const sourceLine = ready
        ? (ruleSource === 'cost-meter' ? t('rule.source.cost-meter') : t('rule.source.default'))
        : ''
      const workspaceCount = new Set(rows.filter(row => row.workspace !== '').map(row => row.workspace)).size

      const items = rows.map((row) => {
        const sending = row.sending === true
        const busy = sending || row.busy === true
        const queued = row.queuedAt !== null
        const failed = row.failure !== null && row.failure !== undefined
        const empty = row.preview === '' && row.attachments === 0
        const label = row.preview !== '' ? row.preview : row.attachments > 0 ? t('attachOnly', { count: row.attachments }) : t('emptyDraft')
        const fullTitle = row.preview !== '' && row.attachments > 0
          ? row.preview + ' ' + t('attachAppend', { count: row.attachments })
          : label
        const metaParts = []
        if (row.title !== '') metaParts.push(row.title)
        if (workspaceCount > 1 && row.workspace !== '') metaParts.push(row.workspace)
        if (row.current === true) metaParts.push(t('current'))
        const meta = metaParts.join(' · ')

        let action
        if (busy) action = 'sending'
        else if (queued) action = 'cancel'
        else if (failed) action = 'retry'
        else action = isValley ? 'sendNow' : 'send'
        const titleKey = empty && !busy ? 'emptyDraftTitle' : action + 'Title'
        const ariaKey = 'aria.' + (action === 'sendNow' ? 'sendNow' : action)
        const buttonDisabled = busy || empty
        let buttonClass = 'dvs-btn'
        if (queued && !busy) buttonClass += ' dvs-btn-queued'

        return h('div', { key: row.id, className: 'dvs-item' },
          meta === '' ? null : h('div', { className: 'dvs-session', title: meta }, meta),
          h('div', { className: 'dvs-row' },
            h('button', {
              type: 'button',
              className: 'dvs-preview',
              title: fullTitle,
              'aria-label': t('aria.open', { preview: fullTitle }),
              onClick: () => { openSession(row.id) },
            }, label),
            h('button', {
              type: 'button',
              className: buttonClass,
              disabled: buttonDisabled,
              title: t(titleKey),
              'aria-label': t(ariaKey, { preview: fullTitle }),
              'aria-busy': busy ? 'true' : undefined,
              onClick: () => { if (!buttonDisabled) toggleValleySend(row.id) },
            }, t(action)),
          ),
          failed
            ? h('div', { className: 'dvs-row-error' },
                t('failure.row', { reason: reasonText(row.failure.reason, t) }))
            : null,
        )
      })

      return h('div', { className: 'dvs-wrap' },
        h('style', null, STYLES),
        children,
        h('div', { className: 'dvs-panel', role: 'group', 'aria-label': t('title') },
          h('div', { className: 'dvs-head' },
            h('span', { className: 'dvs-title' }, h(ClockIcon), t('title')),
            h('span', { className: badgeClass }, badge),
          ),
          h('div', { className: 'dvs-status' }, status),
          h('div', { className: 'dvs-list' }, items),
          lastResult === null ? null : h('div', { className: 'dvs-result', role: 'status' },
            lastResult.preview !== '' ? t('success', { preview: lastResult.preview }) : t('successUntitled')),
          sourceLine === '' ? null : h('div', { className: 'dvs-source' }, sourceLine),
        ),
      )
    }

    // ── client runtime ────────────────────────────────────────────────────
    function apply(ctx) {
      const { slots, sessions, workspaces, conversation, uiWorkspace, locale } = ctx
      const connection = typeof ctx.get === 'function' ? (ctx.get('connection') ?? ctx.connection) : ctx.connection

      ctx.effect(() => locale.register(NS, 'zh', ZH), 'draft-valley-sender: zh dictionary')
      ctx.effect(() => locale.register(NS, 'zh-CN', ZH), 'draft-valley-sender: zh-CN dictionary')
      ctx.effect(() => locale.register(NS, 'en', EN), 'draft-valley-sender: en dictionary')

      const stateSource = createStateSource(EMPTY_STATE)
      const entries = new Map()
      let disposed = false
      let queuedReconcile = false
      let rule = defaultRule()
      let ruleStatus = 'loading'
      let lastRuleRequestAt = 0
      let ruleInFlight = false
      let inflight = null
      let lastResult = null
      let lastResultTimer = 0
      let tickTimer = 0
      let soonTimer = 0
      const applyStartedAt = Date.now()
      let listSeenAt = 0

      // ── persisted queue + per-session failures ──
      function loadPersisted() {
        const out = { queue: {}, failures: {} }
        try {
          if (typeof localStorage === 'undefined') return out
          const raw = localStorage.getItem(STORAGE_KEY)
          if (raw === null) return out
          const parsed = JSON.parse(raw)
          if (parsed === null || typeof parsed !== 'object') return out
          if (parsed.queued !== null && typeof parsed.queued === 'object') {
            for (const [id, value] of Object.entries(parsed.queued)) {
              if (typeof id === 'string' && id !== '' && value !== null && typeof value === 'object'
                && Number.isFinite(value.queuedAt)) {
                out.queue[id] = {
                  queuedAt: value.queuedAt,
                  attachments: Number.isInteger(value.attachments) && value.attachments > 0 ? value.attachments : 0,
                }
              }
            }
          }
          if (parsed.failures !== null && typeof parsed.failures === 'object') {
            for (const [id, value] of Object.entries(parsed.failures)) {
              if (typeof id === 'string' && id !== '' && value !== null && typeof value === 'object'
                && typeof value.reason === 'string') {
                out.failures[id] = { reason: value.reason, at: Number.isFinite(value.at) ? value.at : 0 }
              }
            }
          }
        } catch (error) {
          console.warn('[draft-valley-sender] could not read saved state', error)
        }
        return out
      }

      const persisted = loadPersisted()
      const queue = persisted.queue
      const failures = persisted.failures

      function savePersisted() {
        try {
          if (typeof localStorage === 'undefined') return
          if (Object.keys(queue).length === 0 && Object.keys(failures).length === 0) {
            localStorage.removeItem(STORAGE_KEY)
          } else {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, queued: queue, failures }))
          }
        } catch (error) {
          console.warn('[draft-valley-sender] could not save state', error)
        }
      }

      function isDraftEmpty(state) {
        const text = typeof state?.draft === 'string' ? state.draft : ''
        const attachments = Array.isArray(state?.attachmentIds) ? state.attachmentIds.length : 0
        return text.trim() === '' && attachments === 0
      }

      function attachmentCount(state) {
        return Array.isArray(state?.attachmentIds) ? state.attachmentIds.length : 0
      }

      function isBusyPhase(phase) {
        return phase === 'adjudicating' || phase === 'submitting' || phase === 'sending'
      }

      function previewOf(state) {
        const text = typeof state?.draft === 'string' ? state.draft.replace(/\s+/gu, ' ').trim() : ''
        return text.slice(0, MAX_PREVIEW)
      }

      function noticeSeqOf(input) {
        try {
          const notice = input.notices && typeof input.notices.getSnapshot === 'function'
            ? input.notices.getSnapshot() : null
          return notice && Number.isFinite(notice.seq) ? notice.seq : 0
        } catch (_error) {
          return 0
        }
      }

      function noticeAfter(input, seq) {
        try {
          const notice = input.notices && typeof input.notices.getSnapshot === 'function'
            ? input.notices.getSnapshot() : null
          if (notice && notice.level === 'error' && notice.seq > seq
            && typeof notice.text === 'string' && notice.text.trim() !== '') {
            return notice.text.replace(/\s+/gu, ' ').trim().slice(0, 240)
          }
        } catch (_error) { /* notices are optional */ }
        return ''
      }

      // ── rule RPC ──
      async function refreshRule(force) {
        const now = Date.now()
        if (ruleInFlight) return
        const interval = ruleStatus === 'ready' ? RULE_REFRESH_MS : RULE_RETRY_MS
        if (!force && now - lastRuleRequestAt < interval) return
        const rpc = connection && connection.rpc
        if (!rpc || typeof rpc.call !== 'function') {
          lastRuleRequestAt = now
          if (ruleStatus === 'loading') {
            ruleStatus = 'unavailable'
            publish()
          }
          return
        }
        lastRuleRequestAt = now
        ruleInFlight = true
        const controller = typeof AbortController === 'function' ? new AbortController() : undefined
        const timer = controller === undefined ? 0 : window.setTimeout(() => { controller.abort() }, RULE_RPC_TIMEOUT_MS)
        try {
          const response = await rpc.call(CHANNEL, 'schedule', {}, controller?.signal)
          if (disposed) return
          if (response && response.ok === true && response.value) {
            const next = normalizeRule(response.value)
            rule = next
            // cost-meter's peakEnabled=false means "no peak/off-peak pricing";
            // there is no 谷时段 to send in, so pause instead of guessing.
            ruleStatus = next.peakEnabled === false ? 'disabled' : 'ready'
          } else {
            ruleStatus = 'unavailable'
          }
        } catch (_error) {
          // Keep the last rule only for display; never dispatch on an unconfirmed refresh.
          if (!disposed) ruleStatus = 'unavailable'
        } finally {
          if (timer !== 0) window.clearTimeout(timer)
          ruleInFlight = false
        }
        if (!disposed) publish()
      }

      // ── results ──
      function armLastResultClear() {
        if (lastResultTimer !== 0) window.clearTimeout(lastResultTimer)
        lastResultTimer = window.setTimeout(() => {
          lastResultTimer = 0
          if (disposed) return
          lastResult = null
          publish()
        }, RESULT_VISIBLE_MS)
      }

      function resolveSuccess(id) {
        const record = inflight !== null && inflight.id === id ? inflight : null
        if (record !== null) inflight = null
        const wasQueued = Object.prototype.hasOwnProperty.call(queue, id)
        const hadFailure = Object.prototype.hasOwnProperty.call(failures, id)
        if (wasQueued) delete queue[id]
        if (hadFailure) delete failures[id]
        if (wasQueued || hadFailure) savePersisted()
        if (record !== null || wasQueued) {
          lastResult = { preview: record === null ? '' : record.preview, at: Date.now() }
          armLastResultClear()
        }
        publish()
      }

      function resolveFailure(id, reason) {
        const record = inflight !== null && inflight.id === id ? inflight : null
        if (record !== null) inflight = null
        if (Object.prototype.hasOwnProperty.call(queue, id)) delete queue[id]
        failures[id] = { reason: typeof reason === 'string' ? reason : '', at: Date.now() }
        savePersisted()
        publish()
      }

      // ── session draft tracking (blank drafts, current session and saved drafts) ──
      function releaseEntry(entry) {
        try { entry.unsubscribe() } catch (_error) { /* already disposed */ }
        try { entry.ref.release() } catch (_error) { /* already released */ }
      }

      // DSH persists every composer draft as JSON under `dsh.conversation.<id>`
      // (`{ draft: { text, references, ... }, ... }`; older data may hold a plain
      // string). Existing sessions are only retained when such a saved draft —
      // or a queued/failed entry — exists, so sessions without drafts are never
      // loaded or observed.
      function persistedDraftHasContent(id) {
        try {
          if (typeof localStorage === 'undefined') return false
          const raw = localStorage.getItem(CONVERSATION_STORE_PREFIX + id)
          if (raw === null) return false
          const parsed = JSON.parse(raw)
          if (parsed === null || typeof parsed !== 'object') return false
          const draft = parsed.draft
          if (typeof draft === 'string') return draft.trim() !== ''
          if (draft === null || typeof draft !== 'object') return false
          if (typeof draft.text === 'string' && draft.text.trim() !== '') return true
          if (Array.isArray(draft.references) && draft.references.length > 0) return true
          if (Array.isArray(draft.quotes) && draft.quotes.length > 0) return true
          return false
        } catch (_error) {
          return false
        }
      }

      function onInputChange(id) {
        if (disposed) return
        const entry = entries.get(id)
        if (entry === undefined) return
        const state = entry.input.state.getSnapshot()
        if (inflight !== null && inflight.id === id) {
          // Success is a committed draft (emptied composer once the submit
          // transaction settled). `blank === false` cannot be used: existing
          // sessions are never blank.
          if ((state.phase === 'plain' || state.phase === 'claimed') && isDraftEmpty(state)) {
            resolveSuccess(id)
            return
          }
          scheduleTickSoon(120)
          return
        }
        let changed = false
        if (Object.prototype.hasOwnProperty.call(failures, id)) {
          // The user changed the draft or the composer moved on: the old failure no longer applies.
          delete failures[id]
          changed = true
        }
        if (Object.prototype.hasOwnProperty.call(queue, id)) {
          if (isDraftEmpty(state)) {
            delete queue[id]
            changed = true
          } else if (attachmentCount(state) < queue[id].attachments) {
            // Attachments were removed after queueing: never auto-send a reduced draft.
            delete queue[id]
            failures[id] = { reason: 'attachmentsLost', at: Date.now() }
            changed = true
          }
        }
        if (changed) savePersisted()
        publish()
      }

      // Which sessions are observed? Every blank draft session (as before), the
      // viewed session, sessions with a saved composer draft, and sessions that
      // are queued or carry a failure notice. A session already tracked for its
      // live draft is kept until that draft is sent or cleared.
      function syncEntries(list, archived, now) {
        const wanted = new Set()
        for (const id of list.ids) {
          const summary = list.byId[id]
          if (summary === undefined || summary.origin === 'subagent' || archived.has(id)) continue
          let keep = summary.blank === true
            || (summary.retainedBy?.mainView ?? 0) > 0
            || Object.prototype.hasOwnProperty.call(queue, id)
            || Object.prototype.hasOwnProperty.call(failures, id)
            || persistedDraftHasContent(id)
          if (!keep) {
            const entry = entries.get(id)
            if (entry !== undefined) {
              const state = entry.input.state.getSnapshot()
              // Keep an entry whose live draft/busy state is not yet reflected in storage.
              if (!isDraftEmpty(state) || state.phase !== 'plain') keep = true
            }
          }
          if (keep) wanted.add(id)
        }
        let changed = false
        for (const [id, entry] of [...entries]) {
          if (wanted.has(id)) continue
          const summary = list.byId[id]
          if (inflight !== null && inflight.id === id) resolveFailure(id, 'gone')
          if (Object.prototype.hasOwnProperty.call(queue, id)) {
            delete queue[id]
            changed = true
          }
          if (summary === undefined || summary.origin === 'subagent' || archived.has(id)) {
            if (Object.prototype.hasOwnProperty.call(failures, id)) {
              delete failures[id]
              changed = true
            }
          }
          entries.delete(id)
          releaseEntry(entry)
        }
        for (const id of wanted) {
          if (entries.has(id)) continue
          let ref
          try {
            ref = sessions.retain(id, { source: SOURCE, connection: false })
            const input = conversation.input.for(ref.binding.ctx)
            const unsubscribe = input.state.subscribe(() => onInputChange(id))
            entries.set(id, { ref, input, unsubscribe })
          } catch (error) {
            if (ref !== undefined) {
              try { ref.release() } catch (_error) { /* already released */ }
            }
            console.warn('[draft-valley-sender] could not watch session draft', id, error)
          }
        }
        return changed
      }

      function reconcile() {
        if (disposed) return
        tick()
      }

      function scheduleReconcile() {
        if (queuedReconcile || disposed) return
        queuedReconcile = true
        queueMicrotask(() => {
          queuedReconcile = false
          reconcile()
        })
      }

      function publish(now = Date.now()) {
        if (disposed) return
        const list = sessions.list.getSnapshot()
        const ws = workspaces.list.getSnapshot()
        const rows = []
        for (const id of list.ids) {
          const summary = list.byId[id]
          if (summary === undefined || summary.origin === 'subagent') continue
          const entry = entries.get(id)
          if (entry === undefined) continue
          const state = entry.input.state.getSnapshot()
          const text = typeof state.draft === 'string' ? state.draft.replace(/\s+/gu, ' ').trim() : ''
          const attachments = Array.isArray(state.attachmentIds) ? state.attachmentIds.length : 0
          const hasFailure = Object.prototype.hasOwnProperty.call(failures, id)
          // A failure notice for a draft that became empty (for example an
          // attachment-only draft whose attachments were lost on reload) stays
          // visible on its own row until the user reopens/writes that session.
          if (text === '' && attachments === 0 && !hasFailure) continue
          const owner = ws.items.find(item => item.sessionIds.includes(id))
          const durableTitle = typeof summary.title === 'string' ? summary.title.trim() : ''
          const displayTitle = typeof summary.displayTitle === 'string' ? summary.displayTitle : ''
          // Blank drafts have no durable title yet; showing a cwd basename
          // there would just repeat the draft list above. Existing sessions show
          // their title so rows from different conversations stay distinguishable.
          const title = durableTitle !== '' ? durableTitle : (summary.blank === true ? '' : displayTitle)
          rows.push({
            id,
            title,
            current: (summary.retainedBy?.mainView ?? 0) > 0,
            preview: text.slice(0, MAX_PREVIEW),
            attachments,
            workspace: owner?.title ?? '',
            queuedAt: Object.prototype.hasOwnProperty.call(queue, id) ? queue[id].queuedAt : null,
            sending: inflight !== null && inflight.id === id,
            busy: isBusyPhase(state.phase),
            failure: hasFailure
              ? { reason: failures[id].reason, at: failures[id].at }
              : null,
          })
        }
        const ready = ruleStatus === 'ready'
        stateSource.set({
          now,
          ruleStatus,
          phase: ready ? phaseAt(rule, now) : null,
          nextAt: ready ? nextSwitchAt(rule, now) : null,
          ruleSource: rule.source,
          rows,
          inflightId: inflight === null ? null : inflight.id,
          lastResult,
          queuedCount: Object.keys(queue).length,
        })
      }

      function dispatch(id, now) {
        const entry = entries.get(id)
        if (entry === undefined) return
        const state = entry.input.state.getSnapshot()
        const record = {
          id,
          at: now,
          preview: previewOf(state),
          noticeSeq: noticeSeqOf(entry.input),
        }
        inflight = record
        try {
          // The same call the composer makes on click: adjudicates slash
          // commands, serializes references/attachments and settles the draft.
          entry.input.submit('queue', 'click')
        } catch (error) {
          console.warn('[draft-valley-sender] could not submit the draft', error)
          resolveFailure(id, error instanceof Error ? error.message : String(error))
          return
        }
        publish()
        scheduleTickSoon(300)
      }

      function tick() {
        if (disposed) return
        const now = Date.now()
        void refreshRule(false)
        const list = sessions.list.getSnapshot()
        const ws = workspaces.list.getSnapshot()
        const archived = new Set(ws.archivedSessionIds ?? [])
        if (list.ids.length > 0 && listSeenAt === 0) listSeenAt = now
        const listReady = listSeenAt !== 0 && now - listSeenAt > ORPHAN_GRACE_MS
        let changed = syncEntries(list, archived, now)

        // Resolve the one in-flight submission, if any.
        if (inflight !== null) {
          const id = inflight.id
          const entry = entries.get(id)
          const summary = list.byId[id]
          if (entry === undefined) {
            if (summary !== undefined) resolveFailure(id, 'gone')
            else if (now - inflight.at > 8000) resolveFailure(id, 'gone')
          } else {
            const state = entry.input.state.getSnapshot()
            // plain/claimed mean the submit transaction released the draft:
            // an emptied composer is a commit; a retained draft is a failure.
            // adjudicating/submitting/sending are still in flight (see timeout).
            // This is the only success signal: `blank` cannot be used because
            // existing sessions are never blank.
            if (state.phase === 'plain' || state.phase === 'claimed') {
              if (isDraftEmpty(state)) {
                resolveSuccess(id)
              } else if (now - inflight.at > SETTLE_GRACE_MS) {
                const notice = noticeAfter(entry.input, inflight.noticeSeq)
                resolveFailure(id, notice !== '' ? notice : '')
              }
            } else if (now - inflight.at > SEND_TIMEOUT_MS) {
              // The submit may still finish later; the composer stays busy and the
              // rows below stay disabled until its phase returns to plain/claimed.
              resolveFailure(id, 'timeout')
            }
          }
        }

        // Inspect queued ids: drop stale/cleared ones, and never auto-send when
        // attachments recorded at queue time are no longer present.
        for (const id of Object.keys(queue)) {
          if (inflight !== null && inflight.id === id) continue
          const summary = list.byId[id]
          const entry = entries.get(id)
          if (summary === undefined && entry === undefined) {
            if (listReady) {
              delete queue[id]
              if (Object.prototype.hasOwnProperty.call(failures, id)) delete failures[id]
              changed = true
            }
            continue
          }
          if (entry === undefined) continue
          const state = entry.input.state.getSnapshot()
          const liveAttachments = attachmentCount(state)
          const recordedAttachments = queue[id].attachments
          if (isDraftEmpty(state)) {
            delete queue[id]
            if (recordedAttachments > 0) {
              failures[id] = { reason: 'attachmentsLost', at: now }
            }
            changed = true
            continue
          }
          if (liveAttachments < recordedAttachments) {
            delete queue[id]
            failures[id] = { reason: 'attachmentsLost', at: now }
            changed = true
          }
        }
        // Forget failures of sessions that disappeared or were archived.
        // A failure is otherwise kept until the user retries, edits or clears the draft.
        for (const id of Object.keys(failures)) {
          if (Object.prototype.hasOwnProperty.call(queue, id)) continue
          if (inflight !== null && inflight.id === id) continue
          const summary = list.byId[id]
          if (summary === undefined) {
            if (listReady) {
              delete failures[id]
              changed = true
            }
          } else if (summary.origin === 'subagent' || archived.has(id)) {
            delete failures[id]
            changed = true
          }
        }
        if (changed) savePersisted()

        // Send oldest-queued first, one at a time, only with a confirmed rule
        // and only while off-peak (谷时段).
        if (inflight === null && ruleStatus === 'ready' && phaseAt(rule, now) === 'offpeak') {
          const ids = Object.keys(queue).sort((a, b) => (queue[a].queuedAt - queue[b].queuedAt) || a.localeCompare(b))
          for (const id of ids) {
            const entry = entries.get(id)
            const summary = list.byId[id]
            if (entry === undefined || summary === undefined) continue
            const state = entry.input.state.getSnapshot()
            if (isDraftEmpty(state)) continue
            // Never interfere with a submission already in flight (manual send or a command).
            if (state.phase !== 'plain' && state.phase !== 'claimed') continue
            dispatch(id, now)
            break
          }
        }
        publish(now)
      }

      function scheduleTickSoon(delay) {
        if (disposed || soonTimer !== 0) return
        soonTimer = window.setTimeout(() => {
          soonTimer = 0
          tick()
        }, delay)
      }

      function toggleValleySend(id) {
        if (disposed) return
        if (inflight !== null && inflight.id === id) return
        const entry = entries.get(id)
        if (entry === undefined) return
        if (Object.prototype.hasOwnProperty.call(queue, id)) {
          delete queue[id]
          savePersisted()
          publish()
          return
        }
        const state = entry.input.state.getSnapshot()
        if (isDraftEmpty(state)) return
        // A busy composer (manual send / command in flight) cannot take a new queue entry yet.
        if (state.phase !== 'plain' && state.phase !== 'claimed') return
        if (Object.prototype.hasOwnProperty.call(failures, id)) delete failures[id]
        queue[id] = { queuedAt: Date.now(), attachments: attachmentCount(state) }
        savePersisted()
        publish()
        scheduleTickSoon(0)
      }

      function openDraftSession(id) {
        try {
          uiWorkspace.openSession(id)
        } catch (error) {
          console.warn('[draft-valley-sender] could not open the draft session', id, error)
        }
      }

      ctx.effect(() => {
        const stopSessions = sessions.list.subscribe(scheduleReconcile)
        const stopWorkspaces = workspaces.list.subscribe(scheduleReconcile)
        tickTimer = window.setInterval(tick, TICK_MS)
        void refreshRule(true)
        reconcile()
        return () => {
          disposed = true
          stopSessions()
          stopWorkspaces()
          if (tickTimer !== 0) window.clearInterval(tickTimer)
          if (soonTimer !== 0) window.clearTimeout(soonTimer)
          if (lastResultTimer !== 0) window.clearTimeout(lastResultTimer)
          tickTimer = 0
          soonTimer = 0
          lastResultTimer = 0
          inflight = null
          lastResult = null
          for (const [, entry] of entries) releaseEntry(entry)
          entries.clear()
          stateSource.set(EMPTY_STATE)
        }
      }, 'draft-valley-sender: watch draft sessions and send off-peak')

      slots.inject('sidebar.session.action', () => slots.register({
        name: 'sidebar.session.action',
        id: 'draft-valley-sender',
        // Lower order is the outer HOC layer. Sitting outside draft-session-keeper
        // (order 100) lets its children (the draft list) render first, so this
        // panel appears below that list; the panel's own children come first.
        order: 90,
        locale: NS,
        inject: () => ({
          hooks: { valleySender: stateSource },
          toggleValleySend,
          openSession: openDraftSession,
        }),
      }, ValleySenderRows))
    }

    return {
      inject: ['slots', 'sessions', 'workspaces', 'conversation', 'uiWorkspace', 'locale', 'connection'],
      apply,
      __testing: { normalizeRule, defaultRule, phaseAt, nextSwitchAt, untilNextSwitch },
    }
  },
})
