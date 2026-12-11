<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMediaQuery } from '@vueuse/core'
import { useI18n } from 'vue-i18n'
import AppHeader from './AppHeader.vue'
import AppSidebar from './AppSidebar.vue'
import MobileDrawer from './MobileDrawer.vue'
import { useKeyboardShortcuts } from '@/composables/useKeyboardShortcuts'
import { useAiStore } from '@/stores/ai'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const ai = useAiStore()

// 抽屉里的「搜索 / 跳转」→ 往上一级交给 App：命令面板的 ref 在 App 手里
// （CommandPalette 渲染在 AppLayout 之外），这里只是转发。
const emit = defineEmits<{
  'open-palette': []
}>()
// ponytail: key on path (not fullPath) — query changes (e.g. ?search=foo → ?search=bar)
// would force a full RouterView remount, destroying Pinia-less state and
// re-fetching everything. Path-only key preserves child state across
// query-only nav (filter changes, pagination).
const key = computed(() => route.path)
/** Pod 详情页不套 container：日志要宽度和高度，不要 1400px 上限和 32px 留白。 */
const bleed = computed(() => route.name === 'pod-detail')

// 导航是一条 52px 的轨，恒定如此。日志是这个产品的舞台，导航是「去哪里」，
// 而值班时你几乎不换页 —— 184px 的常驻标签栏是在跟日志抢屏幕。标签靠 hover
// 浮出（见模板），触屏走抽屉。
const mobileOpen = ref(false)
const isMobile = useMediaQuery('(max-width: 767px)')
const mainEl = ref<HTMLElement | null>(null)

/**
 * 悬停意图：鼠标掠过轨不该把侧栏闪开。
 *
 * CSS 里那 120ms 的 `transition-delay` 只是**推迟展开的起点**，不是取消：
 * 鼠标横穿屏幕时在轨上停了 120ms 以上（横穿 52px 只要几十毫秒，但停顿、
 * 减速、或者从左缘出发都会超过），侧栏照样展开一次。所以需要一个真正的
 * 「取消未完成的展开」：指针进来时起一个定时器，到点才加 `.rail-open`；
 * 指针在到点之前离开就把它清掉 —— 掠过完全不展开。
 *
 * 指针**已经在**轨上时移出去再移回来（读者在轨里上下移动）不算掠过，所以
 * 只在「从外部进入」时计时。
 *
 * 键盘用户不受影响：Tab 进侧栏时 `focusin` 直接展开（没有指针，就没有
 * “掠过”这回事）。`.rail-open` 与 `.rail:hover` 的样式等价（见 main.css）。
 *
 * **120ms 只拦「掠过」，不拦「误入」。** 实测：指针 3 步横穿轨，60ms 时未展开、
 * 360ms 时已展开 —— 意图判断在跑。但值班时鼠标停在左缘附近是常态，一次 150ms
 * 的停顿就把 184px 的面板推到日志舞台上方。所以再加一个**位移**判据：意图窗口
 * 里累计位移超过 40px 就取消（那是在穿过，不是在停靠）。这不引入任何延迟 ——
 * 静止的指针位移是 0，照旧在 120ms 后展开。
 */
const railOpen = ref(false)
let railTimer: ReturnType<typeof setTimeout> | null = null
/** The pointer is inside the rail right now. */
let railHovering = false

const RAIL_INTENT_MS = 120
/**
 * 意图窗口内允许的累计位移（像素）。
 *
 * 40px：轨只有 52px 宽，而鼠标停靠时的抖动远小于它；真正横穿屏幕的指针在
 * 120ms 里走得比这远得多。
 */
const RAIL_TRAVEL_LIMIT = 40
/** 进入时指针的位置，以及意图窗口里累计走了多远。 */
let railEnterX = 0
let railEnterY = 0
let railTravel = 0

function onRailEnter(e: PointerEvent) {
  railHovering = true
  // 已经在展开中就什么都不做：指针在轨里从一项移到另一项时 `pointerenter`
  // 会再触发一次，而重起定时器会把一个**已经在进行中**的展开推迟到又
  // 120ms 之后 —— 读者看到的是面板“卡了一下才出来”。
  if (railOpen.value || railTimer) return
  railEnterX = e.clientX
  railEnterY = e.clientY
  railTravel = 0
  railTimer = setTimeout(() => {
    railTimer = null
    railOpen.value = true
  }, RAIL_INTENT_MS)
}

