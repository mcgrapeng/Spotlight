/**
 * 触觉反馈：哪些动作值得震、震多久、什么时候不震。
 *
 * ## 为什么
 *
 * 按下反馈目前只有 `active:scale-[0.98]`（按钮 2% 的位移）。在触屏上、戴着手套、
 * 或者值班路上单手拿手机时，2% 的位移基本无感。而有三类动作的后果是**空间性的**
 * —— 读者按下去之后，内容跳到了别处：
 *
 *   - 跳到错误（`g` / 点分布条）：从第 5000 行瞬间出现在第 200 行
 *   - 跟随开 / 关：面板开始 / 停止跟着尾巴走
 *   - 滚到边界：内容到头了
 *
 * 这三种情况下，一次短震是「到了」的确认 —— 和 iOS 滚动到头的回弹是同一个作用。
 *
 * ## 什么时候不震
 *
 * - **API 不存在**（桌面浏览器基本都没有 `navigator.vibrate`）：静默跳过。
 * - **用户没交互过**：浏览器要求页面有过 user activation 才允许震，震了也不报错，
 *   但白震 —— 所以只在**由用户动作直接触发**时震。
 * - **减少动态效果**（`prefers-reduced-motion`）：前庭功能受影响的读者对触觉
 *   刺激也可能敏感。动效偏好是读者唯一能表达这件事的开关，所以跟着它走。
 *
 * ## 强度
 *
 * 单位是毫秒，不是强度。Android 的 `vibrate(pattern)` 把每个数字当作「震多久」，
 * 没有强度维度；iOS Safari 完全不支持 `navigator.vibrate`。所以「轻一点」在这里
 * 只能翻译成「短一点」：8ms 读作一次轻敲，20ms 读作一次明确的落点。
 */

/** 值得一次触觉确认的动作。 */
export type HapticKind =
  /** 跳到错误 / 点分布条：内容瞬移到了别处。 */
  | 'jump'
  /** 跟随开 / 关、暂停 / 继续：面板的工作方式变了。 */
  | 'toggle'
  /** 滚到头了：没有更多内容。 */
  | 'edge'

const PATTERN: Record<HapticKind, number> = {
  // 空间跳跃是最需要确认的一个 —— 读者此刻正在重新定位自己。
  jump: 20,
  // 开关是「状态变了」，轻一点。
  toggle: 8,
  // 到边界是「没有了」，最轻。
  edge: 8,
}

/** 减少动态效果的读者不要触觉刺激。 */
function reducedMotion(): boolean {
  if (typeof matchMedia !== 'function') return false
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * 震一下。什么都不做的三种情况见文件头。
 *
 * 返回是否真的震了 —— 单元测试靠它断言，而不是靠 spy `navigator.vibrate`
 * （happy-dom 没有这个 API）。
 */
export function haptic(kind: HapticKind): boolean {
  if (typeof navigator === 'undefined') return false
  const vibrate = (navigator as Navigator & { vibrate?: (p: number | number[]) => boolean }).vibrate
  if (typeof vibrate !== 'function') return false
  if (reducedMotion()) return false
  try {
    // `navigator.vibrate` 在被拒绝时返回 false（不是抛错），两种都当「没震」。
    return (vibrate as (p: number | number[]) => boolean).call(navigator, PATTERN[kind]) !== false
  } catch {
    return false
  }
}

/** 某个动作的震动时长（毫秒）—— 给测试和文档用。 */
export function hapticDuration(kind: HapticKind): number {
  return PATTERN[kind]
}
