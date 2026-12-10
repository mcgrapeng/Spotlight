<script setup lang="ts">
/**
 * trace 列表：每行一个请求 —— 行数、错误数、活动时间。
 * 点一行只看它（复用 trace 过滤），颜色与行竖条同一份 hash。
 */
import { useI18n } from 'vue-i18n'
import { traceIdColor, type TraceSummary } from '@/lib/traceList'

defineProps<{ traces: readonly TraceSummary[] }>()
const emit = defineEmits<{ select: [traceId: string] }>()
const { t } = useI18n()

function shortId(id: string): string {
  return id.slice(0, 8)
}

/** 列表时间与面板时间列同一口径：本地时区。 */
function hhmm(ts: string): string {
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleTimeString()
}
</script>

<template>
  <ul class="space-y-0.5" role="list">
    <li v-for="tr in traces" :key="tr.traceId">
      <button
        type="button"
        class="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-sm text-left hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors ease-app dur-fast"
        :title="tr.traceId"
        @click="emit('select', tr.traceId)"
      >
        <span
          class="h-2.5 w-2.5 rounded-full shrink-0"
          :style="{ background: traceIdColor(tr.traceId) }"
          aria-hidden="true"
        />
        <span class="font-mono text-foreground">{{ shortId(tr.traceId) }}</span>
        <span class="text-muted-foreground tabular-nums">{{ t('log.traceLines', { count: tr.lines }) }}</span>
        <span v-if="tr.errors" class="text-error tabular-nums">{{ t('log.traceErrors', { count: tr.errors }) }}</span>
        <span class="ml-auto text-xs text-muted-foreground tabular-nums">{{ hhmm(tr.firstSeen) }} → {{ hhmm(tr.lastSeen) }}</span>
      </button>
    </li>
  </ul>
</template>