/**
 * 意图窗口里的位移累计。
 *
 * 只在**窗口未结束**时算（`railTimer` 还在）：窗口结束后再动就是读者在已经
 * 展开的面板里移动，那不该把它收起来。
 */
function onRailMove(e: PointerEvent) {
  if (!railTimer) return
  railTravel = Math.max(
    railTravel,
    Math.abs(e.clientX - railEnterX) + Math.abs(e.clientY - railEnterY),
  )
  if (railTravel > RAIL_TRAVEL_LIMIT) {
    clearTimeout(railTimer)
    railTimer = null
  }
}

function onRailLeave() {
  railHovering = false
  if (railTimer) {
    clearTimeout(railTimer)
    railTimer = null
  }
  railOpen.value = false
}

function onRailFocusIn() {
  railOpen.value = true
}

function onRailFocusOut(e: FocusEvent) {
  // 焦点在轨内部移动（Tab 在几个导航项之间）不算离开。
  const next = e.relatedTarget as Node | null
  const el = e.currentTarget as HTMLElement
  if (next && el.contains(next)) return
  if (!railHovering) railOpen.value = false
}

onUnmounted(() => {
  if (railTimer) clearTimeout(railTimer)
})

// ponytail: 换页之后把焦点交给主内容 —— 但**只有读者自己发起的换页**。
//
// <main> 有 tabindex="-1"（skip link 需要它），但之前没有任何代码在换页
// 之后把焦点移过去。读屏用户点完侧边栏，页面内容换了，焦点还留在那条
// 链接上 —— 新内容不会被朗读；纯键盘用户的下一次 Tab 又从侧边栏开始，
// 得再 Tab 一遍才到得了正文。WCAG 2.4.3 的焦点顺序问题。
//
// **首次加载不动。** 实测：页面一加载完 `document.activeElement` 就是
// `<main id="main-content">`，第一次 Tab 落在「刷新」按钮上 —— 两个 skip link
// 永远拿不到焦点，键盘用户从第一下起就跳过了「跳到主内容」。
//
// 根因：这个 watch 不是 immediate，但首次导航（`/` → redirect `/dashboard`）
// 让 `route.path` 变化了一次，于是它照常把焦点挪到了 main 上。硬刷新任何一个
// 路径都会经过这个 redirect，所以这条路径是**每次**加载都走，不是偶发。
//
// `navigated` 把「读者按了链接」和「应用刚启动」分开：启动时焦点必须留在
// 文档开头，浏览器自己的 Tab 序才会从 skip link 开始（它在 DOM 里是第一个
// 可聚焦元素，实测 `firstIsSkipLink: true`）。
const navigated = ref(false)
watch(
  () => route.path,
  () => {
    if (!navigated.value) {
      // 第一次 path 变化是启动时的 redirect，不是读者按的。
      navigated.value = true
      return
    }
    void nextTick(() => mainEl.value?.focus())
  },
)

/**
 * 换页之后播报新页面的标题。
 *
 * 焦点移到 `<main>` 只解决了「下一次 Tab 从正文开始」，而读屏用户听到的是
 * 焦点落在哪：**「主区域」**（landmark 名），不是「我到了 Pod 列表」。他按完
 * 侧边栏的一条链接，页面换了，却没有任何东西说换到了哪里 —— 而 `document.title`
 * 是有值的（router/index.ts 的 `applyTitle`），只是没人读它。
 *
 * 所以这里把标题放进一个 polite live region。`polite` 而不是 `assertive`：换页
 * 播报不应该抢断读者正在听的内容。
 *
 * **清空再写。** 连续两次导航到同名页面（Pod A → Pod B，`path` 变了但标题都是
 * 「Pod 详情」）时，live region 的文本没变 → 不播报。所以先置空一个 tick 再写
 * 新值，让它当成一次变化。`route.fullPath` 作为 key：query 变化（筛选、深链）
 * 也会换标题。
 */
const announcement = ref('')
watch(
  () => route.fullPath,
  () => {
    announcement.value = ''
    void nextTick(() => {
      const key = route.meta.titleKey as string | undefined
      announcement.value = key ? t(key) : document.title
    })
  },
)

