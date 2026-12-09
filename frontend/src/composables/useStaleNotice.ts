/**
 * 「屏幕上的数据有多旧」—— 一个提示，多处用。
 *
 * 断网之后这个界面以前什么都不会说：Pod 列表、事件、节点页静静停在上一次的
 * 数据上，看起来和「集群没变化」一模一样。对一个「内网部署、你的集群你的
 * 数据」的工具，断网是预期内的场景 —— 而值班的人会把自己看到的那一版当成
 * 现在的真相。
 *
 * 总览页已经做对了（`lastRefreshed` 停在最后一次成功的那一秒，刷新失败只写
 * `refreshError`）。这个 composable 把那套搬给列表页用，而不是让几个页面各
 * 写一遍「多久之前」—— 几份实现必然漂移，而漂移的正是读者用来判断「该不该
 * 信这一屏」的那个数字。
 *
 * **不整页降级。** 旧数据仍然有价值（读者正在看的那一屏），只是要标清它有
 * 多旧。所以这里只产出一句话，不接管 error / loading。
 *
 * **状态是每次调用一份，不是模块级。** 两个页面同时挂载（Pod 列表 + AI 面板里
 * 的快照）不能共享一个时间戳 —— 否则 A 页的成功会刷新 B 页的「有多旧」，而 B
 * 页的数据其实没动过。
 *
 * **读值用 getter（`stale.age()`），不是 ref。** 模板只自动 unwrap setup 绑定的
 * **顶层** ref；一个普通对象里的 ref 不会被解包。实测：返回 `{ age: computed }`
 * 时 `{{ stale.age }}` 渲染成 `[object Object]`、`v-if="stale.visible"` 恒真。
 * 写成 getter 让调用点显式，绕开这条规则。
 */
import { getCurrentScope, onScopeDispose, ref } from 'vue'
import { getI18n } from '@/i18n'

export interface StaleNotice {
  /** 数据有多旧的一句话；还没有任何数据时为空串。 */
  age: () => string
  /** 上一次刷新失败的原因；成功之后清空。 */
  failure: () => string | null
  /** 有没有值得说的事：有过期数据，且上一次刷新失败了。 */
  visible: () => boolean
  /** 读成功时调用。 */
  markLoaded: () => void
  /**
   * 屏幕上这份数据是**那个时刻**读到的 —— 从本地快照填上来时用。
   *
   * 不等于「刚刚」：`markLoaded()` 会把年龄清零，而快照的年龄是它被读到的
   * 那一刻到现在的距离。
   */
  markLoadedAt: (ts: number) => void
  /** 读失败时调用（屏幕上可能还留着旧数据）。 */
  markFailed: (reason: string | null) => void
  /** 换了一个范围（集群 / 命名空间）：旧时间戳不属于新范围。 */
  reset: () => void
}

export function useStaleNotice(): StaleNotice {
  const t = (key: string, named?: Record<string, unknown>) =>
    getI18n().global.t(key, named ?? {})

  /** 上一次**成功**读到数据的本地时间戳；null = 还没有任何数据。 */
  const loadedAt = ref<number | null>(null)
  /**
   * 刷新失败留下的原因。
   *
   * 和「数据有多旧」是两件事：旧是事实（时间戳自己会说），失败是原因。没有
   * 它的话，读者只知道「5 分钟前」，不知道是集群没变还是工具读不到。
   */
  const failure = ref<string | null>(null)
  const now = ref(Date.now())

  let timer: ReturnType<typeof setInterval> | null = null
  if (getCurrentScope()) {
    // 10 秒一步就够了：文案按分钟算，不需要每秒跳（和 OfflineBanner 同一个
    // 取舍）。只在有作用域时起定时器 —— 单测里裸调不会留下一个让测试不结束
    // 的 interval。
    timer = setInterval(() => { now.value = Date.now() }, 10_000)
    onScopeDispose(() => {
      if (timer !== null) { clearInterval(timer); timer = null }
    })
  }

  return {
    age() {
      const at = loadedAt.value
      if (at === null) return ''
      const seconds = Math.max(0, Math.floor((now.value - at) / 1000))
      if (seconds < 60) return t('stale.seconds', { seconds })
      return t('stale.minutes', { minutes: Math.floor(seconds / 60) })
    },
    failure: () => failure.value,
    visible: () => loadedAt.value !== null && failure.value !== null,
    markLoaded() {
      const t0 = Date.now()
      loadedAt.value = t0
      now.value = t0
      failure.value = null
    },
    markLoadedAt(ts) {
      // 不碰 `now`：年龄 = now - ts，得让定时器照旧推进。
      loadedAt.value = ts
      failure.value = null
    },
    markFailed(reason) {
      // 失败**不**更新 loadedAt —— 「更新于 5 分钟前」本身就是那个失败的事实，
      // 比一个一闪而过的红条诚实。
      failure.value = reason ?? t('stale.refreshFailed')
    },
    reset() {
      loadedAt.value = null
      failure.value = null
    },
  }
}
