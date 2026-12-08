<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Toaster } from '@/components/ui/sonner'
import AppLayout from '@/components/layout/AppLayout.vue'
import CommandPalette from '@/components/ui/CommandPalette.vue'
import AIPanel from '@/components/ai/AIPanel.vue'
import { useClusterStore } from '@/stores/cluster'
import { useTheme } from '@/composables/useTheme'

const cluster = useClusterStore()
const route = useRoute()
const { resolved: theme } = useTheme()

// ponytail: 登录页不该渲染在应用外壳里。
// 之前 App.vue 无条件用 AppLayout 包 router-view，于是未认证用户看到的是
// 侧栏 + 集群/namespace 选择器 + 语言切换器 —— 一个他还进不去的应用的导航。
// 功能上也不对：未登录时能浏览集群上下文。
const isBareRoute = computed(() => route.name === 'login')
// Pod 详情页把 AI 面板停靠在日志舞台右侧（不遮罩、不模态），
// 因为「看着日志做分析」是这一页的核心动作，不是弹层。
const isDockedAi = computed(() => route.name === 'pod-detail')

// 抽屉里的「搜索 / 跳转」。命令面板渲染在 AppLayout 之外，所以它的 ref 在
// 这里 —— 触屏上没有 ⌘K，这是那个能力在手机上唯一的入口。
const palette = ref<InstanceType<typeof CommandPalette> | null>(null)

onMounted(async () => {
  // restore() now runs in the store body, so a consumer reading activeCluster
  // during its own setup already sees the restored value.
  await cluster.loadClusters()
  await cluster.loadNamespaces()
})
</script>

<template>
  <router-view v-if="isBareRoute" />
  <AppLayout v-else @open-palette="palette?.open()">
    <router-view v-slot="{ Component }">
      <component :is="Component" />
    </router-view>
  </AppLayout>

  <CommandPalette v-if="!isBareRoute" ref="palette" />
  <AIPanel v-if="!isBareRoute" :inline="isDockedAi" />

  <Toaster position="bottom-right" :theme="theme" />
</template>
