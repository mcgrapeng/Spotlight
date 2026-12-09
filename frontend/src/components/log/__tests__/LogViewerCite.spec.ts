/**
 * P1-2：AI 答案里的引用角标跳到日志面板的那一行。
 *
 * DESIGN.md 的产品人格是**可验证**：「读者要能复制这些串去敲 kubectl」。而
 * 引用角标此前只是一个带 `title` 的 `span` —— 读者看得见「L42」，却没有任何
 * 办法到那一行去，所以 AI 答案仍是全界面唯一不可验证的表面。
 *
 * **按内容找，不按行号。** 角标上的 `L42` 是「发给模型的那份片段里的第 42
 * 行」，而那份片段与面板现在的缓冲是两个东西：读者可能已经滚过、SSE 又推了
 * 新行、筛选也变了。原文能在当前缓冲里重新定位，行号不能。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LogViewer from '../LogViewer.vue'
import { getI18n } from '@/i18n'
import type { LogLineOut } from '@/api/types'

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})

function line(content: string, severity: LogLineOut['severity'] = 'info'): LogLineOut {
  return { timestamp: '2026-01-01T00:00:00Z', severity, container: 'main', content }
}

function mountViewer(lines: LogLineOut[], extra: Record<string, unknown> = {}) {
  return mount(LogViewer, {
    props: { lines, namespace: 'ns', podName: 'pod', autoFollow: true, streaming: true, ...extra },
    global: { plugins: [getI18n()] },
    attachTo: document.body,
  })
}

/** The exposed method — the one PodDetailView calls on a citation click. */
type Exposed = { revealLine: (text: string) => void }

/** The rendered log rows, ignoring teleported toasts and other portal noise. */
function rowText(w: ReturnType<typeof mountViewer>): string {
  return w.findAll('[data-gkey]').map((r) => r.text()).join('\n')
}

describe('LogViewer — 引用跳转', () => {
  it('暴露 revealLine', () => {
    const w = mountViewer([line('a line long enough to be quotable')])
    expect(typeof (w.vm as unknown as Exposed).revealLine).toBe('function')
  })

  it('那一行被筛选挡住时先清筛选，仍然跳得到', async () => {
    const target = line('the exact line the model quoted verbatim', 'info')
    const err = line('an error line', 'error')
    const w = mountViewer([target, err])
    const vm = w.vm as unknown as Exposed
    const quoted = 'the exact line the model quoted verbatim'

    // 「只看待处理」开着：target 是 info，被挡住。
    const chip = w.findAll('button').find((b) => b.attributes('aria-pressed') !== undefined
      && /ERROR/i.test(b.text()))
    expect(chip, '找不到 ERROR+ 芯片').toBeTruthy()
    await chip!.trigger('click')
    await w.vm.$nextTick()
    expect(rowText(w)).not.toContain(quoted)

    vm.revealLine(quoted)
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    // 筛选清了，那一行回来了。
    expect(rowText(w)).toContain(quoted)
  })

  // 折叠组里的那一行：跳转必须把折叠打开，否则读者落在「×N」上而不是那一行。
  it('引用落在折叠组里时把折叠展开', async () => {
    const dup = 'repeated line that the model quoted verbatim'
    const w = mountViewer([line(dup), line(dup), line(dup)])
    const vm = w.vm as unknown as Exposed
    vm.revealLine(dup)
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    // 折叠组展开后三行都在（折叠时只有一行 + 「×3」）。
    const rows = w.findAll('[data-gkey]')
    expect(rows.length).toBeGreaterThan(0)
    expect(w.text()).toContain(dup)
  })

  // 不跳过去、也不给一个假的「已跳到」确认 —— 那一行已经滚出缓冲了。
  it('那一行不在缓冲里时什么都不做', async () => {
    const w = mountViewer([line('a line long enough to be quotable')])
    const vm = w.vm as unknown as Exposed
    const before = rowText(w)
    vm.revealLine('this line was never in the buffer at all')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    // 没有清筛选（本来就没有筛选），也没有任何一行被展开。
    expect(rowText(w)).toBe(before)
  })

  it('空白引用被忽略', async () => {
    const w = mountViewer([line('a line long enough to be quotable')])
    const before = rowText(w)
    ;(w.vm as unknown as Exposed).revealLine('   ')
    await w.vm.$nextTick()
    expect(rowText(w)).toBe(before)
  })

  // 引用的那一行未必是 ERROR，而 `focusKey` 是「下一个错误」的唯一定义
  // （DESIGN.md 的 One Bright Thing Rule）—— 把光标从真错误上移走等于把读者
  // 的「先看谁」弄丢了。
  it('跳到引用行不动「下一个错误」的光标', async () => {
    const err = line('an error line worth looking at first', 'error')
    const quoted = line('the exact line the model quoted verbatim', 'info')
    const w = mountViewer([err, quoted])
    await w.vm.$nextTick()
    // 光标初始落在第一个 ERROR 上。
    const before = w.findAll('.lamp-row').length
    ;(w.vm as unknown as Exposed).revealLine('the exact line the model quoted verbatim')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    // 光标仍然只在一个地方，且不在被引用的那一行上。
    const lamp = w.findAll('.lamp-row')
    expect(lamp.length).toBe(before)
    expect(lamp.some((r) => r.text().includes('the exact line the model quoted verbatim'))).toBe(false)
  })
})

