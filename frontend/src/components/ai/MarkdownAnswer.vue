<script setup lang="ts">
/**
 * Renders the model's answer.
 *
 * The answer is untrusted text, so it is never handed to the HTML parser:
 * this component walks the tree that @/utils/markdown produced and builds
 * elements out of it. No v-html, no sanitiser, no HTML string anywhere in
 * the path — injection is structurally impossible rather than "probably
 * fine".
 *
 * The old render was `{{ result }}` inside a `whitespace-pre-wrap` div:
 * the model's markdown came out as literal characters — `**粗体**`,
 * `- 列表`, `# 标题`. This is the product's flagship surface, and the
 * answer was the one place on it that looked like a terminal dump.
 *
 * **Pod 名变链接。** 模型说「`default/nginx-abc` 重启了 21,320 次」时，读者
 * 要验证这句话得自己去复制、粘到搜索框、或者敲 kubectl —— 而他问这个问题
 * 就是为了省掉这些。
 *
 * 但不能拿正则去猜哪个词是 Pod 名：prompt 没有规定输出格式，模型可能写
 * `ns/name`、裸 `name`、加反引号或加引号。猜错的代价是一个**假链接** ——
 * 读者点下去落到一个不存在的 Pod，而这是这个产品最不能给的东西（它一直
 * 在避免说关于集群的假话）。
 *
 * 所以 `pods` 是**调用方从快照里拿到的真实 Pod 列表**：只链接模型确实
 * 可能读到的那几个名字，其它一律不动。匹配不到就还是普通文本。
 */
import { computed, defineComponent, h, type PropType, type VNode } from 'vue'
import { RouterLink } from 'vue-router'
import { parseMarkdown, type Block, type InlineNode } from '@/utils/markdown'
import { findCitation, indexExcerpt } from '@/domain/services/aiCitations'

const props = withDefaults(defineProps<{
  text: string
  /** 可以被链接的 Pod：`namespace/name`，来自发给模型的同一份快照。 */
  pods?: readonly string[]
  /**
   * 发给模型的那份日志片段（analyze 模式）。
   *
   *给了它，答案里逐字引用的日志行就能标出「发出去的第 N 行」—— 读者点一下
   * 跳到日志面板的那一行。DESIGN.md 的产品人格是可验证（“读者要能复制这些
   * 串去敲 kubectl”），而 AI 答案此前是全界面唯一不可验证的表面。
   *
   * ask 模式不给：那里的上下文是集群快照，不是日志行，没有行号可给。
   */
  excerpt?: string
}>(), {
  pods: () => [],
  excerpt: '',
})

/**
 * 读者点了某一条引用的角标。
 *
 * 带的是**发出去的那一行的原文**（不是行号）：行号只对这份片段有意义，而
 * 日志面板未必还持有同一份缓冲（读者可能已经滚动过、SSE 又推了新行）——
 * 原文能在当前缓冲里重新定位，行号不能。
 */
const emit = defineEmits<{
  cite: [text: string]
}>()

const blocks = computed(() => parseMarkdown(props.text))

/** 片段的行索引；没有片段时是 null（findCitation 会直接返回 null）。 */
const excerptIndex = computed(() =>
  props.excerpt ? indexExcerpt(props.excerpt) : null,
)

/**
 * 剥掉模型给引用行加的列表前缀。
 *
 * 后端 prompt 的模板是 `- {line}`（`app/infrastructure/ai/prompts/templates.py`），
 * 实测模型逐字照办：代码块里每一行都以 `- ` 开头。而 `findCitation` 只做**整行
 * 精确相等**（猜错的代价是一个指向错误行的「证据」），所以不剥掉就永远匹配不上。
 *
 * 只剥 `-` / `*` / `+` / `1.` / `1)` 这几种**列表**标记，且要求后面跟空白 ——
 * 日志行本身以 `-` 开头是可能的（负数、`--flag`），而那些后面不跟空白。
 * 剥不掉就原样返回：宁可不给角标，也不改读者看到的文本。
 */
function stripListMark(line: string): string {
  const m = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/)
  return m ? m[1]! : line
}

