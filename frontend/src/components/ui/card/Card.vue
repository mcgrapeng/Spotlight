<script setup lang="ts">
import type { HTMLAttributes } from "vue"
import { cn } from '@/lib/utils'

const props = defineProps<{
  class?: HTMLAttributes["class"]
}>()
</script>

<template>
  <div
    :class="
      cn(
        // ponytail: 之前是 rounded-lg (10px)，而 main.css 定义的 --radius-card
        // (12px) 全项目零引用 —— 注释里写的「卡片比控件更圆」从没成立过。
        //
        // **没有阴影。** DESIGN.md 的 Flat-By-Default Rule：「表面在静止时是平
        // 的。阴影是状态，不是装饰 —— 它回答『这个东西离开了页面平面吗』」，
        // 而 Cards 一节写着「Shadow Strategy: 无阴影（见 Elevation）。深度来自
        // 与页面底的色差」。实测 Card 带着 `shadow-sm`（0 1px 3px / 0.04）——
        // 文档说没有，实现有，两边互相指控。
        //
        // 全站 10 个 Card 调用点都是静止面（设置的四张、Pod 列表、仪表盘两张、
        // 登录、AI 供应商、收藏夹、404、Pod 详情的详情页签），没有一个是浮层
        // —— 浮层（Dialog / Popover / Sheet / Toast）各自带自己的 shadow，不走
        // Card。所以直接拿掉，不是「按需加回去」。
        'rounded-card border bg-card text-card-foreground',
        props.class,
      )
    "
  >
    <slot />
  </div>
</template>
