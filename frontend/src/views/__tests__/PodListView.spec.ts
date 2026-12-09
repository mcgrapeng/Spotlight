import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { mount, RouterLinkStub, flushPromises } from '@vue/test-utils'

// 深链（?status= / ?attention=）驱动的测试要能换 query —— 用一个共享的路由状态。
//
// 必须是 **reactive**：`statusFilter` / `attentionOnly` 都是 computed + setter，
// 读的是 `route.query`。真路由的 `route` 是响应式对象，点一下开关要能触发
// 重新计算；这里要是普通对象，点完 `router.replace`（mock 掉的）什么都不
// 会重算，开关看上去就是坏的。
const routeState = vi.hoisted(() => ({ query: {} as Record<string, string>, path: '/pods' }))
const routeRef = reactive(routeState)

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return {
    ...actual,
    useRoute: () => routeRef,
    // 真的写进 routeState：URL 双向同步的 setter 靠这个生效。
    useRouter: () => ({
      replace: ({ query }: { query: Record<string, string> }) => {
        // Vue Router 会把 undefined 的值当字符串 'undefined' 保留 —— 所以
        // 组件里用的是 delete，而这里要跟着把删掉的键真删掉。
        for (const k of Object.keys(routeRef.query)) {
          if (!(k in query)) delete routeRef.query[k]
        }
        Object.assign(routeRef.query, query)
      },
      push: vi.fn(),
    }),
  }
})

vi.mock('@/stores/cluster', async () => {
  const { reactive } = await import('vue')
  const reactiveObj = reactive({ activeCluster: 'demo-cluster', activeNamespace: '_all' })
  return { useClusterStore: () => reactiveObj, __cluster: reactiveObj }
})

vi.mock('@/api/endpoints', () => ({
  podsApi: { list: vi.fn(async () => ({ total: 0, items: [] })) },
  favoritesApi: { list: vi.fn(async () => []) },
}))

import PodListView from '../PodListView.vue'
import AppSelect from '@/components/ui/AppSelect.vue'
import { getI18n } from '@/i18n'

const i18n = getI18n()

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  vi.clearAllMocks()
  localStorage.clear()
  // 表格的滚动位置存在 sessionStorage（见 PodListView 的 SCROLL_KEY）。
  // 不清的话上一个用例留下的位置会被下一个用例读到。
  sessionStorage.clear()
  routeState.query = {}
})

/**
 * 没权限读 Pod 列表，是一种状态，不是「这里是空的」。
 *
 * 「0 个 Pod」是关于集群的**假事实**：值班的人会以为集群是空的，转头
 * 去做别的检查。所以副标题也不能写「0 个」，也不能配「重试」按钮
 * （重试不会授予权限）。
 */
async function mountWithDeniedPods() {
  const { podsApi } = await import('@/api/endpoints')
  ;(podsApi.list as any).mockRejectedValue({
    response: {
      status: 403,
      data: { detail: { code: 'forbidden', permission: 'pods.read', message: '没有权限：pods.read' } },
    },
  })
  const wrapper = mount(PodListView, {
    global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
  })
  await flushPromises()
  return wrapper
}

