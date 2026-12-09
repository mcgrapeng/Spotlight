/**
 * 切回标签页时补一次刷新。
 *
 * 这个产品有三处轮询（仪表盘 60s、侧栏告警徽标 60s、相对时间心跳 30s），
 * 而浏览器会把后台标签页的定时器节流到 1 分钟甚至更久 —— 切走 20 分钟再
 * 回来，仪表盘右上角写着的仍是 20 分钟前的绝对时刻 `HH:mm:ss`。读者很容易
 * 把那个时刻当成「刚刚」，而它正是这一屏唯一的新鲜度信号。
 *
 * `visibilitychange` 是唯一可靠的「读者回来了」信号：它在标签页从 hidden 变
 * visible 时触发一次，不受定时器节流影响。
 *
 * 只在**离开超过 `staleAfterMs`** 时才补刷。读者切出去看一眼别的东西再切
 * 回来（几秒钟）时刷新是纯噪声 —— 而一次静默刷新会打后端 4 个 list 调用。
 */
import { onMounted, onUnmounted } from 'vue'

export interface RefreshOnVisibleOptions {
  /** 离开多久才算“该补刷”。缺省 2 分钟。 */
  staleAfterMs?: number
  /** 静默刷新。必须自己吞掉失败 —— 切回来时把一屏数据换成错误页是最坏的结果。 */
  refresh: () => void | Promise<unknown>
}

const DEFAULT_STALE_AFTER_MS = 2 * 60_000

export function useRefreshOnVisible(opts: RefreshOnVisibleOptions): void {
  const staleAfterMs = opts.staleAfterMs ?? DEFAULT_STALE_AFTER_MS
  let hiddenAt: number | null = null

  function onVisibilityChange(): void {
    if (typeof document === 'undefined') return
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    // visible
    const left = hiddenAt
    hiddenAt = null
    if (left === null) return
    if (Date.now() - left < staleAfterMs) return
    void opts.refresh()
  }

  onMounted(() => {
    if (typeof document === 'undefined') return
    document.addEventListener('visibilitychange', onVisibilityChange)
  })

  onUnmounted(() => {
    if (typeof document === 'undefined') return
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })
}
