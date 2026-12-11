<script setup lang="ts">
/**
 * 应用根部的错误边界。
 *
 * Vue 的默认行为是：一个组件在 setup / render / watcher 里抛错，错误沿着
 * 组件树往上冒，**没有任何 `onErrorCaptured` 接住的话，整棵树的渲染停掉，
 * 页面上是一个空的 `<div id="app">`**。读者看到的是一块白屏，没有「出错了」，
 * 没有重试，也没有办法回到别的页面 —— 而这是凌晨三点，一个本该帮他看
 * 集群的工具把他锁在了外面。
 *
 * 这个产品里最容易抛的地方是日志面板（v-html、WeakMap 缓存、虚拟滚动的
 * 偏移表、ResizeObserver 回调），它正好是核心路径。所以这里接一层：
 * 渲染一个说人话的降级界面，给一个「重新载入」，并且**保留外壳**——侧栏和
 * 顶栏还在，读者可以点去别的页面，而不是整个应用消失。
 *
 * 边界抓得住的：子组件的 setup / render / 生命周期钩子 / watcher 同步段、
 * 事件处理器。抓不住的：异步回调里的未捕获 Promise（那是 `window.onunhandledrejection`
 * 的事）、`setTimeout` 回调。这些仍然会让面板自己坏掉，但不会连累外壳。
 */