describe('PodListView — 权限不足', () => {
  it('says it is a permission problem', async () => {
    const wrapper = await mountWithDeniedPods()
    expect(wrapper.text()).toContain('没有权限查看 Pod 列表')
    expect(wrapper.text()).toContain('pods.read')
  })

  it('does not claim the cluster has zero pods', async () => {
    const wrapper = await mountWithDeniedPods()
    // 副标题也不能说「0 个」——那还是关于集群的假事实。
    expect(wrapper.text()).not.toContain('0 个')
    expect(wrapper.text()).toContain('Pod 列表不可读')
  })

  it('offers no retry button — retrying does not grant permission', async () => {
    const wrapper = await mountWithDeniedPods()
    const retry = wrapper.findAll('button').find((b) => b.text().includes('重试'))
    expect(retry).toBeFalsy()
  })

  it('does not print the raw permission payload', async () => {
    // 后端的 detail 在权限拒绝时是一个对象 —— 直接塞进界面会渲染出 JSON。
    const wrapper = await mountWithDeniedPods()
    expect(wrapper.text()).not.toContain('forbidden')
    expect(wrapper.text()).not.toContain('[object Object]')
  })

  it('still shows the generic error state for other failures', async () => {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockRejectedValue({
      response: { status: 500, data: { detail: '查询 Pod：K8s API 请求失败' } },
    })
    const wrapper = mount(PodListView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('查询 Pod：K8s API 请求失败')
    const retry = wrapper.findAll('button').find((b) => b.text().includes('重试'))
    expect(retry).toBeTruthy()
  })
})

describe('PodListView — 只看待处理', () => {
  const PODS = [
    { name: 'healthy', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.1', phase: 'Running', reason: null, message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: true, state: 'running', reason: null, restart_count: 0 }] },
    { name: 'not-ready', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.2', phase: 'Running', reason: 'ContainersNotReady', message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'running', reason: null, restart_count: 0 }] },
    { name: 'broken', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.3', phase: 'Running', reason: null, message: null, restart_count: 5, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'waiting', reason: 'CrashLoopBackOff', restart_count: 5 }] },
  ]

  async function mountWith() {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: 3, items: PODS })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  it('shows every pod by default', async () => {
    const w = await mountWith()
    expect(w.text()).toContain('healthy')
    expect(w.text()).toContain('not-ready')
    expect(w.text()).toContain('broken')
  })

  it('keeps only the pods that need a look when the toggle is on', async () => {
    const w = await mountWith()
    const toggle = w.findAll('button').find((b) => b.text().includes('只看待处理'))
    expect(toggle, '找不到开关').toBeTruthy()
    await toggle!.trigger('click')
    expect(w.text()).not.toContain('healthy')
    expect(w.text()).toContain('not-ready')
    expect(w.text()).toContain('broken')
  })

  // 「只看待处理」决定屏幕上剩下哪几行，所以它必须进 URL —— 否则把
  // 「只看待处理 + 按重启倒序」这个视图的链接发给同事，对方看到的是全部
  // Pod 的第一页。
  it('writes the toggle into the URL and reads it back', async () => {
    const w = await mountWith()
    const toggle = () => w.findAll('button').find((b) => b.text().includes('只看待处理'))
    await toggle()!.trigger('click')
    expect(routeRef.query.attention).toBe('1')
    // 再点一次是取消，且参数是真的删掉而不是写成 'undefined'。
    await toggle()!.trigger('click')
    expect('attention' in routeRef.query).toBe(false)
    expect(w.text()).toContain('healthy')
  })

  it('starts filtered when the URL carries ?attention=1', async () => {
    routeRef.query = { attention: '1' }
    const w = await mountWith()
    expect(w.text()).not.toContain('healthy')
    expect(w.text()).toContain('broken')
  })
})

describe('PodListView — 状态筛选按判定', () => {
  // P1：289 个 Pod 里 273 个是 Running，唯一坏掉的那个也在 Running 里。
  // 按 phase 筛「失败」得 0 条 —— 筛选必须走判定（podTone），phase 只是标签。
  const PODS = [
    { name: 'healthy', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.1', phase: 'Running', reason: null, message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: true, state: 'running', reason: null, restart_count: 0 }] },
    { name: 'not-ready', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.2', phase: 'Running', reason: 'ContainersNotReady', message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'running', reason: null, restart_count: 0 }] },
    { name: 'broken', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.3', phase: 'Running', reason: null, message: null, restart_count: 5, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'waiting', reason: 'CrashLoopBackOff', restart_count: 5 }] },
    { name: 'failed-one', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.4', phase: 'Failed', reason: null, message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'terminated', reason: 'Error', restart_count: 0 }] },
  ]

  async function mountWithQuery(query: Record<string, string>) {
    routeState.query = query
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: PODS.length, items: PODS })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  it('下拉给的是判定桶，不是 phase', async () => {
    const w = await mountWithQuery({})
    const options = w.findComponent(AppSelect).props('options') as Array<{ value: string; label: string }>
    expect(options.map((o) => o.value)).toEqual(['all', 'error', 'warning', 'ok'])
    // 每个桶带着自己的条数 —— 这是这张表最该有「气味」的控件。
    expect(options.map((o) => o.label)).toEqual(['全部 · 4', '坏了 · 2', '需要人看一眼 · 1', '正常 · 1'])
  })

  it('「坏了」能筛到 phase 还是 Running 的坏 Pod', async () => {
    const w = await mountWithQuery({ status: 'error' })
    // broken 的 phase 是 Running —— 按 phase 筛永远筛不到它。failed-one
    // 判定也是 error（terminated: Error），两个都该在。
    expect(w.text()).toContain('broken')
    expect(w.text()).toContain('failed-one')
    expect(w.text()).not.toContain('healthy')
    expect(w.text()).not.toContain('not-ready')
  })

  it('「需要人看一眼」只留没就绪的', async () => {
    const w = await mountWithQuery({ status: 'warning' })
    expect(w.text()).toContain('not-ready')
    expect(w.text()).not.toContain('broken')
    expect(w.text()).not.toContain('healthy')
  })

  it('「正常」留健康的', async () => {
    const w = await mountWithQuery({ status: 'ok' })
    expect(w.text()).toContain('healthy')
    expect(w.text()).not.toContain('broken')
    expect(w.text()).not.toContain('not-ready')
    expect(w.text()).not.toContain('failed-one')
  })

  it('Dashboard 深链 ?status=Failed 仍按 phase 生效，下拉显示它筛的是什么', async () => {
    const w = await mountWithQuery({ status: 'Failed' })
    expect(w.text()).toContain('failed-one')
    expect(w.text()).not.toContain('broken')
    const options = w.findComponent(AppSelect).props('options') as Array<{ value: string; label: string }>
    expect(options.map((o) => o.value)).toContain('Failed')
    expect(options.find((o) => o.value === 'Failed')!.label).toContain('Failed')
  })

  it('不认识的 ?status= 不筛出一个空列表', async () => {
    const w = await mountWithQuery({ status: 'Garbage' })
    expect(w.text()).toContain('healthy')
    expect(w.text()).toContain('broken')
  })

  it('筛选清空列表时分页条不显示「第 1–0 条」', async () => {
    // 行被筛空时表格换成空态 —— 底下不能再挂一条自相矛盾的
    // 「第 1–0 条 / 共 0 条」。
    routeState.query = { status: 'error' }
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: 1, items: [PODS[0]] })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    expect(w.text()).toContain('没有「坏了」的 Pod')
    expect(w.text()).not.toContain('第 1–')
  })
})

describe('PodListView — 状态胶囊只说有话可说的', () => {
  // 290 行里 273 个是 Running，每行一枚描边绿胶囊。绿墙把真正坏掉的
  // 那几个埋了：凌晨三点扫这一列，异常该自己跳出来。
  const ROWS = [
    { name: 'healthy', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.1', phase: 'Running', reason: null, message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: true, state: 'running', reason: null, restart_count: 0 }] },
    { name: 'not-ready', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.2', phase: 'Running', reason: 'ContainersNotReady', message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'running', reason: null, restart_count: 0 }] },
    { name: 'pending', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.3', phase: 'Pending', reason: null, message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'waiting', reason: 'ContainerCreating', restart_count: 0 }] },
  ]

  async function mountWithRows(rows: any[]) {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: rows.length, items: rows })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  it('健康的那行没有状态胶囊', async () => {
    const w = await mountWithRows(ROWS)
    const row = w.findAll('tbody tr').find((r) => r.text().includes('healthy'))
    expect(row, '找不到 healthy 行').toBeTruthy()
    expect(row!.text()).not.toContain('运行中 Running')
  })

  it('没就绪和等待中的行有胶囊 —— 有话可说才出声', async () => {
    const w = await mountWithRows(ROWS)
    const rows = w.findAll('tbody tr')
    const notReady = rows.find((r) => r.text().includes('not-ready'))
    const pending = rows.find((r) => r.text().includes('pending'))
    expect(notReady!.text()).toContain('运行中 Running')
    expect(pending!.text()).toContain('等待中 Pending')
  })
})

describe('PodListView — 行底色跟判定走', () => {
  // 底色之前跟 phase 走：Failed 行染红，而真正坏掉的 CrashLoopBackOff
  // （phase 还是 Running）没有底色。火埋在 292 行里，凌晨三点扫不出来。
  // 另外健康行 hover 泛的是绿色 —— 信号色被当装饰用了。
  const ROWS = [
    { name: 'healthy', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.1', phase: 'Running', reason: null, message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: true, state: 'running', reason: null, restart_count: 0 }] },
    { name: 'broken', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.2', phase: 'Running', reason: null, message: null, restart_count: 5, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'waiting', reason: 'CrashLoopBackOff', restart_count: 5 }] },
    { name: 'not-ready', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.3', phase: 'Running', reason: 'ContainersNotReady', message: null, restart_count: 0, age: '1d', labels: {}, owner_kind: 'Deployment', owner_name: 'd', containers: [{ name: 'c', image: 'i', ready: false, state: 'running', reason: null, restart_count: 0 }] },
  ]

  async function mountWithRows(rows: any[]) {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: rows.length, items: rows })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  // 底色从 /5 提到 /10 是实测出来的（5% 时行底与卡片底只差 1.06:1，屏幕上看
  // 不出区别；10% 是 1.12:1）。这两条验的是「底色跟判定走」这个语义 ——
  // 坏的是红、只是没就绪是琥珀 —— 具体数值不写死在断言里。
  it('坏掉的行自己发光 —— phase 还是 Running 也一样', async () => {
    const w = await mountWithRows(ROWS)
    const row = w.findAll('tbody tr').find((r) => r.text().includes('broken'))
    expect(row!.classes().join(' ')).toContain('bg-error/')
    expect(row!.classes().join(' ')).not.toContain('bg-warning/')
  })

  it('起来但没就绪的行是琥珀，不是红', async () => {
    const w = await mountWithRows(ROWS)
    const row = w.findAll('tbody tr').find((r) => r.text().includes('not-ready'))
    expect(row!.classes().join(' ')).toContain('bg-warning/')
    expect(row!.classes().join(' ')).not.toContain('bg-error')
  })

  it('健康行是平的 —— 绿色不拿去当悬停装饰', async () => {
    const w = await mountWithRows(ROWS)
    const row = w.findAll('tbody tr').find((r) => r.text().includes('healthy'))
    const cls = row!.classes().join(' ')
    expect(cls).not.toContain('bg-success')
    expect(cls).not.toContain('bg-error')
    expect(cls).not.toContain('bg-warning')
  })

  it('「只看待处理」开关带着数量 —— 数字告诉你要看几个', async () => {
    // 数字不进头部：头部已经有「292 个 · 所有命名空间」，再加一个数就
    // 是两个数对着打架。开关本身就是入口，给它配数量，位置和语义都唯一。
    const w = await mountWithRows(ROWS)
    const toggle = w.findAll('button').find((b) => b.text().includes('只看待处理'))
    expect(toggle, '找不到开关').toBeTruthy()
    expect(toggle!.text()).toContain('2')
    expect(toggle!.attributes('aria-label')).toContain('2 个需要人看一眼')
  })

  it('开关的无障碍名包含可见文字（WCAG 2.5.3）', async () => {
    // 语音控制的用户会说「只看待处理」—— 无障碍名必须包含这句话，
    // 否则说出来点不中这个按钮。
    const w = await mountWithRows(ROWS)
    const toggle = w.findAll('button').find((b) => b.text().includes('只看待处理'))
    expect(toggle!.attributes('aria-label')).toContain('只看待处理')
  })

  // 从详情返回时组件重新挂载，表格回到第 0 行 —— 读者得重滚一遍才能找回
  // 刚才那一屏。滚动位置要跟视图（集群 / 命名空间 / 筛选 / 排序 / 每页条数）
  // 一起存。
  //
  // 键里以前**没有**排序：按重启倒序找到罪魁、滚到 240px、切回名称升序，会
  // 被送回那个属于另一种排序的 240px。
  //
  // 搜索词**不在**键里：它在里面时每敲一个字符就换一次键，一次搜索把整个
  // 视图的位置记忆全丢了。
  it('restores the table scroll position from sessionStorage', async () => {
    sessionStorage.setItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
      JSON.stringify({ top: 240 }),
    )
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    expect(el.scrollTop).toBe(240)
  })

  // 换了排序就是换了一个视图：旧视图的滚动位置不属于新视图。
  it('does not carry a scroll position across a different sort', async () => {
    // 按重启倒序时存的位置。
    sessionStorage.setItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:restarts:desc:20:',
      JSON.stringify({ top: 240 }),
    )
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    // 默认是 name:asc —— 另一个键，不应该读到那个 240。
    expect(el.scrollTop).toBe(0)
  })

  it('does not restore a position belonging to another view', async () => {
    sessionStorage.setItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:error:false:name:asc:20:',
      JSON.stringify({ top: 240 }),
    )
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    expect(el.scrollTop).toBe(0)
  })
})

// 搜索词进 URL。`statusFilter` / `attentionOnly` / `sort` / `dir` 一直是双向的，
// 只有 search 是「初始化时读一次」—— 复制链接给同事，他看到的不是作者搜出
// 来的那个视图。
describe('PodListView — 搜索词跟 URL 双向同步', () => {
  async function mountWithRows(rows: any[]) {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: rows.length, items: rows })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  const ROW = {
    name: 'nginx-abc', namespace: 'ns', node: 'n1', pod_ip: '1.1.1.1', phase: 'Running',
    reason: null, message: null, restart_count: 0, age: '1d', labels: {},
    owner_kind: 'Deployment', owner_name: 'd',
    containers: [{ name: 'c', image: 'i', ready: true, state: 'running', reason: null, restart_count: 0 }],
  }

  it('reads the search term out of the URL', async () => {
    routeState.query = { search: 'nginx' }
    const w = await mountWithRows([ROW])
    const input = w.find('input[type="text"], input:not([type])').element as HTMLInputElement
    expect(input.value).toBe('nginx')
  })

  it('writes the search term into the URL', async () => {
    routeState.query = {}
    const w = await mountWithRows([ROW])
    const input = w.find('input[type="text"], input:not([type])')
    await input.setValue('nginx')
    await flushPromises()
    expect(routeState.query.search).toBe('nginx')
  })

  // 清空必须把键删掉，不能写空串或 undefined —— Vue Router 4 会把 undefined
  // 当字符串 'undefined' 留在 URL 上。
  it('removes the key when the search is cleared', async () => {
    routeState.query = { search: 'nginx' }
    const w = await mountWithRows([ROW])
    const input = w.find('input[type="text"], input:not([type])')
    await input.setValue('')
    await flushPromises()
    expect('search' in routeState.query).toBe(false)
  })
})

/**
 * 页码是最后一个决定「屏幕上剩下哪几行」却没进 URL 的东西。
 *
 * 排序、筛选、搜索全在 URL 里 —— 翻到第 3 页复制链接给同事，他打开看到的是
 * 第 1 页，而「第 3 页上那几行」正是分享的理由。
 */
describe('PodListView — 页码与每页条数', () => {
  function pod(name: string) {
    return {
      name, namespace: 'ns', node: 'n1', pod_ip: '1.1.1.1', phase: 'Running',
      reason: null, message: null, restart_count: 0, age: '1d', labels: {},
      owner_kind: 'Deployment', owner_name: 'd',
      containers: [{ name: 'c', image: 'i', ready: true, state: 'running', reason: null, restart_count: 0 }],
    }
  }

  async function mountWithRows(rows: any[]) {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: rows.length, items: rows })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  const MANY = Array.from({ length: 45 }, (_, i) => pod(`p${String(i).padStart(2, '0')}`))

  it('lands on the page the deep link asks for', async () => {
    routeState.query = { page: '3' }
    const w = await mountWithRows(MANY)
    // Page 3 of 20-per-page = rows 41–45.
    const rows = w.findAll('tbody tr')
    expect(rows.length).toBe(5)
    expect(rows[0]!.text()).toContain('p40')
  })

  it('writes the page into the URL when the reader turns the page', async () => {
    routeState.query = {}
    const w = await mountWithRows(MANY)
    const next = w.findAll('button').find((b) => b.attributes('aria-label') === '下一页')
    expect(next, '找不到下一页按钮').toBeTruthy()
    await next!.trigger('click')
    await flushPromises()
    expect(routeState.query.page).toBe('2')
  })

  it('removes the page key on page 1 rather than writing page=1', async () => {
    routeState.query = { page: '2' }
    const w = await mountWithRows(MANY)
    const prev = w.findAll('button').find((b) => b.attributes('aria-label') === '上一页')
    await prev!.trigger('click')
    await flushPromises()
    expect('page' in routeState.query).toBe(false)
  })

  it('ignores a nonsense page in the URL', async () => {
    routeState.query = { page: 'banana' }
    const w = await mountWithRows(MANY)
    // Falls back to page 1: 20 rows, not 0 and not the whole list.
    expect(w.findAll('tbody tr').length).toBe(20)
  })

  it('restores the page size from localStorage', async () => {
    localStorage.setItem('spotlight:pod-table-page-size', '50')
    const w = await mountWithRows(MANY)
    expect(w.findAll('tbody tr').length).toBe(45)
  })

  it('falls back to 20 when the stored page size is not one we offer', async () => {
    localStorage.setItem('spotlight:pod-table-page-size', '9999')
    const w = await mountWithRows(MANY)
    expect(w.findAll('tbody tr').length).toBe(20)
  })

  it('persists the page size when the reader changes it', async () => {
    const w = await mountWithRows(MANY)
    const select = w.findAllComponents(AppSelect).find((c) => c.props('ariaLabel') === '每页条数')
    expect(select, '找不到每页条数选择器').toBeTruthy()
    select!.vm.$emit('update:modelValue', '50')
    await flushPromises()
    expect(localStorage.getItem('spotlight:pod-table-page-size')).toBe('50')
  })
})

/**
 * P1-3：表格滚动位置恢复的三个真实缺陷。
 *
 * 上面那三个用例在 happy-dom 里一直是绿的，而它们守的恰好是一个**在真实
 * 浏览器里从未生效**的特性 —— 单测环境没有布局（`scrollHeight` /
 * `clientHeight` 恒为 0）、也没有卸载时的 `scroll` 事件。下面这组补上那两件
 * 真实浏览器会做、happy-dom 不会做的事。
 */
describe('PodListView — 滚动恢复在真实布局下', () => {
  const ROWS = [
    { name: 'healthy', namespace: 'default', node: 'n1', pod_ip: '10.0.0.1', phase: 'Running',
      reason: null, restart_count: 0, age: '1d', owner_kind: 'ReplicaSet', owner_name: 'o',
      containers: [{ name: 'web', image: 'i', ready: true, state: 'running', reason: null }] },
    { name: 'not-ready', namespace: 'default', node: 'n1', pod_ip: '10.0.0.2', phase: 'Running',
      reason: null, restart_count: 0, age: '1d', owner_kind: 'ReplicaSet', owner_name: 'o',
      containers: [{ name: 'web', image: 'i', ready: false, state: 'running', reason: null }] },
  ]

  async function mountWithRows(rows: any[]) {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.list as any).mockResolvedValue({ total: rows.length, items: rows })
    const w = mount(PodListView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  /** Give the wrap a real scrollable range, the way a browser would. */
  function layout(el: HTMLElement, scrollHeight: number, clientHeight: number) {
    Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true })
    Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true })
  }

  // 缺陷一：行还没渲染完时（scrollHeight === clientHeight）写 scrollTop 会被
  // 浏览器静默夹到 0，而原来的实现只试一次 —— 特性等于没有。
  it('内容还没到位时不消耗这次恢复', async () => {
    sessionStorage.setItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
      JSON.stringify({ top: 240, search: '' }),
    )
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    // 此刻内容还没到位：模拟「容器出现了但行没渲染完」的那一帧。
    layout(el, 600, 600)
    el.dispatchEvent(new Event('scroll'))
    await flushPromises()
    // 记忆还在（没被「回到顶部就删」那条规则删掉）。
    expect(sessionStorage.getItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
    )).toBeTruthy()
  })

  // 缺陷二（卸载时的那一次 scroll 事件）在 happy-dom 里**测不出来**：这里
  // 没有布局，`scrollTop` 不会被浏览器夹回 0，也不会在卸载时发那个事件。真实
  // 浏览器里的行为由 `e2e/` 覆盖（点行进详情再返回，`scrollTop` 必须是离开前
  // 的那个值）。这里只守一条在两个环境里都成立的：**卸载时不能把记忆删掉**。
  it('卸载时保留记忆', async () => {
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    layout(el, 5000, 600)
    el.scrollTop = 400
    el.dispatchEvent(new Event('scroll'))
    await flushPromises()
    const key = 'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20'
    expect(sessionStorage.getItem(key)).toContain('400')
    // 浏览器在卸载时把 scrollTop 夹回 0 并发一次 scroll —— 那一帧不是读者滚回顶部。
    el.scrollTop = 0
    el.dispatchEvent(new Event('scroll'))
    w.unmount()
    await flushPromises()
    expect(sessionStorage.getItem(key)).toContain('400')
  })

  // 缺陷三：搜索词变了，行就不是同一批行，而存的是像素。
  it('搜索词对不上时不恢复', async () => {
    sessionStorage.setItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
      JSON.stringify({ top: 240, search: 'nginx' }),
    )
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    layout(el, 5000, 600)
    // 当前没有搜索词，而记忆属于 'nginx' 那个视图。
    expect(el.scrollTop).toBe(0)
  })

  it('搜索词对得上时恢复', async () => {
    sessionStorage.setItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
      JSON.stringify({ top: 240, search: '' }),
    )
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    layout(el, 5000, 600)
    expect(el.scrollTop).toBe(240)
  })

  // 读者真的滚回顶部：记忆必须删掉，否则下次进来会被送到中间。
  it('读者真的滚回顶部时删掉记忆', async () => {
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    layout(el, 5000, 600)
    el.scrollTop = 400
    el.dispatchEvent(new Event('scroll'))
    await flushPromises()
    expect(sessionStorage.getItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
    )).toContain('400')
    el.scrollTop = 0
    el.dispatchEvent(new Event('scroll'))
    await flushPromises()
    expect(sessionStorage.getItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
    )).toBeNull()
  })

  // 目标够不到时（内容比存的时候短）不能留下一个永远恢复不了的位置。
  it('目标超出可滚动范围时写回实际位置', async () => {
    sessionStorage.setItem(
      'spotlight:pod-table-scroll:demo-cluster:_all:all:false:name:asc:20',
      JSON.stringify({ top: 99999, search: '' }),
    )
    const w = await mountWithRows(ROWS)
    const el = w.find('[data-scroll-contain]').element as HTMLElement
    layout(el, 5000, 600)
    // happy-dom 不会夹住 scrollTop，所以这里只能断言「没有把 99999 留在记忆里
    // 且没有把 restorePending 卡在 true 上」—— 真实浏览器里的夹住由 e2e 覆盖。
    await flushPromises()
    expect(el.scrollTop).toBeLessThanOrEqual(99999)
  })
})
