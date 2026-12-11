import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, RouterLinkStub, flushPromises } from '@vue/test-utils'

const routerMock = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return {
    ...actual,
    useRoute: () => ({ query: {}, path: '/pods/cache-001', params: { name: 'cache-001', namespace: 'default' } }),
    useRouter: () => routerMock,
  }
})

vi.mock('@/stores/cluster', () => {
  const reactiveObj: any = { activeCluster: 'demo-cluster', activeNamespace: 'default' }
  return { useClusterStore: () => reactiveObj }
})

vi.mock('@/api/endpoints', () => ({
  podsApi: {
    get: vi.fn(async () => ({
      name: 'cache-001', namespace: 'default', phase: 'Running', node: 'node-1',
      pod_ip: '10.0.0.1', age_seconds: 60, created_at: '2026-01-01T00:00:00Z',
      reason: null, message: null, labels: {}, restart_count: 2,
      owner_kind: 'ReplicaSet', owner_name: 'rs-1',
      containers: [{ name: 'app', image: 'img:1', ready: true, state: 'running', reason: null }],
      cluster: 'demo-cluster',
    })),
  },
  eventsApi: { list: vi.fn(async () => []) },
  aiApi: { listProviders: vi.fn(async () => []) },
  favoritesApi: {
    list: vi.fn(async () => []),
    add: vi.fn(async (payload: any) => ({ id: 7, ...payload })),
    remove: vi.fn(async () => undefined),
  },
}))

vi.mock('vue-sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@/composables/usePodLogs', async () => {
  const { ref } = await import('vue')
  // One shared ref, so a test can put real lines on the panel before mounting.
  const lines = ref<any[]>([])
  return {
    usePodLogs: () => ({
      lines, streaming: ref(false), error: ref(null), errorPermission: ref(null),
      unreadCount: ref(0), start: vi.fn(), close: vi.fn(), clear: vi.fn(),
    }),
    __lines: lines,
  }
})

import PodDetailView from '../PodDetailView.vue'
import { createPinia, setActivePinia } from 'pinia'
import { useAiStore } from '@/stores/ai'
import { toast } from 'vue-sonner'
import { getI18n } from '@/i18n'

const i18n = getI18n()

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  vi.clearAllMocks()
})