useKeyboardShortcuts(() => [
  // ⌘J: 问 Culprit。AI 不是一个要你「先找到再打开」的页面，
  // 它是随时能叫出来的一个面板 —— 凌晨三点你在任何页面上都能问。
  //
  // `instant`：键盘唤起不播滑入。⌘J 属于「每天上百次」那一档，动画让动作
  // 显得慢、跟手断开；鼠标点「问 AI」照旧滑入（见 ai store 的 `instant`）。
  { combo: 'mod+j', handler: () => ai.openAsk(undefined, undefined, { instant: true }) },
  { combo: 'g d', handler: () => router.push({ name: 'dashboard' }) },
  { combo: 'g p', handler: () => router.push({ name: 'pods' }) },
  { combo: 'g n', handler: () => router.push({ name: 'nodes' }) },
  { combo: 'g e', handler: () => router.push({ name: 'events' }) },
  { combo: 'g f', handler: () => router.push({ name: 'favorites' }) },
  // ponytail: 原来的 `g a` → /ai 去掉了 —— AI 模型是配置页，住在设置里，
  // 不再是导航目的地。/ai 路径没动，老书签照样能打开。
])
</script>

<template>
  <!-- ponytail: skip-link 在 AppLayout 唯一渲染一次，App.vue 旧副本删除
       (Audit §2.1)。两个目的地：#main-content 给主内容，#sidebar-nav 给导航。 -->
  <a class="skip-link" href="#main-content">{{ t('nav.skipToContent') }}</a>
  <!-- sidebar-nav 只在桌面侧栏渲染（移动端是抽屉），别留死锚点 -->
  <a v-if="!isMobile" class="skip-link" href="#sidebar-nav">{{ t('nav.skipToNav') }}</a>

  <div class="min-h-dvh bg-background flex flex-col">
    <!-- ponytail: 边框从 <header> 挪进 AppHeader 自己的 sticky 根节点 ——
         否则两层 border-b 叠出 2px 分隔线，而且外层那条会随页面滚走，
         顶栏固定后底部就没有线了。 -->
    <header class="shrink-0">
      <AppHeader
          @open-mobile-menu="mobileOpen = true"
      />
    </header>

    <div class="flex-1 flex min-h-0">
      <aside
        v-if="!isMobile"
        class="relative shrink-0 w-[52px] border-r border-sidebar-border bg-sidebar"
        :aria-label="t('nav.main')"
      >
        <!--
          导航是浮在内容之上的一块面板，hover 时展开成 184px。

          展开不推挤内容 —— 否则 hover 一下整个页面重排，而 hover 恰恰发生在
          鼠标横穿屏幕的时候。absolute + 自己的底色/边线/阴影让它读成「盖在
          上面」，收回去时宽度动画回到 52px。

          没有「钉住」：hover 已经给了标签，第二种机制做同一件事只是在轨里
          多一个没人点的按钮。触屏走抽屉（带文字）。
        -->
        <nav
          id="sidebar-nav"
          tabindex="-1"
          class="group rail absolute inset-y-0 left-0 z-30 w-[52px] overflow-hidden bg-sidebar transition-[width] ease-app dur-base"
          :class="railOpen && 'rail-open'"
          :aria-label="t('nav.main')"
          @pointerenter="onRailEnter"
          @pointermove="onRailMove"
          @pointerleave="onRailLeave"
          @focusin="onRailFocusIn"
          @focusout="onRailFocusOut"
        >
          <AppSidebar :collapsed="true" />
        </nav>
      </aside>

      <main
        id="main-content"
        ref="mainEl"
        class="flex-1 min-w-0 overflow-x-auto focus:outline-none"
        tabindex="-1"
      >
        <!--
          ponytail: Pod 详情页全出血。

          其余页面是「读一屏信息」，需要 container 的 1400px 上限和 32px 呼吸
          空间。详情页是「看日志」—— 日志要的是宽度（长行不折）和高度（多看
          几行），所以这一页不套 container：宽度吃满到视口右缘，高度由页面自己
          用 100dvh 减顶栏算。日志舞台因此多拿 32px 宽 + 64px 高。
        -->
        <div :class="bleed ? '' : 'container py-6 md:py-8'">
          <RouterView v-slot="{ Component }">
            <component :is="Component" :key="key" />
          </RouterView>
        </div>
      </main>
    </div>
  </div>

  <MobileDrawer
    :open="mobileOpen"
    @close="mobileOpen = false"
    @open-palette="emit('open-palette')"
  />

  <!--
    换页播报。见上面 `announcement` 的注释：焦点移到 main 之后，读屏只念
    landmark 名，不说到了哪一页。
  -->
  <div class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</div>
</template>
