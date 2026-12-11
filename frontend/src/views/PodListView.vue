<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useResizeObserver } from '@vueuse/core'
import { Search, RefreshCw, AlertTriangle, ChevronLeft, ChevronRight, Info, X } from '@lucide/vue'
import PageHeader from '@/components/common/PageHeader.vue'
import LoadingState from '@/components/common/LoadingState.vue'
import ErrorState from '@/components/common/ErrorState.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import PermissionDenied from '@/components/common/PermissionDenied.vue'
import PodStatusPill from '@/components/pod/PodStatusPill.vue'
import { AlertCircle } from '@lucide/vue'
import ReasonChip from '@/components/common/ReasonChip.vue'
import StatusChip from '@/components/common/StatusChip.vue'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import AppSelect from '@/components/ui/AppSelect.vue'
import { cn } from '@/lib/utils'
import { shortenMiddle } from '@/lib/podName'
import { containerDotClass, containerStateText, containerTone } from '@/lib/container'
import {
  podMatchesFilter,
  podNeedsAttention,
  podNeedsStatusChip,
  podVerdictKind,
  podVerdictTone,
} from '@/lib/podVerdict'
import type { ChipTone } from '@/lib/chip'
import { restartTone } from '@/lib/restart'
import { usePodList } from '@/composables/usePodList'
import { haptic } from '@/domain/services/haptics'
import { useClusterStore } from '@/stores/cluster'
import { usePagination } from '@/composables/usePagination'
import { usePodSorting, DENSITY_CLASSES, type PodDensity, type PodSortKey, type SortDir } from '@/composables/usePodSorting'
import SortableHeader from '@/components/common/SortableHeader.vue'
import DensityToggle from '@/components/common/DensityToggle.vue'
import { STORAGE_KEYS } from '@/storage-keys'
import { readItem, readJson, removeItem, writeItem, writeJson } from '@/lib/safeStorage'
import type { PodOut } from '@/api/types'

const route = useRoute()
const router = useRouter()
const cluster = useClusterStore()
const { t } = useI18n()

// ponytail: 搜索词进 URL（双向）。
//
// 以前是 `ref(route.query.search)` —— 只在初始化时读一次，之后敲什么都不写回
// URL。而 `statusFilter` / `attentionOnly` / `sort` / `dir` 都是双向的，下面
// `attentionOnly` 的注释写得很清楚：「不进 URL 的话，同事打开看到的是全部
// 287 个 Pod，读者以为分享的是自己看到的那个答案」。同一个论证适用于搜索词：
// 复制链接给同事，他看到的不是作者搜出来的那个视图。
//
// 写法跟 `statusFilter` 一致（computed + setter，不写双向 watch）：Vue Router 4
// 把 query 里的 undefined 当字符串 'undefined' 保留，必须显式 delete。
//
// 代价：每敲一个字符一次 router.replace。`usePodList` 已有 150ms debounce，
// 而 AppLayout 的 key 只看 path —— query 变化不会重挂载组件。
const search = computed<string>({
  get() {
    return (route.query.search as string) || ''
  },
  set(v) {
    const newQuery = { ...route.query }
    if (v) newQuery.search = v
    else delete newQuery.search
    router.replace({ query: newQuery })
  },
})

// ponytail: 用 computed + setter 双向同步 ?status= ... (Dashboard action items 跳转场景)。
// 避免双向 watch 写法：Vue Router 4 把 query 中 undefined 当字符串 'undefined' 保留，
// 必须显式 delete 才会真正清除。
//
// 筛选值是判定桶（error/warning/ok），phase 值留给 Dashboard「去看看」的
// 旧深链（?status=Failed）—— 那张卡数的就是 phase=Failed，链接不能断。
const VALID_FILTERS = new Set(['error', 'warning', 'ok'])
const VALID_PHASE_FILTERS = new Set(['Running', 'Pending', 'Failed', 'Succeeded'])
const statusFilter = computed<string>({
  get() {
    const v = route.query.status as string | undefined
    if (v && (VALID_FILTERS.has(v) || VALID_PHASE_FILTERS.has(v))) return v
    return 'all'
  },
  set(v) {
    const newQuery = { ...route.query }
    if (v === 'all') {
      delete newQuery.status
    } else {
      newQuery.status = v
    }
    router.replace({ query: newQuery })
  },
})

const { data, loading, error, errorStatus, errorPermission, stale, scopeOf, reload } = usePodList({
  cluster: computed(() => cluster.activeCluster),
  namespace: computed(() => cluster.activeNamespace),
  search,
})

/**
 * 屏幕上的行不属于当前范围 —— 换集群 / 命名空间后读取失败时。
 *
 * 仪表盘早就有一块 `staleScope` 横幅（「正在切换范围，下面仍是 X 的数据」）。
 * 实测 Pod 列表没有对应机制：切到一个连不上的集群，屏幕上仍是上一个集群的
 * 20 行，而 `stale.visible()` 是 false —— 它只说「刷新失败」，不说「换了
 * 范围」。读者看到的是「这些 Pod 属于我现在选中的集群」，那是关于集群的
 * 一句假事实（PRODUCT.md 原则 2）。
 *
 * `scopeOf` 只在成功写入时更新，所以它和当前范围的差值就是「屏幕上的行属于
 * 旧范围」这个事实本身。不猜、不推算。
 */
const staleScope = computed<string | null>(() => {
  if (!scopeOf.value || data.value.items.length === 0) return null
  const current = `${cluster.activeCluster ?? ''}\u0000${cluster.activeNamespace || '_all'}`
  if (scopeOf.value === current) return null
  const [oldCluster, oldNs] = scopeOf.value.split('\u0000')
  // 只说旧范围的命名空间（和仪表盘同一种说法）；集群不同而命名空间相同
  // 时，说集群名——否则那句话会指向读者刚切过去的那个命名空间。
  if (oldCluster !== cluster.activeCluster) return oldCluster || null
  return oldNs === '_all' ? t('namespace.all') : oldNs
})

/**
 * 没权限读 Pod 列表，是一种状态，不是「这里是空的」。
 *
 * 「0 个 Pod」是关于集群的**假事实**——它会让值班的人以为集群是空的，
 * 转头去做别的检查。所以副标题也不能写「0 个」。
 */
const permissionDenied = computed(() => errorStatus.value === 403)

const LARGE_LIST_THRESHOLD = 500

const pageSizeOptions = [10, 20, 50, 100].map((n) => ({ value: n, label: String(n) }))
const VALID_PAGE_SIZES = new Set(pageSizeOptions.map((o) => Number(o.value)))
const DEFAULT_PAGE_SIZE = 20

/**
 * 每页条数：持久化到 localStorage（这是个人偏好，不是视图的一部分）。
 *
 * 以前它只是一个 `ref(20)` —— 每次进页面都回到 20，而读者可能一直在用 100
 * （一屏扫得更多）。密度偏好已经持久化了（`podTableDensity`），每页条数是同
 * 一类东西。
 *
 * 不进 URL：它不决定「屏幕上剩下哪几行」里的**哪一行**，而进 URL 的那几个
 * （`status` / `attention` / `sort` / `dir` / `search` / `page`）都决定。把
 * 偏好写进分享链接会让同事拿到一个他没选过的页面大小。
 */
const PAGE_SIZE_KEY = STORAGE_KEYS.podTablePageSize
const pageSize = ref<number>((() => {
  const stored = Number(readItem('local', PAGE_SIZE_KEY))
  return VALID_PAGE_SIZES.has(stored) ? stored : DEFAULT_PAGE_SIZE
})())
watch(pageSize, (v) => { writeItem('local', PAGE_SIZE_KEY, String(v)) })

