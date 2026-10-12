import type { DailyUsagePoint, UsageTotals } from '../../shared/types'

/**
 * Pure usage aggregation, grouped by the user's local calendar day.
 *
 * Records carry an optional `localDate` (captured in the local timezone at the
 * moment of recording). Rows without one (legacy) fall back to converting their
 * UTC timestamp with the requested timezone. No historical data is invented or
 * backfilled. Electron-free and fully unit-testable.
 */

export interface UsageRecord {
  createdAt: string
  localDate: string | null
  promptTokens: number | null
  completionTokens: number | null
  costUsd: number
}

export interface SummarizeOptions {
  /** IANA timezone; defaults to the system (user's) local timezone. */
  timeZone?: string
  /** Number of days to include in the chart (default 30). */
  dailyDays?: number
}

export interface UsageWindowStats {
  today: UsageTotals
  last7Days: UsageTotals
  last30Days: UsageTotals
  monthToDate: UsageTotals
  daily: DailyUsagePoint[]
}

const DATE_FORMATTERS = new Map<string, Intl.DateTimeFormat>()

function dateFormatter(timeZone?: string): Intl.DateTimeFormat {
  const key = timeZone ?? '__local__'
  let formatter = DATE_FORMATTERS.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
    DATE_FORMATTERS.set(key, formatter)
  }
  return formatter
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** Local calendar date (YYYY-MM-DD) for an instant in the given timezone. */
export function localDateKey(date: Date, timeZone?: string): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''
  try {
    return dateFormatter(timeZone).format(date)
  } catch {
    return ''
  }
}

export function monthKeyOf(dateKey: string): string {
  return dateKey.slice(0, 7)
}

/** Add `delta` calendar days to a YYYY-MM-DD key (DST-safe, date-only math). */
export function shiftDateKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return ''
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + delta)
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function emptyTotals(): UsageTotals {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, requests: 0, unknownUsageRequests: 0 }
}

function positiveInt(value: number | null): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function positiveNumber(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function merge(into: UsageTotals, source: UsageTotals): void {
  into.promptTokens += source.promptTokens
  into.completionTokens += source.completionTokens
  into.totalTokens += source.totalTokens
  into.costUsd += source.costUsd
  into.requests += source.requests
  into.unknownUsageRequests += source.unknownUsageRequests
}

export function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function finalize(totals: UsageTotals): UsageTotals {
  return { ...totals, costUsd: round6(totals.costUsd) }
}

function isValidDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

export function summarizeUsage(
  records: UsageRecord[],
  now: Date,
  opts: SummarizeOptions = {}
): UsageWindowStats {
  const timeZone = opts.timeZone
  const dailyDays = Math.max(1, Math.floor(opts.dailyDays ?? 30))

  const byDate = new Map<string, UsageTotals>()
  for (const record of records) {
    const key =
      record.localDate && isValidDateKey(record.localDate)
        ? record.localDate
        : localDateKey(new Date(record.createdAt), timeZone)
    if (!key) continue

    const promptTokens = positiveInt(record.promptTokens)
    const completionTokens = positiveInt(record.completionTokens)
    const costUsd = positiveNumber(record.costUsd)

    let bucket = byDate.get(key)
    if (!bucket) {
      bucket = emptyTotals()
      byDate.set(key, bucket)
    }
    bucket.promptTokens += promptTokens
    bucket.completionTokens += completionTokens
    bucket.totalTokens += promptTokens + completionTokens
    bucket.costUsd += costUsd
    bucket.requests += 1
    if (record.promptTokens === null || record.completionTokens === null) bucket.unknownUsageRequests += 1
  }

  const todayKey = localDateKey(now, timeZone)
  const currentMonth = monthKeyOf(todayKey)

  const sumRange = (endKey: string, backDays: number): UsageTotals => {
    const totals = emptyTotals()
    for (let i = 0; i <= backDays; i++) {
      const bucket = byDate.get(shiftDateKey(endKey, -i))
      if (bucket) merge(totals, bucket)
    }
    return finalize(totals)
  }

  const monthToDate = emptyTotals()
  for (const [key, bucket] of byDate) {
    if (monthKeyOf(key) === currentMonth) merge(monthToDate, bucket)
  }

  const daily: DailyUsagePoint[] = []
  for (let i = dailyDays - 1; i >= 0; i--) {
    const key = shiftDateKey(todayKey, -i)
    const bucket = byDate.get(key)
    daily.push({
      date: key,
      ...(bucket
        ? finalize({ ...bucket })
        : emptyTotals())
    })
  }

  return {
    today: sumRange(todayKey, 0),
    last7Days: sumRange(todayKey, 6),
    last30Days: sumRange(todayKey, 29),
    monthToDate: finalize(monthToDate),
    daily
  }
}
