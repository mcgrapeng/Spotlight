/**
 * 媒体偏好规则的存在性。
 *
 * 这两条规则（prefers-contrast / prefers-reduced-transparency）在 happy-dom
 * 里永远不会生效 —— 它不实现这两个媒体特性。所以这里守的是**规则还在、
 * 且朝着正确的方向**：有人删掉它们或者把值改反，测试会红。
 *
 * 真正的对比度数值在浏览器里量过（边框对页面底从 1.3:1 抬到 10.01:1，
 * WCAG 1.4.11 的要求是 3:1）；这里不重算，只断言 token 指向。
 *
 * main.css 的原文用 readFileSync 读 —— Vite 的 `?raw` 对 CSS 返回空串（它先
 * 被 PostCSS 处理过），而测试跑在 Vite 的模块图里时 `import.meta.url` 也不
 * 一定是 file: URL，所以路径相对 cwd（vitest 从 frontend/ 启动）。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve('src/styles/main.css'), 'utf8')
const podListView = readFileSync(resolve('src/views/PodListView.vue'), 'utf8')

describe('提高对比度（prefers-contrast: more）', () => {
  it('声明了这条媒体查询', () => {
    expect(css).toContain('@media (prefers-contrast: more)')
  })

  // 大量控件的唯一边界是 1px 的 --border，而它对页面底只有 1.3:1（亮）/
  // 1.6:1（暗）。低视力的读者把对比度调高时，这些边会消失在背景里。
  it('把边框和输入描边抬到次要文字的色（两个主题都）', () => {
    const block = css.slice(css.indexOf('@media (prefers-contrast: more)'))
    const scoped = block.slice(0, block.indexOf('\n  }\n}') + 6)
    const roots = scoped.match(/:root\s*\{[^}]*\}|\.dark\s*\{[^}]*\}/g) ?? []
    expect(roots.length, '两个主题各一条').toBe(2)
    for (const rule of roots) {
      expect(rule).toContain('--border: var(--muted-foreground)')
      expect(rule).toContain('--input: var(--muted-foreground)')
    }
  })

  // 灯光行 / 告警行的暖底在提高对比度下几乎看不见。
  it('抬高了被灯照亮的那一行的底色', () => {
    const block = css.slice(css.indexOf('@media (prefers-contrast: more)'))
    expect(block).toContain('.lamp-row')
    expect(block).toMatch(/hsl\(var\(--lamp\) \/ 0\.14\)/)
  })
})

describe('减少透明度（prefers-reduced-transparency: reduce）', () => {
  it('声明了这条媒体查询', () => {
    expect(css).toContain('@media (prefers-reduced-transparency: reduce)')
  })

  // 浮层遮罩是 45%/68% 的半透明黑 —— 对光敏感或前庭功能受影响的读者会把
  // 一屏突变的半透明黑读成闪烁。
  it('把浮层遮罩换成实色底', () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-transparency: reduce)'))
    const scrims = block.match(/\.overlay-scrim\s*\{[^}]*\}/g) ?? []
    expect(scrims.length, '亮暗各一条').toBe(2)
    for (const rule of scrims) {
      expect(rule).toContain('background-color: hsl(var(--background))')
      expect(rule).not.toContain('rgb(0 0 0')
    }
  })

  // 刷新时整块降的 opacity-60 把字一起拉淡了。「旧数据」改由刷新按钮的
  // loading 态说。
  it('关掉了刷新时的整块降透明度', () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-transparency: reduce)'))
    expect(block).toMatch(/\.stale-dim\s*\{\s*opacity:\s*1;/)
  })
})

describe('刷新时的整块降透明度用的是 .stale-dim', () => {
  // 那两处内联的 `opacity-60 transition-opacity` 换成类之后，媒体查询才够得
  // 着它们。留一处内联写法，这条规则就静默地失效。
  it('PodListView 不再内联写 opacity-60', () => {
    expect(podListView).not.toContain('opacity-60 transition-opacity')
    expect(podListView).toContain('stale-dim')
  })
})
