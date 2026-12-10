/**
 * 范围声明的行为契约：读者和模型看到同一句「这些行是怎么筛出来的」。
 */
import { describe, expect, it } from 'vitest'
import { buildLogScope } from '../logScope'

const clean = { search: '', minSeverity: 0, unknownOnly: false, container: null }

describe('buildLogScope', () => {
  it('没有过滤时不声明范围', () => {
    expect(buildLogScope(clean)).toBe('')
  })

  it('级别下限映射到 level>= 档位名', () => {
    expect(buildLogScope({ ...clean, minSeverity: 3 })).toBe('level>=error')
    expect(buildLogScope({ ...clean, minSeverity: 2 })).toBe('level>=warn')
    expect(buildLogScope({ ...clean, minSeverity: 1 })).toBe('level>=info')
    expect(buildLogScope({ ...clean, minSeverity: 4 })).toBe('level>=critical')
  })

  it('未识别级别是独立过滤器', () => {
    expect(buildLogScope({ ...clean, unknownOnly: true })).toBe('level=unknown')
  })

  it('trace 查询进 trace=，不再重复当搜索词', () => {
    const uuid = '9f2c1a3b-4d5e-4f60-8a7b-0c1d2e3f4a5b'
    expect(buildLogScope({ ...clean, search: `trace:${uuid}` })).toBe(`trace=${uuid}`)
  })

  it('普通搜索词进 search=；含空格加引号', () => {
    expect(buildLogScope({ ...clean, search: 'timeout' })).toBe('search=timeout')
    expect(buildLogScope({ ...clean, search: 'connection refused' })).toBe('search="connection refused"')
  })

  it('时间窗口进范围声明', () => {
    expect(buildLogScope({ ...clean, since: '1h' })).toBe('since=1h')
    expect(buildLogScope({ ...clean, minSeverity: 3, since: '1h' })).toBe('level>=error since=1h')
  })

  it('多条件 AND 拼接', () => {
    const s = buildLogScope({
      search: 'timeout', minSeverity: 3, unknownOnly: false, container: 'app',
    })
    expect(s).toBe('level>=error container=app search=timeout')
  })

  it('未知档位回退 info，不抛错', () => {
    expect(buildLogScope({ ...clean, minSeverity: 9 })).toBe('level>=info')
  })
})
