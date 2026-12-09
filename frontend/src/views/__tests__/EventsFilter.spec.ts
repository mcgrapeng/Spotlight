import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { mount, RouterLinkStub, flushPromises } from '@vue/test-utils'

// The route's query is what decides the filter, and the reader's choice is
// written back into it — so it has to be a mutable object behind the mock.
//
// 必须是 **reactive**：`searchQuery` 是读 `route.query.q` 的 computed。普通
// 对象上写入不会触发重算 —— 输入框里出现了那个词，而列表一动不动（实测：
// 搜 job-001 得到「3 / 3」，搜 web-001 却正常）。PodListView 的 spec 用的是
// 同一个形状。
//
// `replace` 必须真的写回：只记录调用的 spy 会让读者自己打的字对组件不可见。
const routeState: { query: Record<string, string>; path: string } = { query: {}, path: '/events' }
const routeRef = reactive(routeState)
function writeBack(arg: { query: Record<string, string> }) {
  // Vue Router keeps `undefined` as the string 'undefined', so the component
  // deletes keys instead — mirror that by dropping what the call omits.
  //
  // 必须写**代理**（routeRef.query），不是原始对象（routeState.query）：
  // `useRoute()` 返回的是 `routeRef`，而 `searchQuery` 是读 `route.query.q` 的
  // computed。往原始嵌套对象上写不会触发代理的依赖 —— 实测 URL 里有
  // `q: "zzz"`，而组件里 `searchQuery` 读出来是空串、列表一动不动。
  for (const k of Object.keys(routeRef.query)) {
    if (!(k in arg.query)) delete routeRef.query[k]
  }
  Object.assign(routeRef.query, arg.query)
}
const routerReplace = vi.fn(writeBack)

/** 把 query 换成一份新的（走代理，这样 computed 才会重算）。 */
function setQuery(q: Record<string, string>): void {
  for (const k of Object.keys(routeRef.query)) delete routeRef.query[k]
  Object.assign(routeRef.query, q)
}

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return {
    ...actual,
    useRoute: () => routeRef,
    useRouter: () => ({ replace: routerReplace, push: vi.fn() }),
  }
})

vi.mock('@/stores/cluster', () => {
  const reactiveObj: any = { activeCluster: 'demo-cluster', activeNamespace: '_all' }
  return { useClusterStore: () => reactiveObj }
})

const events = [
  { name: 'w1', namespace: 'default', type: 'Warning', reason: 'BackOff',
    involved_kind: 'Pod', involved_name: 'cache-001', count: 49002,
    last_seen: '2026-10-21T09:00:00Z', message: 'the image pull failed' },
  { name: 'n1', namespace: 'default', type: 'Normal', reason: 'Started',
    involved_kind: 'Pod', involved_name: 'web-001', count: 1,
    last_seen: '2026-10-21T09:00:00Z', message: 'started' },
  { name: 'n2', namespace: 'default', type: 'Normal', reason: 'Completed',
    involved_kind: 'Job', involved_name: 'job-001', count: 1,
    last_seen: '2026-10-21T09:00:00Z', message: 'completed' },
]

vi.mock('@/api/endpoints', () => ({
  eventsApi: { list: vi.fn(async () => events) },
}))

import EventsView from '../EventsView.vue'
import { getI18n } from '@/i18n'

const i18n = getI18n()

beforeEach(async () => {
  vi.clearAllMocks()
  // `clearAllMocks` 只清调用记录，不恢复 `mockResolvedValue` 换掉的实现 ——
  // 「only Normal」那个用例会把它留在原地，于是后面每个用例看到的都是一份
  // 没有 Warning 的列表（默认档位变成「全部」、搜 BackOff 搜不到）。
  // 这里重置回全量。
  const api = await import('@/api/endpoints')
  vi.mocked(api.eventsApi.list).mockResolvedValue(events as any)
  routerReplace.mockImplementation(writeBack)
  i18n.global.locale.value = 'zh-CN'
  // 清在**代理**上，不是原始对象上：`reactive(obj)` 的 `obj.query = {}` 也会
  // 触发（属性赋值走代理的 set），但只清原始对象会留下上一个用例的 q。
  for (const k of Object.keys(routeRef.query)) delete routeRef.query[k]
  // 滚动位置记忆在 sessionStorage —— 不清的话上一个用例留下的位置会被下一个
  // 用例读到。
  sessionStorage.clear()
})

function mountEvents() {
  return mount(EventsView, {
    global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
  })
}

// 这些是过滤按钮，不是标签页：它们用 aria-pressed 表示选中状态。
// 之前它们挂着 role="tab" / aria-selected，但页面里没有 tabpanel ——
// 读屏因此承诺了不存在的方向键导航。
function selectedTab(wrapper: ReturnType<typeof mountEvents>): string {
  const btn = wrapper.findAll('button[aria-pressed]').find((b) => b.attributes('aria-pressed') === 'true')
  return btn?.text() ?? ''
}

