/**
 * Locale resolution + vue-i18n instance.
 *
 * Kept free of component imports so it can be unit-tested without mounting.
 */
import { createI18n } from 'vue-i18n'
import type { I18n } from 'vue-i18n'
import { STORAGE_KEYS } from '@/storage-keys'
import { readItem, writeItem } from '@/lib/safeStorage'
import { setDayjsLocale } from '@/utils/dayjs'
import { setLocaleGetter } from '@/lib/utils'
import { isLocale, type Locale } from './types'
import zhCN from './locales/zh-CN'
import en from './locales/en'

export * from './types'

/**
 * Composition-mode i18n instance.
 *
 * A bare `I18n` leaves its `Legacy` type parameter as `boolean`, which widens
 * `global` to a `VueI18n | Composer` union — so `.global.locale` is
 * `string | WritableComputedRef` and neither `.value` nor `.t()` type-checks.
 * We always build composition mode (`legacy: false`), so pin that here
 * instead of casting at every call site.
 *
 * The `Messages` slot lists the two locale keys as `{ 'zh-CN': {}; 'en-US': {} }`
 * — deliberately not `{}`. vue-i18n types `locale` as
 * `ResourceLocales = PickupLocales<Messages>`, and `{}` makes that `never`, which
 * drops `global.locale.value` all the way back to vue-i18n's own `Locale`
 * (plain `string` here) and forced an `as Locale` cast in `main.ts`. Naming the
 * keys narrows it to our union. `{}` values are intentional: the message *shapes*
 * stay unchecked, so `t()` still takes any key.
 *
 * `OptionLocale` is pinned to our own `Locale` because that is exactly what
 * `createI18n` infers from `locale: initial` (`initial: Locale`).
 */
type SpotlightI18n = I18n<{ 'zh-CN': {}; 'en-US': {} }, {}, {}, Locale, false>

/**
 * Map a browser-reported BCP-47 tag onto one of the two supported locales.
 * Lenient by design: `zh-*` → `zh-CN`, **everything else** → `en-US`, so an
 * unrecognised browser never silently lands on Chinese. Null only for
 * absent/empty input. Never use this on the stored value — a persisted
 * locale must match exactly, see `resolveInitialLocale`.
 */
export function normalizeLocale(raw: string | null): Locale | null {
  if (!raw) return null
  if (isLocale(raw)) return raw
  return raw.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US'
}

/**
 * 在 `app.use(i18n)` 之前跑（`main.ts` 顶层的 `getI18n()`），所以
 * `localStorage` 被禁用时 `getItem` 抛的那一下没有界面可以接住 —— 整个
 * 应用不会挂载。走 `safeStorage`，读不到就按浏览器语言走。
 */
export function resolveInitialLocale(): Locale {
  // Exact-match only: we always persist a canonical locale, so anything else
  // is corrupt and must be discarded rather than leniently mapped.
  const stored = readItem('local', STORAGE_KEYS.appLocale)
  if (isLocale(stored)) return stored
  const fromBrowser = normalizeLocale(typeof navigator === 'undefined' ? null : navigator.language)
  if (fromBrowser) return fromBrowser
  return 'zh-CN'
}

export function createSpotlightI18n(): SpotlightI18n {
  const initial = resolveInitialLocale()
  return createI18n({
    legacy: false,
    globalInjection: true,
    locale: initial,
    fallbackLocale: 'zh-CN',
    messages: { 'zh-CN': zhCN, 'en-US': en },
  })
}

let instance: SpotlightI18n | null = null

export function getI18n(): SpotlightI18n {
  if (!instance) instance = createSpotlightI18n()
  return instance
}

// ponytail: 让 lib/utils 的 formatNumber 知道当前语言。注册动作放在这里，
// 而不是让 utils 反向 import i18n —— 那会形成循环依赖。
setLocaleGetter(() => getI18n().global.locale.value)

/** Switch locale, persist it, and hand off to dayjs. */
export async function setLocale(l: Locale): Promise<void> {
  const i18n = getI18n()
  i18n.global.locale.value = l
  // 存失败（配额满 / 被禁用）不该阻止切语言 —— 界面已经切了。
  writeItem('local', STORAGE_KEYS.appLocale, l)
  await setDayjsLocale(l)
}
