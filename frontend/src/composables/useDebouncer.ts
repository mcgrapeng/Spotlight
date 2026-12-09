/**
 * 带 `maxWait` 的防抖定时器 —— 全站搜索输入共用。
 *
 * ## 为什么需要 maxWait
 *
 * 纯 trailing debounce 有一种失效方式：读者**持续**输入（拼音逐字、边想边打、
 * 按住退格），每次按键都把定时器重置，于是结果永远不更新 —— 屏幕上一直是旧
 * 结果，而输入框里是新词。120ms / 150ms 的窗口在这种节奏下会被无限推迟。
 *
 * `maxWait` 给一个硬上限：从第一次被推迟的写入算起，最多等这么久就一定跑一次。
 * 于是慢速输入也能看到中间结果，而快速输入照旧只跑一次。
 *
 * ## 为什么是一个 helper 而不是三份 setTimeout
 *
 * 三处搜索（Pod 列表 150ms、日志面板 120ms、命令面板 200ms）各写一遍
 * `clearTimeout` + `setTimeout`，而它们有同一个细节容易漏：**清空要立即生效**。
 * 读者按 X 是「现在就要全量」，等一个防抖窗口只会像卡住了。写散了三处就是三处
 * 各漏一次的机会。
 *
 * ## 为什么不是 `useDebounced`（返回 getter 的那个 ref 版本）
 *
 * 调用点要的是一个**普通的 ref**：日志面板的 `appliedSearch` 被 `useLogFilters`
 * 当作 `Ref<string>` 读，而模板里也直接读它。把它换成 getter 会破坏那个契约
 * （模板只解包 setup 绑定的顶层 ref）。所以这里返回一个定时器，值仍由调用点
 * 自己的 ref 持有 —— 职责分清：这个 helper 只管「什么时候跑」，不管「值存哪」。
 */
import { getCurrentScope, onScopeDispose } from 'vue'

export interface DebounceOptions {
  /** 最后一次写入之后等多久（毫秒）。 */
  wait?: number
  /**
   * 从第一次被推迟的写入算起，最多等多久（毫秒）。
   *
   * 不给就是纯 trailing debounce —— 持续输入时永不触发。搜索框都应该给。
   */
  maxWait?: number
}

export interface Debouncer {
  /** 推迟一次调用。连续调用会重置 trailing 窗口，但不会重置 maxWait 窗口。 */
  schedule: (fn: () => void) => void
  /** 立即执行待定的调用。 */
  flush: () => void
  /** 丢弃待定的调用。 */
  cancel: () => void
}

export function useDebouncer(opts: DebounceOptions = {}): Debouncer {
  const wait = opts.wait ?? 150
  const maxWait = opts.maxWait ?? Math.max(wait * 5, 800)

  let timer: ReturnType<typeof setTimeout> | null = null
  let maxTimer: ReturnType<typeof setTimeout> | null = null
  let pending: (() => void) | null = null

  function clearTimers() {
    if (timer !== null) { clearTimeout(timer); timer = null }
    if (maxTimer !== null) { clearTimeout(maxTimer); maxTimer = null }
  }

  function commit() {
    clearTimers()
    const fn = pending
    pending = null
    fn?.()
  }

  function discard() {
    clearTimers()
    pending = null
  }

  if (getCurrentScope()) {
    // 卸载时丢弃待定的调用：一个没有主人的定时器会在组件消失后写进一个没人读
    // 的 ref，而它在下一轮（测试、HMR）里可能已经属于别的东西了。
    onScopeDispose(discard)
  }

  return {
    schedule(fn) {
      pending = fn
      // trailing 窗口：每次调用都重置。
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(commit, wait)
      // maxWait 窗口：**不**重置 —— 它从第一次被推迟的调用算起，所以持续输入
      // 也会在 maxWait 之后跑一次。
      if (maxTimer === null) maxTimer = setTimeout(commit, maxWait)
    },
    flush: commit,
    cancel: discard,
  }
}
