<script setup lang="ts">
import type { PopoverContentEmits, PopoverContentProps } from "reka-ui"
import type { HTMLAttributes } from "vue"
import { reactiveOmit } from "@vueuse/core"
import {
  PopoverContent,
  PopoverPortal,
  useForwardPropsEmits,
} from "reka-ui"
import { cn } from '@/lib/utils'

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(
  defineProps<PopoverContentProps & { class?: HTMLAttributes["class"] }>(),
  {
    align: "center",
    sideOffset: 4,
  },
)
const emits = defineEmits<PopoverContentEmits>()

const delegatedProps = reactiveOmit(props, "class")

const forwarded = useForwardPropsEmits(delegatedProps, emits)
</script>

<template>
  <PopoverPortal>
    <PopoverContent
      v-bind="{ ...forwarded, ...$attrs }"
      :class="
        cn(
          // `transform-origin`：从**触发器**那里长出来，而不是从中心。
          // reka 把 Popper 算好的原点写在 `--reka-popover-content-transform-origin`
          // 上（见 node_modules/reka-ui/dist/Popover/PopoverContentImpl.js），
          // 而全项目此前 `transform-origin` 零命中 —— 于是五个调用点（AppSelect、
          // ReasonChip、LogViewer 三处）的 `zoom-in-95` 全是从中心缩放。
          // Dialog 不改：它不锚在某个触发器上，居中是对的。
          'z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none [transform-origin:var(--reka-popover-content-transform-origin)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
          props.class,
        )
      "
    >
      <slot />
    </PopoverContent>
  </PopoverPortal>
</template>
