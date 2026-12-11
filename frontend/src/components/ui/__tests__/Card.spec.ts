import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { Card, CardContent } from '../card'

describe('Card', () => {
  it('renders Card with content slot', () => {
    const wrapper = mount(Card, {
      slots: { default: '<p>card body</p>' },
    })
    expect(wrapper.html()).toContain('card body')
  })

  it('renders Card + CardContent together', () => {
    const wrapper = mount({
      components: { Card, CardContent },
      template: `
        <Card>
          <CardContent>Body</CardContent>
        </Card>
      `,
    })
    expect(wrapper.text()).toContain('Body')
  })

  // DESIGN.md 的 Flat-By-Default Rule：「表面在静止时是平的。阴影是状态，不是
  // 装饰 —— 它回答『这个东西离开了页面平面吗』」。Card 是静止面，所以它不该
  // 有阴影。
  //
  // 实测它带着 `shadow-sm`（0 1px 3px / 0.04），而 DESIGN.md 的 Cards 一节写
  // 「Shadow Strategy: 无阴影」。全站 10 个 Card 调用点都是静止面（设置的四张、
  // Pod 列表、仪表盘两张、登录、AI 供应商、收藏夹、404、Pod 详情的详情页签），
  // 没有一个是浮层 —— 浮层各自带自己的 shadow，不走 Card。
  //
  // 这条断言守住「文档说没有、实现也没有」。happy-dom 不会算 box-shadow 的
  // 实际像素，所以查类名：Tailwind 的 `shadow-sm` 是唯一会给它加阴影的来源。
  it('has no shadow — a resting surface is flat', () => {
    const wrapper = mount(Card)
    const cls = wrapper.element.className
    expect(cls).not.toMatch(/\bshadow(-sm|-md|-lg|-xl)?\b/)
    // 深度来自与页面底的色差 + 1px 边框，不是阴影。
    expect(cls).toContain('border')
    expect(cls).toContain('bg-card')
  })

  // 圆角是 12px 的承载面档（`rounded-card`），不是控件的 8px。
  it('uses the card radius tier', () => {
    const wrapper = mount(Card)
    expect(wrapper.element.className).toContain('rounded-card')
  })
})
