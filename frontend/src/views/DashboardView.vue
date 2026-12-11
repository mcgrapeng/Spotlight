<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RefreshCw, AlertCircle, Activity, AlertTriangle, ChevronRight, Inbox, Bot } from '@lucide/vue'
import { podsApi } from '@/api/endpoints'
import { useClusterStore } from '@/stores/cluster'
import { useAiStore } from '@/stores/ai'
import { useCachedFetch } from '@/composables/useCachedFetch'
import { usePodList } from '@/composables/usePodList'
import { useRefreshOnVisible } from '@/composables/useRefreshOnVisible'
import { useRelativeTime } from '@/composables/useRelativeTime'
import PageHeader from '@/components/common/PageHeader.vue'
import ReasonChip from '@/components/common/ReasonChip.vue'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn, formatNumber } from '@/lib/utils'
import { isNoisyRestarts } from '@/lib/restart'
import { restartCountOf, verdictBuckets } from '@/lib/podVerdict'
import PodStatusPill from '@/components/pod/PodStatusPill.vue'
import PhaseBar, { type PhaseSlice } from '@/components/common/PhaseBar.vue'
import RestartList from '@/components/common/RestartList.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import type { DashboardOut } from '@/api/types'
import LoadingState from '@/components/common/LoadingState.vue'
import ErrorState from '@/components/common/ErrorState.vue'
import dayjs from '@/utils/dayjs'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// ponytail: 相对时间格式化之前在这个文件里另写了一份（和 Events / PodDetail
// 重复三遍）。现在统一走 useRelativeTime。
const { formatRel } = useRelativeTime()

const cluster = useClusterStore()
const ai = useAiStore()
const stats = ref<DashboardOut | null>(null)
// The cluster/namespace the snapshot on screen belongs to.
const statsTarget = ref<string>('')
const loading = ref(true)
const error = ref<string | null>(null)
// ponytail: 刷新失败单独一个错误位，不复用 error。
//
// error 绑在 <ErrorState> 上，而 ErrorState 会把整个仪表盘换成一张错误页。
// 之前后台轮询失败时，useCachedFetch 把异常写进 error，页面于是从「287 个
// Pod」变成「加载失败」—— 一句代码注释承诺的「保留上一次成功读到的那一版」
// 一次也没兑现。夜里 apiserver 抖一下，整块屏幕就没了。
//
// 现在：error 只管「第一次就没数据」，refreshError 管「有数据但刷新失败」。
const refreshError = ref<string | null>(null)
// ponytail: 「一屏数据都没有」的消息另有一个位置。
//
// `error` 是 useCachedFetch 的（opts.error）：它在每次 load 开头清空自己，
// 后台静默轮询也算一次 —— 所以写进去的消息一分钟后就自己没了，
// 而 stats 已经被集群切换清空，模板三个分支一个都不匹配，页面就成了一片空白。
// 这个 ref 不归那个组合式函数管。
const loadError = ref<string | null>(null)
const refreshing = ref(false)
const lastRefreshed = ref<Date | null>(null)

// ponytail: 仪表盘自己会刷新。
//
// 之前这一页只有三种刷新：进页面、切集群/命名空间、手点「刷新」。开着的
// 页面可以一整天不动 —— 而右上角写着「更新于 几秒前」。那不是刷新，是
// 一句没人维护的谎。
//
// 60 秒一轮，和侧边栏徽标的轮询同频。后端对 dashboard 快照有 5 秒 TTL，
// 所以每分钟只有一次真的打 apiserver（4 个 list 调用），不至于把集群
// 压出褶子；60 秒也够短 —— on-call 的人不会盯着一个一分钟前的数字
// 找罪魁。
const AUTO_REFRESH_MS = 60_000
let autoTimer: ReturnType<typeof setInterval> | null = null

/**
 * 静默刷新：不转刷新按钮，不弹错误。
 *
 * 失败的时候不更新 lastRefreshed —— 「更新于 3 分钟前」本身就是那个
 * 失败的事实，比一个一闪而过的红条诚实。屏幕上的数字是上一次成功读到
 * 的那一版，时间戳告诉读者它有多旧。
 *
 * 静默还意味着不写 error：这个页面的 error 绑着 <ErrorState>，而
 * ErrorState 会把整块仪表盘换成错误页。后台轮询失败一次就丢一屏数据，
 * 是这个产品最不能犯的错。
 */
async function autoRefresh() {
  if (!cluster.activeCluster) return
  const ok = await statsFetch.refresh(true)
  if (ok) {
    lastRefreshed.value = new Date()
    refreshError.value = null
  } else {
    // 静默的是「不弹错误页」，不是「不告诉读者」。快照留着，时刻停在
    // 上一次成功刷新的那一秒。
    refreshError.value = t('dashboard.refreshFailed')
  }
}

const statsFetch = useCachedFetch<DashboardOut>({
  key: '',
  fetcher: () => podsApi.stats(cluster.activeCluster!, cluster.activeNamespace),
  data: stats as unknown as import('vue').Ref<DashboardOut | null>,
  loading,
  error,
  // axios 的原始英文（"Network Error"）不该出现在中文界面上。
  errorFallback: t('state.error'),
  ttlMs: 30_000,
})

