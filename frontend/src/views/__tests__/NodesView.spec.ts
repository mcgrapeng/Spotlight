import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { mount, RouterLinkStub, flushPromises } from '@vue/test-utils'

// 筛选（状态 / 搜索词）进 URL，而 `statusFilter` / `searchQuery` 是读
// `route.query` 的 computed —— 所以 route 必须是 reactive，且 `replace` 必须
// 真的写回代理。写原始对象或只记录调用，都会让读者自己选的状态对组件不可见
// （EventsView 的 spec 踩过同一个坑）。
const routeState: { query: Record<string, string>; path: string } = { query: {}, path: '/nodes' }
const routeRef = reactive(routeState)
function writeBack(arg: { query: Record<string, string> }) {
  for (const k of Object.keys(routeRef.query)) {
    if (!(k in arg.query)) delete routeRef.query[k]
  }
  Object.assign(routeRef.query, arg.query)
}
const routerReplace = vi.fn(writeBack)

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return {
    ...actual,
    useRoute: () => routeRef,
    useRouter: () => ({ replace: routerReplace, push: vi.fn() }),
  }
})

vi.mock('@/stores/cluster', async () => {
  // reactive(): the view watches `cluster.activeCluster`, so a plain object
  // would never fire the watcher and the switch would never happen.
  const { reactive } = await import('vue')
  const reactiveObj = reactive({ activeCluster: 'demo-cluster', activeNamespace: 'default' })
  return { useClusterStore: () => reactiveObj, __cluster: reactiveObj }
})

vi.mock('@/api/endpoints', () => ({
  nodesApi: { list: vi.fn(async () => []) },
}))

import NodesView from '../NodesView.vue'
import { getI18n } from '@/i18n'

const i18n = getI18n()

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  vi.clearAllMocks()
  routerReplace.mockImplementation(writeBack)
  for (const k of Object.keys(routeRef.query)) delete routeRef.query[k]
  localStorage.clear()
})

describe('NodesView', () => {
  it('renders the empty state when the cluster has no nodes', async () => {
    const wrapper = mount(NodesView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('没有节点')
    expect(wrapper.text()).toContain('Node')
  })

  it('does not show the previous cluster\'s nodes after a switch', async () => {
    // The operator switches cluster A -> cluster B. If A's request resolves
    // after B's, the view rendered A's nodes under B's name — with no
    // error, because the request itself succeeded.
    const { nodesApi } = await import('@/api/endpoints')
    const { __cluster } = await import('@/stores/cluster') as unknown as {
      __cluster: { activeCluster: string; activeNamespace: string }
    }
    const pending: Record<string, (v: any[]) => void> = {}
    ;(nodesApi.list as any).mockImplementation((cluster: string) =>
      new Promise((resolve) => { pending[cluster] = resolve }))

    const wrapper = mount(NodesView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
    })
    await flushPromises()

    __cluster.activeCluster = 'cluster-b'
    await flushPromises()

    const node = (name: string) => ({
      name, status: 'Ready', roles: [], kubelet_version: 'v1.30', age: '1d',
      pod_count: 1, cpu_allocatable: '1', cpu_capacity: '2',
      memory_allocatable: '1Gi', memory_capacity: '2Gi',
    })
    pending['cluster-b']([node('node-b')])
    await flushPromises()
    expect(wrapper.text()).toContain('node-b')

    // The stale answer for the cluster we left arrives late.
    pending['demo-cluster']([node('node-a')])
    await flushPromises()

    expect(wrapper.text()).toContain('node-b')
    expect(wrapper.text()).not.toContain('node-a')
  })
})

