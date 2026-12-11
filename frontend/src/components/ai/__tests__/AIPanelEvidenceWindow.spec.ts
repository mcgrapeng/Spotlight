/**
 * 证据边界：答案里的引用行号指的是**哪一次**运行。
 *
 * 一个重启 284 次的 Pod 只留最后一次运行的输出，而答案里的 `L12` 指向的就是
 * 那一次 —— 上一轮崩溃的行根本不在片段里。读者看到带行号的引用，很容易把
 * 「模型说这一行说明 X」当成「这一行说明 X」，然后去查内存，而真正的原因可能
 * 在上一次崩溃里。
 *
 * 这条陈述只说我们自己有的事实（容器的 `started_at` + 重启次数），不加「AI
 * 可能出错」之类的免责 —— 那是免责声明，不是证据边界。拿不到 `started_at`
 * 时整条不出现：编一个窗口比不说更糟。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, RouterLinkStub, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('vue-router', async (orig) => {
  const actual = await orig<typeof import('vue-router')>()
  return { ...actual, useRoute: () => ({ name: 'dashboard', query: {}, params: {} }) }
})

vi.mock('@/stores/cluster', () => {
  const obj: any = { activeCluster: 'demo-cluster', activeNamespace: 'default' }
  return { useClusterStore: () => obj }
})

vi.mock('@/api/endpoints', () => ({
  aiApi: {
    listProviders: vi.fn(async () => [
      { id: 1, name: 'OpenAI', provider: 'openai', model: 'gpt-4o-mini', enabled: true },
    ]),
    askStream: vi.fn(),
    analyze: vi.fn(async () => ({ answer: '根因是内存不足', model: 'm', latency_ms: 1 })),
    // 面板走的是流式那条路。签名是 (cluster, namespace, name, providerId,
    // logLines, question, scope, onDelta, signal) —— onDelta 是**第 8 个**
    // （index 7），而 index 6 是 scope 字符串。
    analyzeStream: vi.fn(async (...args: unknown[]) => {
      const onDelta = args[7] as ((text: string) => void) | undefined
      onDelta?.('根因是内存不足')
    }),
  },
  podsApi: {
    stats: vi.fn(async () => ({
      total_pods: 1, running: 1, pending: 0, failed: 0, succeeded: 0,
      warning_events: 0, nodes_ready: 1, nodes_total: 1, restart_top: [], recent_warns: [],
    })),
  },
}))

import AIPanel from '@/components/ai/AIPanel.vue'
import { useAiStore } from '@/stores/ai'
import { getI18n } from '@/i18n'

const i18n = getI18n()

beforeEach(() => {
  setActivePinia(createPinia())
  i18n.global.locale.value = 'zh-CN'
  vi.clearAllMocks()
  localStorage.clear()
  document.body.innerHTML = ''
})

function mountPanel() {
  return mount(AIPanel, {
    global: { stubs: { RouterLink: RouterLinkStub }, plugins: [i18n] },
    attachTo: document.body,
  })
}

function analyzeButton(): HTMLButtonElement {
  const btn = Array.from(document.querySelectorAll('button'))
    .find((b) => b.textContent?.trim() === '分析')
  if (!btn) throw new Error('no analyze button in the DOM (still loading?)')
  return btn
}

/**
 * 打开面板并让答案落下来。
 *
 * 答案靠 `analyzeStream` 的 mock 调 onDelta 写出来（面板走流式那条路），
 * 而陈述只在 `!loading && result` 时渲染 —— 所以必须真的把答案写出来。
 */
async function answered(evidenceWindow?: string | null) {
  const store = useAiStore()
  mountPanel()
  store.openAnalyze({
    namespace: 'default',
    name: 'p',
    logContent: Array.from({ length: 20 }, (_, i) => `line-${i}`).join('\n'),
    evidenceWindow,
  })
  await flushPromises()
  analyzeButton().click()
  await flushPromises()
}

describe('AIPanel — 答案说清引用来自哪一次运行', () => {
  it('有证据窗口时，答案下面陈述它', async () => {
    await answered('app 12-11 03:20 (×3)')
    const text = document.body.textContent ?? ''
    expect(text).toContain('引用的行号来自这一段输出')
    expect(text).toContain('app 12-11 03:20 (×3)')
    // 「更早的运行不在片段里」是这句话的重点：重启过的 Pod 只留最后一次。
    expect(text).toContain('更早的运行不在片段里')
  })

  it('拿不到 started_at 时整条不出现 —— 编一个窗口比不说更糟', async () => {
    await answered(null)
    expect(document.body.textContent ?? '').not.toContain('引用的行号来自这一段输出')
  })

  it('调用方没传这个字段时也不出现', async () => {
    await answered(undefined)
    expect(document.body.textContent ?? '').not.toContain('引用的行号来自这一段输出')
  })

  it('陈述是事实，不是免责声明', async () => {
    await answered('app 12-11 03:20 (×3)')
    const text = document.body.textContent ?? ''
    // 「AI 可能出错」这类话谁都会写，而它不告诉读者该去核对什么。
    expect(text).not.toMatch(/可能出错|仅供参考|请自行核实|AI 也会犯错/)
  })
})
