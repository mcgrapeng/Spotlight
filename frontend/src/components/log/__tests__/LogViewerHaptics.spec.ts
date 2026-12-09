/**
 * P1-18：触觉反馈接进日志面板的三个动作。
 *
 * 关键是**边沿触发**：`onScroll` 每帧都跑，每帧震一次就是持续嗡嗡声。而且
 * 跟随尾巴的面板一直贴在底部 —— 每来一行新日志 scrollTop 就被校正推上去，
 * 那不是「滚到头了」，是尾巴长了一行，不该震。
 *
 * 这里用真实的 scroller 尺寸 + 真实的 scroll 事件来断言“震了几次”。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import LogViewer from '../LogViewer.vue'
import { getI18n } from '@/i18n'

const SCROLL_HEIGHT = 5000
const CLIENT_HEIGHT = 1000

function lines(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
    content: `line ${i}`,
    container: 'web',
    severity: 'info',
  }))
}

let vibrateCalls: number[] = []

function mountViewer(autoFollow = false) {
  vibrateCalls = []
  // i18n 单例跨用例存活 —— 每条用例都要把它拨回中文，否则按钮名是英文的
  // （实测默认是 en-US，按钮读作 "Pause (P)"）。
  getI18n().global.locale.value = 'zh-CN'
  Object.defineProperty(navigator, 'vibrate', {
    configurable: true,
    writable: true,
    value: (p: number | number[]) => { vibrateCalls.push(p as number); return true },
  })
  // matchMedia 在 happy-dom 里可能没有实现完整；这里只管 reduced-motion。
  const original = window.matchMedia
  window.matchMedia = ((q: string) => ({
    matches: false, media: q,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {},
    onchange: null, dispatchEvent: () => false,
  })) as typeof window.matchMedia
  const w = mount(LogViewer, {
    props: { lines: lines(400), namespace: 'ns', podName: 'pod', autoFollow, streaming: true },
    global: { plugins: [getI18n()] },
    attachTo: document.body,
  })
  const el = w.element.querySelector('[role="log"]') as HTMLElement
  Object.defineProperty(el, 'scrollHeight', { value: SCROLL_HEIGHT, configurable: true })
  Object.defineProperty(el, 'clientHeight', { value: CLIENT_HEIGHT, configurable: true })
  return { w, el, restore: () => { window.matchMedia = original } }
}

function scrollTo(el: HTMLElement, top: number) {
  el.scrollTop = top
  el.dispatchEvent(new Event('scroll'))
}

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))

describe('LogViewer — 触觉反馈', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  // 暂停 / 继续：面板的工作方式变了。
  it('切换暂停时震一次（8ms）', async () => {
    const { w, el, restore } = mountViewer()
    scrollTo(el, 2000)
    await frame()
    vibrateCalls = []

    const pause = [...w.element.querySelectorAll('button')]
      .find((b) => /暂停|继续/.test(b.getAttribute('aria-label') || '')) as HTMLButtonElement
    pause.click()
    await frame()

    expect(vibrateCalls).toEqual([8])
    w.unmount(); restore()
  })

  // 滚到顶：内容到头了。
  it('读者自己滚到顶时震一次', async () => {
    const { w, el, restore } = mountViewer()
    scrollTo(el, 2000)
    await frame()
    vibrateCalls = []

    scrollTo(el, 0)
    await frame()

    expect(vibrateCalls).toEqual([8])
    w.unmount(); restore()
  })

  // 边沿触发：已经到顶了再发 scroll 事件（内容变化导致的），不该再震。
  it('停在边界上时不重复震', async () => {
    const { w, el, restore } = mountViewer()
    scrollTo(el, 2000)
    await frame()
    scrollTo(el, 0)
    await frame()
    vibrateCalls = []

    // 停在顶上又来一次 scroll 事件。
    scrollTo(el, 0)
    await frame()
    scrollTo(el, 0)
    await frame()

    expect(vibrateCalls).toEqual([])
    w.unmount(); restore()
  })

  // 跟着尾巴的面板每来一行日志 scrollTop 就会被校正推上去 —— 那不是“滚到头”。
  // 不挡住的话，盯着一个活跃的 Pod 就是不停地震。
  it('尾巴变长把 scrollTop 推上去时不震', async () => {
    const { w, el, restore } = mountViewer(true)
    await frame()
    // 跟随中：面板在底部。
    scrollTo(el, SCROLL_HEIGHT - CLIENT_HEIGHT)
    await frame()
    vibrateCalls = []

    // 尾巴长了一行，内容变高，浏览器把 scrollTop 留在原处（于是不再贴底）。
    Object.defineProperty(el, 'scrollHeight', { value: SCROLL_HEIGHT + 22, configurable: true })
    scrollTo(el, SCROLL_HEIGHT - CLIENT_HEIGHT)
    await frame()

    expect(vibrateCalls, '内容变高不是读者滚到头').toEqual([])
    w.unmount(); restore()
  })
})
