/**
 * Central registry of every localStorage key the app reads or writes.
 *
 * Why a registry?
 * - Typos get caught at compile time (vs. raw strings that only blow up at runtime).
 * - A single `git grep STORAGE_KEYS.SOMETHING` finds every reader/writer.
 * - Renaming a key here is one edit, not 20 across the codebase.
 * - TTLs live next to the key, not buried in random `.5 * 60_000` literals.
 *
 * Naming convention:
 * - `app.*`  — long-lived user preferences, written under user control
 * - `cache.*` — short-lived fetch cache. These strings are handed to
 *   useCachedFetch, which persists them under a `cached:` prefix
 *   (`cached:cache:nodes:prod`). TTL lives in the useCachedFetch call.
 *
 * Not every key here is localStorage: `sessionLogScroll` is sessionStorage
 * (the reading position only has to outlive a tab switch, not a browser
 * restart). It belongs in the registry for the same reason as the others —
 * one `git grep STORAGE_KEYS.SOMETHING` finds every reader/writer.
 */
export const STORAGE_KEYS = {
  /** Pod 表格行密度（compact / standard / loose），per user */
  podTableDensity: 'spotlight:pod-table-density',

  /** LogViewer wrap vs nowrap toggle */
  appLogWrap: 'spotlight:log-wrap',

  /** LogViewer recent search history (last 10 entries) */
  appLogSearchHistory: 'spotlight:log-search-history',

  /** cluster store active cluster + namespace — survives reload */
  appClusterSelection: 'spotlight.selection.v2',

  /** UI locale ('zh-CN' | 'en-US') — survives reload, user-controlled */
  appLocale: 'spotlight.locale',

  /** Theme mode ('light' | 'dark' | 'system') — survives reload, user-controlled */
  appThemeMode: 'spotlight.theme-mode',

  // ─── sessionStorage ───────────────────────────────────────────
  /**
   * LogViewer 的阅读位置（哪个 group 在视口顶 + 往里多少像素）。
   *
   * 三个维度都要进键：`default/nginx` 在几乎每个集群里都存在，只写
   * namespace + pod 会让两个集群的同一个名字互相覆盖阅读位置 —— 读者在
   * A 集群读到的第 200 行，切到 B 集群后落在一个完全无关的位置上。
   *
   * 这条以前是 LogViewer 里裸拼的 `k8s-log-scroll:${ns}:${pod}`，绕过了这个
   * registry —— 而 registry 存在的理由（可 grep、可重命名、TTL 集中）对它
   * 同样成立。
   */
  sessionLogScroll: (cluster: string, namespace: string, pod: string) =>
    `spotlight:log-scroll:${cluster}:${namespace}:${pod}`,

  // ─── useCachedFetch keys ───────────────────────────────────────
  // Passed to useCachedFetch; it prefixes them with `cached:` itself. Only
  // list a key here if some code builds it from this registry — an entry
  // nothing reads is a second place to keep in sync for no benefit.
  cacheEventsBadgeFor: (cluster: string, ns: string) =>
    `cache:events-badge:${cluster}:${ns}`,
} as const

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]