// ponytail: 状态下拉是判定桶，不是 phase —— 值班的人要按「坏了」找那个
// 该看的 Pod，phase 找不到它（真正坏掉的那个 phase 还是 Running）。
// 判定文案就是 DESIGN.md 的三档信号：坏了 / 需要人看一眼 / 正常。
const statusOptions = computed(() => {
  const opts = [
    { value: 'all', label: t('pods.filterAll') },
    { value: 'error', label: t('pods.filterBroken') },
    { value: 'warning', label: t('pods.filterWatch') },
    { value: 'ok', label: t('pods.filterOk') },
  ]
  // 旧深链（?status=Failed）筛的是 phase，菜单里没有它 —— 但下拉必须
  // 说出现在筛的是什么，不然读者看见几行以为是「全部」。phase 名并列
  // 中英文（phase 是 kubectl 打印的字段值，见 i18n 的 phase.*）。
  if (VALID_PHASE_FILTERS.has(statusFilter.value)) {
    opts.push({ value: statusFilter.value, label: t(`phase.${statusFilter.value}`) })
  }
  return opts
})

const statusFilterLabel = computed(
  () => statusOptions.value.find((o) => o.value === statusFilter.value)?.label ?? statusFilter.value,
)

/**
 * 每个桶里有多少个。
 *
 * 状态下拉是这张表最该有「气味」的控件 —— 读者靠它决定要不要点进去。
 * 以前四个桶全是空的，而旁边「只看待处理」却带着数字，同一块面板两种反馈。
 */
const statusSelectOptions = computed(() =>
  statusOptions.value.map((o) => ({
    ...o,
    label: `${o.label} · ${
      o.value === 'all'
        ? data.value.items.length
        : data.value.items.filter((p) => podMatchesFilter(p, o.value)).length
    }`,
  })),
)

const subtitle = computed(() => {
  if (permissionDenied.value) return t('pods.subtitleDenied')
  const ns = cluster.activeNamespace === '_all'
    ? t('namespace.all')
    : cluster.activeNamespace
  // 筛过之后头写服务端总数、表里只有几行，读者只能滚到分页条才看到真数。
  // 「筛后 N / 共 M」把两个数并排说出来。
  const shown = visiblePods.value.length
  if (shown !== data.value.items.length) {
    return t('pods.subtitleFiltered', {
      shown: shown.toLocaleString(),
      total: data.value.total.toLocaleString(),
      namespace: ns,
    })
  }
  return t('pods.subtitle', { count: data.value.total.toLocaleString(), namespace: ns })
})

// ponytail: per-row helpers memoized in two Map<string, ...> lookups keyed by
// "namespace/name". Previous version called restartSeverity(row) up to 4
// times per row inside the template — for 100 rows × 4 = 400 calls/render.
// Now: 2 calls per row in computed, 0 in template.
/**
 * 状态列的色调：**Pod 级判定**，不是容器级。
 *
 * phase=Running 的 Pod 可能一塌糊涂——就绪探针挂了 62 天，它照样是
 * Running（K8s 的 phase 只说「至少一个容器在跑」）。凌晨三点扫这一列
 * 是最高频的动作，它必须承载判定，而不是字段。
 *
 * 两条轴折叠：容器（坏了 / 没就绪）+ 重启次数（>= 10）。之前这里只读
 * 容器轴，于是 283 次重启、容器全就绪的 Pod 在仪表盘说「频繁重启」、
 * 在这一列却是平的，连「只看待处理」都捞不到它。现在同一个函数说同一件事。
 *
 * 最坏优先：任何容器坏了就是红的；只是没就绪或重启太多是琥珀；全好才
 * 留下 phase 自己的颜色。
 */
function statusTone(p: PodOut) {
  return podVerdictTone(p)
}

// ponytail: 「几个容器是好的」和「这个容器坏了」必须用同一套判定。
//
// 之前这里数的是 `c.ready`，而状态点用的是 containerTone。于是一个
// ready 还没翻转但 reason 已经是 CrashLoopBackOff 的容器，会得到
// 「1/1 就绪」加一个红点 —— 同一行里两个答案。
//
// 现在两个都走 containerTone：状态点说坏，它就真的是坏的。
function readyOf(p: PodOut) {
  return p.containers.filter(c => containerTone(c) === 'success').length
}
// ponytail: the ladder lives in @/lib/restart so the table and the
// dashboard's restart bars agree. They used different thresholds (5/100
// versus 10/100/1000), so the same pod read as amber in one place and grey
// in the other.
//
// Two steps, not three: a restart count is either worth a look or it is
// not. It is never a *failure* — the phase column says whether the pod
// failed, and a pod with 21,320 restarts is still Running. So the cell
// wears amber, not red, and the tier only decides whether it says anything
// at all.
function restartSeverity(p: PodOut): 'attention' | 'normal' {
  return restartTone(p.restart_count) === 'warning' ? 'attention' : 'normal'
}
/**
 * 节点名：去掉域名后缀，一行内**保住两端**。
 *
 * 详情页的病历条已经这么做了（lib/podName.shortenMiddle），而这张表和手机
 * 卡片原来还是 CSS truncate —— 打在末尾，于是 `izuf61fgelb6a8mse0avpyz` 和
 * `izuf61fgelb6a8mse0avpxz` 在 140px 的列里都变成 `izuf61fgelb6a…`，两个
 * 节点看起来是同一个。同一类身份丢失，页面守了规则而列表没守。
 */
function nodeShort(p: PodOut) { return p.node ? p.node.split('.')[0] : null }
function nodeShown(p: PodOut) {
  const short = nodeShort(p)
  return short ? shortenMiddle(short, 24) : null
}

/**
 * 判定的**那句话**。
 *
 * 判定不能只靠颜色。实测一行的无障碍名称是「View details for … · 2 of 2
 * containers ready · 284 restarts」—— **没有一句话说这个 Pod 要人看一眼**。
 * 行底色、胶囊色调、琥珀数字、aria-hidden 的三角，全是颜色和形状。
 * PRODUCT.md 写着「状态不能只靠颜色传达」，而这个产品存在的理由要交付的
 * 那一个状态，恰恰是没写成词的那一个。
 *
 * 有 pod 级 reason 时那句话已经由 ReasonChip 说了（CrashLoopBackOff），
 * 这里只补还没有话可说的那些。重启轴用 ReasonChip（可点开看解释，和详情
 * 页同一个入口），容器轴用「需要人看一眼」。
 */
function verdictWord(p: PodOut): { term: string; explain: boolean } | null {
  if (!podNeedsAttention(p) || p.reason) return null
  return podVerdictKind(p) === 'restarts'
    ? { term: t('verdict.frequentRestarts'), explain: true }
    : { term: t('pods.filterWatch'), explain: false }
}

// ponytail: 和 rowClassMap 同一个模式 —— 模板里每行调三次就是 300 次/渲染。
const verdictWordMap = computed(() => {
  const m = new Map<string, { term: string; explain: boolean } | null>()
  for (const p of data.value.items) m.set(`${p.namespace}/${p.name}`, verdictWord(p))
  return m
})
function wordOf(p: PodOut) {
  return verdictWordMap.value.get(`${p.namespace}/${p.name}`) ?? null
}

/**
 * 要人看一眼的 Pod 有几个 —— 这一屏唯一亮的数字。
 *
 * 首屏该回答「现在最该管的是什么」。列表本身平着走，所以答案得由头部
 * 给：一个需要人看一眼的数量。颜色是信号色，不是装饰（Signal Rule）。
 */
const attentionCount = computed(() => data.value.items.filter(needsAttention).length)

