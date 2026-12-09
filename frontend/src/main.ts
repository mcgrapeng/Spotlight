import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { getI18n } from './i18n'
import { setDayjsLocale } from './utils/dayjs'
import { initTheme } from './composables/useTheme'
import { readItem, writeItem } from './lib/safeStorage'
import './styles/main.css'

const app = createApp(App)
app.use(createPinia())
const i18n = getI18n()
app.use(i18n)
app.use(router)

// The active dayjs locale must be settled before the first paint — views render
// `fromNow()` synchronously, and switching language after mount would show one
// frame of stale-language timestamps. Both locales are registered statically, so
// this await never waits on a chunk. The `.catch()` is belt-and-braces for a
// future locale that needs one — but read `utils/dayjs.ts` before adding it:
// `.catch()` guards a rejection, not a promise that never settles, and a locale
// loader that hangs here gates `app.mount()` and blanks the page for everyone.
await setDayjsLocale(i18n.global.locale.value).catch(() => {})

// Theme has to land on <html> before the first paint, otherwise the page
// flashes light before switching to dark.
initTheme()

/**
 * `<html lang>` 必须在首帧之前写好。
 *
 * main.css 有两条规则按语言分支：`:lang(zh) h1/h2/h3 { letter-spacing: 0 }` 和
 * `:lang(zh) .label-caps { text-transform: none; letter-spacing: 0 }`。而
 * `router/index.ts` 的 `applyTitle` 是在 `afterEach` 里写 `lang` 的 —— 首次导航
 * 会跑，但那是**首帧之后**。于是英文界面下首屏第一帧的标签会按中文规则渲染
 * （不加 uppercase、不加字距），然后跳到英文规则。
 *
 * index.html 写死的是 `lang="zh-CN"`，而 locale 可能来自 localStorage 或浏览器
 * 语言 —— 所以这里按解析出来的 locale 同步写一次，和 initTheme 同一个理由。
 */
document.documentElement.lang = String(i18n.global.locale.value)

app.mount('#app')

// 告诉 index.html 里的启动占位：应用已经挂上去了，可以收起来。
// 放最后 —— 写在 mount 之前的话，一旦 mount 本身抛错，页面就会显示
// 「已启动」而实际是空白，比显示占位更糟。
document.documentElement.classList.add('app-booted')

// 一次重载的记录。它必须活得比一次页面会话长（否则刷新后又是第一次）、
// 又不能长到跨会话（否则用户下次真遇到发版时不会自动重试）—— sessionStorage
// 正好是这个跨度。
const RETRY_KEY = 'spotlight:preload-retried'

// 路由懒加载失败：发版之后旧 index.html 指向的 chunk hash 已经不存在了，
// 浏览器把这次 import 拒掉，而 vue-router 会把这个失败当成一次导航失败
// —— 页面停在原地，什么都不说。值班的人看到的，是一个点了没反应的应用。
//
// 只处理「chunk 加载失败」这一种（`vite:preloadError`），不是所有 Promise
// 拒绝：后者包括业务代码自己的未捕获异常，那些该留给 error boundary 和
// 控制台，不该被一个重载按钮糊过去。
window.addEventListener('vite:preloadError', (event) => {
  // eslint-disable-next-line no-console
  console.error('[spotlight] 资源加载失败', event)
  // 一次重载（而不是无限重载）：刷完还是坏的，说明不是陈旧 hash 的问题，
  // 再刷也是白刷。
  if (readItem('session', RETRY_KEY)) return
  writeItem('session', RETRY_KEY, '1')
  window.location.reload()
})
