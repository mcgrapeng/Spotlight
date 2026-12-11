<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, ChevronsUpDown } from '@lucide/vue'
import { cn } from '@/lib/utils'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command'

export interface AppSelectOption {
  value: string | number
  label: string
  hint?: string | null
}

const { t } = useI18n()

const props = withDefaults(
  defineProps<{
    options: AppSelectOption[]
    /** Always exchanged as string; numeric call sites convert themselves. */
    modelValue?: string | null
    placeholder?: string
    /** Overrides the generic "search <label>" copy. */
    searchPlaceholder?: string
    /** Overrides the generic "no results" copy. */
    emptyText?: string
    /** Fixed popover width. Omit to match the trigger's width. */
    popoverWidth?: string
    ariaLabel?: string
    disabled?: boolean
    id?: string
    size?: 'md' | 'sm'
    leadingIcon?: Component
    class?: string
  }>(),
  { size: 'md' },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const open = ref(false)
const selected = computed(() =>
  props.options.find((o) => String(o.value) === String(props.modelValue ?? '')),
)

/**
 * 弹层的宽度。
 *
 * **走 inline style，不走 Tailwind 的任意值类。** 之前是
 * `` `w-[${props.popoverWidth}]` `` —— 运行时拼出来的类名，Tailwind 的 JIT
 * 扫源码时看不到它，所以产物里没有这条规则。
 *
 * 它能工作**纯属巧合**：`LogViewer.vue` 里恰好有两处字面量 `w-[260px]`
 * （两个 PopoverContent），被扫进了产物，于是 ClusterCombobox /
 * NamespaceCombobox 这两个 `popover-width="260px"` 蹭到了那条规则。实测产物
 * 里 `w-\[260px\]` 命中 1 次，而 AppSelect 的拼接类零命中。
 *
 * 也就是说：谁把那两处字面量改掉（或者 LogViewer 被拆出去），顶栏这两个
 * 组合框的弹层就会静默掉回 `w-72`（288px）—— 没人会收到任何信号。
 *
 * inline style 不需要被扫描，所以它是对的：宽度是调用方给的一个值，不是一
 * 个需要在设计系统里登记的 token。
 */
const popoverStyle = computed(() =>
  props.popoverWidth ? { width: props.popoverWidth } : undefined,
)

const popoverClass = computed(() =>
  props.popoverWidth
    ? 'p-0'
    : 'w-[var(--reka-popper-anchor-width)] min-w-[160px] p-0',
)

function pick(o: AppSelectOption) {
  emit('update:modelValue', String(o.value))
  open.value = false
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <button
        type="button"
        role="combobox"
        :id="id"
        :aria-expanded="open"
        :aria-label="ariaLabel"
        :disabled="disabled"
        :class="cn(
          'inline-flex items-center gap-2 rounded-md border border-input bg-background text-sm transition-colors ease-app dur-fast',
          'hover:bg-accent hover:text-accent-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          'disabled:opacity-50 disabled:cursor-default',
          'justify-between',
          size === 'sm' ? 'h-7 px-1.5 text-xs' : 'h-9 px-3',
          props.class,
        )"
      >
        <component
          :is="leadingIcon"
          v-if="leadingIcon"
          :size="14"
          :stroke-width="1.75"
          class="shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span class="truncate" :class="selected ? '' : 'text-muted-foreground'">
          {{ selected?.label ?? placeholder ?? t('select.placeholder') }}
        </span>
        <!-- ponytail: 11 → 12。这是全站唯一一个小于 12px 的图标
             （round-3 把图标收成 12/14/16/20 时漏掉的），而且双箭头在
             11px 下是糊的 —— 一眼看不出是「上下都能选」。 -->
        <ChevronsUpDown
          :size="size === 'sm' ? 12 : 14"
          :stroke-width="1.75"
          class="shrink-0 opacity-50"
          aria-hidden="true"
        />
      </button>
    </PopoverTrigger>
    <PopoverContent
      align="start"
      :class="popoverClass"
      :style="popoverStyle"
    >
      <Command :model-value="String(modelValue ?? '')">
        <CommandInput :placeholder="searchPlaceholder ?? t('select.search', { label: ariaLabel ?? '' })" />
        <CommandList>
          <CommandEmpty>{{ emptyText ?? t('select.empty') }}</CommandEmpty>
          <CommandGroup>
            <CommandItem
              v-for="o in options"
              :key="String(o.value)"
              :value="String(o.value)"
              @select="pick(o)"
            >
              <Check
                :size="14"
                :stroke-width="2"
                :class="cn('shrink-0', String(o.value) === String(modelValue ?? '') ? 'opacity-100' : 'opacity-0')"
                aria-hidden="true"
              />
              <span class="truncate flex-1">{{ o.label }}</span>
              <!--
                hint 有两种来源：本地化的一句（「当前」/「Current」）和 K8s 的
                原样状态值（`Terminating`）。用 `label-caps`：英文界面下两者
                都是大写 + 宽字距；中文界面下两者都不加 —— 前者是因为 CJK
                没有大小写且不需要字距，后者是因为 `Terminating` 本身就是
                kubectl 的原样拼写，不需要再转换。
              -->
              <span
                v-if="o.hint"
                class="text-xs label-caps text-muted-foreground"
              >{{ o.hint }}</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
</template>
