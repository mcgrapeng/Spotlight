import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import { getI18n } from '@/i18n'
import { podsApi } from '@/api/endpoints'
import { readApiError } from '@/lib/apiError'
import { readJson, writeJson } from '@/lib/safeStorage'
import { useStaleNotice } from '@/composables/useStaleNotice'
import { useDebouncer } from '@/composables/useDebouncer'
import type { PodListOut } from '@/api/types'

/**
 * 本地快照的 TTL。
 *
 * 断网 / apiserver 抖一下之后，这张表会静静停在上一次的数据上，而以前屏幕
 * 上**没有任何东西**说它有多旧 —— 读者会把自己看到的那一版当成现在的真相。
 *
 * 30 秒：比总览的轮询周期短（那样切回来就一定会重拉），又足够让「断网时
 * 切回这一页」拿得到一份能看的快照。过期不是错误：过期就读不到，走网络。
 */
const CACHE_TTL_MS = 30_000

interface CacheEnvelope {
  value: PodListOut
  ts: number
}

/** 缓存键：集群 + 命名空间 + 搜索词。三者任一不同就是另一份数据。 */
function cacheKey(cluster: string | null, namespace: string | null, search: string): string {
  return `cached:pods:${cluster ?? ''}:${namespace ?? '_all'}:${search}`
}

/**
 * Reactive pod list loader — production-hardened.
 *
 * Defends against four failures:
 *   1. stale-response overwrite — concurrent fetches race; AbortController plus
 *      a monotonic seq guard discard the loser
 *   2. ghost writes after unmount — the controller aborts in flight, and the seq
 *      guard catches responses that had already left the wire
 *   3. flashing rows on filter change — `data` is NOT cleared while refetching,
 *      because PodListView's only two states are `loading && !items.length`
 *      (spinner) and `!loading && !items.length` (empty); emptying the data
 *      guaranteed the first, so every cluster/namespace/status change collapsed
 *      the grid and popped it back
 *   4. an orphaned `loading` — set in `load()` and cleared in `load()`'s own
 *      `finally`, including the no-cluster bail-out, so no path leaves it true
 *      with nothing in flight to reset it
 */
