import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { clustersApi, namespacesApi } from '@/api/endpoints'
import { useCachedFetch } from '@/composables/useCachedFetch'
import { STORAGE_KEYS } from '@/storage-keys'
import type { ClusterOut, NamespaceOut } from '@/api/types'

const SELECTION_KEY = STORAGE_KEYS.appClusterSelection

export const useClusterStore = defineStore('cluster', () => {
  const clusters = ref<ClusterOut[]>([])
  const namespaces = ref<NamespaceOut[]>([])
  const activeCluster = ref<string | null>(null)
  const activeNamespace = ref<string>('_all')

  const currentCluster = computed(() =>
    clusters.value.find((c) => c.name === activeCluster.value) ?? null,
  )

  function persist() {
    localStorage.setItem(SELECTION_KEY, JSON.stringify({
      cluster: activeCluster.value, namespace: activeNamespace.value,
    }))
  }

  function restore() {
    try {
      const raw = localStorage.getItem(SELECTION_KEY)
      if (!raw) return
      const v = JSON.parse(raw)
      if (v.cluster) activeCluster.value = v.cluster
      if (v.namespace) activeNamespace.value = v.namespace
    } catch { /* ignore */ }
  }

  // Restore at store-construction time, not from a parent's onMounted. Vue
  // mounts children before the parent's mounted hook, so App.vue's
  // `onMounted(() => cluster.restore())` ran AFTER every view's setup had
  // already read activeCluster. The first render of every view therefore saw
  // null, and when the real value landed a tick later every watcher keyed on
  // the cluster refired - that is the flash on the pod page. Reading storage
  // here makes the value correct for the very first read, by anyone.
  restore()

  // ponytail: useCachedFetch wraps the fetchers with a 5-min localStorage
  // hydrate path. App.vue mounts the store on every page load; without
  // caching, each mount re-fetches the cluster list even when nothing
  // changed. With 5-min TTL, the user only sees a real network call
  // when clusters actually change (teleport login).
  const clustersFetch = useCachedFetch<ClusterOut[]>({
    key: 'clusters:list',
    fetcher: () => clustersApi.list(),
    data: clusters as unknown as import('vue').Ref<ClusterOut[] | null>,
    loading: ref(false) as unknown as import('vue').Ref<boolean>,
    error: ref<string | null>(null) as unknown as import('vue').Ref<string | null>,
    ttlMs: 5 * 60_000,
  })

  async function loadClusters() {
    try {
      // loadOrHydrate writes clusters.value via the data ref (side effect).
      // Cache hit returns instantly, miss hits the network and writes through.
      // This collapses 4-5x page-mount fetches to 1 every 5 minutes.
      // We read the ref directly (don't trust the return value) — see
      // the bug history: an earlier version read the return value and
      // `if (Array.isArray(v))` was always false because loadOrHydrate
      // returned void, leaving activeCluster null on first login.
      await clustersFetch.loadOrHydrate()
      adoptClusters()
    } catch (e: any) {
      // Silent — clusters endpoint not available (e.g. unauth'd). Router
      // guard will redirect to /login if needed.
    }
  }

  /**
   * Re-list the clusters from the server, ignoring the localStorage cache.
   *
   * The cached list belongs to whoever used this browser last: right after
   * a login the session is new, and its clusters are not the cached ones.
   */
  async function refreshClusters() {
    try {
      await clustersFetch.load()
      // The selection was made deliberately, moments ago — it is NOT
      // dropped here when the list does not carry it. Dropping a stale
      // selection is the boot-time path's job (there the selection came
      // from localStorage, i.e. from another browser session).
      if (!activeCluster.value && clusters.value.length) {
        const cur = clusters.value.find((c) => c.is_current) ?? clusters.value[0]
        activeCluster.value = cur?.name ?? null
      }
    } catch (e: any) {
      // Silent — same reasoning as loadClusters(): a failed re-list must
      // not break the login that just succeeded.
    }
  }

  /**
   * 409 = 后端不认这个 context。
   *
   * 必须走网络重列：缓存里那份正是让我们拿到 409 的旧列表（5 分钟 TTL 内
   * loadOrHydrate 根本不发请求）。而且这里**允许丢掉当前选择** ——
   * refreshClusters() 刻意不丢，是因为那里的选择是读者刚做的；这里的
   * 选择是后端已经否掉的。
   */
  async function recoverFromUnknownContext() {
    try {
      await clustersFetch.load()
      adoptClusters()
    } catch { /* silent — 同 loadClusters() */ }
  }

  /** Drop a selection the current session cannot see, then pick a default. */
  function adoptClusters() {
    // A selection restored from localStorage belongs to whoever used this
    // browser last. If the current login cannot see that cluster, every
    // request carries a context its session kubeconfig does not have and the
    // server answers 409. Drop it and fall through to the default below.
    if (activeCluster.value && !clusters.value.some((c) => c.name === activeCluster.value)) {
      activeCluster.value = null
      activeNamespace.value = '_all'
      persist()
    }
    if (clusters.value.length && !activeCluster.value) {
      const cur = clusters.value.find((c) => c.is_current) ?? clusters.value[0]
      activeCluster.value = cur?.name ?? null
    }
  }

  // ponytail: namespaces are scoped to the active cluster, so the cache
  // key includes the cluster name. Hit the same cluster twice within
  // 5 min and the second call returns from localStorage.
  //
  // The key must be read inside loadNamespaces(), not once at store setup: a
  // Pinia setup store body runs exactly once, while activeCluster is still
  // null, so a `nsFetchKey.value` captured here froze at "namespaces:none"
  // and served one cluster's namespaces for every other cluster.
  const nsFetch = useCachedFetch<NamespaceOut[]>({
    key: '',
    fetcher: () => namespacesApi.list(activeCluster.value!),
    data: namespaces as unknown as import('vue').Ref<NamespaceOut[] | null>,
    loading: ref(false) as unknown as import('vue').Ref<boolean>,
    error: ref<string | null>(null) as unknown as import('vue').Ref<string | null>,
    ttlMs: 5 * 60_000,
  })

  async function loadNamespaces() {
    if (!activeCluster.value) return
    nsFetch.rekey(`namespaces:${activeCluster.value}`)
    try {
      const v = await nsFetch.loadOrHydrate()
      if (Array.isArray(v)) namespaces.value = v
    } catch { /* silent */ }
  }

  async function setCluster(name: string) {
    activeCluster.value = name
    activeNamespace.value = '_all'
    persist()
    // Force a fresh fetch — switching cluster always invalidates the
    // namespace cache (key changes anyway but explicit is clearer).
    await loadNamespaces()
  }

  function setNamespace(ns: string) {
    activeNamespace.value = ns
    persist()
  }

  /**
   * 清掉 useCachedFetch 写进 localStorage 的所有快照。
   *
   * `cached:` 前缀下是**另一个用户**的集群 / 命名空间 / Pod。会话过期（401）
   * 时也必须清，否则下一个人登录同一浏览器会直接吃到上一个人的命名空间
   * 列表 —— 不报错，只是数据是别人的。
   *
   * 按索引遍历而不是 Object.keys：后者在非标准 Storage shim 上会返回方法名，
   * 并且漏掉真实条目。
   */
  function clearCachedSnapshots() {
    try {
      const doomed: string[] = []
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k?.startsWith('cached:')) doomed.push(k)
      }
      for (const k of doomed) localStorage.removeItem(k)
    } catch { /* private mode / disabled storage */ }
  }

  /** Wipe all cluster state, both in memory and in localStorage. Called on
   *  logout so the next login starts from a blank slate. */
  function reset() {
    clusters.value = []
    namespaces.value = []
    activeCluster.value = null
    activeNamespace.value = '_all'
    clustersFetch.rekey('clusters:list')
    nsFetch.rekey('')
    try { localStorage.removeItem(SELECTION_KEY) } catch { /* private mode */ }
    clearCachedSnapshots()
  }

  return {
    clusters, namespaces, activeCluster, activeNamespace, currentCluster,
    loadClusters, refreshClusters, recoverFromUnknownContext,
    clearCachedSnapshots, loadNamespaces, setCluster, setNamespace,
    restore, reset,
  }
})