/**
 * 行动行的判定汇总。**必须**从 Pod 列表算，不从 stats 算。
 *
 * 板子回答「先看谁」，列表回答「谁需要看」—— 两个答案必须出自同一个
 * 函数，否则同一个 Pod 在两处意见不一。之前行动行用的是
 * `phaseCounts.failed`（裸 phase）加 `isNoisyRestarts`（只有重启轴），于是
 * 一个 ImagePullBackOff、重启不到 10 次的 Pod 哪一行都上不了，而列表把它
 * 染红、算进「只看待处理」。
 *
 * 代价是一次 `/pods`：gzip 后 21KB（310 个 Pod，实测），而 `usePodList`
 * 自带 30 秒 localStorage 缓存、与 Pods 页共享同一个键，所以首屏一次、
 * 切页不重付。把计数搬到后端则会复制一份判定策略，那才是真的贵。
 */
const podSearch = ref('')
const podList = usePodList({
  cluster: computed(() => cluster.activeCluster),
  namespace: computed(() => cluster.activeNamespace),
  search: podSearch,
})
const verdict = computed(() => verdictBuckets(podList.data.value.items))

/**
 * 屏幕上那份快照是不是正在被换成另一个范围。
 *
 * 换**集群**必须清空快照：集群 A 的数字挂在集群 B 的名字下是一句假话，
 * 而且切换本身就是在说「我要看另一个集群」。
 *
 * 换**命名空间**不清空：同集群内换命名空间，读者要看的是「这个范围里还有
 * 什么」，而旧快照和那个问题的答案往往相关（他刚才看到 3 个 Pod 在重启，
 * 现在想知道换个 namespace 情况如何）。清空它会让整屏瞬间变成空白 ——
 * 而 `usePodList` 刻意不这么做（「Do NOT empty `data` here」，同一个论证）。
 * 所以这里保留快照，用这个 ref 把它标成「正在换成 X」。
 *
 * 非 null 时界面上那份快照**不属于**当前顶栏选中的范围，必须说出来 ——
 * 否则读者会把上一个 namespace 的数字当成现在这个的。
 *
 * 存的是**旧**范围的 namespace（提示要说的是「下面仍是 X 的数据」），不是新
 * 目标 —— 写反了提示就指向了读者刚切过去的那个范围。
 */
const staleScope = ref<string | null>(null)

// ponytail: load() now ACTUALLY USES useCachedFetch. Cache hit → 0 network,
// miss → fetch + cache. silent=true → bypass cache (user wants fresh).
async function load(silent = false) {
  if (!cluster.activeCluster) return
  // Rekey here, not at setup: a `computed(...).value` captured at store setup
  // freezes at 'none' and serves one cluster's dashboard for every other one.
  // 命名空间也进键：快照是按命名空间的，键里没有它就会串。
  const target = `dashboard:${cluster.activeCluster}:${cluster.activeNamespace || '_all'}`
  statsFetch.rekey(target)
  error.value = null
  refreshError.value = null
  const targetChanged = target !== statsTarget.value
  // `statsTarget` 是 `dashboard:<cluster>:<ns>`，所以要按段比 —— 集群名在
  // **第二段**。写成 `startsWith(cluster + ':')` 会恒为 false（开头是
  // 'dashboard:'），于是每次切换都被当成换集群，而换集群的分支会清空快照：
  // 换命名空间时整屏空白又回来了。
  const prevCluster = statsTarget.value.split(':')[1] ?? ''
  const clusterChanged = statsTarget.value !== '' && prevCluster !== cluster.activeCluster
  if (targetChanged) {
    // 只在换集群时清空（见 staleScope 的注释）。换命名空间保留快照。
    if (clusterChanged) {
      stats.value = null
      lastRefreshed.value = null
      staleScope.value = null
    } else if (stats.value !== null) {
      // 屏幕上真有快照才需要标 —— 没快照时界面已经是 loading / 错误页。
      // 记下旧范围的 namespace：`statsTarget` 还是旧的（下面才覆盖）。
      const oldNs = statsTarget.value.split(':')[2] ?? '_all'
      staleScope.value = oldNs === '_all' ? t('namespace.all') : oldNs
    }
    statsTarget.value = target
  }
  if (silent) {
    refreshing.value = true
    try {
      // silent: a failed refresh keeps the snapshot on screen. Only the
      // staleness of `lastRefreshed` says anything went wrong.
      const ok = await statsFetch.refresh(true)
      if (ok) {
        lastRefreshed.value = new Date()
        loadError.value = null
        staleScope.value = null
      } else if (stats.value === null) {
        // No snapshot on screen: this has to be the error page. `refreshError`
        // is rendered only inside the `stats` branch, so a failure without a
        // snapshot must not go there (blank page).
        //
        // `stats === null` rather than the targetChanged flag: that flag is
        // one-shot, and switching a cluster fires TWO loads (the cluster
        // watcher and the namespace one), so the first of them already
        // consumed it.
        loadError.value = t('state.error')
      } else {
        refreshError.value = t('dashboard.refreshFailed')
      }
    } finally {
      refreshing.value = false
    }
  } else {
    loading.value = true
    try {
      const v = await statsFetch.loadOrHydrate()
      // A failed first load returns null: the composable has already put
      // the reason in `error`, and the page shows the error state.
      if (v) {
        stats.value = v
        lastRefreshed.value = new Date()
        loadError.value = null
        staleScope.value = null
      }
    } finally {
      loading.value = false
    }
  }
}

