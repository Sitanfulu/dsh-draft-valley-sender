// Peak / off-peak (峰 / 谷) schedule helpers for dsh-draft-valley-sender.
//
// The rules mirror the global peak schedule used by the installed
// dsh-cost-meter ledger (`config.peakWindows`, `config.peakHolidays`,
// `config.peakSchedule`) so the plugin sends in the same 谷时段 the cost meter
// shows as 谷价. `client.js` embeds an identical copy of these pure functions
// because browser plugins are loaded through window.__ModuleLoader__ and cannot
// import this module; tests/schedule.test.mjs checks both copies agree.

export const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS
export const BEIJING_OFFSET_MS = 8 * HOUR_MS

/** DeepSeek official peak hours in UTC hours: Beijing 09:00–12:00 and 14:00–18:00. */
export const DEFAULT_PEAK_WINDOWS = Object.freeze([
  Object.freeze({ start: 1, end: 4 }),
  Object.freeze({ start: 6, end: 10 }),
])

/** Public holidays after the peak-pricing change, Beijing calendar dates (2026). */
export const DEFAULT_PEAK_HOLIDAYS = Object.freeze([
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
  '2026-10-05', '2026-10-06', '2026-10-07',
])

const SCHEDULES = ['deepseek', 'daily', 'utc-weekdays', 'ollama', 'volcengine']
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function validWindow(window) {
  if (window === null || typeof window !== 'object') return false
  const { start, end } = window
  return Number.isFinite(start) && Number.isFinite(end)
    && start >= 0 && start < 24 && end > 0 && end <= 24 && start !== end
}

export function validDateKey(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function defaultRule() {
  return {
    source: 'default',
    peakEnabled: true,
    peakWindows: DEFAULT_PEAK_WINDOWS.map(window => ({ start: window.start, end: window.end })),
    peakHolidays: [...DEFAULT_PEAK_HOLIDAYS],
    peakSchedule: 'deepseek',
  }
}

/**
 * Coerce a persisted/remote rule into a complete, safe rule.
 * Invalid or empty peak windows fall back to the built-in DeepSeek hours rather
 * than silently turning every hour into a 谷时段 and sending immediately.
 */
export function normalizeRule(raw) {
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

/**
 * Pricing phase at one instant.
 * @returns {'peak' | 'offpeak'} `offpeak` is the 谷时段 shown by dsh-cost-meter.
 * Weekends and holidays are off-peak all day for every schedule except `daily`.
 * Windows are UTC hours, half-open [start, end); a window with start > end
 * crosses midnight. Weekend and holiday dates follow the Beijing calendar
 * (UTC weekdays only for `utc-weekdays` / `ollama`), matching the cost meter.
 */
export function phaseAt(rule, atMs) {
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

/**
 * First instant strictly after `atMs` at which the phase changes, or null when
 * it never changes within the next 15 days.
 */
export function nextSwitchAt(rule, atMs) {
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

/** Milliseconds from `atMs` until the next phase change; Infinity when there is none. */
export function untilNextSwitch(rule, atMs) {
  const next = nextSwitchAt(rule, atMs)
  return next === null ? Infinity : Math.max(0, next - atMs)
}
