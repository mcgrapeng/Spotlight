/**
 * Web Storage 的安全包装。
 *
 * `localStorage` / `sessionStorage` 在三种情况下会**抛**而不是返回 null：
 *   1. 浏览器禁用了存储（Safari 旧版的私密模式、部分企业策略）；
 *   2. 每次访问都要过用户授权（Firefox 的 `dom.storage.enabled=false`）；
 *   3. 配额写满（setItem）。
 *
 * 而这个项目里有几处读取发生在**模块作用域**（`useTheme` 的 `readStored()`、
 * `i18n` 的 `resolveInitialLocale()`），也就是在 `main.ts` 的 `app.mount()`
 * 之前 —— 那里抛一次，整个应用是一个空白页，连「出错」的界面都渲染不出来。
 *
 * 所以读和写都走这里：读失败给 `null`，写失败静默。存储只是这个产品的
 * 便利层（偏好、缓存、阅读位置），从来不是正确性的前提。
 */

export type StorageKind = 'local' | 'session'

function resolve(kind: StorageKind): Storage | null {
  try {
    const s = kind === 'local' ? localStorage : sessionStorage
    // 摸一下 getItem：某些环境在属性访问阶段就抛（而不只是调用时）。
    s.getItem('__culprit_probe__')
    return s
  } catch {
    return null
  }
}

/** 读一个键。存储不可用或抛错时返回 `null`。 */
export function readItem(kind: StorageKind, key: string): string | null {
  const s = resolve(kind)
  if (!s) return null
  try {
    return s.getItem(key)
  } catch {
    return null
  }
}

/**
 * 读一个键并按 JSON 解析。
 *
 * 存的是我们自己的 JSON，但「自己写的」不等于「不会坏」：换浏览器版本、
 * 插件清理、手工改 devtools 都可能留下半截字符串。`JSON.parse` 对它抛
 * `SyntaxError`，而调用点在组件 setup 里 —— 没有 error boundary 的话，
 * 那一抛就是整页空白（见 `App.vue` 的 `onErrorCaptured`）。
 *
 * 解析失败按「没有存过」处理，而不是按「存过但读不懂」—— 后者需要向读者
 * 解释，而对一条搜索历史或一个布尔偏好来说，丢掉比解释便宜。
 */
export function readJson<T>(kind: StorageKind, key: string, fallback: T): T {
  const raw = readItem(kind, key)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** 写一个键。失败（配额满 / 被禁用）时静默，返回是否写成功。 */
export function writeItem(kind: StorageKind, key: string, value: string): boolean {
  const s = resolve(kind)
  if (!s) return false
  try {
    s.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function writeJson(kind: StorageKind, key: string, value: unknown): boolean {
  let raw: string
  try {
    raw = JSON.stringify(value)
  } catch {
    // 循环引用或 BigInt —— 调用方传了不该存的东西。
    return false
  }
  return writeItem(kind, key, raw)
}

/** 删一个键。失败静默。 */
export function removeItem(kind: StorageKind, key: string): void {
  const s = resolve(kind)
  if (!s) return
  try {
    s.removeItem(key)
  } catch {
    /* disabled */
  }
}

/**
 * 列出以 `prefix` 开头的所有键。
 *
 * 按索引遍历而不是 `Object.keys`：后者在非标准 Storage shim 上会返回方法名，
 * 并且漏掉真实条目（`stores/cluster.ts` 的 `clearCachedSnapshots` 里已经
 * 踩过一次这个坑）。
 */
export function keysWithPrefix(kind: StorageKind, prefix: string): string[] {
  const s = resolve(kind)
  if (!s) return []
  const out: string[] = []
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i)
      if (k?.startsWith(prefix)) out.push(k)
    }
  } catch {
    /* disabled */
  }
  return out
}

/**
 * 项目改名（Spotlight → Culprit）的一次性迁移：把老键名搬到新键名，
 * 这样老用户的偏好（表格密度、主题、语言、阅读位置……）不因为一次
 * 改名而归零。幂等：搬完删掉老键，下次启动没有老键可搬；若新键已存在
 * （用户已经用新版本写过），以新键为准，不覆盖。
 */
export function migrateLegacyStorageKeys(): void {
  for (const kind of ['local', 'session'] as const) {
    for (const oldKey of keysWithPrefix(kind, 'spotlight')) {
      const newKey = oldKey.replace('spotlight', 'culprit')
      if (readItem(kind, newKey) === null) {
        const value = readItem(kind, oldKey)
        if (value !== null) writeItem(kind, newKey, value)
      }
      removeItem(kind, oldKey)
    }
  }
}

// 迁移必须发生在任何模块作用域读取（i18n 的 `resolveInitialLocale()`、
// useTheme 的 `readStored()`）之前 —— 那些读取在 import 阶段就执行，而
// 所有读取方都 import 本模块，所以挂在这里的加载阶段能保证先后顺序。
migrateLegacyStorageKeys()