describe('NodesView 节点上限', () => {
  const node = (over: Record<string, unknown> = {}) => ({
    name: 'n1', status: 'Ready', roles: [], kubelet_version: 'v1.30', os_image: 'Ubuntu', age: '1d',
    pod_count: 2, cpu_allocatable: '1', cpu_capacity: '2',
    memory_allocatable: '1Gi', memory_capacity: '2Gi',
    allocatable_pods: null,
    ...over,
  })

  async function mountWith(nodes: any[]) {
    const { nodesApi } = await import('@/api/endpoints')
    ;(nodesApi.list as any).mockResolvedValue(nodes)
    const w = mount(NodesView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  it('拿不到 allocatable.pods 就不显示上限，也不断言调度器会拒绝', async () => {
    // kubelet --max-pods 各集群不同（30/110/250）。把 110 当集群事实写出来
    // 是假事实；pod_count 111 也不能触发「超出上限」—— 没有上限就无从超出。
    const w = await mountWith([node({ pod_count: 111 })])
    expect(w.text()).not.toContain('上限')
    expect(w.text()).not.toContain('调度器会拒')
  })

  it('上限用集群自己的 allocatable.pods', async () => {
    // 原来断言的是卡片上的那句「/ 30 上限」。改成判定行之后上限就写在
    // Pods 那个数字里（n / 上限），措辞变了，锁的东西没变：上限是这个
    // 集群的 allocatable.pods（30），不是任何一个写死的 110。
    const w = await mountWith([node({ allocatable_pods: 30, pod_count: 31 })])
    expect(w.text()).toContain('31 / 30')
    expect(w.text()).not.toContain('/ 110')
    expect(w.text()).toContain('超出节点上限 1 个')
  })

  it('规格行不摆「可分配/总」比例 —— X/Y 会被读成使用率', async () => {
    // 内存 60.3Gi / 60.4Gi 一眼读成「用满 99.8%」，实际是容量比（可分配
    // ÷ 总量），零诊断价值。规格行只留一个数字，误读没有发生的形状。
    const w = await mountWith([node({ cpu_allocatable: '1', cpu_capacity: '2', memory_allocatable: '1Gi', memory_capacity: '2Gi' })])
    expect(w.text()).not.toContain('可分配')
    expect(w.text()).toContain('2Gi')
  })
})

describe('NodesView permission denial', () => {
  /**
   * 节点列表被裁掉 ≠ 集群没有节点。
   *
   * Teleport 按角色裁剪资源，没有 nodes 读权限时 `list_node` 回的是
   * **空数组**而不是 403。于是接口答 200 []，界面说「当前集群尚未
   * 注册任何 Node」—— 一个关于集群的假事实。对运维工具来说，把权限
   * 问题说成事实比报错危险：读者会以为集群是健康的。
   */
  async function mountWithDeniedNodes() {
    const { nodesApi } = await import('@/api/endpoints')
    ;(nodesApi.list as any).mockRejectedValue({
      response: { status: 403, data: { detail: '没有权限查询节点' } },
    })
    const wrapper = mount(NodesView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
    })
    await flushPromises()
    return wrapper
  }

  it('says it is a permission problem, not that the cluster has no nodes', async () => {
    const wrapper = await mountWithDeniedNodes()
    expect(wrapper.text()).toContain('没有权限查看节点')
    // The empty-state copy is a false statement here — it must not appear.
    // Checked against the empty state's own strings, not the whole text:
    // the permission explanation deliberately contains the phrase "集群没有节点"
    // to say what it is NOT.
    expect(wrapper.text()).not.toContain('尚未注册任何 Node')
    expect(wrapper.findAll('h3').map((h) => h.text())).not.toContain('没有节点')
  })

  it('offers no retry button — retrying does not grant permission', async () => {
    const wrapper = await mountWithDeniedNodes()
    const retry = wrapper.findAll('button').find((b) => b.text().includes('重试'))
    expect(retry).toBeFalsy()
  })

  it('still shows the generic error state for other failures', async () => {
    const { nodesApi } = await import('@/api/endpoints')
    ;(nodesApi.list as any).mockRejectedValue({
      response: { status: 500, data: { detail: '查询节点：K8s API 请求失败' } },
    })
    const wrapper = mount(NodesView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
    })
    await flushPromises()

    expect(wrapper.text()).not.toContain('没有权限查看节点')
    const retry = wrapper.findAll('button').find((b) => b.text().includes('重试'))
    expect(retry).toBeTruthy()
  })
})

/**
 * 这一页以前一个筛选器都没有。
 *
 * 50 个节点的集群里找那个 NotReady 的只能滚 —— 而顶部那张卡已经写着
 * 「2 个未就绪」，却没有任何动作能直接看到它们。
 */
