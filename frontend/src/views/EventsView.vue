<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch, type ComponentPublicInstance } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useEventListener } from '@vueuse/core'
import { RefreshCw, ChevronDown, ChevronRight, Layers, Search, X } from '@lucide/vue'
import { eventsApi } from '@/api/endpoints'
import { useClusterStore } from '@/stores/cluster'
import { useResource } from '@/composables/useResource'
import { useRelativeTime } from '@/composables/useRelativeTime'
import { useDebouncer } from '@/composables/useDebouncer'
import PageHeader from '@/components/common/PageHeader.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import LoadingState from '@/components/common/LoadingState.vue'
import ErrorState from '@/components/common/ErrorState.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import PermissionDenied from '@/components/common/PermissionDenied.vue'
import ReasonChip from '@/components/common/ReasonChip.vue'
import { cn, formatNumber } from '@/lib/utils'
import { isAllNamespaces } from '@/utils/namespace'
import { readJson, removeItem, writeJson } from '@/lib/safeStorage'
import dayjs from '@/utils/dayjs'
import type { EventOut } from '@/api/types'

const { formatRel } = useRelativeTime()

const route = useRoute()
const router = useRouter()
const cluster = useClusterStore()
const { t } = useI18n()
const expanded = ref<Set<string>>(new Set())