onMounted(() => {
  load()
  autoTimer = setInterval(autoRefresh, AUTO_REFRESH_MS)
})
onUnmounted(() => {
  if (autoTimer) clearInterval(autoTimer)
})

// 切回标签页时补刷。后台标签页的定时器会被浏览器节流到 1 分钟甚至更久，
// 切走 20 分钟回来时右上角写的仍是那个旧的绝对时刻 —— 而它是这一屏唯一的
// 新鲜度信号。`autoRefresh` 是静默的：失败时快照留在屏幕上，只把「更新于」
// 停在最后一次成功的那一秒。
useRefreshOnVisible({ refresh: autoRefresh })
watch(() => cluster.activeCluster, () => load())
watch(() => cluster.activeNamespace, () => load(true))

const phaseCounts = computed(() => {
  const s = stats.value
  if (!s) return { running: 0, pending: 0, failed: 0, succeeded: 0 }
  return {
    running: s.running, pending: s.pending, failed: s.failed, succeeded: s.succeeded
  }
})

// ponytail: 阶段分布。DashboardOut 一直带着 running/pending/failed/succeeded，
// 但之前只有 failed 被读到 —— 258 个 running 和 17 个 pending 从来没显示过，
// 一个 287 Pod 的集群在界面上就是四个平级数字。
const phaseSlices = computed<PhaseSlice[]>(() => {
  const c = phaseCounts.value
  return [
    { key: 'running', label: t('phase.Running'), value: c.running, color: 'hsl(var(--success))' },
    // ponytail: 琥珀色只留给「需要处理」。Pending 是「在等调度」，集群的正常
    // 状态 —— 把它染成琥珀等于把「没出故障」说成「需要注意」。
    //
    // 颜色也从「文本色」改成「表面色」：之前用 --muted-foreground（#52525B），
    // 那是给字用的深灰，铺在 12px 高的条上是一块接近黑的实心板，比 258 个
    // Running 的绿块还重。17 个待调度的 Pod 是集群的正常状态，不该是全条
    // 第二抢眼的东西。Pending 和 Succeeded 走两级表面灰，条上只留绿和红
    // 两个有含义的颜色。
    // 三个灰必须两两不同：Succeeded 之前用了 --muted，而 PhaseBar 的底槽
    // 就是 bg-muted —— 那一段画出来和底槽一个颜色，等于没画，而
    // aria-label 里还报着「Succeeded 12」。
    { key: 'pending', label: t('phase.Pending'), value: c.pending, color: 'hsl(var(--muted-foreground) / 0.35)' },
    { key: 'failed', label: t('phase.Failed'), value: c.failed, color: 'hsl(var(--error))' },
    // Succeeded 比 Pending 更淡一级：两级灰在同一根条上要分得开。
    // 实测暗色（主主题）：底槽 rgb(39,39,42)、--border rgb(49,49,53) ——
    // 只差 10/255，等于没画。换成 --muted-foreground 的 18%：两级灰与底槽
    // 在两个主题下都是等距三级（暗 39 / 61 / 82，亮 244 / 215 / 187）。
    { key: 'succeeded', label: t('phase.Succeeded'), value: c.succeeded, color: 'hsl(var(--muted-foreground) / 0.18)' },
  ]
})

/**
 * The phases that actually have pods in them — the legend's job.
 *
 * Zero-valued phases used to take a slot each, and "失败 Failed 0" came
 * with a red dot: the only red on the first screen, marking nothing.
 * Red means failed in this product; the failure count is already in the
 * subtitle, and that is where a zero belongs.
 */
const nonZeroPhases = computed(() => phaseSlices.value.filter((s) => s.value > 0))

// ponytail: noisyRestarts hoisted out of template. Previous version ran
// `stats.restart_top.filter(p => p.restarts > 5).slice(0, 5)` twice per render
// (once for v-if, once for v-for) — now computed once.
//
// 阈值从 `> 5` 换成 isNoisyRestarts（>= 10），跟 hero 用的那一个对齐。
// 之前这张卡的标题写着「频繁重启」，里面却躺着 6 次、7 次、9 次重启的
// Pod，而同一屏的 hero 说「2 个 Pod 频繁重启」—— 同一个词，两个门槛。
// 接到真实集群上一看更明显：重启次数是 157 / 12 / 9 / 9 / 9，卡片列了
// 5 个，hero 说 2 个。
const noisyRestarts = computed(() => {
  const all = stats.value?.restart_top ?? []
  return all.filter(p => isNoisyRestarts(p.restarts)).slice(0, 5)
})

