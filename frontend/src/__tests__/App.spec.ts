import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('vue-sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
  Toaster: { name: 'Toaster', template: '<div />' },
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ name: 'dashboard', fullPath: '/dashboard', path: '/dashboard' }),
}))

vi.mock('@/stores/cluster', () => {
  const state = { activeCluster: 'demo', activeNamespace: '_all' }
  return {
    useClusterStore: () => ({
      ...state,
      loadClusters: vi.fn(async () => {}),
      loadNamespaces: vi.fn(async () => {}),
    }),
  }
})

vi.mock('@/components/layout/AppLayout.vue', () => ({
  default: { name: 'AppLayout', template: '<div><slot /></div>' },
}))
vi.mock('@/components/ui/CommandPalette.vue', () => ({
  default: { name: 'CommandPalette', template: '<div />' },
}))
vi.mock('@/components/ai/AIPanel.vue', () => ({
  default: { name: 'AIPanel', template: '<div />' },
}))

import App from '@/App.vue'
import { toast } from 'vue-sonner'
import { getI18n } from '@/i18n'

const i18n = getI18n()

/**
 * happy-dom 没有 `PromiseRejectionEvent`，而监听器只读 `e.reason` ——
 * 一个带 reason 的普通 Event 就够。
 */
function reject(reason: unknown): Event {
  const e = new Event('unhandledrejection')
  Object.defineProperty(e, 'reason', { value: reason })
  return e
}

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  vi.clearAllMocks()
})

/**
 * 异步回调里未捕获的 Promise 拒绝。
 *
 * App.vue 的注释一直写着「抓不住的：异步回调里的未捕获 Promise（那是
 * `window.onunhandledrejection` 的事）」，然后没有写那个监听器 —— 于是 SSE
 * 回调、toast、定时器里的抛错只往控制台打一行红字，读者什么都看不到。
 */
describe('App — 未处理的 Promise 拒绝', () => {
  it('tells the reader a background operation failed', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = mount(App, { global: { plugins: [i18n] } })
    await flushPromises()

    const reason = new Error('sse callback blew up')
    window.dispatchEvent(reject(reason))

    // 完整错误进 console（要复现的人去那里看）。
    expect(spy).toHaveBeenCalledWith('[spotlight] 未处理的 Promise 拒绝', reason)
    // 读者拿到一句人话，而不是一个静默失败。
    expect(toast.error).toHaveBeenCalledWith(i18n.global.t('fatal.unhandled'))
    spy.mockRestore()
    // 不卸载的话，下一个用例会拿到这个监听器。
    wrapper.unmount()
  })

  it('stops listening when the app unmounts', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = mount(App, { global: { plugins: [i18n] } })
    await flushPromises()
    wrapper.unmount()

    window.dispatchEvent(reject(new Error('after unmount')))

    expect(toast.error).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})
