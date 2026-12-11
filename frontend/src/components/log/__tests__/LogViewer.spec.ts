import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import LogViewer from '../LogViewer.vue'
import type { LogLineOut } from '@/api/types'
import { getI18n } from '@/i18n'

/**
 * 每条用例结束后自动卸载它挂载的东西。
 *
 * 实测这个文件带着一个 unhandled rejection（59 条全绿，但 Vitest 报
 * 「Errors 1」，整条命令因此看起来有失败）：
 *
 *   TypeError: Cannot read properties of null (reading 'insertBefore')
 *     at processCommentNode
 *
 * 根因是**三条用例没有 unmount**（`never puts the search highlight…` /
 * `shows "当前过滤无匹配"…` / `keeps the banner for a partial failure…`）。
 * 它们 `setValue` 之后留着一个活的 wrapper，而面板有一个 1500ms 的搜索历史
 * debounce（`searchHistoryTimer`）—— 那个 timer 到点时写 `recentSearches`，
 * 触发一次 patch，而那时 wrapper 所在的节点早已经被**后面**的用例卸载了。
 * 于是 `insertBefore` 打在 null 上。
 *
 * 逐条加 `wrapper.unmount()` 只能修这三条，下一条新用例忘了还是会犯。
 * `enableAutoUnmount` 把它变成机制而不是纪律 —— VTU 自己就是为这件事提供
 * 的。显式写了的 `unmount()` 照旧安全（第二次卸载是空操作）。
 */
enableAutoUnmount(afterEach)

// LogViewer reads its chrome through `useI18n()`, so every mount needs the same
// instance `main.ts` installs. Pinned to zh-CN because the assertions below are
// written against the Chinese copy — en-US is covered by messages.test.ts parity.
const i18n = getI18n()

beforeEach(() => {
  // The singleton outlives each test; rewind so `mount` is order-independent.
  i18n.global.locale.value = 'zh-CN'
  // 面板现在把筛选（级别 / 未识别 / 容器）存在 sessionStorage（见 LogViewer
  // 的「筛选持久化」）。而「counts each row within the other row's filter」
  // 那个用例会点 ERROR+ 芯片 —— 不清的话它写下的 `minSeverity: 3` 会被后面
  // 两个用例读到，而那两个用例断言的是「没有筛选」时的行数。
  sessionStorage.clear()
})

function line(severity: LogLineOut['severity'], content = `msg-${severity}`, container = 'main'): LogLineOut {
  return {
    timestamp: '2026-01-01T00:00:00Z',
    severity,
    container,
    content,
  }
}

/**
 * 搜索词是防抖的（120ms，见 LogViewer 的 appliedSearch）。
 *
 * 这两个测试断言的是「筛完之后的画面」，而 setValue 只改了输入框 —— 过滤
 * 还没跑。所以显式等过那个窗口，而不是把断言改松：它们要验证的行为没变，
 * 变的只是词何时生效。
 */
async function flushSearch(wrapper: ReturnType<typeof mount>) {
  await new Promise((r) => setTimeout(r, 140))
  await wrapper.vm.$nextTick()
}

function makeLines(n: number): LogLineOut[] {
  const sevs: LogLineOut['severity'][] = ['info', 'warn', 'error', 'debug']
  return Array.from({ length: n }, (_, i) => line(sevs[i % sevs.length]!, `m-${i}`))
}

