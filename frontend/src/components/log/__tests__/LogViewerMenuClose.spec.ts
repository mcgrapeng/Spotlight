/**
 * 「⋯」菜单里的每一项点击后都要关掉菜单。
 *
 * 实测（真机，2026-12-11）：「切换自动换行」是菜单里唯一点完不关的项 ——
 * 复制 / 下载 / Trace 列表 / 清屏都显式写了 `moreOpen = false`，只有它直接调
 * `toggleWrap()`。后果不是「菜单多留一会儿」：菜单盖在日志舞台上，读者点完
 * 换行看不到效果，得再点一次空白处把菜单赶走，才知道换行到底生效没有。
 *
 * 这条测试守住的是「菜单的每一项都关菜单」这个不变量，而不是某一项的实现
 * —— 下一个人加菜单项时，忘了关就是忘了一行 `@click="moreOpen = false"`。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import LogViewer from '../LogViewer.vue'
import type { LogLineOut } from '@/api/types'
import { getI18n } from '@/i18n'

/**
 * 自动卸载。
 *
 * 不自己写 `document.body.innerHTML = ''`：那会把传送到 body 的节点直接删掉，
 * 而 `enableAutoUnmount` 随后卸载时 Vue 还要去拿它们的 `nextSibling` ——
 * `Cannot read properties of null (reading 'nextSibling')`。两套清理不能同时做。
 */
enableAutoUnmount(afterEach)

const i18n = getI18n()

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  localStorage.clear()
  sessionStorage.clear()
})

function line(severity: LogLineOut['severity'], content = `msg-${severity}`): LogLineOut {
  return { timestamp: '2026-01-01T00:00:00Z', severity, container: 'main', content }
}

/** 菜单项与对话框都可能传送到 body：两边都找。 */
function findButton(pred: (b: HTMLButtonElement) => boolean, wrapper: { element: unknown }): HTMLButtonElement | undefined {
  for (const root of [wrapper.element as HTMLElement, document.body]) {
    const hit = Array.from(root.querySelectorAll('button')).find((b) => pred(b as HTMLButtonElement))
    if (hit) return hit as HTMLButtonElement
  }
  return undefined
}

/** 触发器当前的展开态 —— 菜单关掉后它是 false。 */
function menuExpanded(wrapper: ReturnType<typeof mount>): boolean {
  const trigger = wrapper.findAll('button').find((b) => b.attributes('aria-label') === '更多')
  return trigger?.attributes('aria-expanded') === 'true'
}

describe('⋯ 菜单的每一项点击后都关菜单', () => {
  it('「切换自动换行」点完菜单关掉，且换行状态翻转', async () => {
    const w = mount(LogViewer, {
      props: { lines: [line('info', 'a long line that would wrap')], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const menuBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '更多')!
    await menuBtn.trigger('click')
    await w.vm.$nextTick()
    expect(menuExpanded(w), '点开之后菜单应当是展开的').toBe(true)

    const item = findButton((b) => b.textContent?.includes('切换自动换行') ?? false, w)!
    expect(item, '菜单里应当有「切换自动换行」').toBeTruthy()
    const before = item.textContent ?? ''
    item.click()
    await w.vm.$nextTick()

    // 核心断言：菜单关掉了。修之前它是展开的，菜单盖在日志上。
    expect(menuExpanded(w), '点完「切换自动换行」菜单应当关掉').toBe(false)

    // 而换行确实发生了 —— 关菜单不能是「点了没反应」。
    await menuBtn.trigger('click')
    await w.vm.$nextTick()
    const again = findButton((b) => b.textContent?.includes('切换自动换行') ?? false, w)!
    expect(again.textContent ?? '', '换行状态应当翻转').not.toBe(before)
  })

  it('「复制全部」点完菜单关掉', async () => {
    const w = mount(LogViewer, {
      props: { lines: [line('info', 'x')], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const menuBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '更多')!
    await menuBtn.trigger('click')
    await w.vm.$nextTick()

    const item = findButton((b) => b.textContent?.includes('复制全部') ?? false, w)!
    item.click()
    await w.vm.$nextTick()
    expect(menuExpanded(w)).toBe(false)
  })

  it('「下载日志」点完菜单关掉', async () => {
    const w = mount(LogViewer, {
      props: { lines: [line('info', 'x')], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const menuBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '更多')!
    await menuBtn.trigger('click')
    await w.vm.$nextTick()

    const item = findButton((b) => b.textContent?.includes('下载日志') ?? false, w)!
    item.click()
    await w.vm.$nextTick()
    expect(menuExpanded(w)).toBe(false)
  })

  it('「清空当前屏幕」点完菜单关掉（它还要弹确认框）', async () => {
    const w = mount(LogViewer, {
      props: { lines: [line('info', 'x')], unreadCount: 0 },
      global: { plugins: [i18n] },
    })
    const menuBtn = w.findAll('button').find((b) => b.attributes('aria-label') === '更多')!
    await menuBtn.trigger('click')
    await w.vm.$nextTick()

    const item = findButton((b) => b.textContent?.includes('清空当前屏幕') ?? false, w)!
    item.click()
    await w.vm.$nextTick()
    expect(menuExpanded(w)).toBe(false)
  })
})
