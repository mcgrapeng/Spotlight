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
 */
export const STORAGE_KEYS = {
  /**
   * AppLayout：用户把导航轨**钉住**成 184px 面板了吗。
   *
   * 键名从 `spotlight-sidebar-collapsed` 换过来了，语义也跟着反过来：轨是
   * 默认态，存下来的东西是「我特意要宽面板」。旧键不迁移 —— 它记的是旧世界
   * 的「展开」，迁移过来会让默认态失效，而那正是换键要解决的问题。
   */
  appSidebarPinned: 'spotlight-sidebar-pinned',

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

  // ─── useCachedFetch keys ───────────────────────────────────────
  // Passed to useCachedFetch; it prefixes them with `cached:` itself. Only
  // list a key here if some code builds it from this registry — an entry
  // nothing reads is a second place to keep in sync for no benefit.
  cacheEventsBadgeFor: (cluster: string, ns: string) =>
    `cache:events-badge:${cluster}:${ns}`,
} as const

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]
