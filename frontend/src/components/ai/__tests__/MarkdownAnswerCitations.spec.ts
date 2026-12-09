/**
 * P1-23：答案里的逐字引用标出「发出去的第 N 行」。
 *
 * DESIGN.md 的产品人格是**可验证**（「读者要能复制这些串去敲 kubectl」），而
 * AI 答案此前是全界面唯一不可验证的表面：模型说「因为 OOMKilled 重启」，界面
 * 不给任何「这句话来自日志第几行」的锚点。
 *
 * 后端提示词已经要求模型「List the most suspicious log lines verbatim」，所以
 * 答案里本来就有原文，而发出去的那份片段在客户端已知 —— 行号是客户端索引。
 */
import { describe, expect, it } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import MarkdownAnswer from '../MarkdownAnswer.vue'

const EXCERPT = [
  '2026-01-01 00:00:01 INFO starting up',
  '2026-01-01 00:00:02 ERROR OOMKilled container web',
  '2026-01-01 00:00:03 WARN back-off restarting failed container',
].join('\n')

function render(text: string, excerpt = '') {
  return mount(MarkdownAnswer, {
    props: { text, excerpt },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

describe('MarkdownAnswer — 引用标注行号', () => {
  it('逐字引用的日志行标出发出去的第几行', () => {
    const w = render(
      '根因是内存不足：`2026-01-01 00:00:02 ERROR OOMKilled container web`',
      EXCERPT,
    )
    expect(w.text()).toContain('L2')
  })

  it('第 3 行标 L3', () => {
    const w = render(
      '`2026-01-01 00:00:03 WARN back-off restarting failed container`',
      EXCERPT,
    )
    expect(w.text()).toContain('L3')
  })

  // 猜错的代价是一个指向错误行的「证据」—— 不给。
  it('不是整行的引用不标行号', () => {
    const w = render('`OOMKilled container web`', EXCERPT)
    expect(w.text()).not.toMatch(/L\d/)
  })

  it('片段里没有的那一行不标行号', () => {
    const w = render('`2026-01-01 00:00:09 ERROR something else entirely`', EXCERPT)
    expect(w.text()).not.toMatch(/L\d/)
  })

  // ask 模式没有片段：上下文是集群快照，没有行号可给。
  it('没有片段时什么都不标', () => {
    const w = render('`2026-01-01 00:00:02 ERROR OOMKilled container web`')
    expect(w.text()).not.toMatch(/L\d/)
  })

  // Pod 名是短的 code span，不能因为「碰巧在日志里」就被当成引用。
  it('短的 code span 不标行号', () => {
    const excerpt = 'nginx-abc restarted\nother line here that is long'
    const w = render('`nginx-abc`', excerpt)
    expect(w.text()).not.toMatch(/L\d/)
  })

  it('引用照常显示原文', () => {
    const w = render(
      '`2026-01-01 00:00:02 ERROR OOMKilled container web`',
      EXCERPT,
    )
    expect(w.text()).toContain('OOMKilled container web')
  })
})

/**
 * P1-2：角标从 span 变成按钮。
 *
 * 之前它是一个带 `title` 的 `span`：读者看得见「L2」，却没有任何办法到那一行
 * 去 —— 引用因此只是一个提示，不是证据。而这个产品里读者要做的事正是「看着
 * AI 说的这句话，去日志里确认它」。
 */
describe('MarkdownAnswer — 引用角标可以点', () => {
  it('角标是按钮而不是 span', () => {
    const w = render('`2026-01-01 00:00:02 ERROR OOMKilled container web`', EXCERPT)
    const badge = w.findAll('button').find((b) => b.text() === 'L2')
    expect(badge, '找不到角标').toBeTruthy()
  })

  it('点击角标发出 cite 事件，带的是那一行的原文而不是行号', () => {
    // 带原文：行号只对发给模型的那份片段有意义，而日志面板的缓冲可能已经
    // 变了 —— 原文能在当前缓冲里重新定位，行号不能。
    const w = render('`2026-01-01 00:00:02 ERROR OOMKilled container web`', EXCERPT)
    const badge = w.findAll('button').find((b) => b.text() === 'L2')!
    badge.trigger('click')
    expect(w.emitted('cite')).toEqual([['2026-01-01 00:00:02 ERROR OOMKilled container web']])
  })

  it('角标的无障碍名说清它会跳到哪里', () => {
    const w = render('`2026-01-01 00:00:02 ERROR OOMKilled container web`', EXCERPT)
    const badge = w.findAll('button').find((b) => b.text() === 'L2')!
    expect(badge.attributes('aria-label')).toContain('第 2 行')
  })

  // 10px 抬到 12px：DESIGN.md 的底线是「中文不使用 12px 以下的字号」，而它
  // 变成按钮之后还要能点。
  it('角标不再用 10px 字号', () => {
    const w = render('`2026-01-01 00:00:02 ERROR OOMKilled container web`', EXCERPT)
    expect(w.html()).not.toContain('text-[10px]')
    expect(w.html()).toContain('text-xs')
  })

  it('不是引用的 code span 不产生按钮', () => {
    const w = render('`OOMKilled container web`', EXCERPT)
    expect(w.findAll('button')).toHaveLength(0)
  })
})