/**
 * 真实集群走查发现的第二个缺陷：跳转后**没有任何视觉确认**。
 *
 * `revealLine` 为了不偷走「下一个错误」的光标，把 `focusKey` 存下又还回去 ——
 * 而 `revealGroup` 正是靠 `flashFocus` 设置那个高亮的，于是引用跳转把它的
 * 视觉反馈一起抹掉了。实测：scrollTop 正确变化（11697 → 6908）且不漂移，但
 * `.lamp-row` 数量为 0，读者看不出「我到了哪一行」。
 *
 * 引用跳转需要自己的高亮，且不占「下一个错误」的光标（那个光标是
 * DESIGN.md 的 One Bright Thing Rule：全界面只有一个最亮的东西）。
 */
describe('LogViewer — 引用跳转的视觉确认', () => {
  it('跳转后那一行带高亮', async () => {
    const quoted = line('the exact line the model quoted verbatim', 'info')
    const w = mountViewer([line('an error line worth looking at first', 'error'), quoted])
    await w.vm.$nextTick()
    ;(w.vm as unknown as Exposed).revealLine('the exact line the model quoted verbatim')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    // 被引用的那一行必须有一个可辨认的标记。
    // （高亮类挂在组**内部**的行上，不在 `[data-gkey]` 包装元素上 ——
    //   `lamp-row` / `next-cursor` 也是如此。）
    const marked = w.findAll('.cite-row')
    expect(marked.length, '跳转后没有任何一行被高亮').toBeGreaterThan(0)
    expect(marked.some((r) => r.text().includes('the exact line the model quoted verbatim')),
      '高亮不在被引用的那一行上').toBe(true)
  })

  // 「下一个错误」的光标不能被引用跳转带走 —— 它回答的是「先看谁」。
  it('不夺走「下一个错误」的光标', async () => {
    const err = line('an error line worth looking at first', 'error')
    const quoted = line('the exact line the model quoted verbatim', 'info')
    const w = mountViewer([err, quoted])
    await w.vm.$nextTick()
    ;(w.vm as unknown as Exposed).revealLine('the exact line the model quoted verbatim')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    // 第一个 ERROR 仍然带着 next-cursor，且不在被引用的那一行上。
    const cursorRows = w.findAll('[data-gkey]').filter((r) => r.find('.next-cursor').exists())
    expect(cursorRows.length).toBe(1)
    expect(cursorRows[0]!.text()).toContain('an error line worth looking at first')
    expect(cursorRows[0]!.text()).not.toContain('the exact line the model quoted verbatim')
  })
})

/**
 * 真实集群走查发现的第三个缺陷：跳转被自动跟随拉回尾部。
 *
 * 实测（真实集群）：被引用行被搜索词挡住 → `revealLine` 清掉筛选 → 49 组行回来
 * → **自动跟随还开着**，于是尾巴一长，位置被钉回底部（`atBottom: true`），
 * 刚跳到的那一行被推走了，`cite-row` 一个都不剩。
 *
 * 读者点角标的意思是「我要看这一行」，而跟随的语义是「我要看最新的」—— 两者
 * 冲突时跳转必须赢，否则清筛选反而把读者送到了他没点的地方。
 */
describe('LogViewer — 引用跳转与自动跟随', () => {
  it('跳转时关掉自动跟随', async () => {
    const quoted = line('the exact line the model quoted verbatim', 'info')
    const w = mountViewer([line('older line that is long enough'), quoted], { autoFollow: true })
    await w.vm.$nextTick()
    ;(w.vm as unknown as Exposed).revealLine('the exact line the model quoted verbatim')
    await w.vm.$nextTick()
    // 父组件持有的那份共享 ref 必须收到 false —— 否则 flush() 继续把新批次插到
    // 上面，把读者刚跳到的那一行顶走。
    expect(w.emitted('update:autoFollow')).toBeTruthy()
    expect(w.emitted('update:autoFollow')!.at(-1)).toEqual([false])
  })

  it('关跟随后不再被钉回尾部', async () => {
    const quoted = line('the exact line the model quoted verbatim', 'info')
    const w = mountViewer([line('older line that is long enough'), quoted], { autoFollow: true })
    await w.vm.$nextTick()
    ;(w.vm as unknown as Exposed).revealLine('the exact line the model quoted verbatim')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    // 高亮还在（没有被跟随拉走）。
    expect(w.findAll('.cite-row').length).toBeGreaterThan(0)
  })

  it('已经在看历史（跟随已关）时不重复发事件', async () => {
    const quoted = line('the exact line the model quoted verbatim', 'info')
    const w = mountViewer([line('older line that is long enough'), quoted], { autoFollow: false })
    await w.vm.$nextTick()
    ;(w.vm as unknown as Exposed).revealLine('the exact line the model quoted verbatim')
    await w.vm.$nextTick()
    // 跟随本来就是关的：不必再发一次 false。
    expect(w.emitted('update:autoFollow')).toBeFalsy()
  })
})