type ActionLink =
  | { name: 'pods'; query?: Record<string, string> }
  | { name: 'events'; query?: Record<string, string> }
  | { name: 'nodes'; query?: Record<string, string> }

const actionItems = computed<Array<{
  severity: 'critical' | 'warning'
  label: string
  detail: string
  link: ActionLink
  /** The number that earns the 48px slot on the first screen. */
  metric: { value: string; unit: string }
}>>(() => {
  const items: Array<{
    severity: 'critical' | 'warning'; label: string; detail: string; link: ActionLink
    metric: { value: string; unit: string }
  }> = []

  // ponytail: 这一行数的是**判定桶**，不是 phase。
  //
  // 原来是 `phaseCounts.failed`，而那是一个字段计数穿上了判定的颜色。真正
  // 坏掉的 Pod 往往 phase 还是 Running（CrashLoopBackOff），或者从没跑到
  // Failed（ImagePullBackOff）—— 按 phase 数就数不到它们，而列表看得见。
  // phase 计数只留在「阶段分布」那根条里，那里明确标注它说的是 phase。
  //
  // 链接是 ?status=error（判定桶），不是 ?status=Failed（phase）。后者的兼容
  // 路径仍留在 lib/podVerdict.ts 里 —— 旧书签不该断。
  const broken = verdict.value.error.length
  if (broken > 0) {
    items.push({
      severity: 'critical',
      label: t('dashboard.actionBrokenPods', { count: broken }),
      detail: t('dashboard.actionBrokenPodsDetail'),
      link: { name: 'pods', query: { status: 'error' } },
      metric: {
        value: formatNumber(broken),
        unit: t('dashboard.unitBrokenPods'),
      },
    })
  }

  if (stats.value?.nodes_ready != null && (stats.value.nodes_total ?? 0) > 0) {
    const notReady = stats.value.nodes_total! - stats.value.nodes_ready
    if (notReady > 0) {
      items.push({
        severity: 'critical',
        label: t('dashboard.actionNodesNotReady', { count: notReady }),
        detail: t('dashboard.actionNodesNotReadyDetail', {
          ready: stats.value.nodes_ready,
          total: stats.value.nodes_total,
        }),
        link: { name: 'nodes' },
        metric: { value: formatNumber(notReady), unit: t('dashboard.unitNotReadyNodes') },
      })
    }
  }

  // ponytail: 这一行是**整个 warning 判定桶**，不只是重启多的那几个。
  //
  // 原来只数 `isNoisyRestarts`（>= 10），于是「在跑但没就绪」（就绪探针
  // 挂了 62 天那种）重启次数安静，它哪一行行动行都上不了 —— 而列表把它
  // 标成「需要人看一眼」。同一个问题，两个答案。
  //
  // 频繁重启排在告警事件前面。两者严重级别相同（都是 warning），排序是
  // 稳定的，所以谁先入队谁排前面。「N 个 Pod 需要人看一眼（最高 284 次）」
  // 点名了要看的对象，「N 个 Warning 事件」只是一个计数 —— 而告警计数里
  // 往往就是同一个崩溃循环，换个单位说了一遍。
  const attention = verdict.value.warning
  if (attention.length > 0) {
    const worst = Math.max(...attention.map(p => restartCountOf(p)))
    items.push({
      severity: 'warning',
      label: t('dashboard.actionNeedsAttention', { count: attention.length }),
      // 详情说人话：具体是哪几个 Pod 交给「频繁重启」那张表。
      detail: t('dashboard.actionNeedsAttentionDetail'),
      // ponytail: 链接把「只看待处理」和「按重启倒序」一起打开。
      //
      // 之前是 { sort: 'restarts', dir: 'desc' } —— 287 个 Pod 按重启排，
      // 罪魁在第一行但 286 个健康的也在里面。现在两个条件一起给，读者
      // 落地看到的就是这 N 个。
      link: { name: 'pods', query: { attention: '1', sort: 'restarts', dir: 'desc' } },
      // 284 是这一屏里最刺眼的数字，之前它躺在右下角 16px 的表里。
      // 48px 的主位应该放数字，不是放一句短语。
      //
      // 但它说的是**单个 Pod 的最高值**，不是这 N 个的总和 —— 单位里标
      // 出「最高」，否则一行里是两种度量语义。
      metric: { value: formatNumber(worst), unit: t('dashboard.unitRestarts') },
    })
  }

  if (stats.value?.warning_events && stats.value.warning_events > 0) {
    // ponytail: 「有几条告警」和「这条告警吵了多少次」是两个数。
    //
    // 真实集群上只有 1 条 Warning（FailedToRetrieveImagePullSecret），
    // 从 9 月 8 日起已经重复了 49,002 次。仪表盘只写「1 个 Warning
    // 事件」，读者读到的是「发生过一次」—— 那个 1 回答的是「几件事
    // 不对」，不是「多吵」。一个六周没停过的告警写着「1」，读起来
    // 像已经翻篇了。
    //
    // 两个数一起给：主位是「几件事」（1），副位是「多吵」（49,002）。
    // 没有重复次数（count = 1）的时候就不加这半句。
    const repeats = Math.max(0, ...(stats.value.recent_warns ?? []).map(w => w.count ?? 1))
    items.push({
      severity: 'warning',
      label: t('dashboard.actionWarningEvents', { count: stats.value.warning_events }),
      detail: repeats > 1
        ? t('dashboard.actionWarningEventsRepeated', { count: formatNumber(repeats) })
        : t('dashboard.actionWarningEventsDetail'),
      link: { name: 'events', query: { type: 'Warning' } },
      metric: {
        value: formatNumber(stats.value.warning_events),
        unit: t('dashboard.unitWarningEvents'),
      },
    })
  }

  return items.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1
    return 0
  })
})

