<script setup lang="ts">
import type { DialogContentEmits, DialogContentProps } from "reka-ui"
import type { HTMLAttributes } from "vue"
import { reactiveOmit } from "@vueuse/core"
import { X } from "@lucide/vue"
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  useForwardPropsEmits,
} from "reka-ui"
import { cn } from '@/lib/utils'

const props = defineProps<DialogContentProps & {
  class?: HTMLAttributes["class"]
  /**
   * 不播放进场 / 退场动画。
   *
   * 键盘唤起的面板（⌘K 命令面板、`?` 快捷键面板）用它。这类面板每天要开
   * 上百次，动画让动作显得慢、跟手断开 —— Raycast 的命令面板零动画就是这个
   * 原因。
   *
   * **做成 prop 而不是追加一个 `animate-none` 类。** 实测产物里
   * `.data-[state=open]:animate-in` 排在 `.data-[state=open]:animate-none`
   * 之后（46027 vs 45130），同优先级下后者永远输，追加类根本取消不掉。
   * 而且 twMerge 不认为这两个类互斥（实测两个都保留）。
   */
  instant?: boolean
}>()
const emits = defineEmits<DialogContentEmits>()

const delegatedProps = reactiveOmit(props, "class", "instant")

const forwarded = useForwardPropsEmits(delegatedProps, emits)
</script>

<template>
  <DialogPortal>
    <DialogOverlay
      :class="cn(
        'fixed inset-0 z-50 overlay-scrim',
        !instant && 'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
      )"
    />
    <DialogContent
      v-bind="forwarded"
      :class="
        cn(
          'fixed left-1/2 top-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 border bg-background p-6 shadow-lg sm:rounded-card',
          // 居中的模态框保持 `transform-origin: center`：它不锚在某个触发器上。
          !instant && 'duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] data-[state=closed]:duration-150',
          props.class,
        )"
    >
      <slot />

      <!--
        `focus-visible:` 而不是 `focus:`：后者在**鼠标点击**时也出焦点环
        —— 点一下关闭按钮，环留在那里，而鼠标用户不需要它（他刚点的就是这个）。
        键盘用户照旧拿得到环（Tab 到达时 :focus-visible 成立）。
      -->
      <DialogClose
        class="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity ease-app dur-fast hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground"
      >
        <X class="w-4 h-4" />
        <span class="sr-only">Close</span>
      </DialogClose>
    </DialogContent>
  </DialogPortal>
</template>
