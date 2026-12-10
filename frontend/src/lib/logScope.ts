/**
 * 把日志面板此刻的过滤状态压成一句「范围声明」。
 *
 * AI 分析发出去的日志是**过滤后**的行；不说清范围，模型会把「只有 error
 * 行」误当成「整个日志只有 error」，根因判断建立在错的前提上（同
 * buildContext 修过的 kube-system 事故）。
 *
 * 这句声明给两处用：面板预览（读者看）和 prompt 头（模型看）。语法就是
 * 日志搜索的查询语法 —— 一份语义，两种读者。
 */
import { parseTraceQuery } from '@/composables/useLogFilters'

export interface LogFilterState {
  /** 已应用的搜索串（可能本身就是 `trace:<uuid>` 查询）。 */
  search: string
  /** 级别下限（SEVERITY_RANK 档位，0 = 不限）。 */
  minSeverity: number
  /** 只看未识别级别（它是过滤器，不是档位）。 */
  unknownOnly: boolean
  /** 容器筛选（单选）。 */
  container: string | null
  /** 时间窗口（`5m` / `1h` 等短格式）：它是证据窗口，也是范围的一部分。 */
  since?: string | null
}

const SEVERITY_LABEL: Record<number, string> = {
  1: 'info',
  2: 'warn',
  3: 'error',
  4: 'critical',
}

/** 有空格或引号的值加引号，让 token 边界不歧义。 */
function quoteToken(v: string): string {
  return /[\s"]/.test(v) ? `"${v.replace(/"/g, '\\"')}"` : v
}

/** 没有任何过滤时返回空串 —— 「全部」不是一个范围，不用声明。 */
export function buildLogScope(state: LogFilterState): string {
  const trace = parseTraceQuery(state.search)
  const free = (trace ? '' : state.search).trim()
  const tokens: string[] = []
  if (state.minSeverity > 0) {
    tokens.push(`level>=${SEVERITY_LABEL[state.minSeverity] ?? 'info'}`)
  }
  if (state.unknownOnly) tokens.push('level=unknown')
  if (state.container) tokens.push(`container=${quoteToken(state.container)}`)
  if (trace) tokens.push(`trace=${trace}`)
  else if (free) tokens.push(`search=${quoteToken(free)}`)
  if (state.since) tokens.push(`since=${state.since}`)
  return tokens.join(' ')
}
