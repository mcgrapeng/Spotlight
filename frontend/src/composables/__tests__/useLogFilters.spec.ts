import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useLogFilters, parseTraceQuery } from '../useLogFilters'
import type { LogLineOut } from '@/api/types'

function line(content: string, severity: LogLineOut['severity'] = 'info', container = 'main'): LogLineOut {
  return { timestamp: '2026-01-01T00:00:00Z', severity, container, content }
}

describe('useLogFilters — trace filter', () => {
  it('parseTraceQuery extracts a uuid from "trace:<uuid>"', () => {
    expect(parseTraceQuery('trace:11111111-2222-3333-4444-555555555555'))
      .toBe('11111111-2222-3333-4444-555555555555')
  })

  it('parseTraceQuery returns null when prefix missing', () => {
    expect(parseTraceQuery('hello world')).toBeNull()
  })

  it('parseTraceQuery returns null when payload too short', () => {
    expect(parseTraceQuery('trace:abc')).toBeNull()
  })

  it('filters by trace_id when search starts with trace:', () => {
    const tid = '11111111-2222-3333-4444-555555555555'
    const lines = ref<readonly LogLineOut[]>([
      line(`started ${tid}`),
      line(`continuation ${tid}`),
      line('unrelated noise'),
    ])
    const search = ref(`trace:${tid}`)
    const minSeverity = ref(0)
    const { filtered, traceFilterActive } = useLogFilters({ lines, search, minSeverity })
    expect(traceFilterActive.value).toBe(true)
    expect(filtered.value.length).toBe(2)
    expect(filtered.value.every((l) => l.content.includes(tid))).toBe(true)
  })

  it('trace filter does NOT match plain substring search (mutually exclusive)', () => {
    const tid = '11111111-2222-3333-4444-555555555555'
    const lines = ref<readonly LogLineOut[]>([
      // plain text that mentions the search string but does NOT embed a UUID
      line('this is a random log line that mentions the word elsewhere'),
    ])
    const search = ref(`trace:${tid}`)
    const minSeverity = ref(0)
    const { filtered, traceFilterActive } = useLogFilters({ lines, search, minSeverity })
    expect(traceFilterActive.value).toBe(true)
    expect(filtered.value.length).toBe(0)
  })

  it('plain text search keeps working when no trace: prefix', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('first'),
      line('second hello world'),
      line('third'),
    ])
    const search = ref('hello world')
    const minSeverity = ref(0)
    const { filtered, traceFilterActive } = useLogFilters({ lines, search, minSeverity })
    expect(traceFilterActive.value).toBe(false)
    expect(filtered.value.length).toBe(1)
  })
})
describe('useLogFilters — 查询语法', () => {
  it('level: 是级别下限：err 包含 critical，不含 warn', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('a', 'warn'), line('b', 'error'), line('c', 'critical'), line('d', 'info'),
    ])
    const { filtered } = useLogFilters({ lines, search: ref('level:err'), minSeverity: ref(0) })
    expect(filtered.value.map((l) => l.content)).toEqual(['b', 'c'])
  })

  it('level:unknown 只看未识别行', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('a', 'info'), line('b', 'unknown'),
    ])
    const { filtered } = useLogFilters({ lines, search: ref('level:unknown'), minSeverity: ref(0) })
    expect(filtered.value.map((l) => l.content)).toEqual(['b'])
  })

  it('container: 精确匹配（app 不命中 app-frontend）', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('a', 'info', 'app'), line('b', 'info', 'app-frontend'),
    ])
    const { filtered } = useLogFilters({ lines, search: ref('container:app'), minSeverity: ref(0) })
    expect(filtered.value.map((l) => l.content)).toEqual(['a'])
  })

  it('多条件 AND，- 排除', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('timeout retry ok'), line('timeout healthz probe'), line('other'),
    ])
    const { filtered } = useLogFilters({
      lines, search: ref('timeout -healthz'), minSeverity: ref(0),
    })
    expect(filtered.value.map((l) => l.content)).toEqual(['timeout retry ok'])
  })

  it('短语匹配含空格的连续子串', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('connection refused now'), line('refused connection'),
    ])
    const { filtered } = useLogFilters({
      lines, search: ref('"connection refused"'), minSeverity: ref(0),
    })
    expect(filtered.value.map((l) => l.content)).toEqual(['connection refused now'])
  })

  it('多词从「连续子串」升级为「AND」（这是有意的行为变化）', () => {
    const lines = ref<readonly LogLineOut[]>([line('hello brave new world')])
    const { filtered } = useLogFilters({ lines, search: ref('hello world'), minSeverity: ref(0) })
    expect(filtered.value).toHaveLength(1)
  })

  it('悬空引号整串回落老语义：按连续子串匹配', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('say "dangling quote'), line('dangling " quote'),
    ])
    const { filtered } = useLogFilters({
      lines, search: ref('"dangling quote'), minSeverity: ref(0),
    })
    // 老语义：整串（含引号）是连续子串。
    expect(filtered.value.map((l) => l.content)).toEqual(['say "dangling quote'])
  })

  it('字段芯片的 `"key":` token 命中 JSON 行', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('{"id":1,"level":"ERROR"}'), line('plain'),
    ])
    const { filtered } = useLogFilters({ lines, search: ref('"level":'), minSeverity: ref(0) })
    expect(filtered.value.map((l) => l.content)).toEqual(['{"id":1,"level":"ERROR"}'])
  })

  it('组合条件：级别 + 容器 + 排除', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('timeout in app', 'error', 'app'),
      line('timeout in app', 'warn', 'app'),
      line('timeout healthz', 'error', 'app'),
    ])
    const { filtered } = useLogFilters({
      lines, search: ref('level:warn container:app -healthz'), minSeverity: ref(0),
    })
    expect(filtered.value.map((l) => l.severity)).toEqual(['error', 'warn'])
  })
})

describe('useLogFilters — 正则与大小写', () => {
  const off = ref(false)
  const on = ref(true)

  it('正则模式命中模式而不是字面', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('retry 3 times'), line('retry x times'), line('other'),
    ])
    const { filtered } = useLogFilters({
      lines, search: ref('retry \\d'), minSeverity: ref(0), regexMode: on,
    })
    expect(filtered.value.map((l) => l.content)).toEqual(['retry 3 times'])
  })

  it('非法正则回落字面量，不筛不出行', () => {
    const lines = ref<readonly LogLineOut[]>([line('literal m-( here'), line('plain')])
    const { filtered } = useLogFilters({
      lines, search: ref('m-('), minSeverity: ref(0), regexMode: on,
    })
    expect(filtered.value.map((l) => l.content)).toEqual(['literal m-( here'])
  })

  it('区分大小写开关只影响裸词（level: 语义不变）', () => {
    const lines = ref<readonly LogLineOut[]>([
      line('Error boom'), line('error boom'), line('x', 'error'),
    ])
    const exact = useLogFilters({
      lines, search: ref('Error'), minSeverity: ref(0), caseSensitive: on,
    })
    expect(exact.filtered.value.map((l) => l.content)).toEqual(['Error boom'])
    const folded = useLogFilters({
      lines, search: ref('Error'), minSeverity: ref(0), caseSensitive: off,
    })
    // 不区分大小写时 severity 也是命中维度（老语义）：三行全中。
    expect(folded.filtered.value).toHaveLength(3)
  })
})
