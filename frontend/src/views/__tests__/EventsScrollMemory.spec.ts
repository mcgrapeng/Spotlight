/**
 * 事件页的滚动位置记忆。
 *
 * 存的是**行的身份**（`g.key` = type + reason + namespace + kind + message）加
 * 它离视口顶的距离，不是像素：事件是重新拉的，回来时列表可能少几条多几条，
 * 像素值只会落在另一行上。
 *
 * happy-dom 不做布局，所以这里把行的几何量写死（getBoundingClientRect 按
 * “第几行”返回），让“恢复落在哪一行”这个断言是确定的。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, RouterLinkStub, flushPromises } from '@vue/test-utils'

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return {
    ...actual,
    useRoute: () => ({ query: {} as Record<string, string>, path: '/events' }),
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  }
})

vi.mock('@/stores/cluster', () => {
  const obj: any = { activeCluster: 'demo-cluster', activeNamespace: 'default' }
  return { useClusterStore: () => obj }
})

const N = 20
function makeEvents() {
  return Array.from({ length: N }, (_, i) => ({
    name: `ev${i}`,
    namespace: 'default',
    type: 'Normal',
    // 每条事件的 message 不同 → group key 不同 → 不会被折叠成一行。
    reason: `Reason${i}`,
    involved_kind: 'Pod',
    involved_name: `pod-${i}`,
    count: 1,
    last_seen: '2026-10-21T09:00:00Z',
    message: `message number ${i}`,
  }))
}

let events = makeEvents()
vi.mock('@/api/endpoints', () => ({
  eventsApi: { list: vi.fn(async () => events) },
}))

import EventsView from '../EventsView.vue'
import { getI18n } from '@/i18n'

const i18n = getI18n()

/** 第 i 行占 [i*100, i*100+100) —— top 是相对视口的，所以要减 scrollY。 */
const ROW_H = 100
let scrollY = 0
let scrollToCalls: number[] = []

function installLayout() {
  scrollY = 0
  scrollToCalls = []
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    get: () => scrollY,
  })
  window.scrollTo = ((opts: unknown) => {
    const top = typeof opts === 'number' ? opts : (opts as { top?: number }).top ?? 0
    scrollToCalls.push(top)
    scrollY = top
  }) as typeof window.scrollTo

  // 每行的位置直接由它的 key 决定：`message number N` → 第 N 行。
  // 不依赖任何计数器，所以 mount 之后才渲染的行也对得上。
  const orig = Element.prototype.getBoundingClientRect
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const key = (this as HTMLElement).dataset?.eventKey
    if (key !== undefined) {
      const m = key.match(/message number (\d+)/)
      const i = m ? Number(m[1]) : 0
      const top = i * ROW_H - scrollY
      return { top, bottom: top + ROW_H, left: 0, right: 800, width: 800, height: ROW_H, x: 0, y: top, toJSON() {} } as DOMRect
    }
    return orig.call(this)
  })
}

function mountView() {
  i18n.global.locale.value = 'zh-CN'
  // **必须 attachTo document**：保存和恢复都是拿 `document.querySelectorAll` 找行
  // 的，而 @vue/test-utils 默认把组件挂在一个**不在 document 里**的容器上 ——
  // 不 attach 的话 `document` 里一行都找不到（实测 inDoc = 0），于是存也不写、
  // 恢复也不跳。
  const host = document.createElement('div')
  document.body.appendChild(host)
  const w = mount(EventsView, {
    attachTo: host,
    global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
  })
  const unmount = w.unmount.bind(w)
  w.unmount = () => { unmount(); host.remove() }
  return w
}

const scrollKey = 'spotlight:events-scroll:demo-cluster:default:all'

describe('EventsView — 滚动位置记忆', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    events = makeEvents()
    sessionStorage.clear()
    installLayout()
  })

  it('每一行都带着它的身份', async () => {
    const w = mountView()
    await flushPromises()
    const rows = w.findAll('[data-event-key]')
    expect(rows.length).toBe(N)
    expect(rows[0].attributes('data-event-key')).toContain('message number 0')
  })

  it('滚动时把视口顶那一行的身份和偏移写进 sessionStorage', async () => {
    const w = mountView()
    await flushPromises()

    scrollY = 450   // 第 4 行（400–500）的中间
    window.dispatchEvent(new Event('scroll'))
    // save 走 rAF
    await new Promise((r) => requestAnimationFrame(() => r(null)))

    const saved = JSON.parse(sessionStorage.getItem(scrollKey)!)
    expect(saved).toBeTruthy()
    expect(saved.key).toContain('message number 4')
    expect(saved.offset).toBe(50)   // 视口顶落在这行里 50px
  })

  // 回到顶部不存 —— 一个陈旧的 3000px 会让下一次进入直接落在中间。
  it('回到顶部时清掉记忆', async () => {
    const w = mountView()
    await flushPromises()

    scrollY = 450
    window.dispatchEvent(new Event('scroll'))
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    expect(sessionStorage.getItem(scrollKey)).toBeTruthy()

    scrollY = 0
    window.dispatchEvent(new Event('scroll'))
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    expect(sessionStorage.getItem(scrollKey)).toBeNull()
  })

  it('回来时把读者送回他离开时的那一行', async () => {
    const w = mountView()
    await flushPromises()

    // 读者停在第 4 行里 50px 处。
    sessionStorage.setItem(scrollKey, JSON.stringify({ key: keyOf(4), offset: 50 }))

    // 重新挂载（从 Pod 详情返回）。
    w.unmount()
    scrollToCalls = []
    scrollY = 0
    const w2 = mountView()
    await flushPromises()
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    await flushPromises()

    expect(scrollToCalls.length).toBeGreaterThan(0)
    expect(scrollToCalls.at(-1)).toBe(4 * ROW_H - 50)
  })

  // 那条事件已经不在了（被 ttl 清掉 / 换了筛选）—— 没有可回去的地方，不动
  // 滚动位置。跳到一个不存在的行上比留在顶部更糟。
  it('记忆里的那一行不在了就不动滚动位置', async () => {
    sessionStorage.setItem(scrollKey, JSON.stringify({ key: 'gone\u0000reason\u0000ns\u0000Pod\u0000msg', offset: 10 }))

    const w = mountView()
    await flushPromises()
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    await flushPromises()

    expect(scrollToCalls).toEqual([])
  })

  // 刷新时浏览器本来就保留 scrollY；再把他送回“刚进来时的那一行”就是抢他的
  // 滚动位置。
  it('只恢复一次，之后刷新不抢滚动位置', async () => {
    sessionStorage.setItem(scrollKey, JSON.stringify({ key: keyOf(4), offset: 50 }))

    const w = mountView()
    await flushPromises()
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    await flushPromises()
    const afterRestore = scrollToCalls.length
    expect(afterRestore).toBeGreaterThan(0)

    // 模拟一次手动刷新：groups 重新算，watcher 再跑一次。
    events = makeEvents()
    const { eventsApi } = await import('@/api/endpoints')
    ;(eventsApi.list as any).mockResolvedValue(events)
    await (w.vm as any).$forceUpdate?.()
    await flushPromises()
    await new Promise((r) => requestAnimationFrame(() => r(null)))

    expect(scrollToCalls.length).toBe(afterRestore)
  })
})

function keyOf(i: number): string {
  return ['Normal', `Reason${i}`, 'default', 'Pod', `message number ${i}`].join('\u0000')
}
