import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, RouterLinkStub, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return { ...actual, useRoute: () => ({ name: 'dashboard', query: {}, params: {} }) }
})

vi.mock('@/stores/cluster', () => {
  const reactiveObj: any = { activeCluster: 'demo-cluster', activeNamespace: 'default' }
  return { useClusterStore: () => reactiveObj }
})

vi.mock('@/api/endpoints', () => ({
  aiApi: {
    listProviders: vi.fn(async () => [
      { id: 1, name: 'OpenAI', provider: 'openai', model: 'gpt-4o-mini', enabled: true },
    ]),
    askStream: vi.fn(),
    analyze: vi.fn(),
    analyzeStream: vi.fn(),
  },
  podsApi: {
    stats: vi.fn(async () => ({
      total_pods: 287, running: 258, pending: 17, failed: 0, succeeded: 12,
      warning_events: 25, nodes_ready: 3, nodes_total: 3, restart_top: [], recent_warns: [],
    })),
  },
}))

import AIPanel from '@/components/ai/AIPanel.vue'
import { useAiStore } from '@/stores/ai'
import { getI18n } from '@/i18n'
import { aiApi, podsApi } from '@/api/endpoints'

const i18n = getI18n()

beforeEach(() => {
  setActivePinia(createPinia())
  i18n.global.locale.value = 'zh-CN'
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

function mountPanel() {
  return mount(AIPanel, {
    global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
    attachTo: document.body,
  })
}

/** The sheet is teleported to the body, so the DOM is queried there. */
function askButton(): HTMLButtonElement {
  const buttons = Array.from(document.querySelectorAll('button'))
  const btn = buttons.find((b) => b.textContent?.includes('提问'))
  if (!btn) throw new Error('no ask button in the DOM')
  return btn
}

/** analyze 模式的提交按钮。loading 时它被「停止」换掉 —— 找不到就是还在飞。 */
function analyzeButton(): HTMLButtonElement {
  const btn = Array.from(document.querySelectorAll('button'))
    .find((b) => b.textContent?.trim() === '分析')
  if (!btn) throw new Error('no analyze button in the DOM (still loading?)')
  return btn
}

/** 流式答案按帧合批，所以断言之前要等一帧。 */
function frame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

describe('AIPanel streaming', () => {
  it('does not let a previous session\'s stream write into a reopened panel', async () => {
    const store = useAiStore()
    // The stream hands over one piece, then waits for the gate. The test
    // opens the gate after the panel has been reopened, so the second
    // piece arrives while the panel belongs to a different question.
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    ;(aiApi.askStream as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (_id: number, _q: string, _c: string, onDelta: (t: string) => void) => {
        onDelta('第一段')
        await gate
        onDelta('第二段')
      },
    )

    // The panel is mounted once and watches the request counter, so the
    // first open has to come after the mount.
    mountPanel()
    store.openAsk()
    await flushPromises()
    const input = document.querySelector('#ai-question') as HTMLInputElement
    input.value = '哪个 Pod 在反复重启？'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    askButton().click()
    await flushPromises()
    await frame()
    expect(document.body.textContent).toContain('第一段')

    // The reader closes the panel and asks something else. The old stream
    // is still running.
    store.close()
    store.openAsk()
    await flushPromises()
    await frame()
    // 第一段 is now deliberately kept — closing the panel must not throw away
    // an answer the reader waited tens of seconds for (and paid for). What it
    // must NOT do is present it as a fresh answer: the panel says it is the
    // previous one.
    expect(document.body.textContent).toContain('第一段')
    expect(document.body.textContent).toContain('这是上一次提问的答案')

    // The tail of the OLD answer arrives now.
    release()
    await flushPromises()
    await frame()

    // It must not land in the new panel.
    expect(document.body.textContent).not.toContain('第二段')
  })

  it('drops the restored answer once the reader asks a new question', async () => {
    const store = useAiStore()
    ;(aiApi.askStream as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (_id: number, _q: string, _c: string, onDelta: (t: string) => void) => {
        onDelta('旧答案')
      },
    )
    mountPanel()
    store.openAsk()
    await flushPromises()
    const input = document.querySelector('#ai-question') as HTMLTextAreaElement
    input.value = '第一个问题'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    askButton().click()
    await flushPromises()
    await frame()
    expect(document.body.textContent).toContain('旧答案')

    store.close()
    store.openAsk()
    await flushPromises()
    await frame()
    expect(document.body.textContent).toContain('旧答案')

    // 「新问题」：上一条真的丢掉，标记也跟着消失。
    const fresh = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.trim() === '新问题',
    ) as HTMLButtonElement
    expect(fresh).toBeTruthy()
    fresh.click()
    await flushPromises()
    await frame()
    expect(document.body.textContent).not.toContain('旧答案')
    expect(document.body.textContent).not.toContain('这是上一次提问的答案')
  })
})

describe('AIPanel 提问框', () => {
  it('是多行输入框：回车换行，⌘/Ctrl+回车才提问', async () => {
    const store = useAiStore()
    mountPanel()
    store.openAsk()
    await flushPromises()

    const box = document.querySelector('#ai-question') as HTMLTextAreaElement
    // It used to be a single-line Input, so a question with a clause in
    // it had to be crammed onto one line.
    expect(box.tagName).toBe('TEXTAREA')

    ;(aiApi.askStream as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async () => {},
    )
    box.value = '哪个 Pod 在反复重启？是同一个吗？'
    box.dispatchEvent(new Event('input'))
    await flushPromises()

    // Enter inserts a newline — it must not submit, and it must not be
    // swallowed either: a `.prevent` on a no-op handler used to block the
    // newline, so Enter did nothing at all while the hint promised a newline.
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    box.dispatchEvent(enter)
    await flushPromises()
    expect(aiApi.askStream).not.toHaveBeenCalled()
    expect(enter.defaultPrevented).toBe(false)

    // ⌘+Enter submits.
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))
    await flushPromises()
    expect(aiApi.askStream).toHaveBeenCalled()
  })

  it('给模型的快照按当前命名空间取，不是全集群', async () => {
    const store = useAiStore()
    const { podsApi } = await import('@/api/endpoints')
    mountPanel()
    store.openAsk()
    await flushPromises()

    // The stats used to be cluster-wide while the panel said "namespace
    // kube-system" — the model got a namespace and a list of pods from
    // somewhere else.
    expect(podsApi.stats).toHaveBeenCalledWith('demo-cluster', 'default')
  })

  it('事件入口的预置上下文直接用，不抓集群快照', async () => {
    const store = useAiStore()
    ;(aiApi.askStream as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (...args: unknown[]) => {
        const onDelta = args[3] as (t: string) => void
        onDelta('ok')
        return Promise.resolve()
      },
    )
    mountPanel()
    store.openAsk('what happened?', {
      context: 'RAW EVENTS', summary: 'default/web-0 · 6 events',
    })
    await flushPromises()

    // 两份上下文不能混：预置的事件原文就是模型要看的全部。
    expect(podsApi.stats).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('default/web-0 · 6 events')

    askButton().click()
    await flushPromises()
    expect((aiApi.askStream as unknown as ReturnType<typeof vi.fn>).mock.calls[0][2]).toBe('RAW EVENTS')
  })
})

