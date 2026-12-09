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

  /**
   * Pod 表格每页条数（10 / 20 / 50 / 100），per user。
   *
   * 个人偏好，不进 URL：进 URL 的那几项都决定「屏幕上剩下哪几行」，而每页
   * 条数只决定一屏能装多少 —— 把偏好写进分享链接会让同事拿到一个他没选过
   * 的页面大小。
   */
  podTablePageSize: 'spotlight:pod-table-page-size',

  /** LogViewer wrap vs nowrap toggle */
  appLogWrap: 'spotlight:log-wrap',

  /**
   * LogViewer recent search history (last 10 entries)。
   *
   * **sessionStorage**，不是 localStorage —— 和 `sessionLogFilter` /
   * `sessionLogScroll` 同一个理由：「最近搜过什么」是**这一轮排错**的上下文。
   * 两周后打开同一个 Pod，搜索框下面还挂着他上次搜过的十条词，而筛选早就在
   * 新会话里归零了 —— 同一类状态，两种寿命。
   *
   * 原来它是 localStorage：而同一个文件里的筛选与阅读位置都刻意选了
   * sessionStorage（见它们各自的注释）。搜索历史比筛选更接近「这一轮」——
   * 它甚至会预填进搜索框。
   */
  appLogSearchHistory: 'spotlight:log-search-history',

  /**
   * AI 分析发给模型的日志行数（100 / 200 / 500）。
   *
   * 这是产品主打承诺「内容发到哪里」里读者最该能调的那一项：面板上写着
   * 「最近 200 行 / N 字符」，而 200 是写死的 —— 读者想少发一点（或者多发
   * 一点去找更早的 OOMKilled）都做不到。
   *
   * 进个人偏好而不进 URL：它不决定屏幕上剩下哪几行（那个才该跟着分享链接走）。
   */
  appAiExcerptLines: 'spotlight:ai-excerpt-lines',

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

  /**
   * LogViewer 的**筛选**（级别档位 / 未识别 / 容器 / 搜索词）。
   *
   * 同一个键结构、同样三个维度。
   *
   * 筛选以前完全不持久化：读者在某个 Pod 上按 `e`（只看待处理）、选了一个
   * 容器、看了一屏之后 —— 切到「事件」页签再切回来，或者关掉面板重开，全部
   * 归零。折行模式是持久化的（`appLogWrap`），搜索历史也是，而**决定屏幕上
   * 剩下哪些行**的那几个筛选不是。
   *
   * sessionStorage 而非 localStorage：筛选是「这一轮排错」的上下文。读者在
   * 凌晨三点按「只看待处理」是为了眼前这个 Pod；两周后他打开同一个 Pod，
   * 面板还记得他上次只看错误 —— 那是一条没人要的状态。阅读位置是同一个
   * 道理（见 `sessionLogScroll`）。
   *
   * 搜索词**不进**这里：它每次都不同，而 `appLogSearchHistory` 已经管了「最近
   * 搜过什么」。而且输入框里的词在读者回车之前就写进 sessionStorage，会让
   * 输入框显得「记得他打到一半的话」。
   */
  sessionLogFilter: (cluster: string, namespace: string, pod: string) =>
    `spotlight:log-filter:${cluster}:${namespace}:${pod}`,

  // ─── useCachedFetch keys ───────────────────────────────────────
  // Passed to useCachedFetch; it prefixes them with `cached:` itself. Only
  // list a key here if some code builds it from this registry — an entry
  // nothing reads is a second place to keep in sync for no benefit.
  cacheEventsBadgeFor: (cluster: string, ns: string) =>
    `cache:events-badge:${cluster}:${ns}`,
} as const

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]
