<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { WifiOff } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { useOnline } from '@/composables/useOnline'

/**
 * 离线提示条。
 *
 * 只在浏览器报告离线时出现，说清两件事：你离线了，以及屏幕上的数据停在了
 * 多久之前。不整页降级 —— 旧快照仍然能看，值班的人可能正在读那一屏。
 *
 * 「多久之前」用本地时钟算，所以断网期间它会自己往前走（「30 秒前」→「5 分钟
 * 前」），读者不用刷新就知道自己看到的那一版有多旧。
 */
const { t } = useI18n()
const { online } = useOnline()

/** 离线的那一刻（本地时间戳）。重新上线时清空。 */
const since = ref<number | null>(null)
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null

// 状态切换在 watcher 里处理，不在 computed 里 —— computed 里写 ref 会触发
// 自身重算，最坏情况下死循环。
watch(online, (v) => {
  since.value = v ? null : Date.now()
}, { immediate: true })

onMounted(() => {
  // 每 10 秒推进一步就够了：文案按分钟算，不需要每秒跳。
  timer = setInterval(() => { now.value = Date.now() }, 10_000)
})

onUnmounted(() => {
  if (timer) { clearInterval(timer); timer = null }
})

const elapsed = computed(() => {
  if (online.value || since.value === null) return null
  return Math.max(0, Math.floor((now.value - since.value) / 1000))
})

const message = computed(() => {
  const s = elapsed.value
  if (s === null) return ''
  if (s < 60) return t('offline.bannerSeconds', { seconds: s })
  return t('offline.bannerMinutes', { minutes: Math.floor(s / 60) })
})
</script>

<template>
  <div
    v-if="!online"
    class="flex items-center justify-center gap-2 border-b border-warning-border bg-warning-bg px-3 py-1.5 text-xs text-warning"
    role="status"
    aria-live="polite"
  >
    <WifiOff :size="14" :stroke-width="1.75" class="shrink-0" aria-hidden="true" />
    <span>{{ t('offline.banner') }}</span>
    <span v-if="message" class="tabular-nums">· {{ message }}</span>
  </div>
</template>
