/**
 * 把 Pod 的事件列表压成模型可读的上下文 —— 事件的 AI 通路。
 *
 * 产品承诺「分析 pod 中的日志、事件」，而事件此前完全没有 AI 入口。
 * 与集群快照（AIPanel 的 buildContext）同一形状：机器读的 markdown，
 * 走 ask 管道（AIAskIn.context 上限 20000 字符）。
 */

export interface EventLike {
  type?: string
  reason?: string
  message?: string
  count?: number | null
  first_seen?: string | null
  last_seen?: string | null
}

/** 与后端 AIAskIn.context 的 max_length 对齐。 */
const CONTEXT_LIMIT = 20_000

export interface EventsContext {
  raw: string
  /** 实际装进上下文的事件数（截断后可能少于 total）。 */
  shown: number
  total: number
}

export function composeEventsContext(
  events: readonly EventLike[],
  label: string,
): EventsContext {
  const total = events.length
  const lines = events.map((ev) => {
    const when = ev.last_seen ?? ev.first_seen ?? 'unknown time'
    const times = ev.count && ev.count > 1 ? ` (x${ev.count})` : ''
    return `- ${when} ${ev.type ?? '?'} ${ev.reason ?? '?'}${times}: ${ev.message ?? ''}`
  })
  const head = `# Pod: ${label}\n# Events: ${total}\n\n`
  let shown = total
  let body = lines.join('\n')
  if (head.length + body.length > CONTEXT_LIMIT) {
    // 超限从最旧的一端丢，且丢了多少要说清 —— 模型不能把「收到的」当「全部」。
    const kept: string[] = []
    let len = head.length
    for (const l of lines) {
      if (len + l.length + 1 > CONTEXT_LIMIT - 120) break
      kept.push(l)
      len += l.length + 1
    }
    shown = kept.length
    body = `${kept.join('\n')}\n- … (truncated: ${shown} of ${total} events)`
  }
  return { raw: head + body, shown, total }
}
