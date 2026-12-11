<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from 'reka-ui'
import { cn } from '@/lib/utils'

/**
 * 一枚带说明的图标按钮的说明气泡。
 *
 * 以前工具栏全靠原生 `title=`：不可样式化、延迟固定（约 700ms 起）、触屏上
 * 完全不出现。换成 reka 的 Tooltip 之后有三件事变了：
 *
 *   - **首枚延迟、后续瞬开。** provider 记着「刚刚开过一个」，`skipDelayDuration`
 *     窗口内下一个不再等延迟，且 `data-state="instant-open"` 让它零动画出现
 *     （见 main.css 的 `.tooltip-content`）。整条工具栏因此显得快，而首枚仍然
 *     慢到不会因为鼠标掠过就弹出来。
 *   - **键盘与触屏也能拿到。** focus 触发，触屏点按也有。
 *   - **可样式化**，与产品的 token 一致。
 *
 * ## 为什么自带 Provider
 *
 * reka 的 `TooltipRoot` / `TooltipTrigger` 无条件 `injectTooltipProviderContext()`，
 * 而那个 inject **没有 fallback**（见 node_modules/reka-ui/dist/shared/
 * createContext.js：缺 provider 直接 throw）。这个组件被 LogViewer 用，而测试是
 * 直接 `mount(LogViewer)` 的 —— Provider 只放 App.vue 的话，92 个测试文件里
 * 每一个挂载日志面板的用例都会抛。
 *
 * 自带 Provider 的代价是「跨组件的瞬开窗口」不共享：`skipDelayDuration` 只在
 * 同一个 Provider 内生效。而工具栏那十枚按钮全在 LogViewer 里、且都经由这个
 * 组件 —— 瞬开在它们之间照旧成立，那也正是它唯一有用的场合。
 */
const props = withDefaults(
  defineProps<{
    /** 说明文字。空串时不渲染 tooltip（按钮照旧可点）。 */
    content?: string
    side?: 'top' | 'right' | 'bottom' | 'left'
    /** 触发器与气泡的间距。 */
    sideOffset?: number
    class?: HTMLAttributes['class']
  }>(),
  {
    content: '',
    side: 'bottom',
    sideOffset: 6,
  },
)
</script>

<template>
  <!--
    空内容时**不包 TooltipRoot**：否则 `TooltipTrigger` 会给触发器写一个
    `aria-describedby` 指向一个永远不渲染的元素（实测：content 为空时按钮上
    仍挂着 `aria-describedby="reka-tooltip-content-…"`），读屏会去念一个不存在的
    节点，而 `v-if` 只能让内容不渲染，管不住触发器。
  -->
  <slot v-if="!props.content" name="trigger" />
  <TooltipProvider v-else :delay-duration="400" :skip-delay-duration="300">
    <TooltipRoot>
      <!--
        `as-child`：触发器就是调用方给的那个 <button>，不额外包一层。
        包一层会让工具栏的 flex 布局多出一个匿名盒子，而 `[&_svg]` 之类的
        选择器也会失效。
      -->
      <TooltipTrigger as-child>
        <slot name="trigger" />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          :side="props.side"
          :side-offset="props.sideOffset"
          :class="cn('tooltip-content', props.class)"
        >
          {{ props.content }}
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