// ponytail: 底色跟判定走，不跟 phase 走。
//
// 之前是 phase 映射：Failed 行染红，而真正坏掉的那个
// （CrashLoopBackOff，phase 还是 Running）没有底色 —— 火埋在 292 行里，
// 凌晨三点扫不出来。判定才是「这个对象现在怎么样」的答案。
//
// 健康行是平的，悬停用中性色：绿色是就绪信号，拿去当悬停装饰等于把
// 信号稀释掉（Signal Rule）。
//
// 5% → 10% 是**实测**出来的，不是感觉：
//
//   alpha   暗色行底 vs 卡片底   亮色行底 vs 卡片底
//     5%    1.060:1 (RGB差 11,4,3)   1.081:1 (RGB差 2,11,11)
//    10%    1.124:1 (RGB差 22,7,6)   1.179:1 (RGB差 4,23,23)
//    16%    1.234:1 (RGB差 35,12,10) 1.301:1 (RGB差 7,36,36)
//
// 5% 时暗色下 rgb(21,27,35) → rgb(32,31,38) —— 屏幕上看不出区别，
// 「火埋在 292 行里」那个问题没被解决。10% 是能看出「这一行不一样」的
// 最小值；再往上（16%）整屏开始泛红，而 290 行里 273 行是健康的，
// 底色太重会把注意力从真正坏掉的那几行上平摊走。
//
// 注意行底只是**冗余信号**：真正说「坏了」的是行内那枚纯红的
// CrashLoopBackOff 芯片（实测 rgb(239,97,97)）。底色的作用是让扫视时
// 坏掉的几行连成一片，不是盖过芯片。
function rowClass(p: PodOut) {
  const tone = podVerdictTone(p)
  if (tone === 'error') return 'bg-error/10 hover:bg-error/15'
  if (tone === 'warning') return 'bg-warning/10 hover:bg-warning/15'
  return 'hover:bg-muted/40'
}

const severityMap = computed(() => {
  const m = new Map<string, 'attention' | 'normal'>()
  for (const p of data.value.items) m.set(`${p.namespace}/${p.name}`, restartSeverity(p))
  return m
})
const rowClassMap = computed(() => {
  const m = new Map<string, string>()
  for (const p of data.value.items) m.set(`${p.namespace}/${p.name}`, rowClass(p))
  return m
})
function sevOf(p: PodOut) { return severityMap.value.get(`${p.namespace}/${p.name}`) ?? 'normal' }
function clsOf(p: PodOut) { return rowClassMap.value.get(`${p.namespace}/${p.name}`) ?? 'hover:bg-muted/40' }

function open(p: PodOut) {
  router.push({ name: 'pod-detail', params: { namespace: p.namespace, name: p.name } })
}

/**
 * 只看待处理：坏了的 + 要人看一眼的。
 *
 * 判定（podTone）只在前端有，所以判定筛选是客户端的 —— 289 个 Pod 里
 * 273 个是 Running，筛「失败」得 0 条，而真正该看的那个就在 Running 里：
 * 值班的人要按判定筛，不是按字段筛。
 *
 * 进 URL（`?attention=1`）：这是值班时最常按的开关，而它决定屏幕上剩下哪
 * 几行。不进 URL 的话，“只看待处理 + 按重启倒序”这样一个视图复制给同事，
 * 同事打开看到的是全部 287 个 Pod 的第一页 —— 读者以为分享的是自己看到的
 * 那个答案。`statusFilter` / `sort` / `dir` / `search` 已经在 URL 里了，
 * 这个开关是最后一个漏网的。
 *
 * 写法和 `statusFilter` 一致（computed + setter），不写双向 watch：Vue
 * Router 4 把 query 里的 undefined 当字符串 'undefined' 保留，必须显式
 * delete 才会真的清掉。
 */
const attentionOnly = computed<boolean>({
  get() {
    return route.query.attention === '1'
  },
  set(v) {
    const newQuery = { ...route.query }
    if (v) newQuery.attention = '1'
    else delete newQuery.attention
    router.replace({ query: newQuery })
  },
})

/** 判定说了话（坏了 / 要人看一眼 / 重启太多）就算「待处理」。 */
function needsAttention(p: PodOut): boolean {
  return podNeedsAttention(p)
}

// ponytail: 排序 + 密度。
// 排序：这张表之前一个能排序的列都没有，而 on-call 的第一个动作就是
// 「按重启次数倒序找罪魁」。默认按名称升序（可预期），点「重启」即按
// 次数倒序 —— 数字列第一次点击就用「大的在前」，小的在前没有意义。
//
// 排序键进 URL（?sort=restarts&dir=desc）：仪表盘那个「去看看」指着
// 「3 个 Pod 频繁重启」，点过去如果还是按名字排的 287 个 Pod，这个承诺
// 就没有兑现 —— 读者得自己再点一次表头才知道要看哪一列。
const VALID_SORTS = new Set<PodSortKey>([
  'name', 'namespace', 'phase', 'containers', 'restarts', 'node', 'age',
])
const querySort = computed<PodSortKey>(() => {
  const v = route.query.sort as string | undefined
  return v && VALID_SORTS.has(v as PodSortKey) ? (v as PodSortKey) : 'name'
})
const queryDir = computed<SortDir>(() => (route.query.dir === 'desc' ? 'desc' : 'asc'))

const { sortKey, sortDir, sorted, toggle, ariaSortFor } = usePodSorting(
  computed(() => data.value.items),
  { key: querySort.value, dir: queryDir.value },
)

// URL → 排序：链接带着 ?sort= 进来时，表格按那个排。组件不重新挂载
// （AppLayout 的 key 只看 path），所以这里要主动同步一次。
watch([querySort, queryDir], ([k, d]) => {
  if (k !== sortKey.value) sortKey.value = k
  if (d !== sortDir.value) sortDir.value = d
})

// 排序 → URL：排序是别人会复制粘贴的上下文，刷新和分享都该带着。
// 只在真的有差别时 replace，两个 watcher 才不会互相绕。
watch([sortKey, sortDir], ([k, d]) => {
  const isDefault = k === 'name' && d === 'asc'
  const q = { ...route.query }
  if (isDefault) {
    delete q.sort
    delete q.dir
  } else {
    q.sort = k
    q.dir = d
  }
  if (String(q.sort ?? '') === String(route.query.sort ?? '')
      && String(q.dir ?? '') === String(route.query.dir ?? '')) return
  router.replace({ query: q })
})

// 密度：默认行高是为「好看」定的，SRE 关心的是一屏能扫多少个 Pod。
const DENSITY_KEY = STORAGE_KEYS.podTableDensity
const density = ref<PodDensity>(
  (readItem('local', DENSITY_KEY) as PodDensity | null) ?? 'standard',
)
watch(density, (v) => { writeItem('local', DENSITY_KEY, v) })
const densityClass = computed(() => DENSITY_CLASSES[density.value] ?? DENSITY_CLASSES.standard)
const densityLabels = computed(() => ({
  compact: t('pods.densityCompact'),
  standard: t('pods.densityStandard'),
  loose: t('pods.densityLoose'),
}))

// 筛选链：判定筛选 → 只看待处理 → 分页。全在客户端 —— 判定（podTone）
// 只在前端有；把判定桶发给服务端按 phase 过滤，一个控件就两种语义。
const visiblePods = computed(() => {
  let list = sorted.value
  if (statusFilter.value !== 'all') {
    list = list.filter((p) => podMatchesFilter(p, statusFilter.value))
  }
  if (attentionOnly.value) list = list.filter(needsAttention)
  return list
})

// usePagination 挂载时就读 totalItems，所以它必须排在 visiblePods 后面、
// 数的是筛选后的条数 —— 之前它数 data.items，「只看待处理」开着时翻页器
// 显示 15 页而表里只有 3 行。
const { page, totalPages } = usePagination({
  totalItems: computed(() => visiblePods.value.length),
  pageSize,
  // 键里是**筛选 / 排序 / 搜索**，不是 `data.value.items`。
  //
  // 以前是 items 数组本身：每次刷新（轮询、手点刷新、切回标签页）都换一个
  // 新数组，于是每次刷新都把页码重置为 1 —— 读者翻到第 3 页，一分钟后自己
  // 跳回第 1 页，深链 `?page=3` 也在数据到达时被抹掉。
  //
  // 真正需要回到第 1 页的只有「屏幕上剩下哪些行」变了的情况：换了筛选、换了
  // 排序、换了搜索词。数据只是重新拉了一遍的话，第 3 页还是第 3 页。
  resetKey: computed(() =>
    `${statusFilter.value}\u0000${attentionOnly.value}\u0000${sortKey.value}\u0000${sortDir.value}\u0000${search.value}`,
  ),
})