describe('PodDetailView', () => {
  it('renders the pod it fetched', async () => {
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('cache-001')
    // 返回按钮在病历条里是纯图标（那一行要省地方），出路靠可访问名字给出来。
    expect(wrapper.find('button[aria-label="返回 Pod 列表"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('node-1')
  })

  it('labels the log section as a second-level heading', async () => {
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()
    // The pod name is the page's h1 (PageHeader). The section labels were
    // h3, so a screen reader's heading list skipped a level: h1 → h3.
    const levels = wrapper.findAll('h1, h2, h3, h4').map((h) => h.element.tagName)
    expect(levels).toEqual(['H1', 'H2'])
  })

  it('adds the pod to the favorites', async () => {
    const { favoritesApi } = await import('@/api/endpoints')
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()

    const star = wrapper.find('button[aria-label="收藏"]')
    expect(star.exists()).toBe(true)
    await star.trigger('click')
    await flushPromises()

    expect(favoritesApi.add).toHaveBeenCalledWith(expect.objectContaining({
      resource_type: 'pod', name: 'cache-001', namespace: 'default',
    }))
  })

  // 乐观更新：星标必须**在请求回来之前**就亮。请求还没 settle 时就能看到
  // 「取消收藏」这个名字，说明界面已经变了。
  it('lights the star before the request settles', async () => {
    const { favoritesApi } = await import('@/api/endpoints')
    let resolveAdd: (v: any) => void = () => {}
    ;(favoritesApi.add as any).mockImplementationOnce(
      () => new Promise((r) => { resolveAdd = r }),
    )
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()

    await wrapper.find('button[aria-label="收藏"]').trigger('click')
    // 没有 await flushPromises —— 请求仍然悬着。
    expect(wrapper.find('button[aria-label="取消收藏"]').exists()).toBe(true)

    resolveAdd({ id: 7 })
    await flushPromises()
  })

  // 失败必须回滚到**点击前**的状态，而不只是「变回未收藏」：一个已经收藏的
  // Pod 取消失败，回滚成「未收藏」就是一句假话，而且再点一次会重复创建。
  it('rolls back to the pre-click state when the request fails', async () => {
    const { favoritesApi } = await import('@/api/endpoints')
    ;(favoritesApi.list as any).mockResolvedValueOnce([
      { id: 42, resource_type: 'pod', name: 'cache-001', namespace: 'default', cluster: 'demo-cluster', note: '' },
    ])
    ;(favoritesApi.remove as any).mockRejectedValueOnce(new Error('boom'))

    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()
    // 已经收藏。
    expect(wrapper.find('button[aria-label="取消收藏"]').exists()).toBe(true)

    await wrapper.find('button[aria-label="取消收藏"]').trigger('click')
    await flushPromises()

    // 删除失败 —— 必须还是「已收藏」，而不是回到「未收藏」。
    expect(wrapper.find('button[aria-label="取消收藏"]').exists()).toBe(true)
    expect(favoritesApi.remove).toHaveBeenCalledWith(42)
  })

  // 权限拒绝时后端的 detail 是一个对象（{code, permission, message}）。
  // 直接把它塞进 toast，读者看到的是原始 JSON —— 这个文件里其他所有错误
  // 路径都走 readApiError，只有收藏这一处漏了。
  it('says the backend sentence, not raw JSON, when a permission denial rejects the add', async () => {
    const { favoritesApi } = await import('@/api/endpoints')
    ;(favoritesApi.add as any).mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 403,
        data: { detail: { code: 'forbidden', permission: 'pods.logs', message: '需要 pods.logs 权限' } },
      },
    })

    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()

    await wrapper.find('button[aria-label="收藏"]').trigger('click')
    await flushPromises()

    const message = (toast.error as any).mock.calls.at(-1)?.[0] as string
    expect(message).toBe('需要 pods.logs 权限')
    expect(message).not.toContain('{')
  })

  it('gives the pod name a one-line, monospace treatment so it cannot eat the log', async () => {
    // 390px 下 Pod 名折 5 行，日志只剩 3 行 —— 这个页面是 log-first 的，
    // 标题区必须让位。名字是字面量（读者要拿去敲 kubectl），按 DESIGN.md
    // 用等宽，且只占一行。
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()
    const h1 = wrapper.find('h1')
    expect(h1.exists()).toBe(true)
    expect(h1.classes()).toContain('font-mono')
    expect(h1.classes()).toContain('truncate')
  })

})

