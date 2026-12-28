// dsh-draft-valley-sender / Host half.
//
// The browser half owns the draft queue and actually sends through DSH's own
// composer pipeline. The Host only answers one question over RPC: which peak /
// off-peak (峰 / 谷) schedule applies right now. It reads the global schedule
// saved by dsh-cost-meter (`<DSH_HOME>/storages/cost-meter/ledger.json` → config)
// and falls back to the built-in DeepSeek schedule when that file is absent or
// unreadable. Nothing here sends messages or modifies the ledger.

import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { defaultRule, normalizeRule } from './lib/schedule.js'

export const name = 'dsh-draft-valley-sender'

/**
 * `connection.rpc.handle()` mounts the channel on the Host `webServer` and
 * throws "connection: RPC channels require a WebServer" when that service is
 * not mounted yet. Declaring it here makes Cordis apply this plugin only after
 * both services exist; without it the Host half fails whenever it starts
 * before the web server (for example on a cold DSH start) and the Client only
 * ever sees "规则不可用".
 */
export const inject = ['connection', 'webServer']

export const CHANNEL = '/draft-valley-sender'

function costMeterLedgerFile() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'storages', 'cost-meter', 'ledger.json')
}

function failure(code, message) {
  return { ok: false, error: { code, message, details: {} } }
}

export function apply(ctx) {
  const ledgerFile = costMeterLedgerFile()
  // DSH_HOME is process-wide, so the ledger location is fixed for this plugin lifetime.
  let cached = { mtimeMs: -1, size: -1, rule: null }

  function readRule() {
    try {
      const stats = statSync(ledgerFile)
      if (stats.mtimeMs !== cached.mtimeMs || stats.size !== cached.size) {
        try {
          const ledger = JSON.parse(readFileSync(ledgerFile, 'utf8'))
          const config = ledger !== null && typeof ledger === 'object' ? ledger.config : undefined
          if (config !== null && typeof config === 'object') {
            cached = {
              mtimeMs: stats.mtimeMs,
              size: stats.size,
              rule: normalizeRule({ ...config, source: 'cost-meter' }),
            }
          }
        } catch (error) {
          // A partial or corrupt write is not cached, so the next request retries.
          // Until then keep the last valid rule (or the built-in default).
          ctx.logger?.warn?.(`[draft-valley-sender] 无法解析费用统计账本，暂用已有峰谷规则：${error instanceof Error ? error.message : String(error)}`)
        }
      }
    } catch {
      // No cost-meter ledger in this profile: use the built-in rule.
    }
    const rule = cached.rule ?? defaultRule()
    return {
      ...rule,
      peakWindows: rule.peakWindows.map(window => ({ start: window.start, end: window.end })),
      peakHolidays: [...rule.peakHolidays],
      readAt: Date.now(),
    }
  }

  const handle = async (endpoint) => {
    try {
      if (endpoint === 'schedule') return { ok: true, value: readRule() }
      return failure('internal', `unknown endpoint ${JSON.stringify(endpoint)}`)
    } catch (error) {
      return failure('internal', error instanceof Error ? error.message : String(error))
    }
  }

  ctx.effect(() => ctx.connection.rpc.handle(CHANNEL, handle), 'draft-valley-sender: schedule RPC channel')
}