/**
 * 页码进 URL（`?page=3`）。
 *
 * 这是最后一个决定「屏幕上剩下哪几行」却没进 URL 的东西：排序、筛选、搜索
 * 都在 URL 里，翻到第 3 页复制链接给同事，他打开看到的是第 1 页 —— 而
 * 「第 3 页上那几行」正是分享的理由。
 *
 * 写法跟 `statusFilter` 一致（computed 读 URL + watcher 写回），不用双向
 * computed：`page` 由 `usePagination` 拥有，它会在 pageSize / 数据变化时自己
 * 重置和夹紧 —— 那些写入必须落到内部 ref 上，不能经过 URL setter。
 *
 * 两个方向都要「真的有差别才写」，否则两个 watcher 互相绕。
 */
const queryPage = computed(() => {
  const v = Number(route.query.page)
  return Number.isInteger(v) && v >= 1 ? v : 1
})
// URL → 内部。immediate：深链进来就要落在那一页上。
watch(queryPage, (v) => {
  if (v !== page.value) page.value = v
}, { immediate: true })
// 内部 → URL。`page <= 1` 时删掉参数，而不是写 `page=1`（那不是值得分享的状态）。
watch(page, (v) => {
  const q = { ...route.query }
  if (v <= 1) delete q.page
  else q.page = String(v)
  if (String(route.query.page ?? '') === String(q.page ?? '')) return
  router.replace({ query: q })
})

const pagedPods = computed(() => {
  const start = (page.value - 1) * pageSize.value
  return visiblePods.value.slice(start, start + pageSize.value)
})

// ponytail: 横向溢出提示。1280px 下这张表仍比容器宽 104px、1024px 下宽
// 360px，而滚动条是隐藏的 overlay —— 被切掉的「存在时间」于是看起来
// 「就这么多」。右侧渐变只在真的还有内容时出现，滚到头就消失。
const tableWrap = ref<HTMLElement | null>(null)
const hasOverflowX = ref(false)
const atRightEdge = ref(true)
function measureOverflow() {
  const el = tableWrap.value
  if (!el) return
  hasOverflowX.value = el.scrollWidth - el.clientWidth > 1
  atRightEdge.value = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
}
useResizeObserver(tableWrap, measureOverflow)
watch(pagedPods, () => nextTick(measureOverflow))
// 表格容器是 v-if 出来的（没数据时不渲染），所以恢复要挂在它出现的那一刻，
// 而不是 onMounted —— 那时它还不存在。
//
// **只挂在容器出现上是不够的**（实测）：容器出现的那个 tick 里，行还没渲染
// 完 —— 实测那一刻 `scrollHeight === clientHeight === 634`、tbody 里只有 1
// 行。此时写 `scrollTop = 2000` 会被浏览器**静默夹到 0**（目标超过了可滚动
// 范围），而恢复只跑一次，于是这个特性从来没有生效过：实测无论种子
// sessionStorage、还是真的滚到 2000 后进详情再返回，`scrollTop` 都是 0。
//
// 所以恢复必须等到内容真的到位（`pagedPods` 渲染完），并且**在行数变化时重试**
// —— 第一次数据到达后行数还可能再变（分页 / 密度 / 搜索），而那时同样会被
// 夹住。`restoreTableScroll` 内部自己判「内容够了没」，不够就留待下一次。
watch(tableWrap, (el) => { if (el) restoreTableScroll() })
watch(pagedPods, () => nextTick(restoreTableScroll))

/**
 * 表格的滚动位置记忆。
 *
 * 读者按重启倒序找到罪魁，点进详情看完，返回 —— 组件是重新挂载的（AppLayout
 * 的 key 只看 path，而从详情 `router.back()` 回来是同一条 path 重新渲染），
 * 表格回到第 0 行。他得重新滚一遍才能找回刚才那一屏。
 *
 * 日志面板已经有一整套身份锚定来做这件事；表格不需要那么复杂 —— 它没有
 * 虚拟滚动，内容高度不会在背后变，所以一个像素值就够（存的是**行**的偏移，
 * 而行是固定的）。
 *
 * 键里带集群 + 命名空间 + 排序 + 筛选：不同视图的滚动位置互不相干，
 * 否则在 A 视图滚到 2000px、切到 B 视图会被送到一个空白位置。
 *
 * 注释一直写着「排序」，而键里**没有** sortKey / sortDir —— 按重启倒序找到
 * 罪魁、滚到 400px、切回名称升序，会被送回那个 400px（属于另一种排序）。
 * 每页条数同理：它决定行有多高。
 *
 * **搜索词不在键里，但进记忆里。** 它曾经在里面，代价是每敲一个字符换一次键
 * —— 一次搜索就把这个视图攒下的所有位置记忆全丢了。
 *
 * 而「不进键」不等于「不看它」：搜索词变了，**行就不是同一批行**了，而存的是
 * 像素 —— 同一个像素在另一批行里指的是另一行。注释曾写「搜索词变了，读者恰恰
 * 想回到同一个视图」，而实测里那个场景不成立：页码同时被 `usePagination` 的
 * `resetKey` 归 1（`search` 在里面），读者回到的是**另一个搜索的第一页**。
 *
 * 所以：键不动（避免每敲一个字符丢记忆），记忆里多存一个 `search`，恢复时
 * 比一下 —— 对不上就不恢复。存的时候不换键，代价是一次无用的读取。
 *
 * **页码刻意不进键**：翻页时容器不换（表格内部滚动，scrollTop 由浏览器
 * 保留），进键会让翻页后的滚动位置恢复失效。
 *
 * 写的位置挂在 `@scroll` 上而不是 `onBeforeUnmount`：点击行跳详情时组件
 * 未必走卸载钩子（router.push 在同一个 tick 里换路由），而 scroll 事件
 * 是一定发生过的。
 */
const SCROLL_KEY = computed(() =>
  `culprit:pod-table-scroll:${cluster.activeCluster ?? ''}:${cluster.activeNamespace}`
  + `:${statusFilter.value}:${attentionOnly.value}`
  + `:${sortKey.value}:${sortDir.value}:${pageSize.value}`,
)

let scrollSaveRaf = 0
/**
 * 读者最后一次**真实**滚到的位置。
 *
 * 卸载时浏览器会把 `scrollTop` 夹回 0，所以最后一帧不能靠读它 —— 存这个。
 */
let lastKnownTop = 0
/**
 * 恢复还没落地：这段时间里不允许写记忆。
 *
 * **实测（P1-3）：** 表格容器重新挂载时 `scrollTop` 是 0，而挂载本身会发一次
 * `scroll` 事件 —— `onTableScroll` 看到 `scrollTop <= 0` 就 `removeItem`，于是
 * 恢复还没来得及跑，记忆先被自己删了。实测从详情返回后 sessionStorage 里是
 * `null`，而 `restoreTableScroll` 读到的是 `null`。
 *
 * 事件页早就有这个守卫（`EventsView` 的 `restoring`），而它的形状是「恢复进行
 * 中不写」；这里同理，但要等到**记忆真的用上或确认用不上**为止，而不是一个
 * rAF —— 容器出现与行到位之间隔的不是一个 rAF（见 `restoreTableScroll` 的
 * 注释）。
 *
 * `rearmRestore` 负责决定它一开始是不是 true：有可恢复的记忆才算。键或搜索词
 * 变了就重新判一次（换了视图就是另一份记忆）。
 */
let restorePending = false
/** 恢复试了几次（见 restoreTableScroll）。 */
let restoreAttempts = 0