/**
 * 一个逐字引用的片段 → 「第 N 行」的角标。
 *
 * 匹配不上就返回 null，答案照常显示 —— 不给一个猜错的证据（见 aiCitations.ts
 * 里为什么只认整行精确相等）。
 *
 * **它是一个按钮，不是 span。** 之前是一个带 `title` 的 `span`：读者能看见
 * 「L42」，却没有任何办法到那一行去 —— 引用因此只是一个提示，不是证据。
 * 而这个产品里读者要做的事正是「看着 AI 说的这句话，去日志里确认它」。
 *
 * 字号从 10px 抬到 `text-xs`（12px）：DESIGN.md 的底线是「中文不使用 12px
 * 以下的字号」，而它变成按钮之后还要能点 —— 12px 是这一档的下限，也是可点
 * 目标的合理起点（`.touch-target` 负责把它扩到 44px 高）。
 */
function citationBadge(value: string): VNode | null {
  const c = findCitation(value, excerptIndex.value)
  if (!c) return null
  return h('button', {
    type: 'button',
    class: 'ml-1.5 inline-flex items-center rounded-sm border border-border bg-muted px-1 text-xs font-mono text-muted-foreground align-middle select-none transition-colors ease-app dur-fast hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background touch-target',
    title: `发给模型的第 ${c.line} 行`,
    'aria-label': `跳到日志里这一行（发给模型的第 ${c.line} 行）`,
    onClick: () => emit('cite', c.text),
  }, `L${c.line}`)
}

/**
 * 哪些名字可以变成链接。
 *
 * 两个键：`ns/name` 整串，和裸 `name`。后者只在**不会歧义**时才收 ——
 * 两个不同 namespace 里有同名 Pod 的话，裸名不知道该去哪，就不收
 * （宁可少一个链接，不能给一个点错的）。
 */
const linkable = computed(() => {
  const byName = new Map<string, string | null>()
  for (const ref of props.pods) {
    const slash = ref.lastIndexOf('/')
    const ns = slash > 0 ? ref.slice(0, slash) : ''
    const name = slash > 0 ? ref.slice(slash + 1) : ref
    if (!name) continue
    // 已有同名且指向不同 namespace → 歧义，标记为不可链接。
    const prev = byName.get(name)
    byName.set(name, prev === undefined || prev === ns ? ns : null)
  }
  const out = new Map<string, { namespace: string; name: string }>()
  for (const ref of props.pods) {
    const slash = ref.lastIndexOf('/')
    const ns = slash > 0 ? ref.slice(0, slash) : ''
    const name = slash > 0 ? ref.slice(slash + 1) : ref
    if (!name) continue
    out.set(ref, { namespace: ns, name })
    if (byName.get(name) === ns && ns) out.set(name, { namespace: ns, name })
  }
  return out
})

/**
 * 把一段纯文本拆成「文本 / 链接」序列。
 *
 * 只匹配 `linkable` 里有的名字，而且按**长的优先**（`ns/name` 先于裸
 * `name`，否则 `default/nginx` 会被拆成 `default/` + 链接 `nginx`）。
 * 大小写敏感：K8s 名字是区分大小写的，而模型原样照抄快照。
 */
function linkify(value: string): VNode[] {
  if (linkable.value.size === 0 || !value) return [h('span', value)]
  const keys = [...linkable.value.keys()].sort((a, b) => b.length - a.length)
  const escaped = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`(${escaped.join('|')})`, 'g')
  const out: VNode[] = []
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(value)) !== null) {
    // `m` 在下一次 exec 之后就是 null，而 RouterLink 的默认插槽是**惰性**
    // 求值的（渲染时才调）—— 直接在里面用 `m![0]` 会读到 null。
    // 所以先把它拷出来。
    const matched = m[0]
    const target = linkable.value.get(matched)!
    if (m.index > last) out.push(h('span', value.slice(last, m.index)))
    out.push(h(
      RouterLink,
      {
        to: { name: 'pod-detail', params: { namespace: target.namespace, name: target.name } },
        class: 'font-mono text-info underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm',
      },
      () => matched,
    ))
    last = m.index + matched.length
  }
  if (last < value.length) out.push(h('span', value.slice(last)))
  return out
}

