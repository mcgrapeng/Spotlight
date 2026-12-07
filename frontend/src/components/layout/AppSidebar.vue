<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  LayoutDashboard, Box, Server, Activity, Star, Settings,
  PanelLeftClose, PanelLeftOpen, Bot,
} from '@lucide/vue'
import { cn } from '@/lib/utils'
import { eventsApi } from '@/api/endpoints'
import ThemeToggle from '@/components/common/ThemeToggle.vue'
import LocaleSwitcher from '@/i18n/LocaleSwitcher.vue'
import { useClusterStore } from '@/stores/cluster'
import { useCachedFetch } from '@/composables/useCachedFetch'
import { useAiStore } from '@/stores/ai'
import { STORAGE_KEYS } from '@/storage-keys'
import dayjs from '@/utils/dayjs'

const props = withDefaults(defineProps<{
  collapsed?: boolean
}>(), { collapsed: false })

const emit = defineEmits<{
  navigate: []
  'toggle-sidebar': []
}>()

const { t } = useI18n()
const route = useRoute()
const cluster = useClusterStore()
const ai = useAiStore()
const eventBadge = ref<number>(0)
let badgeTimer: ReturnType<typeof setInterval> | null = null

/**
 * 问 Spotlight —— 一个动作，不是一个页面。
 *
 * 之前这个面板只有两个入口：⌘J 和 ⌘K 面板里的一行。两个都是键盘和弦：
 * 新用户看不到，手机上没有和弦键，于是这个产品最能吹的那件事在手机上
 * 结构性不可达。现在它在侧栏里有一个带文字的按钮，桌面侧栏和手机抽屉
 * 里都在（两处渲染的是同一个组件）。
 *
 * 注意它不在导航项里 —— 导航项是「去哪里」，这个是「做什么」。所以它
 * 单独一行，样式也跟导航项区分开。
 */
function openAsk() {
  emit('navigate')   // 手机上先收起抽屉，别让两个 sheet 叠在一起
  void nextTick(() => ai.openAsk())
}

// ponytail: badge namespace 跟随顶部 combobox，与 Events 页面对齐。
// 否则用户在 default namespace 看到 badge 24 但页面 0 条，怀疑事件丢了。
// (Audit §2.3 + 用户实测反馈)
const badgeFetch = useCachedFetch<number>({
  key: '',
  fetcher: async () => {
    const events = await eventsApi.list({
      cluster: cluster.activeCluster,
      namespace: cluster.activeNamespace || '_all',
      limit: 500,
    })
    // ponytail: 徽标数的是「最近 5 分钟里的告警」，和仪表盘那张卡的
    // 口径一样（后端 dashboard 的 warning_events 也是 5 分钟窗口）。
    //
    // 之前这里数的是「最近 500 条事件里有几条 Warning」—— 没有时间窗口。
    // 于是徽标可能显示 1，而仪表盘显示 0（或者反过来），两个数字在同一
    // 屏上打架，读者只能猜哪个是真的。
    //
    // 5 分钟这个窗口也是「需要处理」的时间尺度：一个 20 分钟前烧完就
    // 停了的问题，不该在侧边栏继续闪。
    const cutoff = dayjs().subtract(5, 'minute')
    return events.filter(
      (e) => e.type === 'Warning' && !!e.last_seen && dayjs(e.last_seen).isAfter(cutoff),
    ).length
  },
  data: ref<number | null>(null) as unknown as import('vue').Ref<number | null>,
  loading: ref(false) as unknown as import('vue').Ref<boolean>,
  error: ref<string | null>(null) as unknown as import('vue').Ref<string | null>,
  ttlMs: 30_000,
})
// ponytail: hydrate from cache on mount and watch keys — useCachedFetch handles
// the localStorage TTL check, so this stays the only path that actually hits
// the network every 5 min (vs. 1 min before). 5 min is fine for a sidebar
// badge — the user clicks /events to see the live list anyway.
async function refreshEventBadge() {
  if (!cluster.activeCluster) {
    eventBadge.value = 0
    return
  }
  // Rekey before reading: the watchers below fire on cluster/namespace change,
  // and a handle pinned to the setup-time key would keep replaying the count
  // captured for whatever was selected on mount.
  badgeFetch.rekey(STORAGE_KEYS.cacheEventsBadgeFor(
    cluster.activeCluster, cluster.activeNamespace || '_all',
  ))
  try {
    const v = await badgeFetch.loadOrHydrate()
    if (typeof v === 'number') eventBadge.value = v
  } catch { /* keep last value */ }
}