describe('NodesView 筛选', () => {
  const node = (over: Record<string, unknown> = {}) => ({
    name: 'n1', status: 'Ready', roles: ['worker'], kubelet_version: 'v1.30',
    os_image: 'Ubuntu 22.04', age: '1d', pod_count: 2,
    cpu_allocatable: '1', cpu_capacity: '2',
    memory_allocatable: '1Gi', memory_capacity: '2Gi',
    ...over,
  })

  const NODES = [
    node({ name: 'control-plane-01', roles: ['control-plane'] }),
    node({ name: 'worker-01' }),
    node({ name: 'worker-02', status: 'NotReady' }),
  ]

  async function mountWith(nodes: any[]) {
    const { nodesApi } = await import('@/api/endpoints')
    ;(nodesApi.list as any).mockResolvedValue(nodes)
    const w = mount(NodesView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    return w
  }

  const cardNames = (w: Awaited<ReturnType<typeof mountWith>>) =>
    w.findAll('h2').map((h) => h.text())

  const chip = (w: Awaited<ReturnType<typeof mountWith>>, text: string) =>
    w.findAll('button[aria-pressed]').find((b) => b.text().includes(text))

  it('shows only the not-ready nodes when asked', async () => {
    const w = await mountWith(NODES)
    await chip(w, '未就绪')!.trigger('click')
    await flushPromises()
    expect(cardNames(w)).toEqual(['worker-02'])
  })

  it('shows only the ready nodes when asked', async () => {
    const w = await mountWith(NODES)
    await chip(w, '就绪')!.trigger('click')
    await flushPromises()
    expect(cardNames(w).sort()).toEqual(['control-plane-01', 'worker-01'])
  })

  it('keeps the top stat cards describing the whole cluster', async () => {
    // 筛选只决定「卡片区显示哪几个」—— 顶部那三张卡必须继续说集群的事实，
    // 否则「筛出 2 个」会被读成「集群只有 2 个节点」。
    const w = await mountWith(NODES)
    await chip(w, '未就绪')!.trigger('click')
    await flushPromises()
    // 节点总数 3, 就绪 2 —— 不是筛选后的 1 / 0。
    const stats = w.findAll('h2').length
    expect(stats).toBe(1)
    expect(w.text()).toContain('3 个节点')
  })

  it('finds a node by name', async () => {
    const w = await mountWith(NODES)
    await w.find('input[aria-label="搜索节点"]').setValue('worker-01')
    await flushPromises()
    expect(cardNames(w)).toEqual(['worker-01'])
  })

  it('finds a node by role', async () => {
    const w = await mountWith(NODES)
    await w.find('input[aria-label="搜索节点"]').setValue('control-plane')
    await flushPromises()
    expect(cardNames(w)).toEqual(['control-plane-01'])
  })

  it('combines search with the status filter', async () => {
    const w = await mountWith(NODES)
    await chip(w, '未就绪')!.trigger('click')
    await w.find('input[aria-label="搜索节点"]').setValue('worker')
    await flushPromises()
    expect(cardNames(w)).toEqual(['worker-02'])
  })

  it('counts the chips within the search, not the whole cluster', async () => {
    // 芯片的整个作用是「点了会看到几行」：搜 worker 时「未就绪 2」说的是整个
    // 集群，而点了它只有 1 行。
    const w = await mountWith(NODES)
    await w.find('input[aria-label="搜索节点"]').setValue('worker')
    await flushPromises()
    expect(chip(w, '全部')!.text().replace(/\D/g, '')).toBe('2')
    expect(chip(w, '未就绪')!.text().replace(/\D/g, '')).toBe('1')
  })

  it('says "no match", not "this cluster has no nodes"', async () => {
    const w = await mountWith(NODES)
    await w.find('input[aria-label="搜索节点"]').setValue('zzz-nothing')
    await flushPromises()
    expect(w.text()).toContain('没有匹配的节点')
    expect(w.text()).not.toContain('当前集群尚未注册任何 Node')
  })

  it('offers a way out of the filtered empty state', async () => {
    const w = await mountWith(NODES)
    await w.find('input[aria-label="搜索节点"]').setValue('zzz-nothing')
    await flushPromises()
    const clear = w.findAll('button').find((b) => b.text().includes('清空筛选'))
    expect(clear, '找不到清空筛选按钮').toBeTruthy()
    await clear!.trigger('click')
    await flushPromises()
    expect(cardNames(w).length).toBe(3)
  })

  it('writes the status filter into the URL', async () => {
    const w = await mountWith(NODES)
    await chip(w, '未就绪')!.trigger('click')
    await flushPromises()
    const arg = routerReplace.mock.calls.at(-1)![0] as { query: Record<string, string> }
    expect(arg.query.status).toBe('notready')
  })

  it('obeys ?status=notready from a deep link', async () => {
    routeRef.query.status = 'notready'
    const w = await mountWith(NODES)
    expect(cardNames(w)).toEqual(['worker-02'])
  })

  it('ignores a nonsense status in the URL', async () => {
    routeRef.query.status = 'banana'
    const w = await mountWith(NODES)
    expect(cardNames(w).length).toBe(3)
  })

  it('hides the filter bar when the list is not readable', async () => {
    // 每个计数都从一份没读到的数据算出来。
    const { nodesApi } = await import('@/api/endpoints')
    ;(nodesApi.list as any).mockRejectedValue({ response: { status: 403 } })
    const w = mount(NodesView, { global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] } })
    await flushPromises()
    expect(w.find('input[aria-label="搜索节点"]').exists()).toBe(false)
  })
})