function toggleExpand(name: string) {
  const next = new Set(expanded.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  expanded.value = next
}

/**
 * 事件能跳到哪里去。
 *
 * Pod 事件跳 Pod 详情页；Node 事件跳 Pod 列表并按节点名筛（见下）。其它种类
 * （Job、Deployment…）在这个产品里没有对应页面 —— 那就不给它们一个假链接，
 * 让读者点进一个查不到东西的地方。
 */
function routeFor(kind: string, namespace: string, name: string): { name: string; params?: Record<string, string>; query?: Record<string, string> } | null {
  if (kind === 'Pod') return { name: 'pod-detail', params: { namespace, name } }
  // 节点事件跳 Pod 列表并按节点名筛：后端的 Pod 搜索覆盖 node 字段
  // （adapter.py: `q in p.node.lower()`），所以这是一个真链接。
  // 以前跳的是未筛选的 /nodes —— 点进去看不到是哪个节点出的事。
  if (kind === 'Node') return { name: 'pods', query: { search: name } }
  return null
}

// Ponytail: 用 useResource 取代手写 onMounted+watch+loading+error 三件套。
// 这是 senior-engineer audit 里 #1 的样板重构。
//
// cacheKey 启用本地快照：断网后这一页以前什么都不说，读者会把自己看到的那
// 一版当成现在的真相。键里带集群 + 命名空间 —— 少了维度就会串。
const { data: events, loading, error, errorStatus, errorPermission, stale, reload: load } = useResource<EventOut[]>(
  () => eventsApi.list({
    cluster: cluster.activeCluster,
    namespace: cluster.activeNamespace,
    // 后端上限是 1000（events.py: le=1000）。要更多得改后端，而状态栏已经
    // 如实写着「仅显示最近 N 条」—— 先把上限用满。
    limit: 1000,
  }),
  {
    // cluster/namespace 任一变化就重拉
    watch: () => [cluster.activeCluster, cluster.activeNamespace],
    skip: () => !cluster.activeCluster,
    cacheKey: () => `events:${cluster.activeCluster}:${cluster.activeNamespace || '_all'}`,
    // 空数组也算「有数据」：「集群里真的没有事件」是一个事实，断网时也应该
    // 看得见，而不是显示成「加载失败」。
    hasData: () => true,
  },
)

/**
 * 没权限读事件列表，是一种状态，不是「这里是空的」。
 *
 * 「0 / 0 个事件」是关于集群的**假事实**——它会让值班的人以为这个集群
 * 真的没有事件，转头去做别的检查。所以副标题也不能那么写。
 */
const permissionDenied = computed(() => errorStatus.value === 403)

/**
 * 事件搜索词（`?q=`）。
 *
 * 这一页以前只能按类型筛（全部 / Warning / Normal），而一次拉回来最多 1000
 * 条 —— 读者想找「那个 ImagePullBackOff 的 Pod」，只能 Ctrl+F 或者滚。
 *
 * 搜的是读者真正会想到的四个字段：reason、message、involved_name（折叠后
 * 是 `names` 里的每一个）、involved_kind。namespace 不搜：它有专门的顶栏
 * 选择器，搜它只会让同一个词在两种语义下撞车。
 *
 * 进 URL：和其它视图状态同一个理由 —— 搜到一条告警、复制链接给同事，他
 * 看到的得是同一个搜索结果。
 */
const searchQuery = computed<string>({
  get() {
    return (route.query.q as string) || ''
  },
  set(v) {
    const newQuery = { ...route.query }
    if (v) newQuery.q = v
    else delete newQuery.q
    router.replace({ query: newQuery })
  },
})

/**
 * 搜索词生效的那一份 —— 和日志面板的 `appliedSearch` 同一个形状：输入框逐
 * 字符立即回显，而 1000 条 × 4 字段的 `toLowerCase().includes()` 跟着 150ms
 * 后的这个词走。
 *
 * 清空立即生效：读者按 X 是「现在就要全量」，等 150ms 只会像卡住了。
 */
const appliedSearch = ref('')
/**
 * maxWait：读者持续输入时纯 debounce 会让结果永远不更新 —— 输入框里是新词，
 * 屏幕上还是旧结果。
 */
const searchDebouncer = useDebouncer({ wait: 150, maxWait: 800 })
watch(searchQuery, (v) => {
  if (v === '') {
    searchDebouncer.cancel()
    appliedSearch.value = ''
    return
  }
  searchDebouncer.schedule(() => { appliedSearch.value = v })
}, { immediate: true })

/** 搜索命中哪些事件：reason / message / 涉及的每一个对象名 / 对象种类。 */
function eventMatchesQuery(e: EventOut, q: string): boolean {
  if (e.reason.toLowerCase().includes(q)) return true
  if (e.message.toLowerCase().includes(q)) return true
  if (e.involved_name.toLowerCase().includes(q)) return true
  if (e.involved_kind.toLowerCase().includes(q)) return true
  return false
}

const filtered = computed(() => {
  let list = events.value ?? []
  if (typeFilter.value !== 'all') list = list.filter(e => e.type === typeFilter.value)
  const q = appliedSearch.value.trim().toLowerCase()
  if (q) list = list.filter(e => eventMatchesQuery(e, q))
  return list
})

/**
 * 同一件事发生在多个对象上 → 折成一行。
 *
 * 真实集群一次拉 500 条，里面有一整串是「FindingPod / Couldn't find target
 * pod pg-main-2」在 6 个 pg-main-daily-* 上各来一遍：message 一字不差，只有
 * involved_name 和 count 不同。读者要的是「这件事涉及 6 个 Pod、重复了多少
 * 次」，不是把同一句话读 6 遍。
 *
 * 折叠键 = type + reason + namespace + involved_kind + message。任何一项不同
 * 就是另一件事，不折 —— 宁可少折一行，也不能把两件事并成一件。
 */
interface EventGroup {
  key: string
  type: string
  reason: string
  message: string
  namespace: string
  involved_kind: string
  names: string[]
  count: number
  last_seen: string | null
}

const groups = computed<EventGroup[]>(() => {
  const map = new Map<string, EventGroup>()
  for (const e of filtered.value) {
    const key = [e.type, e.reason, e.namespace, e.involved_kind, e.message].join('\u0000')
    const g = map.get(key)
    if (g) {
      g.names.push(e.involved_name)
      g.count += e.count
      if (e.last_seen && (!g.last_seen || e.last_seen > g.last_seen)) g.last_seen = e.last_seen
    } else {
      map.set(key, {
        key,
        type: e.type,
        reason: e.reason,
        message: e.message,
        namespace: e.namespace,
        involved_kind: e.involved_kind,
        names: [e.involved_name],
        count: e.count,
        last_seen: e.last_seen ?? null,
      })
    }
  }
  return [...map.values()]
})

/**
 * 一组只有一个目标时才有「查看详情」：多个目标时那个链接不知道该去哪，
 * 给一个假承诺不如不给。多目标的那几行，每个 Pod 名自己就是链接。
 */
function groupTarget(g: EventGroup) {
  return g.names.length === 1 ? routeFor(g.involved_kind, g.namespace, g.names[0]) : null
}

/** 多目标那一行里前三个名字，附带各自能去的地方（没有页面的种类 to 是 null）。 */
function groupLinks(g: EventGroup) {
  return g.names.slice(0, 3).map((n) => ({
    name: n,
    to: routeFor(g.involved_kind, g.namespace, n),
  }))
}

/**
 * 每个类型档位里有多少条。
 *
 * 数的是**当前搜索词之内**的条数，不是全部。搜索开着时芯片写着
 * 「Warning 25」而列表里只有 2 行，就是两块面板各说一件事 —— 而芯片的整个
 * 作用是「点了会看到几行」。
 *
 * 「全部」那一枚同理：搜不到时它得是 0，而不是 831。
 */
const countByType = computed<Record<string, number>>(() => {
  const c: Record<string, number> = { Warning: 0, Normal: 0 }
  const q = appliedSearch.value.trim().toLowerCase()
  for (const e of events.value ?? []) {
    if (!(e.type in c)) continue
    if (q && !eventMatchesQuery(e, q)) continue
    c[e.type]++
  }
  return c
})

/** 「全部」芯片的计数 —— 和上面同一个口径（搜索之内）。 */
const searchedTotal = computed(() => countByType.value.Warning + countByType.value.Normal)

/** 这一页一共拉回来多少条 —— 副标题的「共 M」用，不受搜索影响。 */
const totalEvents = computed(() => events.value?.length ?? 0)

// ponytail: 用 computed + setter 让 typeFilter 跟 URL query 双向同步
// (Dashboard ?type=Warning 跳转场景)，避免双向 watch 写错循环。
// set 时正确删除 key 而不是写 undefined —— Vue Router 4 把 undefined
// 当成字符串 'undefined' 保留在 URL 上，会让 refresh 后读到错值。
const VALID_TYPES = new Set(['Warning', 'Normal'])

// ponytail: 没有显式选择时，有告警就先给告警。
//
// 真实集群上一次拉回来 500 条事件，其中 498 条 Normal（Pod 调度完了、
// Job 跑完了、镜像拉下来了），2 条 Warning。默认筛「全部」的话，那 2 条
// 告警排在第 400 行往下 —— 一页 25 行，读者翻到第二页才可能看见，
// 而他点进 Events 页的原因就是「有没有出事」。
//
// 规则要说清楚，所以它不是「总是默认 Warning」：没有告警的时候默认仍是
// 全部（一页空白比一页噪声更糟）；URL 里带了 ?type= 的永远听 URL 的
// （侧边栏徽标跳过来时带的就是这个参数）。
//
// 手动选「全部」会写成 ?type=all，而不是把参数删掉 —— 删掉的话这个
// 默认值又会把人按回 Warning，「全部」这一档就永远点不动了。
/**
 * 整个列表里有没有告警 —— 决定没有 `?type=` 时的默认档位。
 *
 * 必须数**全部**事件，不能用 `countByType`（那个数的是搜索词之内的）：否则
 * 读者搜一个没有告警的词，默认档位会被悄悄翻成「全部」，而他搜完之后看到的
 * 筛选状态和他搜之前不一样。搜索改变的是「看到哪几行」，不是「默认看哪个
 * 档位」。
 */
const hasWarnings = computed(() => (events.value ?? []).some((e) => e.type === 'Warning'))

/**
 * 最近 5 分钟的告警数 —— 和侧边栏徽标**同一个口径**。
 *
 * 实测（真实集群）：徽标 7（最近 5 分钟），而这一页写 8（831 条里的
 * Warning）。两个数字在同一屏上都说得通，读者只能猜哪个是真的。
 *
 * 不改这一页的默认筛选去迁就徽标：那会把 22 条告警里的 14 条藏起来
 * （BackOff / FailedScheduling / Unhealthy，20 分钟前的）—— 对一个值班工具
 * 来说，20 分钟前的 FailedScheduling 仍然要人看。
 *
 * 所以两个数都说出来：这一行是「全部 Warning」，旁边补一句「其中最近 5 分钟
 * N 条」—— 读者在徽标上看到的那个数字，在这页上找得到。
 */
const RECENT_WINDOW_MIN = 5
const recentWarnings = computed(() => {
  const cutoff = dayjs().subtract(RECENT_WINDOW_MIN, 'minute')
  let n = 0
  for (const e of events.value ?? []) {
    if (e.type === 'Warning' && e.last_seen && dayjs(e.last_seen).isAfter(cutoff)) n++
  }
  return n
})

const typeFilter = computed<'all' | 'Warning' | 'Normal'>({
  get() {
    const v = route.query.type as string | undefined
    if (v === 'all') return 'all'
    if (v && VALID_TYPES.has(v)) return v as 'Warning' | 'Normal'
    // 缺省档位由当前数据决定（见上面那段注释）。复核过一轮：它不会让分享链接
    // 失效 —— 作者看到 Warning 是因为**当时有告警**，同事打开时告警还在就同样
    // 看到 Warning，告警被 ttl 清掉了就看到全部，而那正是对的（已经没有告警
    // 可看）。改成固定 `all` 反而会把那 2 条告警埋回第 400 行。
    return hasWarnings.value ? 'Warning' : 'all'
  },
  set(v) {
    router.replace({ query: { ...route.query, type: v } })
  },
})

// ponytail: 消息按行截断，不按字数截断。
// 之前是「160 个字符就砍掉」—— 160 对英文够用（两行），对中文只够一句
// 话，而且砍在句子中间。现在折叠时用 line-clamp-3 砍在第三行的行尾。
//
// 什么时候显示「展开」按钮？按字数猜不准：中文一行约 78 字，英文一行
// 约 150 字符，宽度还随视口变。所以直接量 —— 折叠状态下 scrollHeight
// 大于 clientHeight 就是真的被截断了。
const overflows = ref<Set<string>>(new Set())
const msgEls = new Map<string, HTMLElement>()
let resizeFrame: number | null = null

/**
 * 哪些行在视口附近（可测量）。
 *
 * `measureOverflow()` 原本遍历 `msgEls` 的**全部**条目，每个都读
 * `scrollHeight` / `clientHeight` —— 每读一次就是一次强制同步重排。选「全部」
 * 时这一页有 1000 条（后端上限），于是拖一下窗口就是 1000 次强制重排。
 *
 * `content-visibility: auto` 看起来是标准答案，但在这里是**错的**：跳过布局
 * 的行 `scrollHeight` 读出 0，「展开」按钮会凭空消失 —— 而那正是读者要找的
 * 入口。（Pod 表格能用它，是因为那里的 `measureOverflow` 只量容器自己的
 * `scrollWidth`，不量行。）
 *
 * 所以改为只量视口附近的行：IntersectionObserver 带一屏的 rootMargin 维护
 * 这个集合，滚进来时补量，滚出去的不再参与。行数是 1000 还是 10000 都不影响
 * 单次重排的次数。
 *
 * **初始必须量一次，不能只靠 observer 的回调**：
 *   - 回调是异步的，首帧量不到；
 *   - happy-dom 有 IntersectionObserver 但**永不触发回调**（实测 `fired = 0`），
 *     只靠回调的话整页的「展开」按钮在测试里全部消失 —— 而这正是唯一能
 *     回归验证截断逻辑的环境。
 *
 * 所以分两层：注册时量一次（保证任何环境下首屏都是对的），之后 observer
 * 负责把滚进来的行加进集合。observer 从头到尾只会**加**，所以一个坏掉的
 * observer 只会让远处的行少量一次，不会让任何按钮消失。
 */
const nearViewport = new Set<string>()
let io: IntersectionObserver | null = null

function observeMsgEl(name: string, el: HTMLElement): void {
  msgEls.set(name, el)
  // 注册即视为「在视口附近」：observer 是异步的，首帧量不到，而且它可能
  // 根本不触发（见 nearViewport 的注释）。它之后只会把**更多**的行加进来。
  nearViewport.add(name)
  // 重新挂载（切回这个路由、或 v-for 重排）时先解绑旧的，否则同一个名字
  // 会留两个观察目标。
  io?.unobserve(el)
  io?.observe(el)
}

function forgetMsgEl(name: string): void {
  const el = msgEls.get(name)
  if (el) io?.unobserve(el)
  msgEls.delete(name)
  nearViewport.delete(name)
}

function setMsgEl(name: string) {
  return (el: Element | ComponentPublicInstance | null) => {
    if (el instanceof HTMLElement) observeMsgEl(name, el)
    else forgetMsgEl(name)
  }
}

function measureOverflow() {
  const next = new Set<string>()
  // 只量视口附近的行（见 nearViewport）。但已知的「有展开按钮」要留
  // 着 —— 滚出去的那一行在滚回来之前不会被重新量，而 `overflows` 是
  // 驱动按钮的唯一状态。
  for (const [name] of msgEls) {
    if (!nearViewport.has(name)) {
      if (overflows.value.has(name)) next.add(name)
      continue
    }
    const el = msgEls.get(name)
    if (!el) continue
    // An expanded message has no clamp, so it measures as "not
    // overflowing" — but it is exactly the ones that overflowed. Keep
    // them, or collapsing one would drop its own "expand" button and
    // strand the rest of the message.
    if (expanded.value.has(name)) {
      next.add(name)
      continue
    }
    if (el.scrollHeight > el.clientHeight + 1) next.add(name)
  }
  overflows.value = next
}

// groups 变化（重新拉取、切筛选）时量一次。
watch(groups, () => nextTick(measureOverflow))
// The clamp comes back when a message collapses, so the button has to be
// re-measured then too.
watch(expanded, () => nextTick(measureOverflow))
// 视口变了，三行的容量也变了，截断状态要重新量。rAF 把一次拖拽窗口里的
// 几百次强制重排压成一帧一次。
useEventListener(window, 'resize', () => {
  if (resizeFrame) cancelAnimationFrame(resizeFrame)
  resizeFrame = requestAnimationFrame(() => nextTick(measureOverflow))
})

// IntersectionObserver：维护 nearViewport（见上面）。
// ── 滚动位置记忆 ────────────────────────────────────────────────────────
//
// 事件页以前完全不做这件事：1000 条事件滚到第 800 行找到一条告警，点进 Pod
// 详情看完再回来 —— 回到顶部，刚找到的那条丢了。而这是读者来这一页唯一的
// 理由（“有没有出事”）。
//
// 存的是**行的身份**（`g.key` = type + reason + namespace + kind + message）加
// 它离视口顶的距离，不是像素。事件是重新拉的，重新拉回来的列表可能少几条
// （告警被 ttl 清掉了）、多几条 —— 像素值只会落在另一行上，而身份能把读者
// 送回同一条。日志面板用的是同一套思路。
//
// 键里带集群 / 命名空间 / 筛选：不同视图的阅读位置互不相干。
const SCROLL_KEY = computed(() =>
  // 搜索词**不进**键：它在键里时每敲一个字符就换一次键，一次搜索把整个
  // 视图的位置记忆全丢；而搜索词的键下面的问题是同一个视图吗？不是 ——
  // 读者搜到一条告警滚下去看，他回来时要的正是那个位置。
  `culprit:events-scroll:${cluster.activeCluster ?? ''}:${cluster.activeNamespace}:${typeFilter.value}`,
)

interface ScrollMemory {
  key: string
  offset: number
}

let scrollSaveRaf = 0
/**
 * 恢复进行中时不写记忆。
 *
 * 恢复本身是一次 `scrollTo`，它会发 `scroll` 事件 —— 而那个事件的处理器
 * 就是保存。不挡住的话，一次恢复会立刻把“还没落到位”的位置写回去，而那
 * 个位置正是浏览器跳之前的那一帧。
 */
let restoring = false

function saveScrollMemory(): void {
  if (scrollSaveRaf || restoring) return
  scrollSaveRaf = requestAnimationFrame(() => {
    scrollSaveRaf = 0
    // 顶部不是一个值得恢复的位置（而一个陈旧的 3000px 会让下次进入直接
    // 落在中间），所以不存。
    if (window.scrollY <= 0) {
      removeItem('session', SCROLL_KEY.value)
      return
    }
    // 找视口顶落在哪一行里。
    const rows = document.querySelectorAll<HTMLElement>('[data-event-key]')
    for (const row of rows) {
      const r = row.getBoundingClientRect()
      if (r.bottom > 0) {
        writeJson('session', SCROLL_KEY.value, {
          key: row.dataset.eventKey,
          offset: Math.round(-r.top),
        })
        return
      }
    }
  })
}

/**
 * 把读者送回他离开时看的那一行。
 *
 * 列表是异步到的（`useResource`），所以要等 `groups` 真的渲染出来；行数
 * 不够时 `getBoundingClientRect` 读到的就是 0，于是重试一次。
 */
function restoreScrollMemory(attempt = 0): void {
  const mem = readJson<Partial<ScrollMemory> | null>('session', SCROLL_KEY.value, null)
  if (typeof mem?.key !== 'string' || typeof mem?.offset !== 'number') return
  // 逐行比对，而不是 `[data-event-key="${CSS.escape(key)}"]`：那些 key 里带
  // NUL 分隔符，而 happy-dom 的 CSS.escape 生成的转义选择器匹配不到它们（实测
  // key 字符级相等但 querySelector 返回 null）。逐行比对在哪个环境里都对。
  let row: HTMLElement | null = null
  for (const el of document.querySelectorAll<HTMLElement>('[data-event-key]')) {
    if (el.dataset.eventKey === mem.key) { row = el; break }
  }
  if (!row) {
    // 那条事件已经不在了（被 ttl 清掉、或者换了筛选）—— 没有可回去的地方。
    // 不重试，也不动滚动位置：读者现在看到的顶部就是答案。
    if (attempt === 0) nextTick(() => restoreScrollMemory(1))
    return
  }
  const top = row.getBoundingClientRect().top + window.scrollY - mem.offset
  restoring = true
  window.scrollTo({ top: Math.max(0, top), behavior: 'instant' as ScrollBehavior })
  // instant 滚动在同一帧内完成；下一个 rAF 之后才允许再写记忆。
  requestAnimationFrame(() => { restoring = false })
}

useEventListener(window, 'scroll', saveScrollMemory, { passive: true })

// rootMargin 给一屏余量 —— 行滚进视口之前就量好，读者不会看到「展开」
// 按钮晚一拍才出现。
onMounted(() => {
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(
    (entries) => {
      let added = false
      for (const e of entries) {
        const name = (e.target as HTMLElement).dataset.msgKey
        if (!name || !e.isIntersecting) continue
        // 只加不删（见 nearViewport）：一个不触发回调的 observer（happy-dom
        // 就是）只会让行少一次测量，不会让按钮消失。
        if (!nearViewport.has(name)) {
          nearViewport.add(name)
          added = true
        }
      }
      // 刚进视口的行还没量过。
      if (added) nextTick(measureOverflow)
    },
    { rootMargin: '100% 0px' },
  )
  // mount 之后才挂上的行由 observeMsgEl 接管；已经注册的补观察一次。
  for (const el of msgEls.values()) io.observe(el)
  }
})

