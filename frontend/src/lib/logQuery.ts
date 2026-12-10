/**
 * 日志查询语法 —— 「过滤登峰造极」的地基。
 *
 * 一条条件直达事故现场：`level:err container:app -healthz "connection refused"`。
 * 多词是 AND；`-` 排除；引号给短语。设计上处处向后兼容：解析不出来
 * （悬空引号等）就整串按老的子串匹配 —— 历史记录里的旧搜索词行为不变。
 *
 * 条件语法：
 *   level:err       级别下限（err = 3 及以上）；level:unknown 只看未识别
 *   container:app   容器名精确匹配（忽略大小写）
 *   trace:<uuid>    精确 trace
 *   -word           排除（含 -level:… / -container:… / "短语"）
 *   "exact phrase"  短语（含空格）
 *   其余 / 未识别的 key:value 当普通子串（JSON 字段筛选用 `"key":` 短语）
 */

/** 档位表就是这门语言的 level 词汇（useLogFilters 的过滤也用它）。 */
export const SEVERITY_RANK: Record<string, number> = {
  trace: 0, debug: 0, info: 1, notice: 1,
  warn: 2, warning: 2, error: 3, err: 3,
  critical: 4, fatal: 4, alert: 4, emergency: 4,
  // unknown 归 0（不是 1）：它在「INFO+」这一档里以前算 INFO，于是芯片
  // 写着「INFO+ 513」而真相是 513 行都没被认出来。
  unknown: 0,
}

export type LogTerm =
  | { exclude: boolean; field: 'level'; rank: number; unknownOnly: boolean }
  | { exclude: boolean; field: 'container'; value: string }
  | { exclude: boolean; field: 'trace'; value: string }
  | { exclude: boolean; field: 'text'; value: string }

export interface ParsedQuery {
  terms: LogTerm[]
  /** 非空 = 整串不构成语法，按老的子串语义处理（**原始大小写**）。 */
  legacy: string | null
}

/** 匹配选项：正则只作用于裸词/短语（text 条件），字段条件语义不变。 */
export interface MatchOptions {
  caseSensitive: boolean
  regex: boolean
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 编译一个文本条件的匹配器。**非法正则回落字面量** —— 读者打到一半的
 * 半个括号不该让整个面板筛不出行。
 */
export function compileText(value: string, opts: MatchOptions): RegExp {
  const flags = opts.caseSensitive ? '' : 'i'
  if (opts.regex) {
    try {
      return new RegExp(value, flags)
    } catch {
      /* 回落字面量 */
    }
  }
  return new RegExp(escapeRegExp(value), flags)
}

/** 当前查询里有没有编不出来的正则（给界面一个轻提示的依据）。 */
export function hasInvalidRegex(query: string, opts: MatchOptions): boolean {
  if (!opts.regex) return false
  const { terms, legacy } = parseLogQuery(query)
  const values = legacy !== null
    ? [legacy]
    : terms.flatMap((t) => (!t.exclude && t.field === 'text' ? [t.value] : []))
  return values.some((v) => {
    try {
      new RegExp(v)
      return false
    } catch {
      return true
    }
  })
}

const TRACE_PAYLOAD_RE = /^[0-9a-f-]{8,}$/

/**
 * 按空白切 token，但引号内的空格不切。
 * 返回 null = 悬空引号（读者还在输入），调用方整串按老语义。
 */
function tokenize(input: string): string[] | null {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (const ch of input) {
    if (ch === '"') {
      inQuotes = !inQuotes
      cur += ch
      continue
    }
    if (/\s/.test(ch) && !inQuotes) {
      if (cur) out.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  if (inQuotes) return null
  if (cur) out.push(cur)
  return out
}

function mapLevel(payload: string): { rank: number; unknownOnly: boolean } | null {
  const p = payload.toLowerCase()
  if (p === 'unknown') return { rank: 0, unknownOnly: true }
  const rank = SEVERITY_RANK[p]
  if (rank === undefined) return null
  // 语义与严重度芯片一致：级别下限（err = 及以上）。trace/debug 也记 1 ——
  // 它们是「有级别」的行，未识别行没有级别，谈不上「debug 及以上」。
  return { rank: Math.max(rank, 1), unknownOnly: false }
}

export function parseLogQuery(input: string): ParsedQuery {
  const trimmed = input.trim()
  if (!trimmed) return { terms: [], legacy: null }
  const rawTokens = tokenize(trimmed)
  if (rawTokens === null) {
    // 悬空引号：读者还在输入，这不是语法。整串按老语义，别报错打断他。
    return { terms: [], legacy: trimmed }
  }
  const terms: LogTerm[] = []
  for (const raw of rawTokens) {
    let exclude = false
    let tok = raw
    if (tok.startsWith('-') && tok.length > 1) {
      exclude = true
      tok = tok.slice(1)
    }
    // 引号只有在**完整包裹** token 时才是短语语法。`"level":` 里那对
    // 引号是字面量的一部分（JSON 写作 `"level":`，搜 `level:` 反而匹不上），
    // 所以不包裹就一字不改地当子串。
    const wrapped = tok.length >= 2 && tok.startsWith('"') && tok.endsWith('"')
    const value = wrapped ? tok.slice(1, -1) : tok
    if (!value) continue
    const lower = value.toLowerCase()
    const colon = lower.indexOf(':')
    const key = colon > 0 ? lower.slice(0, colon) : ''
    const payload = colon > 0 ? lower.slice(colon + 1) : ''
    if ((key === 'level' || key === 'severity') && payload) {
      const level = mapLevel(payload)
      if (level) {
        terms.push({ exclude, field: 'level', rank: level.rank, unknownOnly: level.unknownOnly })
        continue
      }
    } else if (key === 'container' && payload) {
      terms.push({ exclude, field: 'container', value: payload })
      continue
    } else if (key === 'trace' && TRACE_PAYLOAD_RE.test(payload)) {
      terms.push({ exclude, field: 'trace', value: payload })
      continue
    }
    // text 条件保留**原始大小写**：区分大小写开关要拿它比。
    terms.push({ exclude, field: 'text', value })
  }
  return { terms, legacy: null }
}
