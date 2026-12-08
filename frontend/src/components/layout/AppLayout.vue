<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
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

// ponytail: 换页之后把焦点交给主内容。
//
// <main> 有 tabindex="-1"（skip link 需要它），但之前没有任何代码在换页
// 之后把焦点移过去。读屏用户点完侧边栏，页面内容换了，焦点还留在那条
// 链接上 —— 新内容不会被朗读；纯键盘用户的下一次 Tab 又从侧边栏开始，
// 得再 Tab 一遍才到得了正文。WCAG 2.4.3 的焦点顺序问题。
watch(
  () => route.path,
  () => { void nextTick(() => mainEl.value?.focus()) },
)

useKeyboardShortcuts(() => [
  // ⌘J: 问 Spotlight。AI 不是一个要你「先找到再打开」的页面，
  // 它是随时能叫出来的一个面板 —— 凌晨三点你在任何页面上都能问。
  { combo: 'mod+j', handler: () => ai.openAsk() },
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

  <div class="min-h-screen bg-background flex flex-col">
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
          class="group absolute inset-y-0 left-0 z-30 w-[52px] overflow-hidden bg-sidebar transition-[width] ease-app dur-base hover:w-[184px] hover:delay-[120ms] hover:border-r hover:border-sidebar-border hover:shadow-[0_0_0_1px_hsl(var(--sidebar-border)),0_18px_40px_-12px_rgba(0,0,0,0.45)]"
          :aria-label="t('nav.main')"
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
</template>