onUnmounted(() => {
  io?.disconnect()
  io = null
  msgEls.clear()
  nearViewport.clear()
  if (scrollSaveRaf) {
    cancelAnimationFrame(scrollSaveRaf)
    scrollSaveRaf = 0
  }
})

// 列表是异步到的，所以恢复要挂在它真的渲染出来的那一刻，而不是 onMounted
// —— 那时 rows 还是空的。
//
// **只恢复一次**（第一次有数据时）。之后 `groups` 还会因为手动刷新而变，
// 那时候读者已经在这一页上滚动过了，再把他送回“刚进来时的那一行”就是
// 抢他的滚动位置。刷新时浏览器本来就保留 scrollY。
let restoredOnce = false
watch(groups, () => {
  if (restoredOnce || groups.value.length === 0) return
  restoredOnce = true
  nextTick(() => restoreScrollMemory())
}, { immediate: true })
</script>

<template>
  <!--
    ponytail: 标题里那个 context 名去掉了。

    原来是「Events · kubernetes-admin@kubernetes」。整个应用只有这一页
    把 context 名写进标题 —— 别的页都没有，所以它既不是规则，也不是
    刻意的强调，就是漏了。而且它说的是同一个事实的第二遍：顶栏那个
    组合框就写着当前 context，距离 40 像素。

    顶栏是它的位置 —— 那里是「我现在连的是哪个集群」这个问题的答案，
    换集群的动作也在那里。标题只回答「这是哪一页」。
  -->
  <PageHeader
    :title="t('route.events')"
    :subtitle="permissionDenied
      ? t('events.subtitleDenied')
      : t('events.subtitle', {
          namespace: isAllNamespaces(cluster.activeNamespace)
            ? t('namespace.all')
            : cluster.activeNamespace,
          filtered: filtered.length,
          total: totalEvents,
        })"
  >
    <template #actions>
      <!--
        刷新失败 + 屏幕上还有事件时，不换成错误页：旧数据仍然有价值，只需要
        标清它有多旧。
      -->
      <span
        v-if="stale.visible()"
        class="text-xs text-warning"
        role="status"
        aria-live="polite"
      >{{ stale.failure() }} · {{ stale.age() }}</span>
      <Button variant="outline" size="sm" @click="load" :loading="loading" :aria-label="t('events.refresh')">
        <template #icon>
          <RefreshCw :size="14" :stroke-width="1.75" />
        </template>
      </Button>
    </template>
    <template #extra>
      <!--
        这是三个过滤按钮，不是标签页。

        之前它们挂着 role="tablist" / role="tab" / aria-selected，可是
        下面没有 role="tabpanel"，也没有 aria-controls —— 读屏因此
        承诺了方向键导航和面板关联，而实际一个都没有。过滤按钮正确的
        角色是 aria-pressed 的切换按钮（日志面板的 severity 芯片一直
        这么写）。说谎的语义比没有语义更糟：读屏用户会以为能用方向键
        在三个过滤器之间跳。
      -->
      <!-- 没权限读的时候不显示这排筛选：每个数字都从一份没读到的数据
           算出来，「告警 Warning 0」读起来就是「没有告警」——那是假的。 -->
      <div
        v-if="!permissionDenied"
        class="flex flex-wrap items-center gap-1.5 mt-3"
        role="group"
        :aria-label="t('events.filterByType')"
      >
        <button
          v-for="tab in ['all', 'Warning', 'Normal'] as const"
          :key="tab"
          type="button"
          :aria-pressed="typeFilter === tab"
          @click="typeFilter = tab"
          :class="cn(
            'inline-flex items-center gap-2 h-8 px-3 rounded-md border text-xs font-medium transition-colors ease-app dur-fast',
            // ponytail: 三个 tab 的选中态统一。Warning 之前选中时是琥珀色
            // 填充，Normal 选中时是黑色 —— 用户最该点的过滤器反而比最不该点
            // 的弱。而且琥珀在这个产品里已经定义为「需要处理」，让一个控件
            // 染上它会污染语义。Warning 的身份由常驻的三角图标承担。
            typeFilter === tab
              ? 'bg-foreground text-background dark:bg-accent dark:text-accent-foreground border-foreground dark:border-accent'
              : 'bg-background text-muted-foreground border-border hover:bg-muted/40',
          )"
        >
          <!--
            筛选器用药丸（系统规则），但里面的严重度是格子：三角图标在 12px
            下只是一团黄色，说不清是哪一档。
          -->
          <span
            v-if="tab !== 'all'"
            class="acuity-cell"
            :class="tab === 'Warning' ? 'bg-warning' : 'bg-muted-foreground/40'"
            aria-hidden="true"
          />
          <span>{{ tab === 'all' ? t('events.filterAll') : t(`eventType.${tab}`) }}</span>
          <span :class="cn(
            // ponytail: 选中态的计数徽章用 bg-background/20。
            //
            // 之前是 bg-black/15 —— 而选中态的底是 bg-foreground（亮色下
            // 是 rgb(24,24,27) 的近黑）。15% 的黑落在近黑上，这枚徽章
            // 等于没有：数字还在（它是白字），但芯片的形状没了，看起来
            // 像根本没有徽章。亮色下改成 20% 的白，芯片就有了；暗色下
            // 选中态是近白底，黑 15% 同样成立。
            'tabular-nums text-xs px-1.5 py-0.5 rounded-sm',
            typeFilter === tab ? 'bg-background/20' : 'bg-muted text-muted-foreground',
          )">{{ tab === 'all' ? searchedTotal : countByType[tab] }}</span>
        </button>
        <!--
          搜索框：搜 reason / message / 对象名。
          这一页一次拉回来最多 1000 条，而以前只能按类型筛 —— 想找
          「那个 ImagePullBackOff 的 Pod」只能 Ctrl+F 或者滚。
          放在类型芯片后面、统计小字前面：它是筛选器之一，不是主操作。
        -->
        <div class="relative min-w-[180px] flex-1 max-w-xs">
          <Search :size="14" class="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" :stroke-width="1.75" aria-hidden="true" />
          <Input
            :model-value="searchQuery"
            @update:model-value="(v) => (searchQuery = String(v))"
            :placeholder="t('events.searchPlaceholder')"
            :aria-label="t('events.searchLabel')"
            class="pl-8 pr-8 h-8 text-xs"
          />
          <!-- 24×24 的真实盒子（WCAG 2.5.8），不是裸图标。 -->
          <button
            v-if="searchQuery"
            type="button"
            class="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :aria-label="t('events.clearSearch')"
            @click="searchQuery = ''"
          >
            <X :size="14" :stroke-width="1.75" />
          </button>
        </div>
        <span v-if="events && events.length > 0" class="text-xs text-muted-foreground ml-auto">
          {{ t('events.showingLatest', { count: events.length }) }}
          <!--
            折叠之后屏幕上的行数比事件数少。副标题写的是「7 / 500 个事件」，
            而屏幕上只有 2 行 —— 不说明一下，值班的人会以为事件丢了。
          -->
          <template v-if="groups.length < filtered.length">
            · {{ t('events.folded', { events: filtered.length, rows: groups.length }) }}
          </template>
          <!-- 侧边栏徽标数的是「最近 5 分钟」，这一页列的是全部。两个数在这里
               并排说出来，读者不用猜哪个对。 -->
          <template v-if="countByType.Warning > 0">
            · {{ t('events.recentWarnings', { count: recentWarnings, minutes: RECENT_WINDOW_MIN }) }}
          </template>
        </span>
      </div>
    </template>
  </PageHeader>

  <!-- ponytail: 顶部 namespace 提示，让用户立刻知道当前在看哪个 namespace，
       避免 default (0 events) 被误认为"事件丢了"。点 [所有 namespace] 一键切换。 -->
  <div
    v-if="!isAllNamespaces(cluster.activeNamespace)"
    class="mt-3 flex items-center gap-2 px-3 py-2 rounded-md border border-border bg-muted/40 text-xs text-muted-foreground"
  >
    <Layers :size="14" :stroke-width="1.75" class="shrink-0" aria-hidden="true" />
    <i18n-t keypath="events.nsCurrent" tag="span">
      <template #namespace>
        <span class="font-mono text-foreground">{{ cluster.activeNamespace }}</span>
      </template>
    </i18n-t>
    <button
      type="button"
      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-foreground text-background hover:opacity-90 transition-opacity ease-app dur-fast font-medium"
      @click="cluster.setNamespace('_all')"
    >
      {{ t('namespace.all') }}
    </button>
    <span>{{ t('events.nsAllHint') }}</span>
  </div>

  <LoadingState v-if="loading && totalEvents === 0" />
  <!--
    权限不足是它自己的一种状态：没有重试按钮（重试不会授予权限），
    也不说「0 个事件」——那是关于集群的假事实。
  -->
  <PermissionDenied
    v-else-if="permissionDenied"
    :permission="errorPermission"
    :title="t('events.permissionTitle')"
  />
  <!--
    错误页只在**屏幕上没有事件**时出现。
    有事件的时候刷新失败不换成错误页：旧数据仍然有价值（读者正在看的那一
    屏），而「更新于 3 分钟前」已经是那个失败的诚实信号。
  -->
  <ErrorState
    v-else-if="error && totalEvents === 0"
    :message="error"
    @retry="load"
  />
  <!--
    三种空态要说不同的话。搜索无匹配**不是**「该命名空间下没有事件」——
    后者是关于集群的一句假事实（读者搜「ImagePullBackOff」得到 0 条，面板
    告诉他这个 namespace 没有事件）。所以搜不到有自己的分支，并给出「清空
    搜索」这个出口。
  -->
  <EmptyState
    v-else-if="filtered.length === 0 && appliedSearch"
    :title="t('events.emptySearchTitle')"
    :description="t('events.emptySearchDescription', { query: appliedSearch, total: totalEvents })"
  >
    <template #action>
      <Button variant="outline" size="sm" @click="searchQuery = ''">
        {{ t('events.clearSearch') }}
      </Button>
    </template>
  </EmptyState>
  <EmptyState
    v-else-if="filtered.length === 0"
    :title="typeFilter === 'all' ? t('events.emptyTitle') : t('events.emptyFilteredTitle', { type: t(`eventType.${typeFilter}`) })"
    :description="typeFilter !== 'all'
      ? t('events.emptyFilteredDescription', { type: t(`eventType.${typeFilter}`) })
      : t('events.emptyDescription')"
  >
    <template v-if="typeFilter !== 'all'" #action>
      <Button variant="outline" size="sm" @click="typeFilter = 'all'">
        {{ t('events.viewAll') }}
      </Button>
    </template>
  </EmptyState>

  <!--
    ponytail: 500 条事件是 500 张描边卡片 —— 每张卡自己的边框把一列切成
    500 块，读者扫的是边框不是内容。改成一块板里的分隔线行：和总览的分诊
    板同一种形状（板 + 行），告警的身份由格子 + 暖底承担。
  -->
  <div v-else class="rounded-card border border-border bg-card overflow-hidden divide-y divide-border">
    <!--
      卡片统一为 div：把"展开"按钮塞进 router-link 是非法嵌套交互，
      详情跳转改由 footer 的独立链接承载（Audit §8.3）。

      现在整张卡可点了，做法是「拉长链接」：footer 那个 router-link
      用 ::after 铺满整张卡（它的定位祖先是这张 relative 的卡），
      展开按钮 z-10 浮在上面。于是「点卡片任意处 = 跳到那个 Pod」，
      而 DOM 里仍然只有一个链接、一个按钮 —— 嵌套交互的合法性不受影响。
      之前这条主路径只有右下角一个 12px 的"查看详情 ›"，约 60×16px。
    -->
    <div
      v-for="g in groups"
      :key="g.key"
      :data-event-key="g.key"
      :class="cn(
        'group relative block transition-colors ease-app dur-fast',
        // 告警行留一层极淡的暖底；普通行不再降透明度 —— 487 行 90% 的
        // 不透明度会把整页洗白，而降透明度的正是要读的字。
        g.type === 'Warning'
          ? 'bg-warning/[0.04] hover:bg-warning/[0.08]'
          : 'hover:bg-muted/40',
      )"
    >
      <div class="flex items-start gap-3 px-3 py-2.5">
        <!--
          ponytail: 严重度只有一个指示器 —— 一枚实心格子 + 旁边的词。

          原来是 20px 的三角图标 + 一枚「告警 Warning」胶囊：同一件事说了
          两遍，而两样都不是分诊板世界的格子。格子在一列里读成一条色带，
          图标和胶囊读不成；去掉图标还省掉一列 20px 的缩进。
        -->
        <span
          class="acuity-cell mt-1.5"
          :class="g.type === 'Warning' ? 'bg-warning' : 'bg-muted-foreground/40'"
          aria-hidden="true"
        />
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <span
              :class="cn(
                'text-xs font-medium',
                g.type === 'Warning' ? 'text-warning' : 'text-muted-foreground',
              )"
            >{{ t(`eventType.${g.type}`, g.type) }}</span>
            <!--
              reason 芯片现在自己做一件事：点开术语解释。

              它原来还兼着一个身份：「这张卡可点」的暗示——悬停时边框亮成
              告警色。现在它自己就是一个可点的东西了，再让它暗示整卡可点，
              读者点下去发现是弹层而不是跳转，就是个假承诺。整卡可点的
              暗示交给卡片自己的悬停底色，和 footer 里那个「查看详情 ›」。

              text-foreground：reason 是这张卡上最关键的诊断信息，不能和
              旁边的 namespace 一样暗（芯片系统默认的 neutral 是
              muted-foreground）。字色靠 class 提亮，底色和描边仍走系统。

              context 写进无障碍名称：列表里几十张卡都可能是同一个
              reason，按钮名全一样的话读屏用户没法分辨是哪一条。
            -->
            <ReasonChip
              :term="g.reason"
              :message="g.message"
              :context="`${g.involved_kind}/${g.names[0]}`"
              size="xs"
              tone="neutral"
              class="font-mono text-foreground"
            />
            <span class="text-xs text-muted-foreground">{{ g.namespace }}</span>
            <!--
              涉及的对象：一个就照旧写成 kind/name；多个（折叠行）列出前三个
              名字，每个自己就是链接 —— 整行链接在多目标时不知道该去哪。
            -->
            <span
              v-if="g.names.length === 1"
              class="text-xs text-muted-foreground font-mono"
            >{{ g.involved_kind }}/{{ g.names[0] }}</span>
            <template v-else>
              <template v-for="link in groupLinks(g)" :key="link.name">
                <!--
                  只有真能去的地方才做成链接。Backup / Job 这类对象在这个
                  产品里没有页面 —— 塞进 router-link 会渲染成一个指向当前页
                  的假链接，点下去哪儿也不去。
                -->
                <router-link
                  v-if="link.to"
                  :to="link.to"
                  :aria-label="t('events.viewDetailOf', { name: `${g.involved_kind}/${link.name}` })"
                  class="relative z-10 font-mono text-xs text-muted-foreground underline decoration-muted-foreground/40 underline-offset-2 hover:text-foreground hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm"
                >{{ link.name }}</router-link>
                <span v-else class="font-mono text-xs text-muted-foreground">{{ link.name }}</span>
              </template>
              <span
                v-if="g.names.length > 3"
                class="text-xs text-muted-foreground"
                :title="g.names.join('\n')"
              >{{ t('events.andMore', { count: g.names.length - 3 }) }}</span>
            </template>
          </div>
          <!--
            message 是用户来 events 页真正要读的内容，必须是视觉主角，
            而且要能选中复制 —— 凌晨排查时经常要把上游原文整段粘走。

            所以它抬在整卡覆盖层之上（z-10）：正文上的鼠标按下是选字，
            不是跳转。点击别处（图标 / 芯片 / reason / 空白）才是跳转。
            这是网页本来的规矩：链接负责跳转，文字负责选中。
          -->
          <p
            :ref="setMsgEl(g.key)"
            :data-msg-key="g.key"
            :class="cn(
              'relative z-10 mt-2 text-base leading-snug',
              expanded.has(g.key) ? '' : 'line-clamp-3',
              // 层级靠字重，不靠透明度（DESIGN.md：Don't 用 opacity 做文字层级）。
              // Warning 行是这一页真正要读的，抬到 font-medium；Normal 行保持
              // 正文字重 —— 两者都过 AA。
              g.type === 'Warning' ? 'text-foreground font-medium' : 'text-foreground',
            )"
          >
            {{ g.message }}
          </p>
          <div class="text-xs text-muted-foreground mt-2 flex items-center gap-3">
            <span :title="g.last_seen ?? undefined">{{ formatRel(g.last_seen) }}</span>
            <span v-if="g.count > 1" class="inline-flex items-center gap-1">
              <!--
                次数这里原来是 opacity-60 的次要文字：暗色下 3.2:1，
                低于 AA 的 4.5:1。现在层级靠颜色承担（数字用 foreground，
                单位和乘号用 muted-foreground），不用透明度 —— 透明度
                会把对比度一起拉下去，而「重复了多少次」恰恰是需要
                被读到的那个数。
              -->
              <span aria-hidden="true">×</span>
              <span class="tabular-nums font-medium text-foreground">{{ formatNumber(g.count) }}</span>
              <span>{{ t('events.times') }}</span>
            </span>
            <div class="ml-auto flex items-center gap-3">
              <button
                v-if="overflows.has(g.key) || expanded.has(g.key)"
                type="button"
                class="relative z-10 inline-flex items-center gap-1 min-h-6 px-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm"
                @click.stop="toggleExpand(g.key)"
              >
                <component
                  :is="expanded.has(g.key) ? ChevronDown : ChevronRight"
                  :size="12" :stroke-width="2" aria-hidden="true"
                />
                {{ expanded.has(g.key) ? t('events.collapse') : t('events.expand') }}
              </button>
              <!--
                这个链接用 ::after 铺满整张卡（定位祖先是 relative 的卡片），
                所以整张卡都是点击区 —— 这条路是事件页的主路径，之前只有
                右下角一个约 60×16px 的 12px 链接。

                链接本身不做 relative：那样 ::after 会以链接为定位祖先，
                铺不开。展开按钮 z-10 浮在 ::after 之上，两者互不抢点击。
              -->
              <router-link
                v-if="groupTarget(g)"
                :to="groupTarget(g)!"
                :aria-label="t('events.viewDetailOf', { name: `${g.involved_kind}/${g.names[0]}` })"
                class="inline-flex items-center gap-1 min-h-6 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm after:absolute after:inset-0 after:content-['']"
              >
                {{ t('events.viewDetail') }}
                <ChevronRight :size="12" :stroke-width="2" aria-hidden="true" />
              </router-link>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