onMounted(() => {
  refreshEventBadge()
  // 60s — the same cadence as the dashboard's own poll, so the badge and
  // the dashboard never disagree about how many warnings there are. The
  // page-level events view is still the source of truth; the badge is a
  // "there's something to look at" hint.
  badgeTimer = setInterval(refreshEventBadge, 60_000)
})
onUnmounted(() => {
  if (badgeTimer) clearInterval(badgeTimer)
})
watch(() => cluster.activeCluster, refreshEventBadge)
watch(() => cluster.activeNamespace, refreshEventBadge)

// ponytail: 导航只放「工作面」。AI 模型是配置页，住在设置里（`/ai` 路径不动，
// 书签不失效），不跟总览 / Pods 这类每天干活的面并排。
const navItems = computed(() => [
  { path: '/dashboard', label: t('nav.dashboard'), icon: LayoutDashboard, badge: 0 },
  { path: '/pods',      label: t('nav.pods'),      icon: Box,        badge: 0 },
  { path: '/nodes',     label: t('nav.nodes'),     icon: Server,     badge: 0 },
  {
    path: '/events',
    label: t('nav.events'),
    icon: Activity,
    badge: eventBadge.value,
    // ponytail: 徽标点进去就该是告警。
    //
    // 徽标写着「1」，读者点它的心理预期是「带我去看那 1 条」。之前跳转
    // 到 /events，而那一页默认列 500 条事件（真实集群：498 条 Normal、
    // 2 条 Warning），告警排在很后面。于是徽标说的是「有 1 条告警」，
    // 点进去看到的却是一屏调度完成的流水账。
    //
    // 没有徽标（没有告警）的时候还是普通的一页 —— 那时候读者要的就是
    // 全部事件。
    query: eventBadge.value > 0 ? { type: 'Warning' } : undefined,
  },
  { path: '/favorites', label: t('nav.favorites'), icon: Star,       badge: 0 },
])

const isActive = (path: string) =>
  route.path === path || route.path.startsWith(path + '/')
</script>

