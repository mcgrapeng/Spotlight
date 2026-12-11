<script setup lang="ts">
import type { DialogRootEmits, DialogRootProps } from "reka-ui"
import { reactiveOmit } from "@vueuse/core"
import { useForwardPropsEmits } from "reka-ui"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import Command from "./Command.vue"

const props = defineProps<
  DialogRootProps & {
    /**
     * 无障碍名称。reka 的 DialogContent 没有 DialogTitle 就报警告，而命令面板
     * 的标题是画在搜索框的 placeholder 里的（看不见的 h2 才是它真正的名字）。
     *
     * 做成 prop 而不是写死一句中文：这个组件是通用的，调用方（CommandPalette）
     * 有自己的 i18n。缺省值只保证不传时也不报警告。
     */
    title?: string
    description?: string
    /** 不播进场 / 退场动画（键盘唤起）。见 DialogContent 的同名 prop。 */
    instant?: boolean
  }
>()
const emits = defineEmits<DialogRootEmits>()

// `instant` 是我们自己的 prop，不能漏给 DialogRoot（它会当成未知属性往下传）。
const forwarded = useForwardPropsEmits(reactiveOmit(props, "instant"), emits)
</script>

<template>
  <Dialog v-bind="forwarded">
    <DialogContent class="overflow-hidden p-0 shadow-lg" :instant="instant">
      <!--
        屏读器要的名字和说明。视觉上不给它们位置：面板的标题就是搜索框的
        placeholder，而说明是下方那排页脚提示。
      -->
      <DialogTitle class="sr-only">{{ title ?? 'Command palette' }}</DialogTitle>
      <DialogDescription class="sr-only">
        {{ description ?? 'Type to search commands, pages and resources.' }}
      </DialogDescription>
      <Command class="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-group]]:px-2 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5">
        <slot />
      </Command>
    </DialogContent>
  </Dialog>
</template>
