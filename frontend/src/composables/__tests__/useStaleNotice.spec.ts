import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useStaleNotice } from '../useStaleNotice'
import { getI18n } from '@/i18n'

/**
 * 「屏幕上的数据有多旧」。
 *
 * 断网后列表页以前什么都不说 —— 读者会把自己看到的那一版当成现在的真相。
 */
describe('useStaleNotice', () => {
  const i18n = getI18n()
  i18n.global.locale.value = 'zh-CN'

  /** Mounts a component that owns one notice, so the scope/dispose path runs. */
  function mountWith() {
    let notice!: ReturnType<typeof useStaleNotice>
    const C = defineComponent({
      setup() {
        notice = useStaleNotice()
        return () => h('div', [
          h('span', { id: 'vis' }, String(notice.visible())),
          h('span', { id: 'age' }, notice.age()),
          h('span', { id: 'fail' }, notice.failure() ?? ''),
        ])
      },
    })
    const w = mount(C, { global: { plugins: [i18n] } })
    return { w, notice }
  }

  it('says nothing before any data has arrived', () => {
    const { notice } = mountWith()
    expect(notice.visible()).toBe(false)
    expect(notice.age()).toBe('')
    expect(notice.failure()).toBeNull()
  })

  it('stays quiet after a successful load — fresh data is not news', () => {
    const { notice } = mountWith()
    notice.markLoaded()
    expect(notice.visible()).toBe(false)
    // The age is still available; it is just not worth a banner.
    expect(notice.age()).toContain('秒前')
  })

  it('speaks up when a refresh fails while data is still on screen', () => {
    const { notice } = mountWith()
    notice.markLoaded()
    notice.markFailed('读取失败')
    expect(notice.visible()).toBe(true)
    expect(notice.failure()).toBe('读取失败')
    expect(notice.age()).toContain('秒前')
  })

  it('does NOT advance the age on a failure', () => {
    // 「更新于 5 分钟前」本身就是那个失败的事实 —— 失败时刷新时间戳会让读者
    // 以为数据刚刚才更新过。
    const { notice } = mountWith()
    notice.markLoaded()
    const before = notice.age()
    notice.markFailed('boom')
    expect(notice.age()).toBe(before)
  })

  it('falls back to a localized reason when the caller has none', () => {
    const { notice } = mountWith()
    notice.markLoaded()
    notice.markFailed(null)
    expect(notice.failure()).toContain('刷新失败')
  })

  it('clears the failure once a refresh succeeds', () => {
    const { notice } = mountWith()
    notice.markLoaded()
    notice.markFailed('boom')
    expect(notice.visible()).toBe(true)
    notice.markLoaded()
    expect(notice.visible()).toBe(false)
    expect(notice.failure()).toBeNull()
  })

  it('forgets everything when the scope changes', () => {
    // 换了一个集群：旧时间戳不属于新范围，「更新于 3 分钟前」说的是上一份数据。
    const { notice } = mountWith()
    notice.markLoaded()
    notice.markFailed('boom')
    notice.reset()
    expect(notice.visible()).toBe(false)
    expect(notice.age()).toBe('')
    expect(notice.failure()).toBeNull()
  })

  it('counts in minutes once it is past a minute', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    try {
      const { notice } = mountWith()
      notice.markLoaded()
      vi.advanceTimersByTime(150_000)
      expect(notice.age()).toContain('2 分钟前')
    } finally {
      vi.useRealTimers()
    }
  })

  /**
   * 读值必须是 getter，不是 ref：模板只解包 setup 绑定的**顶层** ref，一个
   * 普通对象里的 computed 不会被解包。实测过返回 `{ age: computed }` 时
   * `{{ stale.age }}` 渲染成 `[object Object]`、`v-if="stale.visible"` 恒真。
   */
  it('renders real strings through a template, not [object Object]', async () => {
    const { w, notice } = mountWith()
    notice.markLoaded()
    notice.markFailed('读取失败')
    await nextTick()
    expect(w.find('#vis').text()).toBe('true')
    expect(w.find('#age').text()).toContain('秒前')
    expect(w.find('#fail').text()).toBe('读取失败')
    expect(w.text()).not.toContain('[object Object]')
  })

  it('keeps two notices independent', () => {
    // 两个页面同时挂载不能共享一个时间戳 —— 否则 A 页的成功会刷新 B 页的
    // 「有多旧」，而 B 页的数据其实没动过。
    const a = mountWith().notice
    const b = mountWith().notice
    a.markLoaded()
    expect(b.visible()).toBe(false)
    expect(b.age()).toBe('')
    a.markFailed('boom')
    expect(b.visible()).toBe(false)
  })

  it('stops its interval when the owner unmounts', () => {
    // 一个活过页面的定时器会一直推进 now，而没有人读它。
    const clearSpy = vi.spyOn(globalThis, 'clearInterval')
    const { w } = mountWith()
    w.unmount()
    expect(clearSpy).toHaveBeenCalled()
    clearSpy.mockRestore()
  })
})