import { computed, onErrorCaptured, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { AlertTriangle, RotateCcw } from '@lucide/vue'
import { Toaster } from '@/components/ui/sonner'
import AppLayout from '@/components/layout/AppLayout.vue'
import CommandPalette from '@/components/ui/CommandPalette.vue'
import AIPanel from '@/components/ai/AIPanel.vue'
import { Button } from '@/components/ui/button'
import { useClusterStore } from '@/stores/cluster'
import { useTheme } from '@/composables/useTheme'

const cluster = useClusterStore()
const route = useRoute()
const { t } = useI18n()
const { resolved: theme } = useTheme()

// 登录页不该渲染在应用外壳里。
//
// 之前 App.vue 无条件用 AppLayout 包 router-view，于是未认证用户看到的是
// 侧栏 + 集群/namespace 选择器 + 语言切换器 —— 一个他还进不去的应用的导航。
// 功能上也不对：未登录时能浏览集群上下文。
//
// **实测这个注释一直是假的。** `isBareRoute` 只 gate 了 CommandPalette 和
// AIPanel，而 AppLayout 是无条件渲染的：未认证访问 /login，页面上有侧栏、
// aside、集群选择器、两个 skip link、「问 AI」按钮、「设置」链接，侧栏的
// 「设置」实测可命中（40×40）。而 `68366b45` 写下这句注释时的意图从未落地。
//
// 现在让它兑现：`isBareRoute` 决定用不用外壳。
const isBareRoute = computed(() => route.name === 'login')
// Pod 详情页把 AI 面板停靠在日志舞台右侧（不遮罩、不模态），
// 因为「看着日志做分析」是这一页的核心动作，不是弹层。
const isDockedAi = computed(() => route.name === 'pod-detail')

// 抽屉里的「搜索 / 跳转」。命令面板渲染在 AppLayout 之外，所以它的 ref 在
// 这里 —— 触屏上没有 ⌘K，这是那个能力在手机上唯一的入口。
const palette = ref<InstanceType<typeof CommandPalette> | null>(null)

// === 错误边界 ===

/**
 * 最近一次未捕获错误的摘要。
 *
 * 只留第一行：堆栈对读者没有意义，而把整段 stack 画在界面上等于把内部
 * 结构抖给所有人。完整错误仍然进 console（下面 `console.error`），需要
 * 复现的人去那里看。
 */
const fatal = ref<{ message: string; path: string } | null>(null)

onErrorCaptured((err, _instance, info) => {
  // eslint-disable-next-line no-console
  console.error('[culprit] 未捕获的渲染错误', err, info)
  const message = err instanceof Error ? err.message : String(err)
  fatal.value = { message: message.split('\n')[0] ?? message, path: route.fullPath }
  // 返回 false：不再往上冒。冒上去 Vue 会在 warn 里说「error was captured」，
  // 而这里已经决定把它渲染成人话了。
  return false
})

/**
 * 只把**内容区**换掉，外壳留着。
 *
 * 换成整页错误页的话，读者连「去 Pod 列表」都点不了 —— 而外壳活着的时候
 * 他至少能离开这个坏掉的页面。坏的是这一页的内容，不是这个应用。
 */
const shellError = computed(() => fatal.value !== null && !isBareRoute.value)

function reload() {
  // 不清 `fatal`：清了会重新渲染那个还会抛的组件，然后立刻又回到错误态，
  // 读者看到的是一次闪屏。真正的出路是整页重载。
  window.location.reload()
}

/**
 * 异步回调里未捕获的 Promise 拒绝。
 *
 * 上面那个注释一直写着「抓不住的：异步回调里的未捕获 Promise（那是
 * `window.onunhandledrejection` 的事）」—— 然后没有人写那个监听器。
 *
 * 实际会落到这里的东西：SSE 回调里的抛错、toast / 定时器 / IntersectionObserver
 * 回调里的抛错、忘记 await 的 async 函数。它们不经过 Vue 的渲染路径，所以
 * `onErrorCaptured` 接不到；浏览器只往控制台打一行红字，而凌晨三点的读者
 * 看不到控制台 —— 他的界面停在一个不完整的动作上，什么都不说。
 *
 * 这里只做两件事：完整错误进 console（需要复现的人去那里看），给读者一句
 * 「有个后台操作没完成」。**不换成整页错误态** —— 面板自己坏掉不等于这个
 * 应用坏了，而外壳和内容区都还活着。
 */
function onUnhandledRejection(e: PromiseRejectionEvent): void {
  // eslint-disable-next-line no-console
  console.error('[culprit] 未处理的 Promise 拒绝', e.reason)
  toast.error(t('fatal.unhandled'))
}

onMounted(async () => {
  window.addEventListener('unhandledrejection', onUnhandledRejection)
  // restore() now runs in the store body, so a consumer reading activeCluster
  // during its own setup already sees the restored value.
  await cluster.loadClusters()
  await cluster.loadNamespaces()
})

onUnmounted(() => {
  window.removeEventListener('unhandledrejection', onUnhandledRejection)
})
</script>

<template>
  <!--
    登录页是裸路由：没有外壳，出了错也就没有外壳可以留，所以整页换成错误界面。
    `isBareRoute` 为真时这一支直接渲染 router-view，不经过 AppLayout。
  -->
  <div
    v-if="fatal && isBareRoute"
    class="min-h-dvh flex flex-col items-center justify-center gap-4 px-4 text-center"
    role="alert"
  >
    <AlertTriangle :size="32" class="text-warning" :stroke-width="1.5" aria-hidden="true" />
    <h1 class="text-lg font-semibold">{{ t('fatal.title') }}</h1>
    <p class="text-sm text-muted-foreground max-w-md">{{ t('fatal.body') }}</p>
    <Button variant="outline" size="sm" @click="reload">
      <RotateCcw :size="14" :stroke-width="1.75" class="mr-1.5" aria-hidden="true" />
      {{ t('fatal.reload') }}
    </Button>
  </div>
  <router-view v-else-if="isBareRoute" />

  <AppLayout v-else @open-palette="palette?.open()">
    <div
      v-if="shellError"
      class="flex flex-col items-center justify-center gap-4 px-4 py-16 text-center"
      role="alert"
    >
      <AlertTriangle :size="32" class="text-warning" :stroke-width="1.5" aria-hidden="true" />
      <h1 class="text-lg font-semibold">{{ t('fatal.title') }}</h1>
      <p class="text-sm text-muted-foreground max-w-md">{{ t('fatal.body') }}</p>
      <!--
        附上出错的那句话。读者报障的时候需要它，而「页面出错了」不带任何
        可复述的信息。第一行、不带堆栈。
      -->
      <p
        v-if="fatal?.message"
        class="max-w-lg rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs text-muted-foreground break-words"
      >{{ fatal.message }}</p>
      <Button variant="outline" size="sm" @click="reload">
        <RotateCcw :size="14" :stroke-width="1.75" class="mr-1.5" aria-hidden="true" />
        {{ t('fatal.reload') }}
      </Button>
      <p class="text-xs text-muted-foreground">{{ t('fatal.navStillWorks') }}</p>
    </div>
    <router-view v-else v-slot="{ Component }">
      <component :is="Component" />
    </router-view>
  </AppLayout>

  <!--
    命令面板和 AI 面板自己出错不该连累内容区：它们是覆盖层，坏了就坏了。
    但它们和内容区在同一个 <AppLayout> 之下，onErrorCaptured 一样会接到。
    这里的取舍是「不渲染」而不是「渲染错误态」—— 覆盖层里的错误态没有
    读者能做的事（它是 Esc 关掉的），关掉就是。
  -->
  <CommandPalette v-if="!isBareRoute && !fatal" ref="palette" />
  <AIPanel v-if="!isBareRoute && !fatal" :inline="isDockedAi" />

  <Toaster position="bottom-right" :theme="theme" />
</template>