<template>
  <nav class="flex flex-col h-full py-3" :aria-label="t('nav.main')">
    <div class="flex-1 flex flex-col gap-1 px-1.5" :class="!props.collapsed && 'gap-0.5'">
      <!--
        问 Spotlight：单独一行，放在导航项之前。

        它不是导航目的地（点了不会换路由，是打开一个覆盖面板），所以
        样式刻意和导航项区分开：带边框、底色更实。混在导航项里会被
        读成「另一个页面」，而它是「问一句话」。

        放在最上面是因为它是这个产品最该被看见的能力，而总览页恰恰
        是「还不知道该问哪个 Pod」的时候 —— 那正是该问的时刻。
      -->
      <button
        type="button"
        :class="cn(
          'mb-2 flex items-center gap-2.5 rounded-lg text-[13px] font-medium transition-colors ease-app dur-fast',
          'bg-sidebar-accent/40 hover:bg-sidebar-accent text-sidebar-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          props.collapsed ? 'justify-center size-10 mx-auto group-hover:w-full group-hover:justify-start group-hover:px-2.5 group-hover:mx-0' : 'px-2.5 h-8',
        )"
        :aria-label="t('nav.askAi')"
        @click="openAsk"
      >
        <Bot :size="props.collapsed ? 18 : 16" :stroke-width="1.75" class="shrink-0" aria-hidden="true" />
        <span :class="cn('flex-1 truncate text-left', props.collapsed && 'hidden group-hover:inline')">{{ t('nav.askAi') }}</span>
        <kbd
          :class="cn('font-mono text-[11px] text-muted-foreground', props.collapsed && 'hidden group-hover:inline')"
          aria-hidden="true"
        >⌘J</kbd>
      </button>

      <router-link
        v-for="item in navItems"
        :key="item.path"
        :to="{ path: item.path, query: item.query }"
        :class="cn(
          'relative flex items-center gap-2.5 rounded-lg text-[13px] transition-colors ease-app dur-fast',
          'hover:bg-sidebar-accent/60',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          // ponytail: 当前项是一枚填充药丸 + 左缘一道灯。
          //
          // 竖线在 16px 图标的行里几乎看不见 —— 截图里「总览」和旁边几项
          // 几乎一样。药丸用 --sidebar-accent（比墨底亮一级），不是纯反色：
          // 夜里三点，屏幕上一块纯黑比一段文字重得多。灯（.lamp-edge）是
          // 轨态的判定：52px 里只有图标，一枚药丸读不出「我在哪」，一道贴边
          // 的暖光读得出，而且和日志舞台的「下一个」光标是同一种语言。
          isActive(item.path)
            ? 'bg-sidebar-accent text-sidebar-foreground font-medium'
            : 'text-muted-foreground',
          props.collapsed
            ? 'justify-center size-10 mx-auto group-hover:w-full group-hover:justify-start group-hover:px-2.5 group-hover:mx-0'
            : 'px-2.5 h-8',
        )"
        :aria-current="isActive(item.path) ? 'page' : undefined"
        :aria-label="item.label"
        @click="$emit('navigate')"
      >
        <span v-if="isActive(item.path)" class="lamp-edge" aria-hidden="true" />
        <component
          :is="item.icon"
          :size="props.collapsed ? 18 : 16"
          :stroke-width="1.75"
          class="shrink-0"
          aria-hidden="true"
        />
        <!-- 轨态：标签在 hover 浮出的面板里才出现（group 在 AppLayout 的 nav 上）。 -->
        <span
          :class="cn('flex-1 truncate', props.collapsed && 'hidden group-hover:inline')"
        >{{ item.label }}</span>
        <span
          v-if="item.badge"
          :class="cn(
            'ml-auto inline-flex items-center justify-center h-4 min-w-[16px] px-1 rounded-sm bg-warning/15 text-warning text-[11px] font-mono tabular-nums',
            props.collapsed && 'hidden group-hover:inline-flex',
          )"
          :title="t('nav.warningBadgeHint')"
          :aria-label="t('nav.warningBadgeHint', { count: item.badge })"
        >
          {{ item.badge }}
        </span>
        <!-- 轨态没有数字的位置（40px 里塞不下计数），改成图标角上一颗灯点。 -->
        <span
          v-if="props.collapsed && item.badge"
          class="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-warning group-hover:hidden"
          aria-hidden="true"
        />
      </router-link>
    </div>

    <div class="pt-2 border-t border-sidebar-border flex flex-col gap-0.5 px-1.5">
      <!--
        ponytail: 偏好（主题 + 语言）只在展开态渲染。
        这两样一天用一次，轨态 52px 塞不下（主题切换本身 78px），而设置页
        里有同一组控件 —— 折叠态去设置页改主题。
      -->
      <!--
        设置 + 收起并成一行（钉住态）。

        底部原来一行塞三样（主题 90px + 语言 74px + 收起 28px = 192px），而
        184px 的侧栏内容盒只有 168px —— 收起按钮被挤到侧栏外面去了。收起是
        「这条栏本身的事」，跟设置同住一行；偏好那一行留给主题和语言。
      -->
      <div class="flex items-center gap-1">
        <router-link
          to="/settings"
          :class="cn(
            'relative flex flex-1 min-w-0 items-center gap-2.5 rounded-lg text-[13px] transition-colors ease-app dur-fast',
            'hover:bg-sidebar-accent/60',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            isActive('/settings')
              ? 'bg-sidebar-accent text-sidebar-foreground font-medium'
              : 'text-muted-foreground',
            props.collapsed
              ? 'justify-center size-10 mx-auto group-hover:w-full group-hover:justify-start group-hover:px-2.5 group-hover:mx-0'
              : 'px-2.5 h-8',
          )"
          :aria-current="isActive('/settings') ? 'page' : undefined"
          :aria-label="t('nav.settings')"
          @click="$emit('navigate')"
        >
          <span v-if="isActive('/settings')" class="lamp-edge" aria-hidden="true" />
          <Settings :size="props.collapsed ? 18 : 16" :stroke-width="1.75" class="shrink-0" aria-hidden="true" />
          <span :class="cn('flex-1 truncate', props.collapsed && 'hidden group-hover:inline')">{{ t('nav.settings') }}</span>
        </router-link>
        <button
          v-if="!props.collapsed"
          type="button"
          class="inline-flex items-center justify-center h-7 w-7 shrink-0 rounded-md text-muted-foreground transition-colors ease-app dur-fast hover:bg-sidebar-accent/60 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          :aria-label="t('nav.collapseSidebar')"
          :title="t('nav.collapseSidebar')"
          @click="$emit('toggle-sidebar')"
        >
          <PanelLeftClose :size="16" :stroke-width="1.75" aria-hidden="true" />
        </button>
      </div>
      <!-- 偏好一行：主题 / 语言。 -->
      <div v-if="!props.collapsed" class="flex items-center gap-1 shrink-0 h-8">
        <ThemeToggle />
        <LocaleSwitcher />
      </div>
      <button
        v-else
        type="button"
        class="flex items-center justify-center size-10 mx-auto rounded-lg text-muted-foreground transition-colors ease-app dur-fast hover:bg-sidebar-accent/60 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :aria-label="t('nav.expandSidebar')"
        :title="t('nav.expandSidebar')"
        @click="$emit('toggle-sidebar')"
      >
        <PanelLeftOpen :size="18" :stroke-width="1.75" aria-hidden="true" />
      </button>
    </div>
  </nav>
</template>
