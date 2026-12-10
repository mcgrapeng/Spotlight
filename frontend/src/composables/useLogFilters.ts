import { computed, type Ref } from 'vue'
import type { LogLineOut } from '@/api/types'
import { isUnknownSeverity } from '@/composables/useLogSeverityCounts'
import { parseLogQuery, SEVERITY_RANK, compileText, type LogTerm, type MatchOptions } from '@/lib/logQuery'

export { SEVERITY_RANK }

const TRACE_ID_RE = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i

// ponytail: WeakMap keyed by LogLineOut — entries GC'd when the line drops out
// of the buffer. Avoids re-running the UUID regex per line per filter pass.
const traceIdCache = new WeakMap<LogLineOut, string | null>()
export function cachedTraceId(line: LogLineOut): string | null {
  let v = traceIdCache.get(line)
  if (v === undefined) {
    const m = line.content.match(TRACE_ID_RE)
    v = m?.[1] ?? null
    traceIdCache.set(line, v)
  }
  return v
}

/** Parse `trace:<uuid>` out of a search string. Returns null if no prefix. */
export function parseTraceQuery(q: string): string | null {
  const trimmed = q.trim().toLowerCase()
  if (!trimmed.startsWith('trace:')) return null
  const rest = trimmed.slice('trace:'.length).trim()
  if (!/^[0-9a-f-]{8,}$/.test(rest)) return null
  return rest
}

/** 一行对一个条件的命中判定。 */
function termMatches(t: LogTerm, l: LogLineOut, o: MatchOptions): boolean {
  switch (t.field) {
    case 'level':
      return t.unknownOnly
        ? isUnknownSeverity(l.severity)
        : (SEVERITY_RANK[l.severity.toLowerCase()] ?? 0) >= t.rank
    case 'container':
      return l.container.toLowerCase() === t.value
    case 'trace':
      return cachedTraceId(l) === t.value
    case 'text': {
      // 老语义：content / container / severity 任一包含即命中 ——
      // 所以打 "error" 能找到 error 行（级别是搜索能命中的维度）。
      // 正则/大小写开关只作用于这一类条件（裸词/短语）。
      if (o.regex) {
        const re = compileText(t.value, o)
        return re.test(l.content) || re.test(l.container) || re.test(l.severity ?? '')
      }
      const needle = o.caseSensitive ? t.value : t.value.toLowerCase()
      const hit = (s: string) => (o.caseSensitive ? s : s.toLowerCase()).includes(needle)
      return hit(l.content) || hit(l.container) || hit(l.severity ?? '')
    }
  }
}

export interface UseLogFiltersOpts {
  lines: Ref<readonly LogLineOut[]>
  search: Ref<string>
  minSeverity: Ref<number>
  max?: Ref<number>
  /** Show ONLY the lines nobody could classify (a filter, not a rank). */
  unknownOnly?: Ref<boolean>
  /** 区分大小写（只作用于裸词/短语）。 */
  caseSensitive?: Ref<boolean>
  /** 正则模式（只作用于裸词/短语；非法正则回落字面量）。 */
  regexMode?: Ref<boolean>
}

export function useLogFilters(opts: UseLogFiltersOpts) {
  // The lines the SEARCH kept, before the level filter is applied.
  //
  // The two chip rows are two dimensions of ONE filter, and each row's
  // counts have to answer "how many lines would I get if I clicked this
  // chip" — with the OTHER row's filter already applied. The level chips
  // count within the current container; the container chips count within
  // the current level. That needs the search-only set on its own.
  const searchMatched = computed(() => {
    const { terms, legacy } = parseLogQuery(opts.search.value)
    const o: MatchOptions = {
      caseSensitive: opts.caseSensitive?.value ?? false,
      regex: opts.regexMode?.value ?? false,
    }
    // 预编译：一个查询编一次谓词，不逐行编正则（10k 行 × 每行编译 = 长任务）。
    const predicates = terms.map((t) => (l: LogLineOut) => termMatches(t, l, o))
    const legacyHit = legacy !== null ? compileText(legacy, o) : null

    const out: LogLineOut[] = []
    for (const l of opts.lines.value) {
      if (legacyHit !== null) {
        // 整串不构成语法（悬空引号等）：老的子串语义，一个字都不变。
        if (
          !legacyHit.test(l.content)
          && !legacyHit.test(l.container)
          && !legacyHit.test(l.severity ?? '')
        ) continue
      } else {
        // 多条件 AND；-开头的条件取反。
        let ok = true
        for (let i = 0; i < predicates.length; i++) {
          if (predicates[i](l) === terms[i].exclude) {
            ok = false
            break
          }
        }
        if (!ok) continue
      }
      out.push(l)
    }
    return out
  })

  const filtered = computed(() => {
    const minSev = opts.minSeverity.value
    const max = opts.max?.value ?? 50000

    const out: LogLineOut[] = []
    for (const l of searchMatched.value) {
      if (opts.unknownOnly?.value) {
        if (!isUnknownSeverity(l.severity)) continue
      } else if (minSev > 0 && (SEVERITY_RANK[l.severity.toLowerCase()] ?? 0) < minSev) {
        continue
      }
      out.push(l)
      if (out.length >= max) break
    }
    return out
  })

  const traceFilterActive = computed(() =>
    parseLogQuery(opts.search.value).terms.some((t) => t.field === 'trace'),
  )

  return { filtered, searchMatched, traceFilterActive }
}