// ponytail: 首屏主位是「最该管的一件事」，不是一个永远不会变红的健康分。
// 重启 21,320 次的 Pod phase 仍然是 Running，健康分照旧是 94% —— 一个说不了
// 「坏」的数字会持续把注意力从故障上拿走。所以健康分降级成阶段条下面一行
// 事实说明，判定句（「一切正常」这类）整段删掉。
//
// 主位放的是这一项的数字，48px 配数字，配短语太浪费 —— 「3 个 Pod 频繁
// 重启」七个中文字在手机上折两行，把整屏往下推。
const heroAction = computed(() => actionItems.value[0] ?? null)

/**
 * 从一条行动项生成一个已经写好的问题。
 *
 * 预填的问题必须是**这一条**的，不能是「发生了什么」这种空话 —— 空话等于
 * 把工作推回给读者。行动项的 `label` 已经是一句完整的话（“3 个 Pod 频繁
 * 重启”），而读者想知道的是「为什么」，所以直接接上去。
 *
 * 只对能问出“为什么”的类型开放：节点没就绪是集群基础设施问题，而
 * 「为什么有 25 条告警」不是一个有答案的问题（告警本身已经是答案）。
 * 所以只有 Pod 相关的两类带这个入口。
 */
function askAbout(item: { label: string; link: ActionLink }): void {
  const isPodTopic = item.link.name === 'pods'
  ai.openAsk(
    isPodTopic
      ? t('dashboard.askAiQuestionWhy', { topic: item.label })
      : t('dashboard.askAiQuestionWhat', { topic: item.label }),
  )
}
const heroTitle = computed(() => heroAction.value?.label ?? t('dashboard.heroAllClear'))
const heroDetail = computed(() => heroAction.value?.detail ?? t('dashboard.heroAllClearHint'))
const heroMetric = computed(() => heroAction.value?.metric ?? null)
const heroTone = computed(() => {
  if (!heroAction.value) return 'text-success'
  return heroAction.value.severity === 'critical' ? 'text-error' : 'text-warning'
})

// ponytail: 值变了，主位的数字动一下。
//
// 仪表盘每分钟自己刷新，刷新完 21,320 变成 3,200 —— 48px 的数字直接被
// 换掉，没有任何动静。盯着这块屏的人很可能根本没发现数字变了，于是
// 以为「还是 21,320」。
//
// key 在值变化时加一，元素被换掉，animate-value-in 就跑一次。第一次渲染
// 不动（key 是 0，没有动画类）：进场动效不是这条规则要的东西，这条规则
// 只管「数据到了」。
const heroValueKey = ref(0)
watch(() => heroMetric.value?.value, (v, old) => {
  // ponytail: 第一次不算「变了」。数据第一次到的时候，old 是 undefined，
  // 条件成立会把 key 加一，于是每次进页面都重播一次「值变了」的入场动画。
  // 进场动效和「值变了」动效是两件事：前者属于组件，后者属于数据。
  if (old === undefined) return
  if (v !== undefined && v !== old) heroValueKey.value += 1
})

// ponytail: 主位讲第一件事，下面这张卡讲剩下的。以前两张卡讲的是同一句
// 话（actionItems[0]），中间只隔 60px —— 看的人会当成渲染 bug。
const restItems = computed(() => actionItems.value.slice(1))

const compactStats = computed(() => {
  const s = stats.value
  if (!s) return ''
  // 节点读不到时说「不可读」，不显示 0/null：那是关于集群的假事实。
  const nodes =
    s.nodes_ready === null || s.nodes_ready === undefined ||
    s.nodes_total === null || s.nodes_total === undefined
      ? t('dashboard.nodesUnreadable')
      : t('dashboard.nodesReadyCount', { ready: s.nodes_ready, total: s.nodes_total })
  return t('dashboard.compactStats', {
    total: formatNumber(s.total_pods),
    nodes,
  })
})

