/**
 * trace 聚合 —— 请求级排障的入口级能力。
 *
 * trace 以前要「先撞见一行才知道有 trace」；列表让读者从「哪个请求出事了」
 * 进入，而不是从「哪一行碰巧带着 trace」进入。
 */

export interface TraceInput {
  traceId: string
  timestamp: string
  isError: boolean
}

export interface TraceSummary {
  traceId: string
  lines: number
  errors: number
  firstSeen: string
  lastSeen: string
}

/** 同一 UUID → 同一颜色（行竖条与列表色块共用一份 hash）。 */
export function traceIdColor(tid: string): string {
  let h = 0
  for (let i = 0; i < tid.length; i++) {
    h = ((h << 5) - h + tid.charCodeAt(i)) | 0
  }
  return `hsl(${Math.abs(h) % 360} 60% 45%)`
}

/**
 * 聚合成按最近活动倒序的摘要。空 traceId 由调用方滤掉。
 *
 * `limit` 截尾：缓冲里可能有几百个 trace，而这是导航不是报表。时间戳是
 * 后端归一过的单一形态，字符串比较就是时间比较（同 normalize_timestamp
 * 的约定）。
 */
export function summarizeTraces(entries: readonly TraceInput[], limit = 200): TraceSummary[] {
  const byId = new Map<string, TraceSummary>()
  for (const e of entries) {
    const s = byId.get(e.traceId)
    if (!s) {
      byId.set(e.traceId, {
        traceId: e.traceId,
        lines: 1,
        errors: e.isError ? 1 : 0,
        firstSeen: e.timestamp,
        lastSeen: e.timestamp,
      })
      continue
    }
    s.lines++
    if (e.isError) s.errors++
    if (e.timestamp < s.firstSeen) s.firstSeen = e.timestamp
    if (e.timestamp > s.lastSeen) s.lastSeen = e.timestamp
  }
  const out = [...byId.values()].sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : 0))
  return out.length > limit ? out.slice(0, limit) : out
}