function rearmRestore(): void {
  const saved = readJson<{ top?: number; search?: string } | null>('session', SCROLL_KEY.value, null)
  restoreAttempts = 0
  restorePending = typeof saved?.top === 'number'
    && saved.top > 0
    && (saved.search ?? '') === search.value
}
rearmRestore()
watch([SCROLL_KEY, search], rearmRestore)

function onTableScroll() {
  measureOverflow()
  // 一帧一次：滚轮拖动每秒几十个 scroll 事件，而 sessionStorage 写是同步
  // 主线程工作（和 LogViewer 里同一个理由）。
  if (scrollSaveRaf) return
  scrollSaveRaf = requestAnimationFrame(() => {
    scrollRafWrite()
  })
}

function scrollRafWrite() {
  scrollSaveRaf = 0
  const el = tableWrap.value
  if (!el) return
  // 恢复还没落地（见 restorePending）：这一帧的位置不是读者选的，不写也不删。
  if (restorePending) return
  // 卸载中：浏览器已经在把 scrollTop 夹回 0，那不是读者滚回顶部（见 tearingDown）。
  if (tearingDown) return
  // 回到顶部时不存 —— 顶不是一个值得恢复的位置，而一个陈旧的 3000px
  // 会让下一次进入直接落在中间。
  if (el.scrollTop <= 0) {
    removeItem('session', SCROLL_KEY.value)
    return
  }
  lastKnownTop = el.scrollTop
  writeJson('session', SCROLL_KEY.value, { top: el.scrollTop, search: search.value })
}

/**
 * 把读者送回他离开时那一屏。
 *
 * **写下去，然后看结果 —— 不先量。** 容器出现的那个 tick 里行还没渲染完
 * （实测 `scrollHeight === clientHeight === 634`、tbody 只有 1 行），此时写
 * `scrollTop = 2000` 会被浏览器静默夹到 0；而原来的实现只试一次，于是这个
 * 特性从未生效过。所以这里每次都试，并且**只在真的没落地时**保留待定状态，
 * 等下一轮（行渲染完 / 分页 / 密度变化都会再调一次）。
 *
 * 不预判「可滚动范围够不够」：happy-dom 里 `scrollHeight` / `clientHeight`
 * 恒为 0，预判会把测试环境里的恢复全部拦住，而那个环境恰恰是唯一能回归验证
 * 它的。写下去再读回来，在哪个环境里都成立。
 *
 * **「落地」的定义是 `scrollTop > 0`，不是「等于目标」。** 目标是 99999 而
 * 内容只够到 5767 时，浏览器把它夹到底 —— 那是一个真实位置（底部），不是
 * 失败；而夹住之后必须把**实际**位置写回去，否则记忆里永远留着一个够不到的
 * 99999，且下一轮还会再试一次。
 *
 * 搜索词对不上就不恢复（见上面「搜索词不在键里，但进记忆里」）：存的是像素，
 * 而像素只在同一批行里指向同一行。旧格式的记忆（没有 `search` 字段）等价于
 * `''`，所以老数据在未搜索的视图上照旧能恢复。
 */
function restoreTableScroll() {
  if (!restorePending) return
  const el = tableWrap.value
  if (!el) return
  const saved = readJson<{ top?: number; search?: string } | null>('session', SCROLL_KEY.value, null)
  if (typeof saved?.top !== 'number' || saved.top <= 0) {
    restorePending = false
    return
  }
  if ((saved.search ?? '') !== search.value) {
    restorePending = false
    return
  }
  el.scrollTop = saved.top
  const landed = el.scrollTop
  if (landed > 0 || landed >= saved.top - 1) {
    restorePending = false
    lastKnownTop = landed
    // 被夹住了：把实际位置写回去，别让一个够不到的目标留在记忆里。
    if (Math.abs(landed - saved.top) > 1) {
      writeJson('session', SCROLL_KEY.value, { top: landed, search: search.value })
    }
    return
  }
  // 没落地（行还没渲染完）。两个调用点（容器出现 / pagedPods 变化）各试一次，
  // 所以上限是 2 —— 它必须真的能触发：实测上一次它卡在 `restorePending = true`
  // 上，于是读者之后的真实滚动再也写不进记忆（实测滚动到 1500 后记忆仍是
  // 99999）。超限就丢弃这份恢复不了的位置。
  if (++restoreAttempts >= 2) {
    restorePending = false
    removeItem('session', SCROLL_KEY.value)
  }
}

/**
 * 卸载中。
 *
 * **实测：** 点行跳详情时，组件**还没卸载**浏览器就先发了一次 `scroll` 事件，
 * 而那时 `scrollTop` 已经是 0（容器被拆、或外层 `overflow` 变了导致它被夹回
 * 0）。实测堆栈：点击后 ~70ms，`SCROLL-EVT top=0 scrollH=6344 rows=100`，
 * 紧接着 `removeItem`。于是「回到顶部就删记忆」那条规则把读者刚存的位置删了
 * —— 而这正是这个特性存在的唯一理由。
 *
 * `onBeforeUnmount` 能拦到这一段（它比那个 scroll 事件晚），所以在它里面把
 * 标志立起来，并**同步把最后一次真实位置写进去**（rAF 还没跑的话）。
 */
let tearingDown = false

onBeforeUnmount(() => {
  tearingDown = true
  if (scrollSaveRaf) {
    cancelAnimationFrame(scrollSaveRaf)
    scrollSaveRaf = 0
  }
  // rAF 被取消了：把最后一帧的位置补写一次，否则它只存在于内存里。
  // 位置已知的前提下不要用 scrollRafWrite（它要读 scrollTop，而那可能已经是 0）。
  if (lastKnownTop > 0) {
    writeJson('session', SCROLL_KEY.value, { top: lastKnownTop, search: search.value })
  }
})

const filtered = computed(
  () => search.value !== '' || statusFilter.value !== 'all' || attentionOnly.value,
)

const emptyTitle = computed(() => {
  if (search.value) return t('pods.emptySearch', { query: search.value })
  if (statusFilter.value !== 'all') return t('pods.emptyStatus', { status: statusFilterLabel.value })
  return t('pods.empty')
})

const emptyDescription = computed(() => {
  if (!filtered.value) return t('pods.emptyHint')
  const parts: string[] = []
  if (search.value) parts.push(t('pods.filterSearch', { query: search.value }))
  if (statusFilter.value !== 'all') {
    parts.push(t('pods.filterStatus', { status: statusFilterLabel.value }))
  }
  if (attentionOnly.value) parts.push(t('pods.attentionOnly'))
  return t('pods.emptyActiveFilters', { filters: parts.join(' + ') })
})
</script>