describe('AIPanel 日志片段', () => {
  it('范围声明随请求发出，读者与模型看到同一个范围', async () => {
    const store = useAiStore()
    ;(aiApi.analyzeStream as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
    mountPanel()
    store.openAnalyze({
      namespace: 'default', name: 'p', logContent: 'a\nb',
      scope: 'level>=error trace=9f2c',
    })
    await flushPromises()
    // 面板先把范围亮给读者。
    expect(document.body.textContent).toContain('level>=error trace=9f2c')
    analyzeButton().click()
    await flushPromises()
    const call = (aiApi.analyzeStream as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[5]).toBeTypeOf('string') // question（默认或自定义）
    expect(call[6]).toBe('level>=error trace=9f2c') // scope
  })

  it('发出去的是最近 200 行，按时间正序', async () => {
    const store = useAiStore()
    ;(aiApi.analyzeStream as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
    mountPanel()
    // 调用方的约定：logContent 是时间正序（最早在前）。
    const lines = Array.from({ length: 300 }, (_, i) => `line-${i}`)
    store.openAnalyze({ namespace: 'default', name: 'p', logContent: lines.join('\n') })
    await flushPromises()
    analyzeButton().click()
    await flushPromises()

    // 面板取尾部 200 行 = 最近 200 行；prompt 告诉模型 most recent last，
    // 所以顺序也必须是正序 —— 这两件事都建立在同一个约定上。
    const sent = (aiApi.analyzeStream as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0][4] as string[]
    expect(sent).toHaveLength(200)
    expect(sent[0]).toBe('line-100')
    expect(sent[sent.length - 1]).toBe('line-299')
  })

  it('没权限读日志时说没权限，不说「最近 0 行」', async () => {
    const store = useAiStore()
    mountPanel()
    store.openAnalyze({
      namespace: 'default', name: 'p', logContent: '', logPermission: 'pods.logs',
    })
    await flushPromises()

    // 「最近 0 行」是关于这个 Pod 的一句假事实 —— 值班的人会据此去做别的检查。
    expect(document.body.textContent).toContain('pods.logs')
    expect(document.body.textContent).not.toContain('最近 0 行')
    expect(analyzeButton().disabled).toBe(true)
  })
})

describe('AIPanel 在飞的请求', () => {
  it('提问中重开面板，按钮不会永久禁用', async () => {
    const store = useAiStore()
    // 永远不 resolve：loading 停在 true。
    ;(aiApi.analyzeStream as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise(() => {}),
    )
    mountPanel()
    store.openAnalyze({ namespace: 'default', name: 'p', logContent: 'a\nb' })
    await flushPromises()
    analyzeButton().click()
    await flushPromises()
    expect(document.body.textContent).toContain('停止')

    // 重开：旧 submit 的 finally 因 answerSeq 已变而跳过，loading 以前没人清，
    // 于是按钮永远点不了，只能刷新页面。
    store.openAnalyze({ namespace: 'default', name: 'p', logContent: 'a\nb' })
    await flushPromises()
    expect(analyzeButton().disabled).toBe(false)
  })

  it('「停止」掐掉请求，并且不报超时', async () => {
    const store = useAiStore()
    ;(aiApi.analyzeStream as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (...args: unknown[]) => new Promise((_resolve, reject) => {
        // 按类型找 signal，不按下标 —— 参数表每加一个字段，下标就变一次。
        const signal = args.find((a) => a instanceof AbortSignal) as AbortSignal
        signal.addEventListener('abort', () => {
          const e: any = new Error('canceled')
          e.name = 'CanceledError'
          e.code = 'ERR_CANCELED'
          reject(e)
        })
      }),
    )
    mountPanel()
    store.openAnalyze({ namespace: 'default', name: 'p', logContent: 'a\nb' })
    await flushPromises()
    analyzeButton().click()
    await flushPromises()

    const stop = Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === '停止')
    if (!stop) throw new Error('no stop button while loading')
    stop.click()
    await flushPromises()

    // 读者自己停的，不是模型超时。
    expect(document.body.textContent).not.toContain('超时')
    expect(analyzeButton().disabled).toBe(false)
  })

  // 分诊板的「问 AI」入口带着一个已经写好的问题进来 —— 读者不用自己打。
  // 预填必须赢过「还回上一条」，而上一条是他上一次问的。
  it('prefills the question, and the prefill wins over the previous exchange', async () => {
    const store = useAiStore()
    mountPanel()
    // 先有一条上一轮的问答。
    store.openAsk('上一轮的问题')
    await flushPromises()
    const box = document.querySelector('#ai-question') as HTMLTextAreaElement
    expect(box.value).toBe('上一轮的问题')

    // 带着新问题重开。
    store.openAsk('3 个 Pod 频繁重启，为什么？')
    await flushPromises()
    const next = document.querySelector('#ai-question') as HTMLTextAreaElement
    expect(next.value).toBe('3 个 Pod 频繁重启，为什么？')
    // 预填不是「还回来的上一条」，所以不能挂那条「依据可能已过时」的警告。
    expect(document.body.textContent).not.toContain('上一条')
  })

  // 预填只属于这一次打开 —— 下次从 ⌘J 进来，提问框不能留着一句别人的问题。
  it('does not carry the prefill into the next open', async () => {
    const store = useAiStore()
    mountPanel()
    store.openAsk('带着的问题')
    await flushPromises()
    store.openAsk()
    await flushPromises()
    const box = document.querySelector('#ai-question') as HTMLTextAreaElement
    expect(box.value).toBe('')
  })
})

/**
 * 失败之后读者要能重试。
 *
 * 以前错误态只有一行字：ask 模式跑几十秒、花模型的钱，而他写好的问题还在
 * 框里 —— 没按钮他得自己重新按提交，或者更糟：以为问题出在提问上，去改写
 * 问题。
 */
describe('AIPanel retry', () => {
  /** All buttons whose text is exactly the retry label. */
  function retryButtons(): HTMLButtonElement[] {
    return Array.from(document.querySelectorAll('button'))
      .filter((b) => b.textContent?.trim() === '重试')
  }

  async function askAndFail(error: unknown) {
    const store = useAiStore()
    ;(aiApi.askStream as unknown as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(error)
      .mockImplementationOnce(async (_id: number, _q: string, _c: string, onDelta: (t: string) => void) => {
        onDelta('重试后的答案')
      })
    mountPanel()
    store.openAsk()
    await flushPromises()
    const input = document.querySelector('#ai-question') as HTMLTextAreaElement
    input.value = '哪个 Pod 在反复重启？'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    askButton().click()
    await flushPromises()
    await frame()
  }

  it('offers a retry after a timeout, and retrying reuses the question', async () => {
    await askAndFail({ code: 'ECONNABORTED' })

    expect(document.body.textContent).toContain('请求超时')
    expect(retryButtons().length).toBe(1)

    // The question the reader typed is still in the box — retry must not
    // make him type it again.
    const input = document.querySelector('#ai-question') as HTMLTextAreaElement
    expect(input.value).toBe('哪个 Pod 在反复重启？')

    retryButtons()[0]!.click()
    await flushPromises()
    await frame()

    // The error cleared and the second attempt's answer is on screen.
    expect(document.body.textContent).not.toContain('请求超时')
    expect(document.body.textContent).toContain('重试后的答案')
    // Two attempts were actually made.
    expect(vi.mocked(aiApi.askStream).mock.calls.length).toBe(2)
  })

  it('keeps the part of a streamed answer that already arrived', async () => {
    // ask 是流式的：超时那一刻答案已经写出了一部分，而那部分是读者花了钱
    // 等来的。重试如果从头清空，就把它丢了。
    const store = useAiStore()
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    ;(aiApi.askStream as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (_id: number, _q: string, _c: string, onDelta: (t: string) => void) => {
        onDelta('已经写出来的半截')
        await gate
        throw { code: 'ECONNABORTED' }
      },
    )
    mountPanel()
    store.openAsk()
    await flushPromises()
    const input = document.querySelector('#ai-question') as HTMLTextAreaElement
    input.value = '问题'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    askButton().click()
    await flushPromises()
    await frame()
    expect(document.body.textContent).toContain('已经写出来的半截')

    release()
    await flushPromises()
    await frame()

    // The failure is reported AND the partial answer survived.
    expect(document.body.textContent).toContain('请求超时')
    expect(document.body.textContent).toContain('已经写出来的半截')
  })

  it('does NOT offer a retry for a permission denial', async () => {
    // 重试不会授予权限 —— 这条规则已经守在日志面板、Pod 列表、事件页上，
    // 这个面板的权限拒绝以前是裸文字。
    await askAndFail({
      response: { status: 403, data: { detail: { code: 'forbidden', permission: 'ai.use', message: '没有权限' } } },
    })
    expect(retryButtons().length).toBe(0)
    expect(document.body.textContent).toContain('ai.use')
  })
})

/**
 * 真实集群走查发现的缺陷：面板打开时，点日志区任何元素会立刻关闭它。
 *
 * DESIGN.md 写的是「AI 分析停靠在右侧，无遮罩、非模态 ——『看着日志问问题』不是
 * 弹层」。实测面板确实是非模态的（`aria-modal` 为 null、无遮罩、外部未 inert），
 * 配置也对（`:modal="!inline"` + `:trap-focus="!inline"`），但在日志区
 * `pointerdown` 的瞬间面板就消失了：点「跟随」、点「暂停」、点日志行都会关，
 * 只有滚动和点「更多」不会。
 *
 * 读者点一下日志行准备对照 AI 的说法，面板就没了 —— 而这正是这个面板存在的理由。
 */
describe('AIPanel — 停靠时点日志区不关面板', () => {
  function mountDocked() {
    return mount(AIPanel, {
      props: { inline: true },
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
      attachTo: document.body,
    })
  }

  /**
   * reka 把这两个事件作为 **`bubbles: false` 的 CustomEvent** 直接派发在**被点的
   * 外部元素**上（`DismissableLayer/utils.js` 的 `handleAndDispatchCustomEvent`），
   * 所以只有 document 的捕获阶段能拦到；Vue 的 `@pointer-down-outside` 接的是
   * emit，实测拦不住。
   *
   * 两个都要拦：只拦 `pointerDownOutside` 时实测面板仍然关闭 —— 点按钮会让它
   * 获得焦点，`focusOutside` 走 `focusin` 这条独立分支把它关了。
   */
  function dispatchOutside(target: HTMLElement, name: string): boolean {
    const ev = new CustomEvent(name, {
      bubbles: false,
      cancelable: true,
      detail: { originalEvent: { target } },
    })
    target.dispatchEvent(ev)
    return ev.defaultPrevented
  }

  /** 面板外的一个可点元素（模拟日志区的按钮）。 */
  function outsideButton(): HTMLButtonElement {
    const b = document.createElement('button')
    b.textContent = '跟随'
    document.body.appendChild(b)
    return b
  }

  it('停靠时 pointerDownOutside 被拦住', async () => {
    const store = useAiStore()
    store.openAsk()
    const w = mountDocked()
    await flushPromises()
    const out = outsideButton()
    expect(
      dispatchOutside(out, 'dismissableLayer.pointerDownOutside'),
      '停靠时外部 pointerdown 没有被拦住',
    ).toBe(true)
    w.unmount(); out.remove()
  })

  // 实测：只拦 pointerDownOutside 时，点按钮仍会关面板 —— focusin 走的是
  // 另一条独立分支。这条用例守着「两个都拦」。
  it('停靠时 focusOutside 也被拦住', async () => {
    const store = useAiStore()
    store.openAsk()
    const w = mountDocked()
    await flushPromises()
    const out = outsideButton()
    expect(
      dispatchOutside(out, 'dismissableLayer.focusOutside'),
      '停靠时外部 focusin 没有被拦住（点按钮会关掉面板）',
    ).toBe(true)
    w.unmount(); out.remove()
  })

  // 页面上的其它 DismissableLayer（命令面板、Popover、下拉）必须照旧能点外面关闭。
  it('非停靠（模态）时照旧可被外部点击关闭', async () => {
    const store = useAiStore()
    store.openAsk()
    const w = mountPanel()
    await flushPromises()
    const out = outsideButton()
    expect(dispatchOutside(out, 'dismissableLayer.pointerDownOutside'),
      '模态面板的外部点击被误拦了').toBe(false)
    expect(dispatchOutside(out, 'dismissableLayer.focusOutside'),
      '模态面板的外部 focus 被误拦了').toBe(false)
    w.unmount(); out.remove()
  })

  // Esc 仍然要能关（否则面板关不掉了）。
  it('停靠时 Esc 照旧能关闭', async () => {
    const store = useAiStore()
    store.openAsk()
    const w = mountDocked()
    await flushPromises()
    expect(store.open).toBe(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(store.open, '停靠时 Esc 关不掉了').toBe(false)
    w.unmount()
  })
})
