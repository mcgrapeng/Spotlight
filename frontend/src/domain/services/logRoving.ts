/**
 * 行内 roving tabindex：每行一个 Tab 停靠点，行内用左右方向键移动。
 *
 * ## 问题
 *
 * 实测（1440×900，49 个渲染组）：**98 个 Tab 停靠点**。每行贡献两个 —— trace
 * 竖条和 JSON 切换 —— 读者要按 98 次 Tab 才到状态栏。而这两个都是**行内的
 * 次要动作**：主路径是「读这一行」，不是「逐个激活这一行的控件」。
 *
 * ## 做法
 *
 * 每行里**只有一个**控件在 Tab 序里（`tabindex="0"`），其余是 `tabindex="-1"`
 * —— 仍然可点、仍然有 focus-visible 环、仍然能被读屏念到，只是不占 Tab 序。
 * 在行内用左右方向键在控件之间移动（roving tabindex，WAI-ARIA APG 的标准
 * 做法）。
 *
 * 「哪一个在 Tab 序里」由**读者上次在行内的位置**决定：他在某一行按了右方向键
 * 走到 JSON，再按 Tab 去别处，再 Tab 回来 —— 焦点回到 JSON，而不是被重置到
 * trace。这正是 roving tabindex 的意义：Tab 序里的位置是**状态**，不是每次
 * 重算。
 *
 * ## 为什么不把行本身做成停靠点
 *
 * 虚拟滚动的行会随滚动换成另一批 DOM，而 roving tabindex 的状态是按行身份
 * （`group.key`）记的。行本身不是控件（单行组没有 `role="button"`，点它什么
 * 都不发生），把它做成停靠点只会多一个按了没反应的焦点位。
 *
 * ## 纯函数
 *
 * 这里只有「给定这一行的控件序列和读者上次的位置，算出每个控件的 tabindex」
 * 和「左右键该移到谁」。DOM 的事（找控件、聚焦、监听）归组件。
 */

/** 一行里可聚焦控件的稳定身份。 */
export type RowControl =
  /** 按 trace_id 过滤的竖条。 */
  | 'trace'
  /** JSON 展开 / 收起。 */
  | 'json'
  /** 长行截断的「更多 N 字符」。 */
  | 'truncate'

/** 行内控件的固定顺序 —— 方向键按这个顺序走，与 DOM 顺序一致。 */
export const ROW_CONTROLS: readonly RowControl[] = ['trace', 'json', 'truncate']

/**
 * 这一行的控件里，哪些在 Tab 序里。
 *
 * 返回一个 `control -> tabindex` 的表：只有 `active` 那个是 0，其余是 -1。
 *
 * `active` 不在这行的控件里时（那一行没有 JSON 芯片，或者读者上次停留的那一行
 * 已经滚出去了）退回**第一个存在的**控件 —— 一个 tabindex="-1" 的行会让整行
 * 从 Tab 序里消失，那是比多几个停靠点更糟的事。
 */
export function rowTabIndexes(
  present: readonly RowControl[],
  active: RowControl | null,
): Record<RowControl, number> {
  const first = present[0] ?? 'trace'
  const roving = active !== null && present.includes(active) ? active : first
  const out = {} as Record<RowControl, number>
  for (const c of ROW_CONTROLS) {
    out[c] = c === roving ? 0 : -1
  }
  return out
}

/**
 * 左右方向键在行内移动到谁。
 *
 * 走到头就停（不循环）：行内的控件至多三个，循环会让读者分不清自己是往左
 * 还是往右走的。
 */
export function nextRowControl(
  present: readonly RowControl[],
  current: RowControl,
  dir: 1 | -1,
): RowControl | null {
  const i = present.indexOf(current)
  if (i < 0) return null
  const next = i + dir
  if (next < 0 || next >= present.length) return null
  return present[next]
}
