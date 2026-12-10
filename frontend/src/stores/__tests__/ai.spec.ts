/**
 * AI 面板片段同步的行为契约：跟着屏幕走，但不串台。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAiStore } from '@/stores/ai'

describe('ai store · refreshAnalyzeSource', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('面板开着且正在分析同一个 Pod 时，片段与范围一起更新', () => {
    const ai = useAiStore()
    ai.openAnalyze({ namespace: 'default', name: 'web-0', logContent: 'old', scope: '' })
    ai.refreshAnalyzeSource('default', 'web-0', 'new lines', 'level>=error')
    expect(ai.pod?.logContent).toBe('new lines')
    expect(ai.pod?.scope).toBe('level>=error')
  })

  it('面板关着时什么都不做', () => {
    const ai = useAiStore()
    ai.openAnalyze({ namespace: 'default', name: 'web-0', logContent: 'old' })
    ai.close()
    ai.refreshAnalyzeSource('default', 'web-0', 'new', '')
    expect(ai.pod).toBeNull()
  })

  it('ask 模式不碰日志片段（它没有片段）', () => {
    const ai = useAiStore()
    ai.openAnalyze({ namespace: 'default', name: 'web-0', logContent: 'old' })
    ai.openAsk()
    ai.refreshAnalyzeSource('default', 'web-0', 'new', '')
    expect(ai.pod).toBeNull()
  })

  it('别的 Pod 的刷新不串台', () => {
    const ai = useAiStore()
    ai.openAnalyze({ namespace: 'default', name: 'web-0', logContent: 'old' })
    ai.refreshAnalyzeSource('default', 'web-1', 'other pod', '')
    expect(ai.pod?.logContent).toBe('old')
  })

  it('事件入口的预置上下文随 openAsk 设置、随 close 清空', () => {
    const ai = useAiStore()
    ai.openAsk('what happened?', { context: 'RAW EVENTS', summary: 's' })
    expect(ai.askContext).toEqual({ raw: 'RAW EVENTS', summary: 's' })
    ai.close()
    expect(ai.askContext).toBeNull()
  })

  it('openAnalyze 不带上 ask 的预置上下文', () => {
    const ai = useAiStore()
    ai.openAsk('q?', { context: 'RAW', summary: 's' })
    ai.openAnalyze({ namespace: 'd', name: 'p', logContent: 'x' })
    expect(ai.askContext).toBeNull()
  })
})