export function usePodList(opts: {
  cluster: Ref<string | null>
  namespace: Ref<string | null>
  search: Ref<string>
  debounceMs?: number
}) {
  // ponytail: shallowRef — PodListOut reassigned whole; never mutate inner items
  // individually, so deep reactivity is wasted overhead on every prop of every pod.
  const data = shallowRef<PodListOut>({ total: 0, items: [] })
  const loading = ref(false)
  const error = ref<string | null>(null)
  /**
   * HTTP 状态码，和缺哪个权限。
   *
   * 「没权限读」和「这里是空的」必须分开：后者是关于集群的事实，前者
   * 是关于这次读取的事实。把权限边界说成「0 个 Pod」，值班的人会以为
   * 集群是健康的，转头去做别的检查。403 那一档还要**不给重试按钮**
   * ——重试不会授予权限。
   */
  const errorStatus = ref<number | null>(null)
  const errorPermission = ref<string | null>(null)
  // The global composer, not useI18n(): this composable is called from
  // outside a component setup too (its own unit test does exactly that),
  // and useI18n() throws there.
  const t = (key: string) => getI18n().global.t(key)

  /** 「屏幕上的数据有多旧」+ 上一次刷新为什么失败。 */
  const stale = useStaleNotice()

  /**
   * 屏幕上那些行属于哪个范围（集群 + 命名空间）—— 或者 null（没有行）。
   *
   * 仪表盘早就有一块 `staleScope` 横幅：换范围时旧快照留在屏上，而它不属于
   * 顶栏选中的范围了，必须说清「下面这些数字属于哪个范围」。实测 Pod 列表
   * 没有对应的机制：切到一个连不上的集群后，屏幕上仍然是上一个集群的 20 行，
   * `useStaleNotice` 的 `visible()` 是 false（它只管「刷新失败」，不管
   * 「换了范围」），于是没有任何东西说这些行不是当前范围的。
   *
   * 与 PRODUCT.md 的原则 2 同一个形状：界面上有一个真数字，但它说的不是读者
   * 以为的那件事。这里把「这些行属于谁」摆出来，视图自己决定怎么说。
   *
   * 只在**成功**写入 data 时更新 —— 失败时屏幕上的行没变，声明就还是对的。
   */
  const scopeOf = ref<string | null>(null)
  function scopeKey(): string {
    return `${opts.cluster.value ?? ''}\u0000${opts.namespace.value ?? '_all'}`
  }

  /**
   * 从本地快照里先填上。
   *
   * 只在屏幕上还没有行时才填：已经有行时保留它（那正是避免闪屏的那条规则），
   * 网络回来后自然覆盖。读不到 / 过期都不是错误 —— 当作没缓存。
   *
   * 填上的那一刻就用快照自己的 `ts` 标记年龄：那份数据确实是那个时刻读到的，
   * 而现在屏幕上显示的就是它。不标记的话，刷新失败时 `visible()` 是 false
   * （`loadedAt` 还是 null），读者看得到旧数据却看不到「有多旧」——
   * 正是这个 composable 要解决的那件事。
   */
  function hydrate(): boolean {
    const env = readJson<CacheEnvelope | null>(
      'local',
      cacheKey(opts.cluster.value, opts.namespace.value, opts.search.value),
      null,
    )
    if (!env || typeof env.ts !== 'number') return false
    if (Date.now() - env.ts > CACHE_TTL_MS) return false
    if (!env.value || !Array.isArray(env.value.items)) return false
    if (data.value.items.length > 0) return false
    data.value = env.value
    stale.markLoadedAt(env.ts)
    scopeOf.value = scopeKey()
    return true
  }

  // Single generation counter. `load()` is the only writer of `loading`,
  // `error` and `data` — which is what stops (3) and (4) from regressing into
  // each other. A flag set by the watcher and cleared by a bail-out is a flag
  // with no owner, and that is exactly the permanent-spinner bug.
  let seq = 0
  let activeController: AbortController | null = null
  let alive = true

  /**
   * 搜索防抖（带 maxWait）。
   *
   * maxWait 是必须的：纯 trailing debounce 下，读者持续输入（拼音逐字、按住
   * 退格）时**每次按键都重置定时器**，于是一次请求都不发 —— 表格停在旧结果
   * 上，而输入框里是新词。800ms 的上限让慢速输入也能看到中间结果。
   */
  const debouncer = useDebouncer({ wait: opts.debounceMs ?? 150, maxWait: 800 })

  function clearDebounce() {
    debouncer.cancel()
  }

  function abortInFlight() {
    if (activeController) {
      activeController.abort()
      activeController = null
    }
  }

  async function load() {
    // Claim the generation before the bail-out, so an early exit still
    // invalidates whatever is in flight, then cancel it: with no cluster there
    // is nothing left to wait for.
    const mySeq = ++seq
    abortInFlight()
    if (!alive || !opts.cluster.value) {
      if (mySeq === seq) {
        loading.value = false
        error.value = null
        errorStatus.value = null
        errorPermission.value = null
      }
      return
    }

    const controller = new AbortController()
    activeController = controller

    // 先把本地快照填上：断网 / apiserver 抖一下时，屏幕上至少是上一版而不是
    // 空表。已经有行时 `hydrate()` 什么都不做（保留旧行，避免闪屏）。
    hydrate()

    loading.value = true
    error.value = null
    errorStatus.value = null
    errorPermission.value = null

    try {
      const result = await podsApi.list({
        cluster: opts.cluster.value,
        namespace: opts.namespace.value,
        search: opts.search.value || undefined,
        signal: controller.signal,
      })

      if (!alive || mySeq !== seq) return
      data.value = result
      stale.markLoaded()
      scopeOf.value = scopeKey()
      // 写失败（配额满）不报错：缓存只是加速，不是正确性的前提。
      writeJson(
        'local',
        cacheKey(opts.cluster.value, opts.namespace.value, opts.search.value),
        { value: result, ts: Date.now() },
      )
    } catch (e: any) {
      if (e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return
      if (!alive || mySeq !== seq) return
      // ponytail: 不用 axios 的原始英文（"Network Error" / "Request failed
      // with status code 500"）。后端给了 detail 就用 detail，没给就只说
      // 「加载失败」—— 中文界面上混一句英文是噪声。
      //
      // detail 有三种形状：一句话、权限拒绝的对象、FastAPI 的校验错误数组。
      // 直接把对象塞进 error ref，界面上会渲染出原始 JSON。
      const { status, message, permission, network } = readApiError(e)
      errorStatus.value = status
      errorPermission.value = permission
      error.value = message ?? (status ? `HTTP ${status}` : network ? t('state.networkError') : t('state.error'))
      // 屏幕上还有行（刚 hydrate 出来的，或者切换前的旧行）时，不把它们换成
      // 错误页 —— 旧数据仍然有价值，只需要标清它有多旧。这是总览页早就做了
      // 的事（`refreshError` 是一条小字，不是整页错误）。
      if (data.value.items.length > 0) stale.markFailed(error.value)
    } finally {
      if (mySeq === seq) loading.value = false
    }
  }

  function scheduleLoad() {
    if (!alive) return
    debouncer.schedule(() => { void load() })
  }

  watch(
    () => [opts.cluster.value, opts.namespace.value],
    () => {
      if (!alive) return
      // 换了一个范围：旧时间戳不属于新范围（「更新于 3 分钟前」说的是上一份
      // 数据）。缓存键也变了，所以 hydrate 会读新范围自己的那一份。
      //
      // **行不清空**（见下面那段理由），所以 `scopeOf` 也不清：它说的正是
      // 「屏幕上这些行属于谁」，而那些行确实还是旧范围的。视图靠它和当前
      // 范围的差值说出那句提示。
      stale.reset()
      // Do NOT empty `data` here. The table's own guard is
      // `loading && data.items.length === 0`, so emptying the data made every
      // cluster / namespace change collapse the grid to a spinner
      // and pop it back — the same flash as the pod log panel. The previous
      // rows stay put until the replacement arrives; `abortInFlight` and the
      // seq guard already stop a slow response from clobbering a newer one.
      //
      // `loading`/`error` are NOT set here either: load() sets both
      // synchronously on its first lines, so setting them in the watcher only
      // mattered for the one path where load() bails out — no cluster yet —
      // and there it orphaned the flag with nobody left to clear it. PodListView
      // renders a spinner whenever `loading && items.length === 0`, so the
      // grid hung forever after a logout->login or an empty cluster list.
      load()
    },
    { immediate: true },
  )

  watch(() => opts.search.value, scheduleLoad)

  // Manual refresh. Cancels a pending debounced search first, otherwise the
  // timer fires a second load moments later and the table flicks between two
  // nearly identical result sets.
  function reload() {
    clearDebounce()
    void load()
  }

  onBeforeUnmount(() => {
    alive = false
    clearDebounce()
    abortInFlight()
  })

  return { data, loading, error, errorStatus, errorPermission, stale, scopeOf, reload }
}