const recentActivity = computed(() => {
  const items: Array<{ time: string; icon: string; label: string; pod: string }> = []
  // server now inlines recent_warns in /pods/stats (warning-only, cap 8) —
  // iterate directly, no extra client-side filter.
  const evs = stats.value?.recent_warns ?? []
  for (let i = 0; i < evs.length && items.length < 8; i++) {
    const ev = evs[i]
    if (ev.last_seen) {
      items.push({
        time: formatRel(ev.last_seen),
        icon: 'warn',
        label: ev.reason,
        pod: `${ev.namespace}/${ev.involved_name}`,
      })
    }
  }
  return items
})
</script>

<template>
  <LoadingState v-if="!stats && loading" />
  <!-- ponytail: 只有「一屏数据都没有」才整页换成错误页。有数据的时候，
       刷新失败只更新 refreshError，快照留在屏幕上。 -->
  <ErrorState v-else-if="(error || loadError) && !stats" :message="error || loadError || ''" @retry="load" />
  <div v-else-if="stats">

    <PageHeader :title="t('route.dashboard')" :subtitle="compactStats">
      <template #actions>
        <!--
          ponytail: 可见的是绝对时刻，相对时间做 title。
          相对时间是一句关于「现在」的话，读者要信浏览器的时钟；绝对时刻
          是一个能复述的事实 —— 凌晨三点跟人确认「你看到的是哪一版」的时候，
          要的是后者。上一轮审计的建议就是这个方向，之前实现反了。
        -->
        <span
          class="text-xs text-muted-foreground tabular-nums hidden sm:inline"
          :title="lastRefreshed ? t('dashboard.updatedTitle', {
            stamp: dayjs(lastRefreshed).format('YYYY-MM-DD HH:mm:ss'),
            rel: formatRel(lastRefreshed.toISOString()),
          }) : undefined"
        >
          {{ lastRefreshed ? t('dashboard.updatedAt', { time: dayjs(lastRefreshed).format('HH:mm:ss') }) : '' }}
        </span>
        <!-- ponytail: 刷新失败是一条小字，不是整页错误。快照还在屏幕上，
             「更新于 3 分钟前」已经说明它有多旧。 -->
        <span v-if="refreshError" class="text-xs text-warning" role="status">
          {{ refreshError }}
        </span>
        <Button variant="outline" size="sm" :loading="refreshing" @click="load(true)" :aria-label="t('dashboard.refresh')">
          <template #icon>
            <RefreshCw :size="14" :stroke-width="1.75" />
          </template>
          {{ t('dashboard.refresh') }}
        </Button>
      </template>
    </PageHeader>

    <!--
      ponytail: 换命名空间时旧快照留在屏上（见 staleScope），而它不属于顶栏
      选中的范围了。必须说清「下面这些数字属于哪个范围」，否则读者会把上一
      个 namespace 的数当成刚切过去的那个 —— 和「把权限问题说成 0 个 Pod」
      是同一类错误：界面上有一个真数字，但它说的不是读者以为的那件事。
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

    <!--
      分诊板：这一屏只回答「先看谁」。

      原来是两张卡：一张 48px 大数字的 hero（左边数字、右边阶段条，中间空
      一大片），一张行动项卡。分诊板把它们合成一块板 —— 下一个动作在最上面，
      唯一的光标 + 被灯照亮的那一行；其余行动项按严重度排在下面；阶段分布
      收成板底的一条。密度上去了，焦点更准。
    -->
    <section
      class="mb-4 rounded-card border border-border bg-card overflow-hidden"
      :class="staleScope && 'stale-dim'"
    >
      <!--
        ponytail: 「问 AI」入口。

        产品定位是「会替你想事情的驾驶舱」，但 AI 面板只能被**叫出来** ——
        ⌘J、⌘K、侧栏按钮、Pod 详情的按钮，全都要读者先想到「我要问 AI」。
        而分诊板恰恰是他看着一行数字、最想知道「为什么」的时刻。

        所以入口放在这一行旁边，而且带着一个已经写好的问题（预填进提问框，
        读者可以改）。这不是 AI 自己跳出来 —— 主动性是「入口出现在该出现的
        地方」，不是弹窗。

        合法嵌套：行动行本身是一个 router-link，按钮不能嵌在里面（<a> 里放
        <button> 是非法交互）。所以这里用和事件页同一套「拉长链接」：容器是
        relative，链接用 ::after 铺满整行，按钮 z-10 浮在它上面。DOM 里仍然
        只有一个链接、一个按钮。
      -->
      <div v-if="heroAction" class="relative flex items-stretch border-b border-border lamp-row">
        <router-link
          :to="heroAction.link"
          class="relative flex flex-1 min-w-0 items-center gap-3 px-4 py-3 transition-colors ease-app dur-fast hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring after:absolute after:inset-0 after:content-[''] max-sm:flex-wrap"
        >
          <!--
            窄屏两行，不是挤成一团。

            390 上判定句原来被挤成三行折行、支撑句截成「Sorted b…」，而
            284 + 次重启 + 去看看 + 问 AI 占着同一行 —— 这一行的职责是说
            *是什么*，被切掉的恰恰是那个数字的含义。

            所以 sm 以下：第一行是判定句（身份那行），第二行是数字 + 单位 +
            动作。灯边和严重度格子留在第一行。判定句不截断（sm:truncate），
            宁可换行也不少字。
          -->
          <div class="flex flex-1 min-w-0 items-center gap-2">
            <span class="next-cursor" aria-hidden="true" />
            <span
              class="acuity-cell shrink-0"
              :class="heroAction.severity === 'critical' ? 'bg-error' : 'bg-warning'"
              aria-hidden="true"
            />
            <div class="flex-1 min-w-0">
              <div class="text-sm font-semibold text-foreground">{{ heroTitle }}</div>
              <div class="text-xs text-muted-foreground sm:truncate">{{ heroDetail }}</div>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0 max-sm:basis-full max-sm:pl-6">
            <span
              v-if="heroMetric"
              :key="heroValueKey"
              class="font-mono tabular-nums text-2xl md:text-3xl font-bold tracking-tight shrink-0"
              :class="[heroTone, heroValueKey > 0 ? 'animate-value-in' : '']"
            >{{ heroMetric.value }}</span>
            <span v-if="heroMetric" class="text-xs text-muted-foreground shrink-0">{{ heroMetric.unit }}</span>
            <span class="inline-flex items-center gap-1 text-xs font-medium text-foreground shrink-0">
              {{ t('dashboard.heroOpen') }}
              <ChevronRight :size="14" :stroke-width="2" aria-hidden="true" />
            </span>
          </div>
        </router-link>
        <button
          type="button"
          class="relative z-10 self-center mr-3 shrink-0 inline-flex items-center gap-1.5 min-h-6 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground transition-colors ease-app dur-fast hover:text-foreground hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          :aria-label="t('dashboard.askAiAbout', { topic: heroTitle })"
          :title="t('dashboard.askAiAbout', { topic: heroTitle })"
          @click="askAbout(heroAction)"
        >
          <Bot :size="13" :stroke-width="1.75" aria-hidden="true" />
          <span class="hidden sm:inline">{{ t('dashboard.askAi') }}</span>
        </button>
      </div>
      <div v-else class="px-4 py-3 border-b border-border">
        <div class="text-sm font-semibold" :class="heroTone">{{ heroTitle }}</div>
        <p class="text-xs text-muted-foreground mt-0.5">{{ heroDetail }}</p>
      </div>

      <router-link
        v-for="(item, i) in restItems"
        :key="i"
        :to="item.link"
        class="flex items-center gap-3 px-4 py-2.5 border-b border-border transition-colors ease-app dur-fast hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span
          class="acuity-cell"
          :class="item.severity === 'critical' ? 'bg-error' : 'bg-warning'"
          aria-hidden="true"
        />
        <div class="flex-1 min-w-0">
          <div class="text-sm">{{ item.label }}</div>
          <div class="text-xs text-muted-foreground truncate">{{ item.detail }}</div>
        </div>
        <span class="font-mono tabular-nums text-sm font-medium shrink-0">{{ item.metric.value }}</span>
        <ChevronRight class="shrink-0 text-muted-foreground" :size="14" :stroke-width="1.75" aria-hidden="true" />
      </router-link>

      <div class="px-4 py-3 bg-muted/30">
        <div class="mb-2 text-xs text-muted-foreground tracking-wide">{{ t('dashboard.phaseDistribution') }}</div>
        <PhaseBar :slices="phaseSlices" height="12px" />
        <div class="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
          <div v-for="s in nonZeroPhases" :key="s.key" class="flex items-center gap-1.5 text-xs">
            <span class="size-2 rounded-full shrink-0" :style="{ background: s.color }" aria-hidden="true" />
            <span class="text-muted-foreground">{{ s.label }}</span>
            <span class="font-mono tabular-nums font-medium">{{ formatNumber(s.value) }}</span>
          </div>
        </div>
      </div>
    </section>

    <!--
      ponytail: 两张 StatCard 整行删掉。

      「告警 25」和上面行动卡里的「25 个 Warning 事件」是同一件事，只隔了
      60px，一个在 26px 一个在 14px；「节点 3/3」和副标题里的「3/3 节点」
      也是同一件事。四个数字里有两个是重复的，剩下两个（告警、节点）在
      真实集群上又都是非信号 —— 一个集群只有 1 条告警、3 个节点全 Ready。

      数字去重之后，这一行就没有内容了。空出来的地方不补东西：首屏该
      回答「现在最该管的是什么」，多摆两张卡只会让那个答案更不响。
      节点和告警的细节分别在 Nodes 页和 Events 页。
    -->

    <!-- Section 3: Recent Activity + Top Noisy -->
    <!--
      ponytail: 两张卡各占一半，各按内容高。
      之前是 2/3 + 1/3，比例是拍的：真实集群上「最近活动」只有 1 行
      （Warning 只有一条，一直在重复触发），于是 2/3 那张卡里六成是空白，
      而 1/3 那张卡挤着 2 根条。items-start 让每张卡按自己的内容高，
      忙的集群上活动多，左边自然长一点。
    -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6 items-start">
      <!-- Recent activity -->
      <Card class="p-0">
        <CardContent class="p-4">
          <h2 class="text-base font-semibold mb-3 flex items-center gap-2">
            <Activity :size="16" :stroke-width="1.75" />
            {{ t('dashboard.recentActivity') }}
            <span class="text-xs text-muted-foreground ml-auto">{{ t('dashboard.recentActivityWindow') }}</span>
          </h2>
          <!-- ponytail: 空态收成一行。共享的 EmptyState 是 40px 图标 + py-16 的
               居中大块，在「没有事件」时占了整个下半屏的四成面积，说的却只是
               没有事件。真正的信号（重启次数）在右边的条形图里。 -->
          <div
            v-if="recentActivity.length === 0"
            class="flex items-center gap-2 py-3 text-sm text-muted-foreground"
          >
            <Inbox :size="16" :stroke-width="1.75" aria-hidden="true" />
            {{ t('dashboard.recentActivityEmpty') }}
          </div>
          <ol v-else class="space-y-1.5">
            <!--
              ponytail: 窄屏上 Pod 名换到第二行。

              390 宽时这一行放不下：FailedToRetrieveImagePullSecret 这样的
              长 reason 有 237px，加上格子 + 时间就已经顶出卡片 4px，Pod 名
              一列被挤到 0。芯片在窄屏封顶 180px（弹层和 title 里仍是全文），
              Pod 名整行落到下面，缩进 108px 对齐芯片左沿 —— 20 格子 + 12
              间距 + 64 时间 + 12 间距。sm 以上一切照旧。
            -->
            <li
              v-for="(item, i) in recentActivity"
              :key="i"
              class="flex flex-wrap items-start gap-x-3 gap-y-1 text-sm py-1"
            >
              <span
                class="shrink-0 w-5 flex justify-center pt-1.5"
                aria-hidden="true"
              >
                <!-- 事件类型用格子，和事件页、Pod 详情的事件页签是同一个东西。 -->
                <span
                  class="acuity-cell"
                  :class="item.icon === 'warn' ? 'bg-warning' : 'bg-muted-foreground/40'"
                />
              </span>
              <span class="shrink-0 text-xs text-muted-foreground w-16 tabular-nums">{{ item.time }}</span>
              <!--
                这是事件的 reason，和事件页那枚是同一个词。事件页那枚可以
                点开看解释，这枚不能——同样的外观、不同的行为，读者只能
                靠试才知道哪个能点。统一走 ReasonChip。

                同时它不能截断。Raw Term Rule：reason 是 K8s 的字段值，
                读者要能把它原样复制去敲 kubectl / 去搜。之前这里套了
                `max-w-[180px] truncate`，于 390px 上把
                `FailedToRetrieveImagePullSecret` 切成
                `FailedToRetrieveImagePull…` —— 看到的词敲不出来。

                宽度其实有的是：同一行的 pod 名在窄屏本来就是 w-full 独占
                一行（见下一行的 max-sm:pl-[108px]），芯片那行只剩图标、
                时间和芯片自己。

                极长的词在窄屏换行而不是被切：chip.ts 的 `whitespace-nowrap`
                是给「运行中 Running」这种双词徽章定的（折行后读起来像两个
                标签），而单个标识符断行仍然是同一个标识符，不产生歧义。
                一个词宁可折行，也不能少一个字符。
              -->
              <ReasonChip
                :term="item.label"
                :context="item.pod"
                size="xs"
                tone="neutral"
                class="shrink-0 max-w-full font-mono text-foreground max-sm:whitespace-normal max-sm:break-all"
              />
              <!--
                pod 名也不截断：它和 reason 一样是读者要拿去敲 kubectl 的字面量，
                而 `lumen-pg/pg-main-daily-202612…` 丢了尾部 —— 同一个工作负载
                滚动一次就换尾，截了尾就认不出是哪一次。

                窄屏它本来就在自己那一行（w-full + 左侧 108px 缩进对齐时间），
                所以换行不推挤任何东西；sm 以上才与芯片同行，那时让芯片先占位、
                它去截断（min-w-0 truncate 仍在，作为兑底）。
              -->
              <span class="w-full sm:w-auto sm:flex-1 min-w-0 font-mono text-xs max-sm:pl-[108px] max-sm:break-all sm:truncate">{{ item.pod }}</span>
            </li>
          </ol>
        </CardContent>
      </Card>

      <!-- Top noisy (1/3 width on lg) -->
      <Card class="p-0">
        <CardContent class="p-4">
          <h2 class="text-base font-semibold mb-3 flex items-center gap-2">
            <AlertTriangle :size="16" :stroke-width="1.75" />
            {{ t('verdict.frequentRestarts') }}
          </h2>
          <EmptyState
            v-if="noisyRestarts.length === 0"
            :title="t('dashboard.frequentRestartsEmpty')"
          />
          <RestartList v-else :items="noisyRestarts" />
        </CardContent>
      </Card>
    </div>

  </div>
</template>
