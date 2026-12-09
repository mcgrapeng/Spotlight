import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { getI18n } from '@/i18n'
import { readApiError } from '@/lib/apiError'
import { readJson, writeJson } from '@/lib/safeStorage'
import { useStaleNotice } from '@/composables/useStaleNotice'

/** 本地快照的 TTL——和 usePodList 同一个取舍（比轮询周期短，过期就读不到）。 */
const CACHE_TTL_MS = 30_000

interface CacheEnvelope<T> {
  value: T
  ts: number
}

interface Options<T> {
  /** Reactive dependency to watch. When it changes, load() refires. */
  watch?: () => unknown
  /** Run synchronously before each load. If true, no fetch. */
  skip?: () => boolean
  /**
   * 本地快照的键（`cached:` 前缀由这里加）。给了就启用缓存。
   *
   * **可选，因为不是每个资源都适合缓存**：Pod 详情是单个对象，缓存它等于
   * 在读者看的时候把旧对象当成现在的；收藏列表是写操作的结果，缓存它会让
   * 读者看到自己刚删掉的那条。列表类的（事件、节点）才需要。
   *
   * 键里要带所有决定「这是哪份数据」的维度（集群 / 命名空间）—— 和
   * `useCachedFetch` 的 `rekey` 同一个理由：键少了维度就会串。
   */
  cacheKey?: () => string
  /**
   * 缓存的这份数据「算不算有东西」。
   *
   * 列表页用它决定「屏幕上有数据」还是「空的」：空数组也要能 hydrate 出来
   * （「集群里真的没有事件」是一个事实，断网时也应该看得见）。
   */
  hasData?: (v: T) => boolean
}

/**
 * Ponytail: 抽象所有视图的「onMounted + watch + load + loading/error refs」三件套。
 * 原先在 DashboardView / NodesView / EventsView / PodDetailView / FavoritesView /
 * AISettingsView 各自写 ~30 行,总 ~150 行同质代码。统一收口到这里。
 *
 * 用法:
 *   const { data, loading, error, reload } = useResource(
 *     () => nodesApi.list(cluster.activeCluster!),
 *     { watch: () => cluster.activeCluster, skip: () => !cluster.activeCluster },
 *   )
 *
 * - 不接管请求缓存(那是 useCachedFetch 的事)。本组合只管加载状态/重试/响应。
 * - 不强制要求 fetch 是 useCachedFetch 的 fetcher。两者可以组合:
 *     const fetch = useCachedFetch({ ..., fetcher: () => podsApi.list(...) })
 *     const resource = useResource(fetch.refresh, { watch: () => ... })
 *
 * ## 不取消请求，只丢弃结果
 *
 * `useResource` 用一个递增的 `seq` 守住每一次写入：被新一次 `load()` 超过的
 * 响应（切集群、pod → pod 导航）**不写** `data` / `error` / `loading`。但它
 * **不 `abort` 在飞的请求** —— 与 `usePodList` 不同，后者带 `AbortController`。
 *
 * 这个取舍对当前三个调用点都成立（Pod 详情 / 事件 / 收藏，都不是高频切换），
 * 而丢掉一个只读 GET 的代价是一个后端请求。需要真取消的（搜索框每敲一个
 * 字符发一次、3000 个 Pod 的集群）走 `usePodList`，它自己管 controller。
 *
 * 记在这里是因为两套加载器并存时，下一个人会不知道该用哪个：答案不是「哪个
 * 更好」，而是「这个调用点会不会在上一条响应落地前又发一条」。
 */