describe('PodDetailView failure reporting', () => {
  /**
   * phase 会撒谎：CrashLoopBackOff 的 Pod，phase 仍然是 Running。
   * 详情页是读者被总览页指过来之后唯一能看的真相 —— 如果这里只显示
   * phase，他看到的是一片绿，然后关掉标签页去怪总览。
   */
  const CRASH_LOOPING = {
    name: 'cache-001', namespace: 'default', phase: 'Running', node: 'node-1',
    pod_ip: '10.0.0.1', age: '12d', reason: null, message: null, labels: {},
    restart_count: 3, owner_kind: 'StatefulSet', owner_name: 'cache',
    containers: [
      { name: 'redis', image: 'redis:7', ready: false, state: 'waiting', reason: 'CrashLoopBackOff' },
    ],
    cluster: 'demo-cluster',
  }

  async function mountWith(pod: Record<string, unknown>) {
    const { podsApi } = await import('@/api/endpoints')
    vi.mocked(podsApi.get).mockResolvedValue(pod as any)
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()
    return wrapper
  }

  it('names the broken container reason next to the phase', async () => {
    const wrapper = await mountWith(CRASH_LOOPING)
    // The phase chip still says Running — that is the truth about the
    // Pod. The error chip is the truth about the container.
    expect(wrapper.text()).toContain('CrashLoopBackOff')
  })

  it('does not claim a broken container is ready', async () => {
    const wrapper = await mountWith(CRASH_LOOPING)
    // The fact bar counted `c.ready`, which is a K8s snapshot that has
    // not flipped yet — it said 1/1 while the dot next to it was red.
    expect(wrapper.text()).not.toContain('1/1')
    expect(wrapper.text()).toContain('0/1')
  })

  it('announces the container state and reason to screen readers', async () => {
    const wrapper = await mountWith(CRASH_LOOPING)
    // The dots were aria-hidden, so the group announced only "容器 1/1" —
    // a crash-looping container read as a healthy one.
    const group = wrapper.find('[role="img"]')
    expect(group.exists()).toBe(true)
    expect(group.attributes('aria-label')).toContain('CrashLoopBackOff')
  })

  it('shows the field and the verdict side by side — neither replaces the other', async () => {
    // phase 会撒谎：一个 CrashLoopBackOff 的 Pod，phase 仍然是 Running。
    // 病历条是读者第一眼看到的东西，它不能是一片绿。
    //
    // 但 phase 原文也不能消失 —— 读者要复制 `Running` 去敲 kubectl。
    // 所以两句话同时在：字段说什么（Running）、判定说什么
    // （CrashLoopBackOff），以及判定给字段上的色。
    //
    // 标签不带容器名：390px 上「redis · CrashLoopBackOff」是 165px，
    // 加上两个 40px 的按钮就把标题挤成 0 宽（实测过）。哪个容器坏了
    // 由事实条的容器组说。
    const wrapper = await mountWith(CRASH_LOOPING)
    const strip = wrapper.find('h1').element.closest('.flex-wrap') as HTMLElement
    expect(strip).toBeTruthy()
    // 字段原文还在。
    expect(strip.textContent).toContain('运行中 Running')
    // 判定也在。
    expect(strip.textContent).toContain('CrashLoopBackOff')
    // phase 胶囊不再是绿色安慰剂：判定是 error，它就跟着是红的。
    const pill = [...strip.querySelectorAll('span')].find(
      (s) => s.textContent?.trim() === '运行中 Running',
    )
    expect(pill).toBeTruthy()
    expect(pill!.className).toContain('text-error')
    expect(pill!.className).not.toContain('text-success')
    // 判定芯片不带容器名。
    const chip = [...strip.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'CrashLoopBackOff',
    )
    expect(chip).toBeTruthy()
    expect(chip!.textContent).not.toContain('redis')
  })

  it('says 频繁重启 when only the restart axis is loud, with the phase still beside it', async () => {
    // B 方案的另一半：283 次重启、容器全就绪、phase=Running。
    // 修复前这一行只有一颗绿色的「运行中 Running」—— 正是 PRODUCT.md
    // 开头指责 Kubernetes Dashboard 的那句话。现在判定说话，字段不撒谎。
    const wrapper = await mountWith({
      ...CRASH_LOOPING,
      restart_count: 283,
      containers: [{ name: 'app', image: 'app:1', ready: true, state: 'running', reason: null }],
    })
    const strip = wrapper.find('h1').element.closest('.flex-wrap') as HTMLElement
    expect(strip.textContent).toContain('运行中 Running') // 字段
    expect(strip.textContent).toContain('频繁重启') // 判定
    const pill = [...strip.querySelectorAll('span')].find(
      (s) => s.textContent?.trim() === '运行中 Running',
    )
    expect(pill!.className).toContain('text-warning')
    expect(pill!.className).not.toContain('text-success')
  })

  it('keeps both ends of a long name on that one line, so two pods stay tellable apart', async () => {
    // 同一个 ReplicaSet 的两个 Pod 只差尾巴。CSS 的 truncate 打在末尾，
    // 两条都变成 `fab-agent-…` —— 读者看不出自己在读谁的日志。一行之内
    // 保住两端（DESIGN.md：窄屏名字那行保住身份串），完整名字在 title 里。
    const name = 'fab-agent-chart-54d6cdc684-tf5xl'
    const wrapper = await mountWith({ ...CRASH_LOOPING, name })
    const h1 = wrapper.find('h1')
    const shown = h1.text()
    expect(shown).toContain('54d6cdc684') // rs 哈希
    expect(shown).toContain('tf5xl') // pod 哈希 —— 两个 Pod 的分野
    expect(shown.length).toBeLessThanOrEqual(36)
    expect(h1.attributes('title')).toBe(name) // 完整名字没丢
  })

  it('surfaces the pod-level reason separately from the container verdict', async () => {
    // Pod 自己的 reason（Evicted）和容器的原因（CrashLoopBackOff）是两件
    // 不同的事。两个都坏的时候两个都要说 —— 但它们各归其位：容器判定在
    // 标题区，Pod 级 reason 留在事实条。
    const wrapper = await mountWith({ ...CRASH_LOOPING, reason: 'Evicted' })
    expect(wrapper.text()).toContain('Evicted')
    expect(wrapper.text()).toContain('CrashLoopBackOff')
  })

  it('shows no error chip for a healthy pod', async () => {
    const wrapper = await mountWith({
      ...CRASH_LOOPING,
      containers: [{ name: 'redis', image: 'redis:7', ready: true, state: 'running', reason: null }],
    })
    expect(wrapper.text()).not.toContain('CrashLoopBackOff')
    expect(wrapper.text()).toContain('1/1')
  })
})

