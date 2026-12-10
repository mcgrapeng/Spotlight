/**
 * P1-22：「发出去多少」是读者的决定。
 *
 * 这个面板的主打承诺是「内容发到哪里」，而面板上那句「最近 200 行 / N 字符」
 * 是读者判断“我发了多少”的唯一依据 —— 200 以前是写死的：日志里有敏感内容
 * 时他想少发，找三小时前那次 OOMKilled 时想多发，都做不到。
 *
 * 产品不对模型部署位置设硬约束（自托管 / 外部 SaaS 都可能），那么“发出去多少”
 * 也不该由产品替他决定。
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
    analyze: vi.fn(async () => ({ answer: 'ok', model: 'm', latency_ms: 1 })),
    analyzeStream: vi.fn(async () => {}),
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
import { aiApi } from '@/api/endpoints'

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

/** 三档里的第 n 个。 */
function sizeButton(n: number): HTMLButtonElement {
  const btn = Array.from(document.querySelectorAll('button'))
    .find((b) => b.textContent?.trim() === String(n))
  if (!btn) throw new Error(`no ${n}-line option in the DOM`)
  return btn
}

function sentLines(): string[] {
  return (aiApi.analyzeStream as unknown as ReturnType<typeof vi.fn>).mock.calls[0][4] as string[]
}

async function openWithLines(count = 300) {
  const store = useAiStore()
  mountPanel()
  const lines = Array.from({ length: count }, (_, i) => `line-${i}`)
  store.openAnalyze({ namespace: 'default', name: 'p', logContent: lines.join('\n') })
  await flushPromises()
}

describe('AIPanel — 发出去的日志行数由读者选', () => {
  it('缺省是 200 行（与旧行为一致）', async () => {
    await openWithLines()
    analyzeButton().click()
    await flushPromises()
    expect(sentLines()).toHaveLength(200)
  })

  it('选 100 就只发 100 行', async () => {
    await openWithLines()
    sizeButton(100).click()
    await flushPromises()
    analyzeButton().click()
    await flushPromises()

    const sent = sentLines()
    expect(sent).toHaveLength(100)
    // 取的是尾部 = 最近 100 行。
    expect(sent[0]).toBe('line-200')
    expect(sent[sent.length - 1]).toBe('line-299')
  })

  it('选 500 就发 500 行（内容不足时发全部）', async () => {
    await openWithLines()
    sizeButton(500).click()
    await flushPromises()
    analyzeButton().click()
    await flushPromises()

    const sent = sentLines()
    expect(sent).toHaveLength(300)
    expect(sent[0]).toBe('line-0')
  })

  // 面板上写着的量必须和实际发出去的一致 —— 这是这个面板的卖点。选 100 之后
  // 那一行要跟着变成「最近 100 行」。
  it('预览的声明跟着选择变', async () => {
    await openWithLines()
    expect(document.body.textContent).toContain('最近 200 行')

    sizeButton(100).click()
    await flushPromises()
    expect(document.body.textContent).toContain('最近 100 行')
    expect(document.body.textContent).not.toContain('最近 200 行')
  })

  it('选择写进个人偏好，重开还在', async () => {
    await openWithLines()
    sizeButton(500).click()
    await flushPromises()
    expect(localStorage.getItem('culprit:ai-excerpt-lines')).toBe('500')
  })

  it('存的档位不合法时退回 200', async () => {
    localStorage.setItem('culprit:ai-excerpt-lines', '99999')
    await openWithLines()
    analyzeButton().click()
    await flushPromises()
    expect(sentLines()).toHaveLength(200)
  })
})