describe('LogViewer', () => {
  it('renders the severity filter chips (全部 + ≥INFO/≥WARN/≥ERROR + 未识别)', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(20), unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const chips = wrapper.findAll('div[data-filter="severity"] button[aria-pressed]')
    // "全部" + 3 thresholds + 未识别 = 5. DEBUG is deliberately absent: its
    // rank is 0, the same as "全部", so it used to render as a second active
    // black pill while meaning exactly the same thing. 未识别 is not a rank
    // at all — unlabelled lines are a separate question, with their own
    // count, so that "INFO+ 513" can't claim 513 lines nobody read.
    expect(chips.length).toBe(5)
    const labels = chips.map((c) => c.text().toLowerCase()).join('|')
    expect(labels).toMatch(/error/)
    expect(labels).toMatch(/warn/)
    expect(labels).toMatch(/info/)
  })

  it('never has two filter chips active at the same time', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(20), unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const pressed = () =>
      wrapper.findAll('button[aria-pressed]').filter((c) => c.attributes('aria-pressed') === 'true')
    // Regression: "全部" and "DEBUG" both had rank 0, so both rendered as
    // active black pills — two contradicting states of the same control.
    expect(pressed().length).toBe(1)
  })

  it('计数为 0 的档位不占位 —— 没有行可筛就不渲染', () => {
    // 只有 error 和 warn 两行：INFO+ 和「未识别」都是 0。它们各有各的占位，
    // 读者却点不动（disabled）——一个点不动的档位只是在噪声里占一行。
    const wrapper = mount(LogViewer, {
      props: {
        lines: [
          { timestamp: '2026-01-01T00:00:00Z', severity: 'error', container: 'main', content: 'boom' },
          { timestamp: '2026-01-01T00:00:01Z', severity: 'warn', container: 'main', content: 'meh' },
        ],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    // v-show 落在元素自己的 style 上（display:none）；isVisible() 在
    // happy-dom 下不认这个 inline style，所以按 style 判定「看不见」。
    const visible = wrapper
      .findAll('button[aria-pressed]')
      .filter((c) => !(c.attributes('style') || '').includes('display: none'))
    const labels = visible.map((c) => c.text().toLowerCase()).join('|')
    expect(labels, '没有 INFO 行，INFO+ 就不该占位').not.toMatch(/info\+/)
    expect(labels, '没有未识别的行，「未识别」就不该占位').not.toContain(i18n.global.t('log.severityUnknown').toLowerCase())
    expect(labels, '有 ERROR 行，ERROR+ 必须在').toMatch(/error\+/)
  })

  it('never asks JSON.parse about a line that cannot be JSON', () => {
    // The panel used to ask JSON.parse about EVERY line and catch the
    // SyntaxError — one thrown exception per line. On a full buffer that
    // was 10,000 throws, and they cost more than the rest of the panel's
    // work put together: a 2.1 s CPU profile of which 1.4 s was the
    // throws, and a 260 ms long task while one batch of lines arrived.
    const parse = vi.spyOn(JSON, 'parse')
    mount(LogViewer, {
      props: { lines: makeLines(50), unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const askedAboutALine = parse.mock.calls.filter(([arg]) =>
      typeof arg === 'string' && /^m-\d+$/.test(arg),
    )
    expect(askedAboutALine).toEqual([])
    parse.mockRestore()
  })

  it('does not render a severity chip that would say the same as 全部', () => {
    // 20 INFO lines and nothing else: 「≥ INFO」 counts the same 20 as
    // 全部. Two chips, one number, one of them a different word for the
    // same control — which is how this panel once ended up with two
    // active pills at once.
    const onlyInfo = Array.from({ length: 20 }, () => line('info', 'm'))
    const wrapper = mount(LogViewer, {
      props: { lines: onlyInfo, unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const labels = wrapper.findAll('button[aria-pressed]').map((c) => c.text().toLowerCase())
    expect(labels.filter((l) => l.includes('info'))).toEqual([])
    // The levels with no lines stay put (disabled), so the row does not
    // jump around as lines arrive.
    expect(labels.some((l) => l.includes('warn'))).toBe(true)
  })

  it('keeps the severity badge out of the narrow-screen row', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: [line('error', 'boom')], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    // The badge is the row's third grid cell — it exists from the sm
    // breakpoint up. It used to be written `hidden sm:inline-flex`, but cn()
    // is twMerge(clsx(...)) and chipClasses() hands it `inline-flex`, which
    // wins the display group and deletes `hidden`. The badge then stayed on a
    // 390px screen, took the content cell, and pushed the message onto a
    // second row squeezed into 88px.
    const badge = wrapper.findAll('span').find((s) => s.text() === 'ERROR')
    expect(badge).toBeTruthy()
    expect(badge!.attributes('class')).toContain('max-sm:hidden')
  })

  it('wraps the severity chips instead of scrolling them off a narrow screen', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(20), unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    // ERROR+ is the chip an operator reaches for during an incident. At
    // 390px it sat 108px past the viewport edge, with no scroll cue, so the
    // panel looked like it had no errors to filter.
    const all = wrapper.findAll('button[aria-pressed]').find((b) => b.text().includes('全部'))
    expect(all).toBeTruthy()
    const row = all!.element.closest('div')
    expect(row!.className).toContain('flex-wrap')
  })

  it('lets the newest-line dot breathe only when a line actually arrives', async () => {
    const old = line('info', 'old-1')
    const wrapper = mount(LogViewer, {
      props: { lines: [old], streaming: true, unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const dot = () => wrapper.find('span.h-2.w-2.rounded-full[aria-hidden="true"]')
    expect(dot().exists()).toBe(true)
    // The stream is open but nothing has arrived. A permanent breath is an
    // attention tax that carries no information — it used to run forever
    // because the dot keyed off `streaming` instead of "a line just came in".
    expect(dot().attributes('class')).not.toContain('animate-pulse')

    await wrapper.setProps({ lines: [line('info', 'fresh'), old] })
    await wrapper.vm.$nextTick()
    expect(dot().attributes('class')).toContain('animate-pulse')
  })

  it('never puts the search highlight inside a colour class', async () => {
    // The rendered line carries `class="text-ansi-red"`. Replacing every match
    // of the query in the whole HTML put the <mark> INSIDE the class
    // attribute — so searching for "red" (or "text", or "ansi") broke the
    // colour of every line on screen.
    const wrapper = mount(LogViewer, {
      props: { lines: [line('info', 'first line')], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    await wrapper.find('input[aria-label="过滤日志"]').setValue('red')
    await wrapper.vm.$nextTick()
    // A line that arrives while the search is live renders with the
    // highlight applied — that is where the class attribute broke.
    await wrapper.setProps({
      lines: [line('error', '\x1b[31mred alarm\x1b[0m'), line('info', 'first line')],
    })
    await wrapper.vm.$nextTick()
    const broken = [...wrapper.element.querySelectorAll('[class]')].filter((el) =>
      (el.getAttribute('class') ?? '').includes('<mark'),
    )
    expect(broken).toEqual([])
    expect(wrapper.html()).toContain('class="text-ansi-red"')
  })

  it('makes the field chips select the lines that have that field', async () => {
    // The chip used to put `level=` in the search box. JSON lines spell the
    // field `"level":"ERROR"` — never `level=` — so every field chip filtered
    // to zero lines. The chip row was a dead control for the one case it
    // exists to serve.
    const wrapper = mount(LogViewer, {
      props: {
        lines: [line('info', '{"id":1,"level":"ERROR"}'), line('info', 'plain text line')],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    const chip = wrapper.findAll('button').find((b) => b.text() === 'level')
    expect(chip).toBeTruthy()
    await chip!.trigger('click')
    await flushSearch(wrapper)
    expect((wrapper.find('input[aria-label="过滤日志"]').element as HTMLInputElement).value).toBe('"level":')
    // The JSON line stays, the plain one goes.
    expect(wrapper.text()).toContain('"id":1')
    expect(wrapper.text()).not.toContain('plain text line')
  })

  it('字段芯片追加条件而不是覆盖搜索框', async () => {
    // 原来点击芯片直接 search.value = '"key":' —— 读者写好的其他条件被
    // 整个抹掉。一个字段条件不该吃掉别的条件。
    const wrapper = mount(LogViewer, {
      props: {
        lines: [
          line('info', '{"id":1,"level":"ERROR"}'),
          line('info', 'plain boom line'),
          line('info', 'plain quiet line'),
        ],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    const input = wrapper.find('input[aria-label="过滤日志"]')
    await input.setValue('boom')
    await flushSearch(wrapper)
    const chip = wrapper.findAll('button').find((b) => b.text() === 'level')
    await chip!.trigger('click')
    await flushSearch(wrapper)
    expect((input.element as HTMLInputElement).value).toBe('boom "level":')
    // 两个条件都生效：JSON 行带 level 字段但不含 boom，boom 行不带字段 —— 都走。
    expect(wrapper.text()).not.toContain('"id":1')
    expect(wrapper.text()).not.toContain('plain quiet line')
    // 清除字段过滤只摘字段 token，其余条件保留。
    const clear = wrapper.findAll('button').find((b) => b.text().includes('清除字段过滤'))
    await clear!.trigger('click')
    await flushSearch(wrapper)
    expect((input.element as HTMLInputElement).value).toBe('boom')
    expect(wrapper.text()).toContain('plain boom line')
    wrapper.unmount()
  })

  it('takes the keyboard without waiting for the mouse', async () => {
    // The panel's own placeholder advertises "/" (聚焦搜索). The shortcuts
    // used to be gated on the pointer being over the log, so the key it
    // advertises did nothing until the reader happened to move the mouse.
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(3), unreadCount: 0 },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await wrapper.vm.$nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('过滤日志')
    wrapper.unmount()
  })

  it('asks before clearing, exactly like the ⋯ menu does', async () => {
    // The keyboard path used to call clearAll() straight away, so "c"
    // destroyed the screen without the confirmation the mouse path asks
    // for.
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(3), unreadCount: 0 },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    await wrapper.vm.$nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(document.body.textContent ?? '').toContain('清空当前日志？')
    expect(wrapper.emitted('clear')).toBeUndefined()
    wrapper.unmount()
  })

  it('counts each row within the other row’s filter', async () => {
    // The two chip rows are two dimensions of ONE filter. Their numbers used
    // to describe the whole buffer, so with ERROR+ active the container row
    // still said "web 2,334" for lines that were not on screen.
    const wrapper = mount(LogViewer, {
      props: {
        lines: [
          line('error', 'boom', 'web'),
          line('error', 'boom2', 'sidecar'),
          line('info', 'fine', 'web'),
        ],
        unreadCount: 0,
        containers: ['web', 'sidecar'],
      },
      global: { plugins: [i18n] },
    })
    const containerRow = () => wrapper.findAll('[role="group"]')[0]!
    const containerNumbers = () =>
      containerRow().findAll('button').map((b) => b.text().replace(/\D/g, ''))
    // No level filter: every line counts.
    expect(containerNumbers()).toEqual(['3', '2', '1'])

    const errChip = wrapper.findAll('button[aria-pressed]').find((b) =>
      b.text().toLowerCase().includes('error'),
    )
    await errChip!.trigger('click')
    await wrapper.vm.$nextTick()
    // ERROR+ active: the containers count the errors only.
    expect(containerNumbers()).toEqual(['2', '1', '1'])
    // The level row still describes every level, so the reader can widen back.
    const levelRow = wrapper.findAll('[role="group"]')[0]!
    expect(levelRow.exists()).toBe(true)
    const allChip = wrapper.findAll('button[aria-pressed]').find((b) => b.text().includes('全部'))
    expect(allChip!.text().replace(/\D/g, '')).toBe('3')
  })

  it('hides the unread pill when unreadCount is 0', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(5), unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    expect(wrapper.text()).not.toContain('跳转')
  })

  it('renders ANSI-colored content as spans (pod-supplied colors preserved)', () => {
    const wrapper = mount(LogViewer, {
      props: {
        lines: [line('error', '\x1b[31mboom\x1b[0m rest')],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    // The row content should include a span wrapping "boom" with the red ANSI class
    const html = wrapper.html()
    expect(html).toContain('class="text-ansi-red"')
    expect(html).toContain('boom')
    // Plain text content is also present, escapes are dropped
    expect(html).toContain(' rest')
  })

  it('emits consume-unread when the user clicks the auto-follow toggle (off → on)', async () => {
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(5), unreadCount: 3 },
      global: { plugins: [i18n] },
    })
    // First click: autoFollow is true → flips to false (no emit, the user is
    // opting out of follow).
    const toggleBtn = wrapper.findAll('button').find((b) =>
      b.attributes('aria-label')?.includes('自动跟随'),
    )
    expect(toggleBtn).toBeTruthy()
    await toggleBtn!.trigger('click')
    expect(wrapper.emitted('consume-unread')).toBeUndefined()
    // Second click: autoFollow is false → flips to true, emit consume-unread.
    await toggleBtn!.trigger('click')
    expect(wrapper.emitted('consume-unread')).toBeTruthy()
  })

  it('keeps all public emits / props intact', () => {
    const wrapper = mount(LogViewer, {
      props: {
        lines: makeLines(3),
        streaming: true,
        unreadCount: 0,
        containers: ['a', 'b'],
      },
      global: { plugins: [i18n] },
    })
    // component emits (declared) — we just verify no thrown error with the full
    // prop shape; if props drift the test catches type errors at compile time.
    expect(wrapper.vm).toBeDefined()
    expect(wrapper.props('streaming')).toBe(true)
    expect(wrapper.props('containers')).toEqual(['a', 'b'])
  })

  it('paints per-severity 3px left bar (fatal/error/warn/info/debug)', () => {
    const wrapper = mount(LogViewer, {
      props: {
        lines: [
          line('critical', 'c'),
          line('error', 'e'),
          line('warn', 'w'),
          line('info', 'i'),
          line('debug', 'd'),
        ],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    // Rows use the responsive grid (sm:+ keeps the 72px badge column).
    // The per-row 5% severity background tint was removed as vestigial —
    // the 3px left bar is the scan signal.
    //
    // The DOM is oldest-first now (the tail is at the bottom), and the
    // `lines` prop is newest-first, so the rendered order is the REVERSE of
    // the prop: row 0 is the debug line, row 4 is the critical one.
    const rows = wrapper.findAll('div.grid[class*="sm:grid-cols"]')
    expect(rows.length).toBeGreaterThanOrEqual(5)
    const classOf = (i: number) => rows[i]!.attributes('class') ?? ''
    // debug: transparent bar (badge carries the signal)
    expect(classOf(0)).toContain('border-l-transparent')
    // info: faint green 30% bar — the same colour the severity cell uses for
    // info, so one row does not say "stable" twice in two colours.
    expect(classOf(1)).toContain('border-l-success/30')
    // warn: 60% amber bar
    expect(classOf(2)).toContain('border-l-warning/60')
    // error: 70% red bar
    expect(classOf(3)).toContain('border-l-[3px]')
    expect(classOf(3)).toContain('border-l-error/70')
    // critical: full-opacity red 3px bar
    expect(classOf(4)).toContain('border-l-[3px]')
    expect(classOf(4)).toContain('border-l-error')
  })

  it('clicking the trace-id bar sets search to trace:<uuid>', async () => {
    const tid = '11111111-2222-3333-4444-555555555555'
    const wrapper = mount(LogViewer, {
      props: {
        lines: [line('info', `started request ${tid}`), line('info', 'unrelated')],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    // The trace bar is the button with aria-label="按 trace_id <uuid> 过滤"
    const traceBtn = wrapper.find(`button[aria-label="按 trace_id ${tid} 过滤"]`)
    expect(traceBtn.exists()).toBe(true)
    await traceBtn.trigger('click')
    // The first <input> is the search box
    const searchInput = wrapper.find('input[aria-label="过滤日志"]')
    expect((searchInput.element as HTMLInputElement).value).toBe(`trace:${tid}`)
    // Clicking again clears the trace filter (toggle)
    await wrapper.find(`button[aria-label="按 trace_id ${tid} 过滤"]`).trigger('click')
    expect((searchInput.element as HTMLInputElement).value).toBe('')
  })

  it('shows the empty state with "暂无日志 / 等待容器输出…" when no lines arrive and streaming is true', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: [], streaming: true, unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    expect(wrapper.text()).toContain('暂无日志')
    expect(wrapper.text()).toContain('等待容器输出')
  })

  it('shows "日志已暂停" empty state when paused with no lines', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: [], streaming: false, unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    expect(wrapper.text()).toContain('暂无日志')
    expect(wrapper.text()).toContain('日志已暂停')
  })

  it('shows "当前过滤无匹配" + a clear button when filter hides all lines', async () => {
    const wrapper = mount(LogViewer, {
      props: {
        lines: [line('debug', 'noisy debug message')],
        streaming: true,
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    const searchInput = wrapper.find('input[aria-label="过滤日志"]')
    await searchInput.setValue('zzz_no_match_zzz')
    await flushSearch(wrapper)
    expect(wrapper.text()).toContain('当前过滤无匹配')
    const clearBtn = wrapper.findAll('button').find((b) => b.text().includes('清空过滤'))
    expect(clearBtn).toBeTruthy()
    await clearBtn!.trigger('click')
    expect((wrapper.find('input[aria-label="过滤日志"]').element as HTMLInputElement).value).toBe('')
  })

  it('renders an error banner with retry when error prop is set', async () => {
    const wrapper = mount(LogViewer, {
      props: {
        lines: [line('info', 'partial line that came through')],
        streaming: false,
        unreadCount: 0,
        error: '日志连接中断',
      },
      global: { plugins: [i18n] },
    })
    expect(wrapper.text()).toContain('日志连接中断')
    const retry = wrapper.find('button[aria-label="重试"]')
    expect(retry.exists()).toBe(true)
    await retry.trigger('click')
    // retry event is emitted, not a callback prop — parent wires it up
    expect(wrapper.emitted('retry')).toBeTruthy()
  })

  it('says the stream is disconnected, not that the reader paused it', () => {
    // 三种状态，不是两种。连接断了的时候写「已暂停」是在撒谎 ——「暂停」
    // 是读者自己按的，这里是他没按但流断了。事故时读者正是靠这行字判断
    // 「是我暂停的」还是「工具断了」。
    const wrapper = mount(LogViewer, {
      props: {
        lines: [line('info', 'partial line that came through')],
        streaming: false,
        unreadCount: 0,
        error: '日志连接中断',
      },
      global: { plugins: [i18n] },
    })
    expect(wrapper.text()).toContain('连接已断开')
    expect(wrapper.text()).not.toContain('已暂停')
    // And it must not claim to be live either.
    expect(wrapper.text()).not.toContain('实时')
  })

  it('still says "已暂停" when the reader paused it and nothing failed', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(3), streaming: false, unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    expect(wrapper.text()).toContain('已暂停')
    expect(wrapper.text()).not.toContain('连接已断开')
  })

  it('keeps the export actions in the overflow menu, enabled when there is something to export', async () => {
    // 复制 / 下载从工具栏的图标挪进了「⋯」菜单：它们是导出，不是值班动作，
    // 而 14px 的图标不说明任何事。菜单里每一项都有文字。
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(3), unreadCount: 0, podName: 'demo', namespace: 'ns' },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    // 工具栏上不再有这两个图标按钮。
    expect(wrapper.find('button[aria-label="下载日志"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="复制全部 (C)"]').exists()).toBe(false)

    await wrapper.find('button[aria-label="更多"]').trigger('click')
    await wrapper.vm.$nextTick()
    // popover content teleports to body
    const items = [...document.querySelectorAll('button')].filter((b) =>
      /下载日志|复制全部/.test(b.textContent ?? ''),
    )
    expect(items).toHaveLength(2)
    for (const item of items) expect(item.hasAttribute('disabled')).toBe(false)
    wrapper.unmount()
  })

  it('displays the keyboard help popover when the help button is clicked', async () => {
    const wrapper = mount(LogViewer, {
      props: { lines: makeLines(3), unreadCount: 0 },
      global: { plugins: [i18n] },
      attachTo: document.body,
    })
    const helpBtn = wrapper.find('button[aria-label="快捷键帮助 (?)"]')
    expect(helpBtn.exists()).toBe(true)
    await helpBtn.trigger('click')
    await wrapper.vm.$nextTick()
    // ponytail: popover content teleports to body — check document.body
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).toContain('快捷键')
    expect(bodyText).toContain('聚焦搜索')
    expect(bodyText).toContain('仅显示 error')
  })

  // 折叠签名曾把每个数字都换成 N，于是 `user 123 logged in` 和
  // `user 456 logged in` 会并成一组：两条不同的事件被藏成一行，而
  // 面板上那一行看起来纹丝不动。折叠要折叠「字面重复」，不是「看着像」。
  describe('fold grouping', () => {
    it('keeps lines apart when a bare number differs — that number is the event', () => {
      const wrapper = mount(LogViewer, {
        props: {
          lines: [
            line('info', 'user 123 logged in'),
            line('info', 'user 456 logged in'),
            line('info', 'user 789 logged in'),
          ],
          unreadCount: 0,
        },
        global: { plugins: [i18n] },
      })
      const badge = wrapper.findAll('span').find((s) => /^×\d+$/.test(s.text().trim()))
      expect(badge).toBeUndefined()
    })

    it('still folds a health check whose only difference is the client port', () => {
      // 折叠存在的理由就是这种噪声：同一个探针每十秒打一次，只有
      // 临时端口不同。折叠要折叠它，否则一屏全是同一条。
      const wrapper = mount(LogViewer, {
        props: {
          lines: [
            line('info', 'INFO: 10.0.0.192:54566 - "GET /api/health HTTP/1.1" 200 OK'),
            line('info', 'INFO: 10.0.0.192:49612 - "GET /api/health HTTP/1.1" 200 OK'),
            line('info', 'INFO: 10.0.0.192:51111 - "GET /api/health HTTP/1.1" 200 OK'),
          ],
          unreadCount: 0,
        },
        global: { plugins: [i18n] },
      })
      const badge = wrapper.findAll('span').find((s) => /^×\d+$/.test(s.text().trim()))
      expect(badge?.text().trim()).toBe('×3')
    })

    it('does not fold a 500 into the 200s around it', () => {
      // 状态码是裸数字：它决定这一行是正常还是故障。把 500 折进 200
      // 里，故障就从面板上消失了。
      const wrapper = mount(LogViewer, {
        props: {
          lines: [
            line('info', 'GET /api/health 200 OK'),
            line('info', 'GET /api/health 200 OK'),
            line('info', 'GET /api/health 200 OK'),
            line('error', 'GET /api/health 500 OK'),
            line('error', 'GET /api/health 500 OK'),
            line('error', 'GET /api/health 500 OK'),
          ],
          unreadCount: 0,
        },
        global: { plugins: [i18n] },
      })
      const badges = wrapper.findAll('span').filter((s) => /^×\d+$/.test(s.text().trim()))
      expect(badges.map((b) => b.text().trim())).toEqual(['×3', '×3'])
    })
  })

  it('fold group header shows a large ×N badge with severity tint', () => {
    const wrapper = mount(LogViewer, {
      props: {
        lines: Array.from({ length: 12 }, () => line('error', 'same repeated message')),
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    // The badge is a span containing ×N. Find it by text and assert its class includes
    // the severity tint (border-l-error/70 for error).
    const all = wrapper.findAll('span')
    const badge = all.find((s) => /^×\d+$/.test(s.text().trim()))
    expect(badge).toBeTruthy()
    const cls = badge!.attributes('class') ?? ''
    // error → border-l-error/70 from severityBorderFor()
    expect(cls).toMatch(/border-l-error/)
  })

  // Rows are wrapped in v-memo, which skips the whole subtree when its dependency
  // array is unchanged. The rows carry translated chrome (this aria-label lives
  // inside one), so the locale has to be part of that array — without it a locale
  // switch leaves every rendered row in the previous language.
  it('row chrome inside v-memo follows a locale switch', async () => {
    const tid = '11111111-2222-3333-4444-555555555555'
    const wrapper = mount(LogViewer, {
      props: { lines: [line('info', `started request ${tid}`)], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    expect(wrapper.find(`button[aria-label="按 trace_id ${tid} 过滤"]`).exists()).toBe(true)

    i18n.global.locale.value = 'en-US'
    await wrapper.vm.$nextTick()

    expect(wrapper.find(`button[aria-label="Filter by trace_id ${tid}"]`).exists()).toBe(true)
    expect(wrapper.find(`button[aria-label="按 trace_id ${tid} 过滤"]`).exists()).toBe(false)
  })
})

describe('LogViewer failure state', () => {
  it('says the read failed instead of "no logs yet"', () => {
    // The two used to render at the same time: a red banner saying the read
    // failed, and an empty-state block saying "暂无日志 · 等待容器输出…".
    // Both were true-looking and mutually contradictory.
    const wrapper = mount(LogViewer, {
      props: { lines: [], unreadCount: 0, error: 'Pod 或容器不存在（可能已经被删除）' },
      global: { plugins: [i18n] },
    })
    // The message is the backend's own words now — one place, one wording.
    expect(wrapper.text()).toContain('Pod 或容器不存在（可能已经被删除）')
    expect(wrapper.text()).not.toContain('暂无日志')
    expect(wrapper.text()).not.toContain('等待容器输出')
    // And the banner does not repeat it.
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('still shows the empty state when nothing failed', () => {
    const wrapper = mount(LogViewer, {
      props: { lines: [], unreadCount: 0, error: null },
      global: { plugins: [i18n] },
    })
    expect(wrapper.text()).toContain('暂无日志')
    expect(wrapper.text()).not.toContain('Pod 或容器不存在')
  })

  it('keeps the banner for a partial failure, and does not repeat it below', () => {
    // One container's stream died but there are still logs on screen: the
    // banner says so, the log area keeps the lines it has.
    const wrapper = mount(LogViewer, {
      props: {
        lines: [line('info', 'still streaming')],
        unreadCount: 0,
        error: 'sidecar 容器读取失败',
      },
      global: { plugins: [i18n] },
    })
    expect(wrapper.find('[role="alert"]').text()).toContain('sidecar 容器读取失败')
    expect(wrapper.text()).toContain('still streaming')
  })

  /**
   * 折叠行里嵌着一个真实的 `<button>`（trace 竖条），而折叠行自己是
   * `role="button"` + `@keydown.enter.prevent="toggleExpand"`。
   *
   * `@click.stop` 只拦 click，拦不住 keydown —— 键盘聚焦竖条按 Enter，事件
   * 冒到外层，于是一次按键同时过滤 trace **并且**展开折叠组。
   */
  describe('keyboard on the trace bar inside a fold row', () => {
    const TID = '11111111-2222-3333-4444-555555555555'

    /** Three identical lines fold into one run, so the row is a fold row. */
    function mountFoldWithTrace() {
      return mount(LogViewer, {
        props: {
          lines: [
            line('info', `span=${TID} ok`),
            line('info', `span=${TID} ok`),
            line('info', `span=${TID} ok`),
          ],
          unreadCount: 0,
        },
        global: { plugins: [i18n] },
      })
    }

    it('Enter on the trace bar does NOT expand the fold', async () => {
      const wrapper = mountFoldWithTrace()
      const bar = wrapper.find(`button[aria-label="按 trace_id ${TID} 过滤"]`)
      expect(bar.exists()).toBe(true)

      await bar.trigger('keydown', { key: 'Enter' })

      // The fold stayed collapsed: an expanded fold renders its extra rows and
      // drops the ×N count.
      const fold = wrapper.find('[role="button"][aria-expanded]')
      expect(fold.attributes('aria-expanded')).toBe('false')
    })

    it('Space on the trace bar does not expand the fold either', async () => {
      const wrapper = mountFoldWithTrace()
      const bar = wrapper.find(`button[aria-label="按 trace_id ${TID} 过滤"]`)
      await bar.trigger('keydown', { key: ' ' })
      expect(wrapper.find('[role="button"][aria-expanded]').attributes('aria-expanded')).toBe('false')
    })

    it('Enter on the fold row itself still expands it', async () => {
      // The guard must not have broken the row's own keyboard affordance.
      const wrapper = mountFoldWithTrace()
      await wrapper.find('[role="button"][aria-expanded]').trigger('keydown', { key: 'Enter' })
      expect(wrapper.find('[role="button"][aria-expanded]').attributes('aria-expanded')).toBe('true')
    })

    it('clicking the trace bar still filters the trace', async () => {
      // `stop()` on keydown must not have touched the click path.
      const wrapper = mountFoldWithTrace()
      await wrapper.find(`button[aria-label="按 trace_id ${TID} 过滤"]`).trigger('click')
      const input = wrapper.find('input[aria-label="过滤日志"]')
      expect((input.element as HTMLInputElement).value).toBe(`trace:${TID}`)
    })

    // 回归：展开的折叠行以前包着一个 `<Transition name="fade-fast">`，而那套
    // CSS 规则对 `display: contents` 无效（实测：max-height:0 下包装器高度
    // 68px 不变、transform 解析成 none、opacity:0 下子行照旧画出 26400 个
    // 红色像素）—— 它从来没生效过。Transition 和规则一起删了，这一条守住
    // 「删掉一个空转的东西不改变行为」：展开照旧出子行，收起照旧收回去。
    it('expands and collapses without a Transition wrapper', async () => {
      const wrapper = mountFoldWithTrace()
      const fold = () => wrapper.find('[role="button"][aria-expanded]')
      const inner = () =>
        wrapper.findAll('.severity-row').filter((r) => r.classes().includes('pl-7')).length

      expect(fold().attributes('aria-expanded')).toBe('false')
      expect(inner()).toBe(0)
      // 没有 Transition 也不该留下指向空规则的类名。（查元素类名而不是 HTML
      // 子串：模板注释里就写着 fade-fast 这个词，子串匹配会误报。）
      expect(wrapper.findAll('[class*="fade-fast"]').length).toBe(0)

      await fold().trigger('click')
      expect(fold().attributes('aria-expanded')).toBe('true')
      expect(inner()).toBe(2) // 3 行折叠 → 展开后多出 2 行

      await fold().trigger('click')
      expect(fold().attributes('aria-expanded')).toBe('false')
      expect(inner()).toBe(0)
    })
  })

  /**
   * 搜索框的清除按钮以前是一个裸的 14px 图标，命中区就是图标本身。
   * a11y 门禁量不到它 —— 夹具里没有搜索词，按钮从来不渲染。
   */
  describe('search clear button hit area', () => {
    it('is a 24×24 box, not a bare 14px icon', async () => {
      const wrapper = mount(LogViewer, {
        props: { lines: makeLines(3), unreadCount: 0 },
        global: { plugins: [i18n] },
      })
      const input = wrapper.find('input[aria-label="过滤日志"]')
      await input.setValue('boom')
      const clear = wrapper.find('button[aria-label="清除过滤"]')
      expect(clear.exists()).toBe(true)
      // size-6 = 24px. A bare icon would be 14×14.
      expect(clear.classes()).toContain('size-6')
    })

    it('clears the search', async () => {
      const wrapper = mount(LogViewer, {
        props: { lines: makeLines(3), unreadCount: 0 },
        global: { plugins: [i18n] },
      })
      const input = wrapper.find('input[aria-label="过滤日志"]')
      await input.setValue('boom')
      await wrapper.find('button[aria-label="清除过滤"]').trigger('click')
      expect((input.element as HTMLInputElement).value).toBe('')
    })
  })
})

/**
 * 筛选（级别 / 未识别 / 容器）要跨挂载存活。
 *
 * 以前它们完全不持久化：读者按 `e`（只看待处理）、选好容器、看了一屏 —— 切到
 * 「事件」页签再切回来，或者关掉面板重开，全部归零。折行模式是持久化的
 * （`appLogWrap`），而**决定屏幕上剩下哪些行**的那几个筛选不是。
 */
describe('LogViewer — 筛选持久化', () => {
  // cluster / namespace / podName 都缺省为空串，所以键是 `…log-filter:::`。
  const KEY = 'culprit:log-filter:::'

  function mountWith(lines: LogLineOut[], props: Record<string, unknown> = {}) {
    return mount(LogViewer, {
      props: { lines, unreadCount: 0, ...props },
      global: { plugins: [i18n] },
    })
  }

  it('keeps the severity filter across a remount', async () => {
    const lines = [line('error', 'boom'), line('info', 'fine')]
    const first = mountWith(lines)
    const errChip = first.findAll('button[aria-pressed]').find((b) =>
      b.text().toLowerCase().includes('error'),
    )
    await errChip!.trigger('click')
    await first.vm.$nextTick()
    expect(first.text()).not.toContain('fine')
    first.unmount()

    // Remount — same pod, same key.
    const second = mountWith(lines)
    expect(second.text()).toContain('boom')
    expect(second.text()).not.toContain('fine')
    second.unmount()
  })

  it('keeps the container filter across a remount', async () => {
    // 内容里不能有会互相误匹配的短串（'a' 会命中 "sidecar"）。
    const lines = [line('error', 'web-only-line', 'web'), line('error', 'sidecar-only-line', 'sidecar')]
    const first = mountWith(lines, { containers: ['web', 'sidecar'] })
    const sidecar = first.findAll('[role="group"] button').find((b) => b.text().includes('sidecar'))
    await sidecar!.trigger('click')
    await first.vm.$nextTick()
    expect(first.text()).not.toContain('web-only-line')
    first.unmount()

    const second = mountWith(lines, { containers: ['web', 'sidecar'] })
    expect(second.text()).toContain('sidecar-only-line')
    expect(second.text()).not.toContain('web-only-line')
    second.unmount()
  })

  it('removes the entry once every filter is back to default', async () => {
    const lines = [line('error', 'boom'), line('info', 'fine')]
    const first = mountWith(lines)
    const errChip = first.findAll('button[aria-pressed]').find((b) =>
      b.text().toLowerCase().includes('error'),
    )
    await errChip!.trigger('click')
    await first.vm.$nextTick()
    expect(sessionStorage.getItem(KEY)).not.toBeNull()

    // Back to 全部.
    const all = first.findAll('button[aria-pressed]').find((b) => b.text().includes('全部'))
    await all!.trigger('click')
    await first.vm.$nextTick()
    expect(sessionStorage.getItem(KEY)).toBeNull()
    first.unmount()
  })

  it('does not write the search term into the filter entry', async () => {
    // 搜索词每次都不同，而 `appLogSearchHistory` 已经管了「最近搜过什么」。
    // 把打到一半的词存下来，会让输入框显得记得读者的半句话。
    const w = mountWith([line('info', 'hello world')])
    await w.find('input[aria-label="过滤日志"]').setValue('hel')
    await flushSearch(w)
    expect(sessionStorage.getItem(KEY)).toBeNull()
    w.unmount()
  })

  it('ignores a stored value that is not the shape it wrote', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ minSeverity: 'lots', unknownOnly: 7, container: 42 }))
    const w = mountWith([line('error', 'boom'), line('info', 'fine')])
    // Nothing was applied: both lines are on screen.
    expect(w.text()).toContain('boom')
    expect(w.text()).toContain('fine')
    w.unmount()
  })

  it('drops a stored container that this pod no longer has', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ minSeverity: 0, unknownOnly: false, container: 'gone' }))
    const w = mountWith([line('error', 'still-here', 'web')], { containers: ['web'] })
    // The selection was dropped, so every line is shown rather than none.
    expect(w.text()).toContain('still-here')
    w.unmount()
  })
})

describe('LogViewer 行多选', () => {
  function mountLines() {
    return mount(LogViewer, {
      props: { lines: makeLines(4), unreadCount: 0 },
      global: { plugins: [i18n] },
    })
  }

  it('Cmd/Control+点击切换整行组的选择，并发出 update:selectedLines', async () => {
    const w = mountLines()
    const rows = w.findAll('.severity-row')
    expect(rows.length).toBeGreaterThan(1)
    await rows[0].trigger('click', { ctrlKey: true })
    const sel = w.emitted('update:selectedLines')
    expect(sel).toBeTruthy()
    expect(sel!.at(-1)![0] as LogLineOut[]).toHaveLength(1)
    // v-memo 那一行的依赖若漏了选择状态，选中底色永远不会出现。
    await w.vm.$nextTick()
    expect(rows[0].classes()).toContain('sel-row')
    // 再点一次整组反选。
    await rows[0].trigger('click', { ctrlKey: true })
    expect(w.emitted('update:selectedLines')!.at(-1)![0] as LogLineOut[]).toHaveLength(0)
  })

  it('Shift+点击选区（替换式，同文件管理器）', async () => {
    const w = mountLines()
    const rows = w.findAll('.severity-row')
    await rows[0].trigger('click', { ctrlKey: true })
    await rows[2].trigger('click', { shiftKey: true })
    const sel = w.emitted('update:selectedLines')!.at(-1)![0] as LogLineOut[]
    expect(sel.length).toBeGreaterThanOrEqual(3)
  })

  it('普通点击不选行 —— 那是留给划词复制的', async () => {
    const w = mountLines()
    await w.findAll('.severity-row')[0].trigger('click')
    expect(w.emitted('update:selectedLines')?.at(-1)?.[0] ?? []).toHaveLength(0)
  })

  it('选中条说清选了几行，并能一键清除', async () => {
    const w = mountLines()
    await w.findAll('.severity-row')[0].trigger('click', { metaKey: true })
    await w.vm.$nextTick()
    expect(w.text()).toContain('已选 1 行')
    const clearBtn = w.findAll('button').find((b) => b.text().includes('清除选择'))
    expect(clearBtn).toBeTruthy()
    await clearBtn!.trigger('click')
    expect(w.emitted('update:selectedLines')!.at(-1)![0] as LogLineOut[]).toHaveLength(0)
    await w.vm.$nextTick()
    expect(w.text()).not.toContain('已选')
    w.unmount()
  })
})

describe('LogViewer 正则 / 大小写开关', () => {
  function mountLines() {
    return mount(LogViewer, {
      props: {
        lines: [
          line('info', 'retry 3 times'),
          line('info', 'retry x times'),
          line('info', 'plain'),
        ],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
  }

  it('正则开关让过滤器按模式筛，非法正则给提示且按字面匹配', async () => {
    const w = mountLines()
    const input = w.find('input[aria-label="过滤日志"]')
    const regexBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '正则')!
    expect(regexBtn.attributes('aria-pressed')).toBe('false')
    await regexBtn.trigger('click')
    await input.setValue('retry \\d')
    await flushSearch(w)
    expect(w.text()).toContain('retry 3 times')
    expect(w.text()).not.toContain('retry x times')

    // 打半个括号：面板不筛不出行，还要说清在按字面匹配。
    await input.setValue('retry (')
    await flushSearch(w)
    expect(w.text()).toContain('正则不合法')
    w.unmount()
  })

  it('大小写开关与筛选一起持久化（同 StoredFilters）', async () => {
    const w = mountLines()
    const caseBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '区分大小写')!
    await caseBtn.trigger('click')
    await w.vm.$nextTick()
    let stored: Record<string, unknown> = {}
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)
      if (k && k.includes('log-filter')) stored = JSON.parse(sessionStorage.getItem(k) ?? '{}')
    }
    expect(stored.caseSensitive).toBe(true)
    w.unmount()
  })
})

describe('LogViewer 时间窗口', () => {
  it('选时间档发出 update:since，档名在按钮上如实显示', async () => {
    const w = mount(LogViewer, {
      props: { lines: makeLines(3), unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const btn = w.findAll('button').find((b) => b.attributes('aria-label') === '时间范围')!
    expect(btn.text()).toContain('不限')
    await btn.trigger('click')
    await w.vm.$nextTick()
    // Popover 内容可能传送到 body：两边都找。
    const scope = [w.element as HTMLElement, document.body]
    let opt: HTMLElement | undefined
    for (const root of scope) {
      opt = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('最近 1 小时'))
      if (opt) break
    }
    expect(opt).toBeTruthy()
    opt!.click()
    await w.vm.$nextTick()
    expect(w.emitted('update:since')!.at(-1)![0]).toBe('1h')
    // 换档后按钮名跟着变 —— 屏幕上要一直说清窗口是什么。
    await w.setProps({ since: '1h' })
    expect(w.findAll('button').find((b) => b.attributes('aria-label') === '时间范围')!.text()).toContain('最近 1 小时')
    w.unmount()
    document.body.innerHTML = ''
  })
})

describe('LogViewer trace 面板', () => {
  it('⋯ 菜单打开 trace 列表，点一行变成 trace 过滤', async () => {
    const tid = '11111111-2222-3333-4444-555555555555'
    const w = mount(LogViewer, {
      props: {
        lines: [line('info', `req start ${tid}`), line('error', `boom ${tid}`), line('info', 'no trace here')],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    const menuBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '更多')!
    await menuBtn.trigger('click')
    await w.vm.$nextTick()
    // 菜单项与对话框都可能传送到 body：两边都找。
    const roots = [w.element as HTMLElement, document.body]
    const findIn = (pred: (b: HTMLButtonElement) => boolean) => {
      for (const root of roots) {
        const hit = Array.from(root.querySelectorAll('button')).find((b) => pred(b as HTMLButtonElement))
        if (hit) return hit as HTMLButtonElement
      }
      return undefined
    }
    const item = findIn((b) => b.textContent?.includes('Trace 列表') ?? false)!
    expect(item).toBeTruthy()
    item.click()
    await w.vm.$nextTick()

    // 面板里每行一个请求；点它 = trace 过滤。
    const row = findIn((b) => (b.getAttribute('title') ?? '') === tid)!
    expect(row).toBeTruthy()
    row.click()
    await w.vm.$nextTick()
    const input = w.find('input[aria-label="过滤日志"]').element as HTMLInputElement
    expect(input.value).toBe(`trace:${tid}`)
    w.unmount()
    document.body.innerHTML = ''
  })

  it('没有 trace 的缓冲说清「没有」，不摆空列表', async () => {
    const w = mount(LogViewer, {
      props: { lines: [line('info', 'plain line')], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    // 无 trace 时入口直接禁用 —— 打开一个空面板是白跑一趟。
    const menuBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '更多')!
    await menuBtn.trigger('click')
    await w.vm.$nextTick()
    const roots = [w.element as HTMLElement, document.body]
    let item: HTMLButtonElement | undefined
    for (const root of roots) {
      item = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('Trace 列表')) as HTMLButtonElement | undefined
      if (item) break
    }
    expect(item!.disabled).toBe(true)
    w.unmount()
    document.body.innerHTML = ''
  })
})

describe('未识别芯片的 no-op 规则', () => {
  /** v-show 只是 style=display:none，元素还在 DOM 里 —— 按 style 过滤。 */
  function visibleChips(w: ReturnType<typeof mount>) {
    return w.findAll('div[data-filter="severity"] button[aria-pressed]')
      .filter((c) => !(c.attributes('style') || '').includes('display: none'))
  }

  it('全部行都未识别时，未识别芯片不渲染 —— 与「全部」同数 = 点了也不会变', () => {
    // 用户实测：500 行全未识别，两枚芯片都写着 500，点哪个列表都不动。
    const w = mount(LogViewer, {
      props: {
        lines: [line('unknown', 'a'), line('unknown', 'b')],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    expect(visibleChips(w)).toHaveLength(1) // 只有「全部」
    w.unmount()
  })

  it('有已识别行时，未识别芯片照常渲染（点了真的收窄列表）', () => {
    const w = mount(LogViewer, {
      props: {
        lines: [line('unknown', 'a'), line('info', 'b')],
        unreadCount: 0,
      },
      global: { plugins: [i18n] },
    })
    // 全部 + INFO+ + 未识别 = 3（WARN+/ERROR+ 计数为 0，不占位）。
    expect(visibleChips(w)).toHaveLength(3)
    w.unmount()
  })
})
