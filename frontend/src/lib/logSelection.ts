/**
 * 日志行多选的纯逻辑 —— 「分析选中这几行」的地基。
 *
 * 放在组件外面是因为它有真实的语义（Shift 区间、锚点、顺序），而
 * LogViewer 已经 3600 行了：选择语义出错时，这里应该能一眼看出来。
 */

/**
 * Cmd/Ctrl+点击：切换单行组（一组 = 读者看到的一行，可能是折叠的重复行）。
 * 返回新集合（不改原集合 —— Vue 的 ref Set 要靠换对象触发更新）。
 */
export function toggleLines<T>(current: ReadonlySet<T>, lines: readonly T[]): Set<T> {
  const next = new Set(current)
  const allIn = lines.every((l) => next.has(l))
  for (const l of lines) {
    if (allIn) next.delete(l)
    else next.add(l)
  }
  return next
}

/**
 * Shift+点击：从锚点行到目标行的**区间**（含两端），按显示顺序取。
 * 区间选择是替换不是追加 —— 与文件管理器一致，读者不用先清空。
 * 锚点与目标都是「读者看到的一行」对应的行组（折叠的重复行不能被切一半），
 * 所以区间从锚点组的头到目标组的尾。没有锚点（第一次选择）就只选目标组。
 *
 * `idOf` 是可选的身份函数：Vue 的 computed 会重新生成对象，引用比较
 * 认不出同一行，所以用内容签名（时间戳+容器+内容）做身份。
 */
export function selectRange<T>(
  ordered: readonly T[],
  anchor: readonly T[] | null,
  target: readonly T[],
  idOf?: (item: T) => string,
): Set<T> {
  const idxs = (lines: readonly T[]): number[] => {
    if (!idOf) return lines.map((l) => ordered.indexOf(l)).filter((i) => i >= 0)
    return lines
      .map((l) => {
        const id = idOf(l)
        return ordered.findIndex((o) => idOf(o) === id)
      })
      .filter((i) => i >= 0)
  }
  const tIdx = idxs(target)
  if (!tIdx.length) return new Set(target)
  const aIdx = anchor ? idxs(anchor) : []
  if (!aIdx.length) return new Set(target)
  const lo = Math.min(...aIdx, ...tIdx)
  const hi = Math.max(...aIdx, ...tIdx)
  return new Set(ordered.slice(lo, hi + 1))
}

/**
 * 选中行按显示顺序输出；被筛掉但选中的行排在最后而不是丢掉 ——
 * 「已选 10 行」发出去 7 行是撒谎。
 *
 * `idOf` 是可选的身份函数：computed 会重新生成对象，引用比较会把同一行
 * 算成两个（ordered 里匹配一次、fallback 里再补一次）。
 */
export function orderSelection<T>(ordered: readonly T[], sel: ReadonlySet<T>, idOf?: (item: T) => string): T[] {
  const out: T[] = []
  const seen = new Set<string>()
  const id = (l: T) => (idOf ? idOf(l) : String(l))
  for (const l of ordered) {
    if (sel.has(l)) {
      out.push(l)
      seen.add(id(l))
    }
  }
  for (const l of sel) {
    if (!seen.has(id(l))) out.push(l)
  }
  return out
}
