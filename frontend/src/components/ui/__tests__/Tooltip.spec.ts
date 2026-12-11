/**
 * Tooltip 的行为契约。
 *
 * 这个组件是从原生 `title=` 换过来的，而换的时候有一个坑值得守着：
 * reka 的 `TooltipRoot` / `TooltipTrigger` 无条件 `injectTooltipProviderContext()`，
 * 那个 inject **没有 fallback**（缺 provider 直接 throw）。而 LogViewer 是被
 * 直接 `mount()` 的（不经过 App.vue），所以 Provider 必须住在组件自己里面 ——
 * 挪到 App.vue 会让 92 个测试文件里每一个挂载日志面板的用例都抛。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { Tooltip } from '../tooltip'

const Harness = defineComponent({
  props: { content: { type: String, default: '' } },
  setup(props) {
    return () =>
      h(Tooltip, { content: props.content }, {
        trigger: () => h('button', { 'aria-label': 'toggle' }, 'btn'),
      })
  },
})

function triggerOf(w: ReturnType<typeof mount>) {
  return w.find('button')
}

// tooltip 是 teleport 到 body 的，而用例不 unmount 的话上一条留下的内容还在
// body 里 —— 下一条查「有没有渲染 tooltip」就会看到别人的。
//
// **不能直接 `document.body.innerHTML = ''`。** Vue 自己的节点被从 DOM 树上
// 抽走之后，它下一次 patch 会对一个已经不在的父节点调 `insertBefore`
// （实测：`TypeError: Cannot read properties of null (reading 'insertBefore')`，
// 报在 runtime-core 的 processCommentNode）。unmount 让 Vue 自己拆 teleport。
const mounted: Array<ReturnType<typeof mount>> = []

function mountHarness(content: string) {
  const w = mount(Harness, { props: { content }, attachTo: document.body })
  mounted.push(w)
  return w
}

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
})

describe('Tooltip', () => {
  it('mounts without an outer provider', () => {
    // 没有这一条，Provider 一旦被挪走，这里就是 `Injection ... not found`。
    const w = mountHarness('tip')
    expect(triggerOf(w).exists()).toBe(true)
  })

  it('does not wrap the trigger in an extra element', () => {
    // `as-child`：包一层会让工具栏的 flex 多出一个匿名盒子，`[&_svg]`
    // 之类的选择器也会失效。
    const w = mountHarness('tip')
    expect(triggerOf(w).element.parentElement?.tagName).toBe('DIV')
    expect(w.findAll('button')).toHaveLength(1)
  })

  it('opens on pointer hover after the delay', async () => {
    const w = mountHarness('tip text')
    await triggerOf(w).trigger('pointermove', { pointerType: 'mouse' })
    // 首枚等 delayDuration（400ms）—— 掠过工具栏不该弹出一排说明。
    await new Promise((r) => setTimeout(r, 500))
    expect(document.body.innerHTML).toContain('tip text')
  })

  it('opens immediately on keyboard focus', async () => {
    const w = mountHarness('tip text')
    await triggerOf(w).trigger('focus')
    await w.vm.$nextTick()
    expect(document.body.innerHTML).toContain('tip text')
  })

  it('renders no tooltip wiring when the label is empty', async () => {
    const w = mountHarness('')
    await triggerOf(w).trigger('focus')
    await w.vm.$nextTick()
    // 空内容时触发器不能挂着 `aria-describedby`：那会指向一个永远不渲染的
    // 节点，读屏会去念它。查属性而不是查 HTML 子串（模板注释里就写着
    // tooltip-content 这个词）。
    expect(triggerOf(w).attributes('aria-describedby')).toBeUndefined()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })
})