<template>
  <!--
    ponytail: 表格占满视口。
    之前表格卡在 40% 高度处就结束，下面 60% 是空灰底 —— 集群越空，这个
    空洞越明显，而那正是最需要「看起来正常」的场景。现在页面本身是视口
    高度的一列，表格吃掉剩余空间，滚动发生在表格内部，分页条常驻底部。
    移动端保持原来的整页滚动（md 以下不锁高度）。
  -->
  <div class="flex flex-col gap-5 md:h-[calc(100dvh-var(--app-chrome-h))]">
    <PageHeader :title="t('route.pods')" :subtitle="subtitle">
      <template #actions>
        <!--
          刷新失败 + 屏幕上还有数据时，**不**把表换成错误页：旧数据仍然有价值
          （读者正在看的那一屏），只是要标清它有多旧。
          「更新于 3 分钟前」本身就是那个失败的事实，比一个一闪而过的红条诚实。
        -->
        <span
          v-if="stale.visible()"
          class="text-xs text-warning"
          role="status"
          aria-live="polite"
        >{{ stale.failure() }} · {{ stale.age() }}</span>
        <Button variant="outline" size="sm" :loading="loading" class="touch-target-y" @click="reload" :aria-label="t('pods.refresh')">
          <template #icon>
            <RefreshCw :size="14" :stroke-width="1.75" />
          </template>
          {{ t('pods.refresh') }}
        </Button>
      </template>
    </PageHeader>

    <!--
      屏幕上的行属于旧范围。和仪表盘 `staleScope` 同一种说法、同一种形状。

      实测：切到一个连不上的集群后，表格里仍是上一个集群的 20 行，没有任何
      东西说它们不是当前范围的 —— 而顶栏已经写着新集群的名字。
    -->
    <div
      v-if="staleScope"
      class="mb-3 flex items-center gap-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning"
      role="status"
      aria-live="polite"
    >
      <RefreshCw :size="13" :stroke-width="1.75" class="shrink-0 animate-spin" aria-hidden="true" />
      <span>{{ t('dashboard.switchingScope', { scope: staleScope }) }}</span>
    </div>

    <!-- FilterBar -->
    <div class="flex items-center gap-3 flex-wrap" role="search" :aria-label="t('pods.filtersLabel')">
      <div class="w-44 touch-target-y">
        <AppSelect
          v-model="statusFilter"
          :options="statusSelectOptions"
          :aria-label="t('pods.filterByStatus')"
          class="w-full"
        />
      </div>
      <!-- 过滤按钮，不是标签页：aria-pressed（事件页筛选同款模式）。 -->
      <button
        type="button"
        :aria-pressed="attentionOnly"
        @click="attentionOnly = !attentionOnly"
        :aria-label="attentionCount > 0 ? t('pods.attentionOnlyCount', { count: attentionCount }) : undefined"
        :class="cn(
          'inline-flex items-center gap-2 h-8 px-3 rounded-md border text-xs font-medium transition-colors ease-app dur-fast touch-target-y',
          attentionOnly
            ? 'bg-warning-bg text-warning border-warning-border'
            : 'bg-card text-muted-foreground border-border hover:text-foreground',
        )"
      >
        <AlertCircle :size="12" :stroke-width="2" aria-hidden="true" />
        {{ t('pods.attentionOnly') }}
        <!--
          数量是这个开关的结果，不是装饰：它告诉值班的人「有 2 个要看」。
          琥珀色是信号色（这 2 个就是要人看一眼的那些），不是拿来做装饰。
        -->
        <span
          v-if="attentionCount > 0"
          class="tabular-nums font-semibold text-warning"
        >{{ attentionCount }}</span>
      </button>
      <div class="relative flex-1 min-w-[240px] max-w-md touch-target-y">
        <Search :size="14" class="absolute left-2.5 top-3 text-muted-foreground" :stroke-width="1.75" />
        <Input
          v-model="search"
          :placeholder="t('pods.searchPlaceholder')"
          class="pl-8"
          :aria-label="t('pods.searchLabel')"
        />
      </div>
      <div class="ml-auto" role="group" :aria-label="t('pods.densityLabel')">
        <DensityToggle v-model="density" :labels="densityLabels" />
      </div>
    </div>

    <!--
      当前生效的过滤条件。以前只有搜索词会出现在这里，状态筛选和「只看待
      处理」开了之后屏幕上没有任何东西说明「你正在看的是筛过的」—— 而表里
      的行数已经变少了。
    -->
    <div v-if="filtered" class="flex items-center gap-2 flex-wrap -mt-2 mb-2">
      <span class="text-xs text-muted-foreground">{{ t('pods.filteringLabel') }}</span>
      <button
        v-if="search"
        type="button"
        class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-accent text-accent-foreground text-xs font-mono hover:bg-accent/80"
        @click="search = ''"
      >
        <span>"{{ search }}"</span>
        <X :size="12" :stroke-width="2" />
      </button>
      <button
        v-if="statusFilter !== 'all'"
        type="button"
        class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-accent text-accent-foreground text-xs hover:bg-accent/80"
        @click="statusFilter = 'all'"
      >
        <span>{{ statusFilterLabel }}</span>
        <X :size="12" :stroke-width="2" />
      </button>
      <button
        v-if="attentionOnly"
        type="button"
        class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-accent text-accent-foreground text-xs hover:bg-accent/80"
        @click="attentionOnly = false"
      >
        <span>{{ t('pods.attentionOnly') }}</span>
        <X :size="12" :stroke-width="2" />
      </button>
      <span class="text-xs text-muted-foreground">{{ t('pods.resultCount', { count: visiblePods.length }) }}</span>
    </div>

    <!--
      ponytail: 大列表提示。
      /api/v1/pods 目前是全量返回、前端切片（分页器是假的），3000 Pod 的集群
      一次拉 3000 条 JSON、每次筛选全量重渲染。服务端分页要改接口契约，
      留到下一轮；在此之前，把这件事说出来，而不是让用户以为表格只加载了
      屏幕上这些。
    -->
    <p
      v-if="data.items.length > LARGE_LIST_THRESHOLD"
      class="text-xs text-muted-foreground flex items-center gap-1.5 -mt-2"
    >
      <Info :size="12" :stroke-width="1.75" class="shrink-0" aria-hidden="true" />
      {{ t('pods.largeListHint', { count: data.items.length.toLocaleString() }) }}
    </p>

    <!--
      权限不足是它自己的一种状态：没有重试按钮（重试不会授予权限），
      也不说「这里是空的」。
    -->
    <PermissionDenied
      v-if="permissionDenied"
      :permission="errorPermission"
      :subject="t('pods.subject')"
    />
    <!--
      错误页只在**屏幕上没有行**时出现。
      有行的时候刷新失败不换成错误页：旧数据仍然有价值（读者正在看的那一
      屏），而「更新于 3 分钟前」已经是那个失败的诚实信号 —— 换成整页错误
      会把一屏有价值的数据扔掉，而原因只是后台刷新没成功。总览页早就这么
      做了（`refreshError` 是一条小字，不是整页错误）。
    -->
    <ErrorState
      v-else-if="error && data.items.length === 0"
      :message="error"
      @retry="reload"
    />

    <Card v-else class="p-0 overflow-hidden flex flex-col flex-1 min-h-0">
      <div
        v-if="!loading && visiblePods.length === 0"
        class="flex-1 flex items-center justify-center"
      >
      <EmptyState
        :title="emptyTitle"
        :description="emptyDescription"
      >
        <template v-if="filtered" #action>
          <Button variant="outline" size="sm" @click="search = ''; statusFilter = 'all'; attentionOnly = false">
            {{ t('pods.clearFilters') }}
          </Button>
        </template>
      </EmptyState>
      </div>
      <!-- 桌面 / 大屏: 表格 -->
      <div v-else class="relative flex-1 min-h-0 hidden md:block">
        <div
          ref="tableWrap"
          class="absolute inset-0 overflow-auto scroll-x-hint"
          data-scroll-contain
          @scroll="onTableScroll"
        >
        <table
          class="w-full"
          :class="cn(densityClass.text, loading && data.items.length > 0 && 'stale-dim')"
        >
          <!--
            ponytail: 表头不许把词劈开。1024 宽时列被挤到 min-content 以下，
            「状态」就断成「状」/「态」两行。列窄了就让表格横向滚（外层已经
            有 scroll-x-hint 提示），不靠把表头折行来省那 20px。
          -->
          <thead class="sticky top-0 z-10 bg-muted/60 border-b border-border text-xs tracking-wide text-muted-foreground backdrop-blur-sm whitespace-nowrap">
            <tr>
              <th scope="col" class="text-left font-medium min-w-[240px]" :class="densityClass.head" :aria-sort="ariaSortFor('name')">
                <SortableHeader :label="t('pods.colName')" :active="sortKey === 'name'" :dir="sortDir" @toggle="toggle('name')" />
              </th>
              <th scope="col" class="text-left font-medium hidden lg:table-cell" :class="densityClass.head" :aria-sort="ariaSortFor('namespace')">
                <SortableHeader :label="t('pods.colNamespace')" :active="sortKey === 'namespace'" :dir="sortDir" @toggle="toggle('namespace')" />
              </th>
              <th scope="col" class="text-left font-medium w-[160px]" :class="densityClass.head" :aria-sort="ariaSortFor('phase')">
                <SortableHeader :label="t('pods.colStatus')" :active="sortKey === 'phase'" :dir="sortDir" @toggle="toggle('phase')" />
              </th>
              <th scope="col" class="text-left font-medium w-[110px] whitespace-nowrap" :class="densityClass.head" :aria-sort="ariaSortFor('containers')">
                <SortableHeader :label="t('pods.colContainers')" :active="sortKey === 'containers'" :dir="sortDir" @toggle="toggle('containers')" />
              </th>
              <th scope="col" class="text-right font-medium w-[100px] whitespace-nowrap" :class="densityClass.head" :aria-sort="ariaSortFor('restarts')">
                <SortableHeader align="right" :label="t('pods.colRestarts')" :active="sortKey === 'restarts'" :dir="sortDir" @toggle="toggle('restarts')" />
              </th>
              <th scope="col" class="text-left font-medium w-[140px] hidden lg:table-cell" :class="densityClass.head" :aria-sort="ariaSortFor('node')">
                <SortableHeader :label="t('pods.colNode')" :active="sortKey === 'node'" :dir="sortDir" @toggle="toggle('node')" />
              </th>
              <th scope="col" class="text-right font-medium w-[100px] whitespace-nowrap" :class="densityClass.head" :aria-sort="ariaSortFor('age')">
                <SortableHeader align="right" :label="t('pods.colAge')" :active="sortKey === 'age'" :dir="sortDir" @toggle="toggle('age')" />
              </th>
            </tr>
          </thead>
          <tbody>
            <!--
              ponytail: 行本身不进 Tab 序。
              原来 `<tr tabindex="0">` 加上行内那个 `<router-link>`，同一行在
              键盘和读屏里都出现两次：Tab 要按两下才能过一行（100 行/页就是
              200 次按键），读屏把同一个 Pod 名念两遍（一遍是行、一遍是链接）。
              而链接本来就带 `aria-label`（“查看 X 详情”）并且 `@click.stop`，
              它就是这一行的键盘入口。
              鼠标仍然可以点整行（`@click` 留在 `<tr>` 上）。
            -->
            <tr
              v-for="row in pagedPods"
              :key="`${row.namespace}/${row.name}`"
              :style="{ contentVisibility: 'auto', containIntrinsicSize: `auto ${densityClass.intrinsic}` }"
              :class="cn(
                'border-b border-border last:border-0 cursor-pointer transition-colors ease-app dur-fast',
                // 行本身不再可聚焦（见上面），所以「我在哪一行」由链接的焦点
                // 传上来：focus-within 把整行点亮，而不是只有那个链接有一圈环。
                'focus-within:bg-muted/60',
                clsOf(row),
              )"
              @click="open(row)"
            >
              <td class=" min-w-0" :class="densityClass.cell">
                <div class="flex flex-col gap-0.5 min-w-0">
                  <router-link
                    :to="{ name: 'pod-detail', params: { namespace: row.namespace, name: row.name } }"
                    class="inline-flex items-center min-h-6 font-mono text-sm font-medium text-foreground truncate max-w-[320px] rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    :title="row.name"
                    :aria-label="t('pods.viewDetail', { name: row.name })"
                    @click.stop
                  >{{ row.name }}</router-link>
                  <span
                    v-if="row.owner_kind"
                    class="text-xs text-muted-foreground font-mono truncate max-w-[320px]"
                    :title="`${row.owner_kind}/${row.owner_name}`"
                  >{{ row.owner_kind }}/{{ row.owner_name }}</span>
                </div>
              </td>
              <td class=" hidden lg:table-cell" :class="densityClass.cell">
                <!--
                  ponytail: 命名空间是纯文本，不是胶囊。

                  表格里 20 行就是 20 枚描边胶囊 —— 和「健康 Pod 的状态胶囊墙」
                  是同一个问题：每行一个描边盒子，读者看到的就只剩盒子。手机
                  卡片里它本来就是一行 mono 文本，桌面表格跟它对齐。
                  truncate 自带 nowrap，连字符命名空间不会折行。
                -->
                <span
                  class="inline-block max-w-[180px] truncate align-bottom font-mono text-xs text-muted-foreground"
                  :title="row.namespace"
                >
                  {{ row.namespace }}
                </span>
              </td>
              <td :class="densityClass.cell">
                <div class="flex items-center gap-2">
                  <!--
                    健康且在跑的 Pod 不出声：290 行里 273 行都是它，每行
                    一枚描边绿胶囊就是一面绿墙，把真正要看的几个埋了。
                    有话可说时（判定偏离健康，或 phase 不是 Running）才
                    显示。判定见 lib/podVerdict.ts 的 podNeedsStatusChip。
                  -->
                  <PodStatusPill
                    v-if="podNeedsStatusChip(row)"
                    :phase="row.phase"
                    :tone-override="statusTone(row)"
                  />
                  <!--
                    Pod 级 reason（ContainersNotReady 等）。原来是一枚手写
                    芯片：rounded-sm / px-1.5 / font-semibold，和它旁边的
                    PodStatusPill（rounded-md / px-2 / font-medium）尺寸都对不上。
                    归到芯片系统，顺带拿到术语解释。
                  -->
                  <ReasonChip
                    v-if="row.reason"
                    :term="row.reason"
                    :context="row.name"
                    tone="error"
                    size="sm"
                  />
                  <!--
                    健康行也要给一个「无事」的标记。

                    什么都不画时，20 个空格子挂在活的「状态」表头下，第
                    一次看这表的人读到的是「这表坏了」——「绿墙」的修复
                    矫枉过正成了「幽灵列」。一枚中性破折号说「这里没新闻」，
                    不是说「这里缺东西」。不出声仍然是对的（不画绿胶囊），
                    但不出声和空着不是一回事。
                  -->
                  <ReasonChip
                    v-if="wordOf(row)?.explain"
                    :term="wordOf(row)!.term"
                    :context="row.name"
                    tone="warning"
                    size="sm"
                  />
                  <StatusChip
                    v-else-if="wordOf(row)"
                    tone="warning"
                    size="sm"
                    :label="wordOf(row)!.term"
                  />
                  <span
                    v-if="!podNeedsStatusChip(row) && !row.reason"
                    class="text-muted-foreground/60 tabular-nums"
                    aria-hidden="true"
                  >—</span>
                </div>
              </td>
              <td :class="densityClass.cell">
                <div class="flex items-center gap-2">
                  <div
                    role="img"
                    class="flex items-center gap-1"
                    :aria-label="t('pods.containersReady', { ready: readyOf(row), total: row.containers.length })"
                  >
                    <span
                      v-for="(c, i) in row.containers"
                      :key="i"
                      :title="containerStateText(c, t('pods.containerReady'), t('pods.containerNotReady'))"
                      :class="cn(
                        // 6px，和手机卡片、Pod 详情页事实条同一个尺寸（DESIGN.md：
                        // 状态点 6px）。桌面表格原来 8px 是三处里唯一的偏离。
                        'inline-block w-1.5 h-1.5 rounded-full',
                        containerDotClass(c),
                      )"
                    />
                  </div>
                  <span :class="cn(
                    'tabular-nums text-xs',
                    // ponytail: 一个还没起来的容器不是「需要注意」，是「还没
                    // 到」。数字用中性灰，绿只留给全部就绪。
                    readyOf(row) === row.containers.length ? 'text-success' : 'text-muted-foreground',
                  )">{{ readyOf(row) }}/{{ row.containers.length }}</span>
                </div>
              </td>
              <td class="text-right" :class="densityClass.cell">
                <div
                  v-if="row.restart_count > 0"
                  class="flex items-center justify-end gap-1 tabular-nums text-sm"
                  :aria-label="t('pods.restartsCount', { count: row.restart_count })"
                >
                  <AlertTriangle
                    v-if="sevOf(row) === 'attention'"
                    :size="12" class="text-warning shrink-0" :stroke-width="1.75"
                    aria-hidden="true"
                  />
                  <span :class="cn(
                    sevOf(row) === 'attention' && 'text-warning font-semibold',
                    sevOf(row) === 'normal' && 'text-muted-foreground',
                  )">
                    {{ row.restart_count.toLocaleString() }}
                  </span>
                </div>
                <span v-else class="text-muted-foreground tabular-nums text-sm">0</span>
              </td>
              <td class=" max-w-[140px] hidden lg:table-cell" :class="densityClass.cell">
                <span
                  v-if="nodeShown(row)"
                  class="inline-block font-mono text-xs text-muted-foreground align-bottom"
                  :title="row.node ?? undefined"
                >{{ nodeShown(row) }}</span>
                <span v-else class="text-muted-foreground">—</span>
              </td>
              <td class=" text-right tabular-nums text-xs text-muted-foreground whitespace-nowrap" :class="densityClass.cell">{{ row.age ?? '—' }}</td>
            </tr>
            <tr v-if="loading && data.items.length === 0">
              <td colspan="7" class="px-4 py-2">
                <LoadingState :message="t('pods.loading')" />
              </td>
            </tr>
          </tbody>
        </table>
        </div>
        <!-- 还有内容在右边：渐变盖住被切的那一列，滚到头就消失。 -->
        <div
          v-if="hasOverflowX && !atRightEdge"
          class="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent"
          aria-hidden="true"
        />
      </div>

      <!-- 平板 / 手机: 卡片列表 (Audit §14.1) -->
      <!-- Was `!loading && ...`: every filter change hid the entire card list
           on mobile while the refetch was in flight. Same flash as the table. -->
      <div v-if="data.items.length > 0" class="md:hidden divide-y divide-border" :class="loading && 'stale-dim'">
        <button
          v-for="row in pagedPods"
          :key="`${row.namespace}/${row.name}`"
          type="button"
          class="w-full text-left p-3 active:bg-muted/60 transition-colors ease-app dur-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:ring-offset-0"
          :class="clsOf(row)"
          :aria-label="t('pods.viewDetail', { name: row.name })"
          @click="open(row)"
        >
          <div class="flex items-start justify-between gap-2 mb-1">
            <div class="min-w-0 flex-1">
              <div class="font-mono text-sm text-foreground truncate">{{ row.name }}</div>
              <div v-if="row.owner_kind" class="text-xs text-muted-foreground font-mono truncate">
                {{ row.owner_kind }}/{{ row.owner_name }}
              </div>
            </div>
            <PodStatusPill
              v-if="podNeedsStatusChip(row)"
              :phase="row.phase"
              :tone-override="statusTone(row)"
            />
            <template v-else>
              <!-- 健康行的「无事」标记，和桌面表格同一句话。 -->
              <span class="text-muted-foreground/60 tabular-nums" aria-hidden="true">—</span>
            </template>
            <!-- 判定的那句话，和桌面表格同一句。 -->
            <ReasonChip
              v-if="wordOf(row)?.explain"
              :term="wordOf(row)!.term"
              :context="row.name"
              tone="warning"
              size="xs"
            />
            <StatusChip
              v-else-if="wordOf(row)"
              tone="warning"
              size="xs"
              :label="wordOf(row)!.term"
            />
          </div>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span class="font-mono">{{ row.namespace }}</span>
            <span v-if="nodeShown(row)" class="font-mono">{{ nodeShown(row) }}</span>
            <span class="tabular-nums">{{ row.age ?? '—' }}</span>
            <span v-if="row.restart_count > 0"
              :title="t('pods.restartsCount', { count: row.restart_count })"
              :aria-label="t('pods.restartsCount', { count: row.restart_count })"
              :class="cn(
                'tabular-nums',
                sevOf(row) === 'attention' && 'text-warning font-semibold',
              )">×{{ row.restart_count }}</span>
            <!--
              容器状态点：桌面表格有，手机卡片原来没有。
              于是 390px 上一个 CrashLoopBackOff 的 Pod 只显示绿色的
              「运行中 Running」和重启次数 —— 唯一的故障信号在手机上
              消失了。手机上恰恰是最需要它的地方（不在工位前）。
              名字和桌面那列一致，所以两处说的是同一件事。
            -->
            <!--
              role="img" 不是装饰：没有 role 的元素上写 aria-label 会被
              读屏丢掉（generic 不允许命名）。而这一组点恰恰是手机上唯一
              的故障信号 —— 卡片外层是 <button aria-label="查看 X 详情">，
              按钮名覆盖了内容名，容器信息只以 generic 的身份残留。
              给它 role="img"，它就成为一块有名有姓的图形。
            -->
            <span
              role="img"
              class="flex items-center gap-1"
              :aria-label="t('pods.containersReady', { ready: readyOf(row), total: row.containers.length })"
            >
              <span
                v-for="(c, i) in row.containers"
                :key="i"
                class="inline-block w-1.5 h-1.5 rounded-full"
                :class="containerDotClass(c)"
                :title="containerStateText(c, t('pods.containerReady'), t('pods.containerNotReady'))"
              />
            </span>
          </div>
        </button>
      </div>

      <!-- Pagination footer -->
      <div
        v-if="visiblePods.length > 0"
        class="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-border bg-muted/20 text-xs text-muted-foreground shrink-0"
      >
        <div class="tabular-nums">
          {{ t('pods.pageRange', {
            from: (page - 1) * pageSize + 1,
            to: Math.min(page * pageSize, visiblePods.length),
            total: visiblePods.length.toLocaleString(),
          }) }}
        </div>
        <div class="flex items-center gap-2">
          <!-- 手机上这一排塞不下：「每页 20」和「第 1 / 1 页」各自折成两行，
               四个碎片挤在一起。窄屏只留「共 N 条」+ 上下页，
               每页条数在 sm 以上再出现。 -->
          <label class="hidden sm:flex items-center gap-1.5">
            <span class="whitespace-nowrap">{{ t('pods.perPage') }}</span>
            <AppSelect
              :model-value="String(pageSize)"
              :options="pageSizeOptions"
              :aria-label="t('pods.perPageCount')"
              size="sm"
              @update:model-value="(v) => (pageSize = Number(v))"
            />
          </label>
          <span class="tabular-nums hidden sm:inline whitespace-nowrap">{{ t('pods.pageOf', { page, total: totalPages }) }}</span>
          <!--
            上下页只扩**上下**（`touch-target-y`），不扩左右。

            两枚 36px 的按钮间距 `gap-2`（8px），各自要扩到 44px 需要 5px ——
            合计 10px > 8px，四边都扩会重叠 2px。而重叠区里谁的 z 序在上面谁赢，
            于是「点偏了上一页」会翻到下一页：没有反馈告诉读者他点错了。

            上下扩到 46px（视觉 36px）、左右保持 36px：两枚的圆心距 44px，
            24px 的圆不相交，WCAG 2.5.8 的间距豁免成立。
          -->
          <Button
            variant="outline"
            size="icon-sm"
            class="touch-target-y"
            :disabled="page <= 1"
            :aria-label="t('pods.prevPage')"
            @click="haptic('jump'); page = page - 1"
          >
            <ChevronLeft :size="14" :stroke-width="1.75" />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            class="touch-target-y"
            :disabled="page >= totalPages"
            :aria-label="t('pods.nextPage')"
            @click="haptic('jump'); page = page + 1"
          >
            <ChevronRight :size="14" :stroke-width="1.75" />
          </Button>
        </div>
      </div>
    </Card>
  </div>
</template>
