<script setup lang="ts">
import type { DialogContentEmits, DialogContentProps } from "reka-ui"
import type { HTMLAttributes } from "vue"
import type { SheetVariants } from "."
import { reactiveOmit } from "@vueuse/core"
import { computed, onScopeDispose } from "vue"
import { X } from "@lucide/vue"
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  useForwardPropsEmits,
} from "reka-ui"
import { cn } from '@/lib/utils'
import { sheetVariants } from "."

interface SheetContentProps extends DialogContentProps {
  class?: HTMLAttributes["class"]
  side?: SheetVariants["side"]
  /** Docked beside the content instead of floating over it: no scrim. */
  inline?: boolean
  /**
   * 不播放滑入 / 滑出动画。
   *
   * 键盘唤起的面板（⌘J）用它 —— 键盘动作每天要重复上百次，动画让动作显得
   * 慢、跟手断开。鼠标点「问 AI」按钮时照旧滑入（那是偶尔一次的抽屉）。
   */
  instant?: boolean
}

defineOptions({
  inheritAttrs: false,
})

const props = defineProps<SheetContentProps>()

const emits = defineEmits<DialogContentEmits>()

const delegatedProps = reactiveOmit(props, "class", "side", "inline", "instant")

const forwarded = useForwardPropsEmits(delegatedProps, emits)

/**
 * 滑入动画只在「浮在内容之上」且不是键盘唤起时播。
 *
 * 不能靠追加 `animate-none` 取消：产物里 `.data-[state=open]:animate-in`
 * 排在 `.data-[state=open]:animate-none` 之后（同优先级），后者永远输
 * （实测 46027 vs 45130）。所以动画类要么全给，要么一个都不给。
 */
const animate = computed(() => !props.inline && !props.instant)

const ANIM_CLASS =
  'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-150 data-[state=open]:duration-200'

/**
 * 停靠时，外部的 pointerdown 不关面板。
 *
 * **真实集群走查发现的缺陷。** DESIGN.md 写的是「AI 分析停靠在右侧，无遮罩、
 * 非模态 ——『看着日志问问题』不是弹层」。实测面板确实是非模态的（`aria-modal`
 * 为 null、无遮罩、外部未 inert），但在日志区 `pointerdown` 的瞬间它就消失了：
 * 点「跟随」、点「暂停」、点日志行都会关，只有滚动和点「更多」不会。
 *
 * 读者点一下日志行准备对照 AI 的说法，面板就没了 —— 而这正是这个面板存在的
 * 理由。`:modal="!inline"` 只去掉了遮罩和焦点陷阱，没有去掉
 * DismissableLayer 的「点外面就关」。
 *
 * ## 为什么必须在 document 上用捕获阶段
 *
 * reka 的实现（`DismissableLayer/utils.js`）是把一个 **`bubbles: false` 的
 * CustomEvent** 直接 `dispatchEvent` 在**被点击的那个外部元素**上：
 *
 *   const event = new CustomEvent('dismissableLayer.pointerDownOutside',
 *     { bubbles: false, cancelable: true, detail })
 *   target.dispatchEvent(event)
 *
 * 所以：
 *   - 它不冒泡 —— 在面板上监听收不到（实测：面板消失时面板上零事件）；
 *   - 它在外部元素上 —— 面板根本不在传播路径上；
 *   - 只有 document 的**捕获阶段**能拦到（实测拿到 `prevented=false cancelable=true`）。
 *
 * 模板上的 `@pointer-down-outside` 接的是 Vue emit，走的是另一条链，实测拦不住。
 * `preventDefault` 之后 DismissableLayer 的 `if (!event.defaultPrevented) emits('dismiss')`
 * 就不会触发。
 *
 * 为什么不用 `:dismissable="false"`：那会把 Esc 和关闭按钮一起禁掉，面板关不掉了。
 */
/**
 * **两条**独立的关闭路径，都要拦。
 *
 * 实测：只拦 `pointerDownOutside` 时，真实点击仍然把面板关掉了 —— 而我的捕获
 * 监听器明明看到 `prevented: true`。原因是 `focusOutside` 走 `focusin`，是一条
 * 不经过前者的独立分支：
 *
 *   useFocusOutside → handleAndDispatchCustomEvent(FOCUS_OUTSIDE, …)
 *   DismissableLayer: if (!event.defaultPrevented) emits('dismiss')
 *
 * 点一个按钮会让它获得焦点，于是 `focusin` 落在面板外，第二条路把它关了。
 */
const OUTSIDE_EVENTS = [
  'dismissableLayer.pointerDownOutside',
  'dismissableLayer.focusOutside',
] as const

/**
 * 只拦**属于本面板**的那一个事件。
 *
 * 这两个事件都是全局的（document 捕获阶段），而页面上同时可能有别的
 * DismissableLayer（命令面板、Popover、下拉）。无差别 `preventDefault` 会把
 * 它们点外面就关的行为一起拦掉 —— 那是另一个 bug。
 *
 * 判据是 reka 自己的定义：「被点的元素不在本层里」。本层就是那个
 * `[role="dialog"][data-state="open"]`。
 *
 * **不能靠 `ref`**：实测 `ref="contentEl"` 拿到的是 `DialogContent` 的**组件
 * 实例**而不是 DOM（报 `el.contains is not a function`），所以直接查。
 */
function onOutside(e: Event): void {
  if (!props.inline) return
  const layer = document.querySelector<HTMLElement>('[role="dialog"][data-state="open"]')
  if (!layer) return
  const target = (e as CustomEvent).detail?.originalEvent?.target as Node | null
  if (target && layer.contains(target)) return
  e.preventDefault()
}

const isClient = typeof document !== 'undefined'
if (isClient) {
  // 捕获阶段：这两个事件都 `bubbles: false`，只能靠捕获拦。
  for (const name of OUTSIDE_EVENTS) document.addEventListener(name, onOutside, true)
  onScopeDispose(() => {
    for (const name of OUTSIDE_EVENTS) document.removeEventListener(name, onOutside, true)
  })
}
</script>

<template>
  <DialogPortal>
    <DialogOverlay
      v-if="!inline"
      :class="cn(
        'fixed inset-0 z-50 overlay-scrim',
        animate && 'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
      )"
    />
    <DialogContent
      :class="cn(sheetVariants({ side }), animate && ANIM_CLASS, props.class)"
      v-bind="{ ...forwarded, ...$attrs }"
    >
      <slot />

      <!-- `focus-visible:` 而非 `focus:` —— 鼠标点击关闭按钮不该留下焦点环
           （理由同 DialogContent）。 -->
      <DialogClose
        class="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity ease-app dur-fast hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-secondary"
      >
        <X class="w-4 h-4 text-muted-foreground" />
      </DialogClose>
    </DialogContent>
  </DialogPortal>
</template>