export function useResource<T>(fetcher: () => Promise<T>, opts: Options<T> = {}) {
  // Only ever called from `<script setup>`, so `useI18n()` is available here.
  // The global composer works in both places — this composable is also
  // called from outside a component setup in tests.
  const t = (key: string) => getI18n().global.t(key)
  const data = ref<T | null>(null) as Ref<T | null>
  const loading = ref(false)
  const error = ref<string | null>(null)
  /**
   * HTTP 状态码，和缺哪个权限。
   *
   * 视图靠这两个把「没权限读」和「读失败」分开：前者不能说成「这里是
   * 空的」，也不能配重试按钮（重试不会授予权限）。403 那一档是这个
   * 界面里一种**独立的状态**，不是错误页的一种文案。
   */
  const errorStatus = ref<number | null>(null)
  const errorPermission = ref<string | null>(null)
  /** 「屏幕上的数据有多旧」+ 上一次刷新为什么失败。 */
  const stale = useStaleNotice()

  // Orders concurrent loads, same contract as useCachedFetch.load() and
  // usePodList.load(): a response (or a failure) from a superseded load must
  // not write, and must not clear `loading` out from under a newer one. The
  // watch source here is the cluster / route param, so two loads overlap
  // whenever it changes twice before the first reply lands — fast cluster
  // switching, or pod -> pod navigation where the first is still in the air.
  let seq = 0
  let alive = true

  const hasData = opts.hasData ?? ((v: T) => v != null)

  /**
   * 从本地快照里先填上。
   *
   * 只在屏幕上还没有数据时填：已经有就保留它（那正是避免闪屏的那条规则），
   * 网络回来后自然覆盖。读不到 / 过期都不是错误 —— 当作没缓存。
   */
  function hydrate(): boolean {
    if (!opts.cacheKey) return false
    const env = readJson<CacheEnvelope<T> | null>('local', `cached:${opts.cacheKey()}`, null)
    if (!env || typeof env.ts !== 'number') return false
    if (Date.now() - env.ts > CACHE_TTL_MS) return false
    if (env.value === undefined || env.value === null) return false
    if (data.value !== null && hasData(data.value)) return false
    data.value = env.value
    stale.markLoadedAt(env.ts)
    return true
  }

  async function load() {
    // Claim a generation BEFORE the skip check. Bailing out without claiming
    // one left the in-flight load as the current generation, so navigating to
    // a route where `skip()` is true (PodDetailView's `!name.value`) still
    // let the previous pod's response write into the new view.
    const mySeq = ++seq
    if (opts.skip?.()) {
      // Nothing to fetch. Still settle the flags: a caller that skipped must
      // not leave `loading` true with nothing in flight to clear it.
      if (mySeq === seq) {
        loading.value = false
        error.value = null
        errorStatus.value = null
        errorPermission.value = null
      }
      return
    }
    loading.value = true
    error.value = null
    errorStatus.value = null
    errorPermission.value = null
    // 先把本地快照填上：断网 / apiserver 抖一下时，屏幕上至少是上一版而不是
    // 一片空白。已经有数据时 `hydrate()` 什么都不做（保留旧数据，避免闪屏）。
    hydrate()
    try {
      const value = await fetcher()
      if (!alive || mySeq !== seq) return
      data.value = value
      stale.markLoaded()
      if (opts.cacheKey) {
        // 写失败（配额满）不报错：缓存只是加速，不是正确性的前提。
        writeJson('local', `cached:${opts.cacheKey()}`, { value, ts: Date.now() })
      }
    } catch (e: any) {
      if (!alive || mySeq !== seq) return
      // ponytail: 只用后端给的 detail，不用 axios 的原始英文。
      // "Request failed with status code 500" 出现在中文界面上是噪声：
      // 读者要的是「加载失败」加上后端说的原因（如果有）。
      // 后端没给 detail 时给状态码——重复一遍「加载失败」等于什么都没说。
      // The backend sends a plain sentence for most failures, but an object
      // for the permission denial. Printing an object gives the reader
      // "[object Object]", so read the sentence out of the shape and fall
      // back to the status code when the shape carries none.
      const { status, message, permission, network } = readApiError(e)
      errorStatus.value = status
      errorPermission.value = permission
      error.value = message
        ?? (status ? `HTTP ${status}` : network ? t('state.networkError') : t('state.error'))
      // 屏幕上还有数据时不换成错误页 —— 旧数据仍然有价值，只需要标清它有多
      // 旧。视图层靠 `error && !hasData` 决定要不要整页换成错误页。
      if (data.value !== null && hasData(data.value)) stale.markFailed(error.value)
    } finally {
      if (mySeq === seq) loading.value = false
    }
  }

  // Exactly ONE initial load. These used to be `onMounted(load)` *and*
  // `watch(opts.watch, load, { immediate: true })`, which is two: the
  // immediate watcher fires during setup and onMounted fires again after
  // mount. Every consumer paid it — two requests per view, and because the
  // second one sets `loading = true` after the first already populated
  // `data`, the panel flips to its skeleton and back. On a real cluster,
  // where the request takes ~1s, that is a visible flash.
  // 换了一个范围：旧时间戳不属于新范围（「更新于 3 分钟前」说的是上一份数据）。
  if (opts.watch) {
    watch(opts.watch, () => { stale.reset(); void load() }, { immediate: true })
  } else {
    stale.reset()
    onMounted(load)
  }

  onBeforeUnmount(() => { alive = false })

  return { data, loading, error, errorStatus, errorPermission, stale, reload: load }
}
