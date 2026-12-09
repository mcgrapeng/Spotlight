/**
 * 悬停意图：鼠标掠过轨不该把侧栏闪开。
 *
 * 纯 CSS 的 `transition-delay: 120ms` 做不到这件事 —— 它只是推迟展开的
 * 起点，鼠标横穿屏幕时在轨上停了 120ms 照样展开一次。所以意图判断在 JS 里：
 * 指针进来起定时器，到点才加 `.rail-open`；在那之前离开就取消。
 *
 * 这里用 fake timers，因为整件事就是「120ms 之内发生了什么」。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/stores/cluster', () => {
  const obj: any = {
    activeCluster: 'c1',
    activeNamespace: '_all',
    clusters: [{ name: 'c1', cluster: 'c1', user: 'u', namespace: 'default', is_current: true }],
    namespaces: [],
  }
  return { useClusterStore: () => obj }
})
vi.mock('@/stores/ai', () => {
  const ai: any = { open: false, openAsk: vi.fn(), close: vi.fn() }
  return { useAiStore: () => ai }
})
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/pods', name: 'pods', fullPath: '/pods' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import { getI18n } from '@/i18n'
import AppLayout from '../AppLayout.vue'
import AppSidebar from '../AppSidebar.vue'

const i18n = getI18n()

function mountLayout() {
  i18n.global.locale.value = 'zh-CN'
  return mount(AppLayout, {
    global: {
      stubs: {
        RouterLink: RouterLinkStub,
        // RouterView 的 v-slot 在没有真路由时解构不到 Component。
        RouterView: { name: 'RouterView', template: '<div />' },
        AppSidebar,
        MobileDrawer: true,
      },
      plugins: [i18n],
    },
  })
}

const rail = (w: ReturnType<typeof mountLayout>) => w.find('nav.rail')

describe('AppLayout — 侧栏轨的悬停意图', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('掠过（120ms 内离开）不展开', async () => {
    const w = mountLayout()
    await flushPromises()

    await rail(w).trigger('pointerenter')
    vi.advanceTimersByTime(40)
    await rail(w).trigger('pointerleave')
    vi.advanceTimersByTime(500)

    expect(rail(w).classes()).not.toContain('rail-open')
  })

  it('停够 120ms 才展开', async () => {
    const w = mountLayout()
    await flushPromises()

    await rail(w).trigger('pointerenter')
    vi.advanceTimersByTime(119)
    expect(rail(w).classes()).not.toContain('rail-open')

    vi.advanceTimersByTime(2)
    await flushPromises()
    expect(rail(w).classes()).toContain('rail-open')
  })

  // 离开是明确的动作：收起不等那个意图延迟。
  it('离开后立刻收起，不留尾巴', async () => {
    const w = mountLayout()
    await flushPromises()

    await rail(w).trigger('pointerenter')
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(rail(w).classes()).toContain('rail-open')

    await rail(w).trigger('pointerleave')
    expect(rail(w).classes()).not.toContain('rail-open')
  })

  // 读者在轨里上下移动时 `pointerenter` 不会再触发（它只在从外部进入时发），
  // 而 `pointerleave` 只在真正离开时发。但重起定时器这件事必须被守住：一旦
  // 有人在 pointerenter 里无条件重置，展开就会被推到又 120ms 之后。
  it('一次进行中的展开不会被第二次进入重置', async () => {
    const w = mountLayout()
    await flushPromises()

    await rail(w).trigger('pointerenter')
    vi.advanceTimersByTime(60)
    await rail(w).trigger('pointerenter')   // 仍在轨内，比如从一项移到另一项
    vi.advanceTimersByTime(100)
    await flushPromises()

    expect(rail(w).classes()).toContain('rail-open')
  })

  // 键盘没有“掠过”这回事：Tab 进侧栏就该看到标签。
  it('键盘焦点进入时直接展开', async () => {
    const w = mountLayout()
    await flushPromises()

    await rail(w).trigger('focusin')
    expect(rail(w).classes()).toContain('rail-open')
  })

  it('焦点在轨内部移动时保持展开', async () => {
    const w = mountLayout()
    await flushPromises()
    await rail(w).trigger('focusin')

    // 轨里真的有别的可聚焦元素（RouterLinkStub 不渲染 <a>，所以用侧栏里
    // 那个「问 AI」按钮 —— 它是真 button）。
    const el = rail(w).element
    const inner = el.querySelector('button')
    expect(inner, '轨里应该有一个可聚焦的元素').toBeTruthy()
    await rail(w).trigger('focusout', { relatedTarget: inner })

    expect(rail(w).classes()).toContain('rail-open')
  })

  it('焦点离开轨后收起', async () => {
    const w = mountLayout()
    await flushPromises()
    await rail(w).trigger('focusin')

    const outside = document.createElement('button')
    document.body.appendChild(outside)
    await rail(w).trigger('focusout', { relatedTarget: outside })
    outside.remove()

    expect(rail(w).classes()).not.toContain('rail-open')
  })
})
