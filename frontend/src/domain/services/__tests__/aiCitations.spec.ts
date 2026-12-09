/**
 * 答案里的引用 → 发出去的日志行号。
 *
 * 匹配规则是**整行精确相等**，不做模糊匹配：猜错的代价是一个指向错误行的
 * 「证据」，而这个产品一直在避免说关于集群的假话。匹配不上就不给引用。
 */
import { describe, expect, it } from 'vitest'
import { findCitation, indexExcerpt } from '../aiCitations'

const EXCERPT = [
  '2026-01-01 00:00:01 INFO starting',
  '2026-01-01 00:00:02 ERROR OOMKilled container web',
  '2026-01-01 00:00:03 WARN back-off restarting',
  '2026-01-01 00:00:04 INFO recovered',
].join('\n')

describe('indexExcerpt', () => {
  it('把每行映射到它的 1-based 行号', () => {
    const idx = indexExcerpt(EXCERPT)
    expect(idx.get('2026-01-01 00:00:02 ERROR OOMKilled container web')?.line).toBe(2)
    expect(idx.get('2026-01-01 00:00:04 INFO recovered')?.line).toBe(4)
  })

  it('去掉首尾空白之后才算命中', () => {
    const idx = indexExcerpt('   padded line   \nnext')
    expect(idx.get('padded line')?.line).toBe(1)
  })

  it('跳过空行', () => {
    const idx = indexExcerpt('a\n\n   \nb')
    expect(idx.size).toBe(2)
    expect(idx.get('b')?.line).toBe(4)
  })

  // 同一行内容出现多次时保留第一次：读者点进去看到的是最早的那条，而「最早」
  // 在排查时是更有用的那个（那是事情开始的地方）。
  it('重复的行保留第一次出现的位置', () => {
    const idx = indexExcerpt('same\nother\nsame')
    expect(idx.get('same')?.line).toBe(1)
  })
})

describe('findCitation', () => {
  const idx = indexExcerpt(EXCERPT)

  it('精确命中一行时给出它的行号', () => {
    const c = findCitation('2026-01-01 00:00:02 ERROR OOMKilled container web', idx)
    expect(c).toEqual({ line: 2, text: '2026-01-01 00:00:02 ERROR OOMKilled container web' })
  })

  it('容忍模型引用时多带的空白', () => {
    expect(findCitation('  2026-01-01 00:00:03 WARN back-off restarting  ', idx)?.line).toBe(3)
  })

  // 猜错的代价是一个指向错误行的「证据」—— 不给。
  it('不是整行就不给引用', () => {
    expect(findCitation('OOMKilled container web', idx)).toBeNull()
    expect(findCitation('ERROR OOMKilled', idx)).toBeNull()
  })

  // 太短的不值得当引用：一个 `}` 或 `ok` 在几百行里到处都是，指向它等于噪音。
  it('太短的片段不给引用', () => {
    const short = indexExcerpt('ok\n}\nreally quite long enough line')
    expect(findCitation('ok', short)).toBeNull()
    expect(findCitation('}', short)).toBeNull()
    expect(findCitation('really quite long enough line', short)?.line).toBe(3)
  })

  it('ask 模式没有可对照的片段时什么都不给', () => {
    expect(findCitation('2026-01-01 00:00:02 ERROR OOMKilled container web', null)).toBeNull()
    expect(findCitation('anything at all here', indexExcerpt(''))).toBeNull()
  })
})