describe('PodDetailView — 已删掉的 Pod', () => {
  // 书签里的 Pod 被重建了（ReplicaSet 滚动会换哈希后缀）—— 404 不是
  // 「加载失败」，是「它没了」。重试复活不了它，但人得有个去处。
  async function mountWith404() {
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.get as any).mockRejectedValue({
      response: { status: 404, data: { detail: 'Pod 或容器不存在（可能已经被删除）' } },
    })
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, createPinia()] },
    })
    await flushPromises()
    return wrapper
  }

  it('不给「重试」—— 重试复活不了被删掉的 Pod', async () => {
    const wrapper = await mountWith404()
    expect(wrapper.text()).toContain('Pod 不存在或已被删除')
    const retry = wrapper.findAll('button').find((b) => b.text().includes('重试'))
    expect(retry, '给了一个永远不会成功的按钮').toBeFalsy()
  })

  it('给出路：回到列表，或按名字前缀去找重建后的那个', async () => {
    const wrapper = await mountWith404()
    const back = wrapper.findAll('button').find((b) => b.text().includes('返回 Pod 列表'))
    expect(back, '没有回到列表的出口').toBeTruthy()
    const search = wrapper.findAll('button').find((b) => b.text().includes('按名字找'))
    expect(search, '没有按名字找的出口').toBeTruthy()
    await search!.trigger('click')
    expect(routerMock.push).toHaveBeenCalledWith(
      expect.objectContaining({ query: expect.objectContaining({ search: 'cache-001' }) }),
    )
  })
})

describe('PodDetailView 交给 AI 面板的日志', () => {
  it('按时间正序（最早在前），不是面板渲染用的最新在前', async () => {
    // usePodLogs 的约定：数组最新在前。AI 面板按「最后 200 行」取片段，
    // prompt 也告诉模型 most recent last —— 所以这里必须反转一次。
    // 少了这一步，发出去的是缓冲里最旧的 200 行，而界面写着「最近 200 行」。
    const { __lines } = await import('@/composables/usePodLogs') as unknown as {
      __lines: { value: unknown[] }
    }
    __lines.value = [
      { timestamp: '2026-01-01T00:00:03Z', content: 'newest', container: 'app', severity: 'info' },
      { timestamp: '2026-01-01T00:00:02Z', content: 'middle', container: 'app', severity: 'info' },
      { timestamp: '2026-01-01T00:00:01Z', content: 'oldest', container: 'app', severity: 'info' },
    ]
    // 上面那个 describe 把 podsApi.get 改成了 404；mockReset 回到工厂里给的实现。
    const { podsApi } = await import('@/api/endpoints')
    ;(podsApi.get as any).mockReset()

    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(PodDetailView, {
      global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n, pinia] },
    })
    await flushPromises()

    const ai = wrapper.findAll('button')
      .find((b) => b.attributes('aria-label')?.includes('AI 分析'))
    expect(ai, '没有 AI 分析入口').toBeTruthy()
    await ai!.trigger('click')

    expect(useAiStore().pod?.logContent).toBe('oldest\nmiddle\nnewest')
    __lines.value = []
  })
})