function renderInline(nodes: InlineNode[]): VNode[] {
  return nodes.map((node, i) => {
    switch (node.type) {
      case 'text':
        // 纯文本节点是唯一可能被链接化的地方。模型自己写的 markdown 链接
        // （下面的 'link' 分支）照旧按它给的 href 走。
        return h('span', linkify(node.value))
      case 'strong':
        return h('strong', { class: 'font-semibold text-foreground' }, renderInline(node.children))
      case 'em':
        return h('em', { class: 'italic' }, renderInline(node.children))
      case 'code':
        // 反引号里的名字是最常见的写法（`default/nginx`），而读者最想点的
        // 也是它。链接化不改变它的等宽外观。
        return h('code', {
          class: 'font-mono text-[0.92em] bg-muted border border-border rounded-sm px-1 py-0.5 text-foreground',
        }, [...linkify(node.value), ...(citationBadge(node.value) ? [citationBadge(node.value)!] : [])])
      case 'link':
        return h('a', {
          class: 'text-info underline underline-offset-2 hover:opacity-80',
          href: node.href,
          target: '_blank',
          rel: 'noopener noreferrer',
        }, renderInline(node.children))
    }
  })
}

/** Inline nodes, as a component so both block levels can use it. */
const Inline = defineComponent({
  name: 'MarkdownInline',
  props: { nodes: { type: Array as PropType<InlineNode[]>, required: true } },
  setup(p) {
    return () => h('span', renderInline(p.nodes))
  },
})

function renderBlock(block: Block): VNode {
  switch (block.type) {
    case 'p':
      return h('p', { class: 'mb-2 last:mb-0 whitespace-pre-line' }, [h(Inline, { nodes: block.children })])
    case 'heading':
      return h(
        block.level <= 2 ? 'h3' : 'h4',
        { class: 'font-semibold text-foreground mt-3 mb-1.5 first:mt-0' },
        [h(Inline, { nodes: block.children })],
      )
    case 'list':
      return h(
        block.ordered ? 'ol' : 'ul',
        { class: block.ordered ? 'list-decimal pl-5 space-y-1 mb-2' : 'list-disc pl-5 space-y-1 mb-2' },
        block.items.map((item) => h('li', [h(Inline, { nodes: item })])),
      )
    case 'code':
      // 逐行渲染，而不是整块一个 text node。
      //
      // **真实集群走查发现的缺陷：** 模型按 prompt 的模板把逐字引用放在
      // ```text 代码块里（实测 `zhiman38_27b` 的答案有 2 个 pre、210 处可匹配
      // 行），而角标只挂在**行内** `code` 上 —— 代码块走的是这条分支，于是一个
      // 角标都不出现。读者看得见模型引用的日志行，却点不到那一行：这个功能在
      // 真实场景下从未兑现。
      //
      // `whitespace-pre` 保留：每行仍然是一个 block，行尾的角标不会破坏等宽
      // 对齐（角标在行末，不在行首）。
      return h('pre', {
        class: 'my-2 bg-muted border border-border rounded-md p-3 overflow-x-auto text-xs font-mono text-foreground whitespace-pre',
      }, [
        h('code', block.code.split('\n').flatMap((line, i) => {
          // 模型给的模板是 `- {line}`，所以剥掉列表前缀再匹配（见 stripListMark）。
          // 匹配用的始终是**剥完之后**的那一行 —— 带出去的也必须是它，否则
          // `revealLine` 在缓冲里找不到（它按整行精确相等找）。
          const badge = citationBadge(stripListMark(line))
          const row: VNode[] = [h('span', line)]
          if (badge) row.push(badge)
          // 行与行之间补回换行：现在每行是独立元素，`whitespace-pre` 管不到元素
          // 之间。空行也要占一行，否则代码块的空行会消失。
          if (i > 0) row.unshift(h('span', '\n'))
          return row
        })),
      ])
    case 'quote':
      return h('blockquote', {
        class: 'my-2 border-l-2 border-border pl-3 text-muted-foreground',
      }, [h(Inline, { nodes: block.children })])
    case 'rule':
      return h('hr', { class: 'my-3 border-border' })
  }
}

/** The whole answer. */
const Body = defineComponent({
  name: 'MarkdownBody',
  props: { blocks: { type: Array as PropType<Block[]>, required: true } },
  setup(p) {
    return () => h('div', { class: 'text-sm text-foreground' }, p.blocks.map(renderBlock))
  },
})
</script>

<template>
  <Body :blocks="blocks" />
</template>