describe('EventsView default filter', () => {
  it('lands on the warnings when the cluster has some', async () => {
    // The real cluster: 500 events, 498 Normal, 2 Warning. Defaulting to
    // "all" buried the two warnings under hundreds of scheduling notices —
    // and the reason to open the Events page is to see whether something is
    // broken.
    const wrapper = mountEvents()
    await flushPromises()
    expect(selectedTab(wrapper)).toContain('Warning')
    // Only the warning row is listed; the two Normal ones are behind the tab.
    expect(wrapper.text()).toContain('the image pull failed')
    expect(wrapper.text()).not.toContain('job-001')
  })

  it('shows everything when there is nothing to warn about', async () => {
    const api = await import('@/api/endpoints')
    vi.mocked(api.eventsApi.list).mockResolvedValue(events.filter(e => e.type === 'Normal') as any)
    const wrapper = mountEvents()
    await flushPromises()
    expect(selectedTab(wrapper)).toContain('全部')
    expect(wrapper.text()).toContain('job-001')
  })

  it('obeys ?type=all — the reader\'s own choice survives', async () => {
    setQuery({ type: 'all' })
    const wrapper = mountEvents()
    await flushPromises()
    expect(selectedTab(wrapper)).toContain('全部')
    expect(wrapper.text()).toContain('job-001')
  })

  it('obeys ?type=Warning — the sidebar badge links straight here', async () => {
    setQuery({ type: 'Warning' })
    const wrapper = mountEvents()
    await flushPromises()
    expect(selectedTab(wrapper)).toContain('Warning')
    expect(wrapper.text()).not.toContain('job-001')
  })

  it('writes the choice into the URL, so "all" is not stolen back', async () => {
    const wrapper = mountEvents()
    await flushPromises()
    const allTab = wrapper.findAll('button[aria-pressed]').find((b) => b.text().includes('全部'))
    expect(allTab).toBeTruthy()
    await allTab!.trigger('click')
    await flushPromises()
    expect(routerReplace).toHaveBeenCalled()
    const arg = routerReplace.mock.calls[0][0] as { query: Record<string, string> }
    expect(arg.query.type).toBe('all')
  })
})

/**
 * 一次拉回来最多 1000 条，而这一页以前只能按类型筛。
 *
 * 想找「那个 ImagePullBackOff 的 Pod」只能 Ctrl+F 或者滚。
 */
describe('EventsView — 搜索', () => {
  const flushSearch = async (w: ReturnType<typeof mountEvents>) => {
    await new Promise((r) => setTimeout(r, 180))
    await w.vm.$nextTick()
  }

  const searchBox = (w: ReturnType<typeof mountEvents>) =>
    w.find('input[aria-label="搜索事件"]')

  it('finds an event by its reason', async () => {
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('BackOff')
    await flushSearch(w)
    expect(w.text()).toContain('cache-001')
    expect(w.text()).not.toContain('web-001')
  })

  it('finds an event by its message', async () => {
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('image pull failed')
    await flushSearch(w)
    expect(w.text()).toContain('cache-001')
    expect(w.text()).not.toContain('job-001')
  })

  it('finds an event by the object it involves', async () => {
    // 默认档是 Warning（这个列表有告警），而 job-001 是 Normal —— 所以要先把
    // 类型切到「全部」再搜。搜索和类型筛选是叠加的，不是替代。
    setQuery({ type: 'all' })
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('job-001')
    await flushSearch(w)
    expect(w.text()).toContain('job-001')
    expect(w.text()).not.toContain('cache-001')
  })

  it('is case-insensitive', async () => {
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('backoff')
    await flushSearch(w)
    expect(w.text()).toContain('cache-001')
  })

  it('combines with the type filter rather than replacing it', async () => {
    setQuery({ type: 'Normal' })
    const w = mountEvents()
    await flushPromises()
    // 'Pod' matches both cache-001 (Warning) and web-001 (Normal).
    await searchBox(w).setValue('Pod')
    await flushSearch(w)
    expect(w.text()).toContain('web-001')
    expect(w.text()).not.toContain('cache-001')
  })

  it('says "no match", not "this namespace has no events"', async () => {
    // 后者是关于集群的一句假事实 —— 读者搜一个词得到 0 条，面板告诉他这个
    // namespace 没有事件，他会转头去做别的检查。
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('zzz-nothing-matches-zzz')
    await flushSearch(w)
    expect(w.text()).toContain('没有匹配的事件')
    expect(w.text()).not.toContain('该命名空间下没有事件')
  })

  it('counts the chips within the search, not the whole list', async () => {
    // 芯片写着「Warning 25」而列表里只有 2 行，就是两块面板各说一件事。
    // 搜 'web-001'（Normal 的那个 Pod）时，Warning 芯片必须变成 0。
    setQuery({ type: 'all' })
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('web-001')
    await flushSearch(w)
    const warning = w.findAll('button[aria-pressed]').find((b) => b.text().includes('Warning'))
    expect(warning!.text().replace(/\D/g, '')).toBe('0')
    const all = w.findAll('button[aria-pressed]').find((b) => b.text().includes('全部'))
    expect(all!.text().replace(/\D/g, '')).toBe('1')
  })

  it('writes the query into the URL so a searched view can be shared', async () => {
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('BackOff')
    await flushSearch(w)
    const arg = routerReplace.mock.calls.at(-1)![0] as { query: Record<string, string> }
    expect(arg.query.q).toBe('BackOff')
  })

  it('removes the key when the search is cleared', async () => {
    setQuery({ q: 'BackOff' })
    const w = mountEvents()
    await flushPromises()
    const clear = w.findAll('button').find((b) => b.attributes('aria-label') === '清空搜索')
    expect(clear, '找不到清空按钮').toBeTruthy()
    await clear!.trigger('click')
    await flushPromises()
    const arg = routerReplace.mock.calls.at(-1)![0] as { query: Record<string, string> }
    expect('q' in arg.query).toBe(false)
  })

  it('does not flip the default type filter when a search has no warnings', async () => {
    // `hasWarnings` 数的是全部事件，不是搜索之内的 —— 否则读者搜完看到的是
    // 一个和他搜之前不一样的筛选状态。
    const w = mountEvents()
    await flushPromises()
    await searchBox(w).setValue('job-001')
    await flushSearch(w)
    const selected = w.findAll('button[aria-pressed]').find((b) => b.attributes('aria-pressed') === 'true')
    expect(selected!.text()).toContain('Warning')
  })
})
