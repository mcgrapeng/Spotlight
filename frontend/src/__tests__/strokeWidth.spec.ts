/**
 * 描边宽度的三档，以及 DESIGN.md 必须和实现说同一件事。
 *
 * DESIGN.md 原来写「描边宽度统一 1.75」，而实现里一直有两个自洽的档位：
 * 32px 的空态图标全是 1.5，12–14px 的小图标全是 2。文档说「统一」而实现
 * 分档，两边互相指控 —— 这条测试守的是**文档不能再说一句实现没有做到的话**。
 *
 * 实现侧的分档本身靠 grep 守（`stroke-width="2.5"` 等孤值不允许出现）。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

function vueFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules') continue
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...vueFiles(p))
    else if (entry.endsWith('.vue')) out.push(p)
  }
  return out
}

const SOURCES = vueFiles(resolve('src'))
  .map((f) => ({ file: f.split('/').pop()!, text: readFileSync(f, 'utf8') }))

/** `:size="N" ... :stroke-width="W"`（两种书写顺序都认）。 */
function pairs(): Array<{ size: number; width: string }> {
  const out: Array<{ size: number; width: string }> = []
  for (const { text } of SOURCES) {
    for (const m of text.matchAll(/:size="(\d+)"[^>]*?:stroke-width="([\d.]+)"/g)) {
      out.push({ size: Number(m[1]), width: m[2] })
    }
    for (const m of text.matchAll(/stroke-width="([\d.]+)"[^>]*?:size="(\d+)"/g)) {
      out.push({ size: Number(m[2]), width: m[1] })
    }
  }
  return out
}

const ALLOWED = new Set(['1.5', '1.75', '2'])

describe('图标描边宽度：三个值，按角色选', () => {
  // P0-4 把 7 处孤值 2.5 归到了 2；再出现 2.5 / 1 / 0.9 就是新的漂移。
  it('只出现 1.5 / 1.75 / 2 三个值', () => {
    const stray = pairs().filter((p) => !ALLOWED.has(p.width))
    expect(
      stray,
      `孤值描边宽度：${stray.map((s) => s.width).join(', ')}`,
    ).toEqual([])
  })

  // 大图标全部 1.5：32px 的空态 / 错误态图标。
  it('大图标（≥32px）全部用 1.5', () => {
    const large = pairs().filter((p) => p.size >= 32)
    expect(large.length, '应该有大图标').toBeGreaterThan(0)
    expect(large.filter((p) => p.width !== '1.5')).toEqual([])
  })

  // 常规图标全部 1.75。
  it('常规图标（16–20px）全部用 1.75', () => {
    const mid = pairs().filter((p) => p.size >= 16 && p.size <= 20)
    expect(mid.length, '应该有常规尺寸图标').toBeGreaterThan(0)
    expect(mid.filter((p) => p.width !== '1.75')).toEqual([])
  })

  // 小图标两个值都有 —— **不是按尺寸分档**。
  //
  // 我一度把文档写成「≤14px 用 2」，而实测 14px 上 1.75 是 2 的十倍（52 vs 5），
  // 12px 上 2 占 20、1.75 占 12。区别在图标是不是「方向 / 动作指示」：chevron、
  // 关闭 X、勾选用 2（线条就是它全部的意义），搜索 / 刷新 / 复制用 1.75。
  //
  // 所以这条断言的是「两个值都存在」，而不是「哪个占多数」—— 后者会把一个
  // 随重构漂移的计数钉进测试。
  it('小图标（≤14px）同时存在 1.75 和 2', () => {
    const small = pairs().filter((p) => p.size <= 14)
    const widths = new Set(small.map((p) => p.width))
    expect(widths.has('1.75'), '小图标里应该有 1.75（内容图标）').toBe(true)
    expect(widths.has('2'), '小图标里应该有 2（方向 / 动作指示）').toBe(true)
  })
})

describe('DESIGN.md 和实现说同一件事', () => {
  const design = readFileSync(resolve('../DESIGN.md'), 'utf8')

  // 文档要是再说「统一 1.75」，实现里的 1.5 和 2 就又成了「违反规范」。
  //
  // 文档在解释自己为什么改的时候**引用**了旧句子，所以这条断言的是「不再把它
  // 当成规范陈述」，而不是「字符串不出现」—— 后者会把一段诚实的背景说明判成
  // 违规。区别在引号：「统一 1.75」带引号是引用，不带引号是陈述。
  it('不再把「统一 1.75」当成规范陈述', () => {
    // 允许出现在引号里（说明历史），不允许作为裸的规范句子。
    const bare = design
      .split('\n')
      .filter((line) => /描边宽度统一\s*1\.75/.test(line) && !/[「」“”"]/.test(line))
    expect(bare, '文档里还有一句裸的「描边宽度统一 1.75」').toEqual([])
  })

  it('写明了三个值', () => {
    expect(design).toContain('描边宽度三个值')
    for (const w of ['1.5', '1.75', '2']) {
      expect(design, `文档里应该有 ${w}`).toContain(w)
    }
  })

  // 我一度把文档写成「按图标尺寸分三档」，而实测 14px 上 1.75 是 2 的十倍。
  // 那句错话要是留在文档里，下一个人会按它去「修」实现。
  it('不声称是按尺寸机械分档', () => {
    expect(design).not.toMatch(/描边宽度按图标尺寸分三档/)
  })
})
