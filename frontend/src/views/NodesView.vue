<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { RefreshCw, Server, Search, X } from '@lucide/vue'
import PageHeader from '@/components/common/PageHeader.vue'
import LoadingState from '@/components/common/LoadingState.vue'
import ErrorState from '@/components/common/ErrorState.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import StatusChip from '@/components/common/StatusChip.vue'
import PermissionDenied from '@/components/common/PermissionDenied.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn, parseCPU, parseMemory, formatMillicores, formatMiB } from '@/lib/utils'
import { nodesApi } from '@/api/endpoints'
import { useClusterStore } from '@/stores/cluster'
import { useCachedFetch } from '@/composables/useCachedFetch'
import { useStaleNotice } from '@/composables/useStaleNotice'
import type { NodeOut } from '@/api/types'

const cluster = useClusterStore()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const nodes = ref<NodeOut[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const errorStatus = ref<number | null>(null)
const errorPermission = ref<string | null>(null)
/** 「屏幕上的数据有多旧」—— 断网后这一页以前什么都不说。 */
const stale = useStaleNotice()

const nodesFetch = useCachedFetch<NodeOut[]>({
  key: '',
  fetcher: () => nodesApi.list(cluster.activeCluster!),
  data: nodes,
  loading,
  error,
  errorStatus,
  errorPermission,
  errorFallback: t('state.error'),
  ttlMs: 60_000,
})

/**
 * 403 = 节点列表被访问控制裁掉了，不是「集群没有节点」。
 *
 * 这两件事必须分开：前者是权限问题，重试不会变好，而且它会伪装成
 * 「集群是空的」——对一个运维工具来说，把权限问题说成事实比报错
 * 危险得多，读者会以为集群健康。后端在节点列表为空但 Pod 明明引用了
 * 节点时抛 403（见 adapter.list_nodes），这里把它翻译成一句话，
 * 并且不给出无用的「重试」按钮。
 */
const permissionDenied = computed(() => errorStatus.value === 403)

async function load() {
  if (!cluster.activeCluster) return
  // Rekey here, not at setup: `computed(...).value` captured above would be
  // frozen at 'none' and serve one cluster's nodes for every other cluster.
  nodesFetch.rekey(`nodes:${cluster.activeCluster}`)
  // 换了一个集群：旧时间戳不属于新范围（「更新于 3 分钟前」说的是上一份数据）。
  stale.reset()
  nodesFetch.hydrateFromCache()
  if (nodes.value.length > 0) {
    // 从缓存填上了数据：那份数据是 `loadedAt` 那一刻读到的，不是刚刚。
    stale.markLoadedAt(nodesFetch.loadedAt.value || Date.now())
  }
  // Through useCachedFetch, not a direct `nodesApi.list`: it carries the
  // supersede guard (a slow cluster A must not overwrite a fast cluster B)
  // and it writes the cache — the TTL was a no-op while the view filled
  // `nodes` by hand.
  const ok = await nodesFetch.load()
  if (ok) stale.markLoaded()
  else if (nodes.value.length > 0) stale.markFailed(error.value)
}

onMounted(load)
watch(() => cluster.activeCluster, load)

const ready = computed(() => nodes.value.filter((n) => n.status === 'Ready').length)
const notReady = computed(() => nodes.value.length - ready.value)
const totalPods = computed(() => nodes.value.reduce((sum, n) => sum + n.pod_count, 0))
const subtitle = computed(() => {
  // 权限被拒时不说节点数量：0 个节点不是「尚无节点」这个事实，
  // 而是没读到这个列表。副标题在这里重复那个假陈述，比什么都不说更糟。
  if (permissionDenied.value) return t('nodes.subtitleDenied')
  const total = nodes.value.length
  if (!total) return t('nodes.subtitleEmpty')
  const pct = Math.round((ready.value / total) * 100)
  return t('nodes.subtitle', { total, ready: ready.value, pct })
})

// ── 筛选：状态 + 名称搜索 ────────────────────────────────────────────────
//
// 这一页以前一个筛选器都没有：50 个节点的集群里找那个 NotReady 的，只能
// 滚。而「哪个节点没就绪」恰恰是值班时来这一页的理由 —— 顶部那张卡已经
// 写着「2 个没就绪」，却没有任何动作能直接看到它们。
//
// 两个都进 URL（`?status=` / `?q=`）：和 Pod 列表、事件页同一个理由 ——
// 「集群里 worker-07 没就绪」这句话得能复制给同事。
//
// **不改 `ready` / `notReady` / `totalPods` / `subtitle`**：那四个数说的是
// 整个集群。筛选只决定「卡片区显示哪几个」，顶部那三张卡必须继续说集群的
// 事实 —— 否则「筛选出 2 个」会被读成「集群只有 2 个节点」。
const VALID_STATUS = new Set(['all', 'ready', 'notready'])
const statusFilter = computed<string>({
  get() {
    const v = (route.query.status as string | undefined)?.toLowerCase()
    return v && VALID_STATUS.has(v) ? v : 'all'
  },
  set(v) {
    const newQuery = { ...route.query }
    if (v === 'all') delete newQuery.status
    else newQuery.status = v
    router.replace({ query: newQuery })
  },
})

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

/** 搜的是读者会想到的字段：节点名、角色、OS 镜像。 */
function nodeMatchesQuery(n: NodeOut, q: string): boolean {
  if (n.name.toLowerCase().includes(q)) return true
  if ((n.roles ?? []).some((r) => r.toLowerCase().includes(q))) return true
  if ((n.os_image ?? '').toLowerCase().includes(q)) return true
  return false
}

const visibleNodes = computed(() => {
  let list = nodes.value
  if (statusFilter.value === 'ready') list = list.filter((n) => n.status === 'Ready')
  else if (statusFilter.value === 'notready') list = list.filter((n) => n.status !== 'Ready')
  const q = searchQuery.value.trim().toLowerCase()
  if (q) list = list.filter((n) => nodeMatchesQuery(n, q))
  return list
})

/**
 * 状态芯片的选项与计数。
 *
 * 计数必须受**搜索词**约束，不受状态档位约束 —— 芯片的整个作用是「点了会
 * 看到几行」。所以先按搜索词过滤，再数各状态；否则搜「worker」时「没就绪 2」
 * 说的是整个集群，而点了它得到 1 行。
 */
const statusOptions = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const pool = q ? nodes.value.filter((n) => nodeMatchesQuery(n, q)) : nodes.value
  const readyCount = pool.filter((n) => n.status === 'Ready').length
  return [
    { value: 'all', label: t('nodes.filterAll'), count: pool.length },
    { value: 'ready', label: t('nodes.filterReady'), count: readyCount },
    { value: 'notready', label: t('nodes.filterNotReady'), count: pool.length - readyCount },
    // 计数为 0 的筛选项不渲染（DESIGN.md 的 Don't）。一枚写着「未就绪 0」
    // 的芯片什么也筛不出来，它只是一颗噪音。「全部」永远在 —— 它是退出
    // 筛选的那条路。
  ].filter((o) => o.value === 'all' || o.count > 0)
})

// ponytail: 归一化为同单位，避免 "64322Mi / 128Gi" 视觉对齐问题
const cpuMc = (s: string) => parseCPU(s)
const memMib = (s: string) => parseMemory(s)

// 算 allocatable / capacity 比例，仅作文本标注，不画 bar（没有 metrics-server，
// CPU/内存 bar 无法表达真实使用率，画上去反而误导）。
function allocRatio(alloc: string, cap: string, parser: (s: string) => number): number {
  const total = parser(cap)
  if (!total) return 0
  return Math.round((parser(alloc) / total) * 100)
}

// Pre-parse all the strings once per nodes change — was 2 regex parses per
// node per render before; with 50+ nodes and 4 re-renders per refresh
// that's 400+ useless parse calls. Now O(N) per refresh.
const nodeDisplays = computed(() =>
  visibleNodes.value.map((n) => {
    const cpuAllocMc = cpuMc(n.cpu_allocatable)
    const cpuCapMc = cpuMc(n.cpu_capacity)
    const memAllocMib = memMib(n.memory_allocatable)
    const memCapMib = memMib(n.memory_capacity)
    return {
      node: n,
      cpu: {
        alloc: formatMillicores(cpuAllocMc),
        cap: formatMillicores(cpuCapMc),
        allocRatio: cpuCapMc ? Math.round((cpuAllocMc / cpuCapMc) * 100) : 0,
      },
      mem: {
        alloc: formatMiB(memAllocMib),
        cap: formatMiB(memCapMib),
        allocRatio: memCapMib ? Math.round((memAllocMib / memCapMib) * 100) : 0,
      },
    }
  }),
)

// 把每个 Node 的主要告警信息抽象出来，卡片顶部一行 banner 用
type Issue =
  | { kind: 'critical'; label: string }
  | { kind: 'warning'; label: string }
  | null

function nodeIssue(d: typeof nodeDisplays.value[number]): Issue {
  if (d.node.status !== 'Ready') return { kind: 'critical', label: t('nodes.issueNotReady') }
  if (d.cpu.allocRatio < 20) {
    return { kind: 'warning', label: t('nodes.issueCpuHeadroom', { pct: d.cpu.allocRatio }) }
  }
  if (d.mem.allocRatio < 20) {
    return { kind: 'warning', label: t('nodes.issueMemoryHeadroom', { pct: d.mem.allocRatio }) }
  }
  return null
}

/**
 * 节点的严重度格子 —— 与 Pod 行、病历条、日志行同一套四色。
 *
 * DESIGN.md 的 Verdict Cell Rule：同一个对象的严重度格子在全局只有一种
 * 颜色，不允许某处用胶囊、另一处用圆点。节点之前根本没进这套系统。
 */
function nodeAcuityClass(d: typeof nodeDisplays.value[number]): string {
  const issue = nodeIssue(d)
  if (issue?.kind === 'critical') return 'bg-error'
  if (issue) return 'bg-warning'
  return 'bg-success'
}

// 节点上限是集群事实（kubelet --max-pods，取自 allocatable.pods），不是
// 常量。拿不到就没有上限 —— 不编一个 110 再当成事实断言（各集群 30/110/
// 250 不等，「超出上限，调度器会拒绝」在错的数字上就是假事实）。
function podPct(n: NodeOut): number {
  const max = n.allocatable_pods
  if (!max || max <= 0) return 0
  if (n.pod_count <= max) return Math.round((n.pod_count / max) * 100)
  return 100  // 超载 bar 顶到 100%，靠颜色提示
}
function podOverloaded(n: NodeOut): boolean {
  const max = n.allocatable_pods
  return !!max && max > 0 && n.pod_count > max
}
/** 只在 podOverloaded() 为真时进模板 —— 那时上限一定已知。 */
function podOverCount(n: NodeOut): number {
  return n.pod_count - (n.allocatable_pods ?? 0)
}
// ponytail: 仅 Pod 利用率有真实数据（pod_count / allocatable_pods），保留 bar；
// CPU/内存没有 metrics-server，画 bar 反而误导用户以为在展示使用率。
</script>

<template>
  <div class="space-y-5">
    <PageHeader :title="t('route.nodes')" :subtitle="subtitle">
      <template #actions>
        <span
          v-if="stale.visible()"
          class="text-xs text-warning"
          role="status"
          aria-live="polite"
        >{{ stale.failure() }} · {{ stale.age() }}</span>
        <Button variant="outline" size="sm" :loading="loading" @click="load" :aria-label="t('nodes.refresh')">
          <template #icon>
            <RefreshCw :size="14" :stroke-width="1.75" />
          </template>
          {{ t('nodes.refresh') }}
        </Button>
      </template>
    </PageHeader>

    <!--
      Gated on the data, not on `loading`: `!loading &&` made the whole row
      vanish on every cluster / namespace refetch and pop back. Same flash as
      the pods table and the log panel.

      总量降级成一行小字，不再是三张 30px 数字的卡。

      DESIGN.md 的设计论文拒绝的正是「侧边栏 + 卡片画廊 + 空卡片里一个大
      数字」，这一页原来三样全占。数字还在，只是不再是全页最重的形状 ——
      这一页该回答的是「哪个节点要人看一眼」，不是「集群有几个节点」。

      这三个数仍然是**集群**的事实，不受筛选影响（筛选只决定下面显示哪几
      行）。未就绪为 0 时不出声：无事可报就别报，和状态胶囊同一条规则。
    -->
    <div v-if="nodes.length" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span>{{ t('nodes.statTotal') }} <span class="font-medium text-foreground tabular-nums">{{ nodes.length }}</span></span>
      <span aria-hidden="true" class="opacity-30">·</span>
      <span>{{ t('nodes.statReady') }} <span class="font-medium text-foreground tabular-nums">{{ ready }}</span></span>
      <span v-if="notReady" class="text-warning">{{ t('nodes.statReadyHint', { count: notReady }) }}</span>
      <span aria-hidden="true" class="opacity-30">·</span>
      <span>{{ t('nodes.statPods') }} <span class="font-medium text-foreground tabular-nums">{{ totalPods }}</span></span>
    </div>

    <!--
      筛选：状态 + 名称搜索。
      这一页以前一个筛选器都没有 —— 50 个节点的集群里找那个 NotReady 的只能
      滚，而顶部那张卡已经写着「2 个没就绪」却没有任何动作能直接看到它们。

      没权限读的时候不显示：每个计数都从一份没读到的数据算出来。

      **不能放进下面那个 `v-if` / `v-else-if` 链里** —— 一个独立的 `v-if` 会把
      链打断，后面的卡片区和空态全部变成不可达（实测：卡片区消失，只剩
      筛选条和顶部统计）。
    -->
    <div
      v-if="!permissionDenied && !error && nodes.length"
      class="flex flex-wrap items-center gap-2"
      role="search"
      :aria-label="t('nodes.filtersLabel')"
    >
      <div class="inline-flex items-center rounded-md border border-border" role="group" :aria-label="t('nodes.filterByStatus')">
        <button
          v-for="opt in statusOptions"
          :key="opt.value"
          type="button"
          :aria-pressed="statusFilter === opt.value"
          :class="cn(
            'inline-flex items-center gap-2 h-8 px-3 text-xs font-medium transition-colors ease-app dur-fast first:rounded-l-md last:rounded-r-md',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            statusFilter === opt.value
              ? 'bg-foreground text-background dark:bg-accent dark:text-accent-foreground'
              : 'bg-background text-muted-foreground hover:bg-muted/40',
          )"
          @click="statusFilter = opt.value"
        >
          <span>{{ opt.label }}</span>
          <span :class="cn(
            'tabular-nums text-xs px-1.5 py-0.5 rounded-sm',
            statusFilter === opt.value ? 'bg-background/20' : 'bg-muted text-muted-foreground',
          )">{{ opt.count }}</span>
        </button>
      </div>
      <div class="relative min-w-[180px] flex-1 max-w-xs">
        <Search :size="14" class="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" :stroke-width="1.75" aria-hidden="true" />
        <Input
          :model-value="searchQuery"
          @update:model-value="(v) => (searchQuery = String(v))"
          :placeholder="t('nodes.searchPlaceholder')"
          :aria-label="t('nodes.searchLabel')"
          class="pl-8 pr-8 h-8 text-xs"
        />
        <!-- 24×24 的真实盒子（WCAG 2.5.8），不是裸图标。 -->
        <button
          v-if="searchQuery"
          type="button"
          class="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          :aria-label="t('nodes.clearSearch')"
          @click="searchQuery = ''"
        >
          <X :size="14" :stroke-width="1.75" />
        </button>
      </div>
    </div>

    <!--
      权限不足是它自己的一种状态，不是「加载失败」：重试不会授予权限，
      而「没有节点」是一个关于集群的错误事实。两者分开说。

      与 Pod 列表 / 事件页共用同一个组件——同一件事，三处说法必须一致。
      这里换成了节点特有的那套文案（被裁的是 nodes 资源，不是泛泛的
      「没权限」）。
    -->
    <PermissionDenied
      v-if="permissionDenied"
      :permission="errorPermission"
      :title="t('nodes.permissionTitle')"
      :description="t('nodes.permissionDescription')"
      :hint="t('nodes.permissionHint')"
    />

    <!--
      错误页只在**屏幕上没有节点**时出现。有节点时刷新失败不换成错误页：
      旧数据仍然有价值，只需要标清它有多旧。
    -->
    <ErrorState v-else-if="error && !nodes.length" :message="error" @retry="load" />

    <!--
      节点是**判定行**，不是卡片画廊。

      这一页原来穿的正是设计论文拒绝的戏服：四卡画廊 + 空卡片里一个大数字。
      而且两张卡的名字都截断成 `izuf61fgelb6a8mse0avp…` —— 谁是谁分不出来，
      而真实名字只差最后一个字符。

      和 Pod 列表同一套排布：一枚严重度格子说判定（Verdict Cell Rule：同一个
      对象在全局只有一种颜色），名字是身份（完整，不截断），容量是等宽数字。
      一个产品不该有两套家具。
    -->
    <ul
      v-else-if="nodeDisplays.length"
      class="divide-y divide-border border border-border rounded-md overflow-hidden"
    >
      <li
        v-for="d in nodeDisplays"
        :key="d.node.name"
        class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 transition-colors ease-app dur-fast hover:bg-muted/40"
      >
        <!-- 判定格子：与 Pod 详情的病历条、日志行同一套四色。 -->
        <span class="acuity-cell shrink-0 self-start mt-1.5" :class="nodeAcuityClass(d)" aria-hidden="true" />

        <!-- 身份。完整名字，不截断 —— 两个节点可能只差最后一个字符。 -->
        <div class="min-w-0 flex-1 basis-full sm:basis-auto">
          <h2 class="font-mono text-sm font-semibold text-foreground break-all">{{ d.node.name }}</h2>
          <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            <span v-if="d.node.roles.length" class="font-mono">{{ d.node.roles.join(', ') }}</span>
            <span v-if="d.node.roles.length" class="opacity-30" aria-hidden="true">·</span>
            <!-- 后端给的就是 kubelet 的原样字符串（v1.29.9），模板不再加 v。 -->
            <span class="font-mono">{{ d.node.kubelet_version }}</span>
            <span class="opacity-30" aria-hidden="true">·</span>
            <span class="tabular-nums">{{ d.node.age ?? '—' }}</span>
          </div>
        </div>

        <!-- 判定说话：状态 + 有事要说的那一句。没事就只有状态胶囊。 -->
        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <StatusChip
            :tone="d.node.status === 'Ready' ? 'success' : 'error'"
            :label="d.node.status"
            dot
          />
          <StatusChip
            v-if="nodeIssue(d)"
            :tone="nodeIssue(d)!.kind === 'critical' ? 'error' : 'warning'"
            :label="nodeIssue(d)!.label"
          />
        </div>

        <!--
          容量：等宽数字。只有 Pod 利用率有真数据（pod_count / allocatable），
          所以只有它留一根细条；CPU/内存没有 metrics-server，画条会让人以为
          那是使用率。

          规格行只给一个数，不摆「可分配 / 总」：X/Y 会被读成使用率，而它是
          容量比，零诊断价值 —— 会被读错的数字比没有数字更糟。可分配余量不足
          是真信号，它由上面那枚判定芯片说。
        -->
        <div class="flex items-start gap-x-4 gap-y-1 text-xs tabular-nums shrink-0 sm:ml-auto">
          <div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-muted-foreground">Pods</span>
              <!-- 上限是集群事实（kubelet --max-pods，取自 allocatable.pods），
                   不是常量。拿不到就不编一个 110 再当事实断言（各集群 30/110/
                   250 不等），只显示实际数。这句话解释它从哪来。 -->
              <span
                :class="podOverloaded(d.node) ? 'text-warning font-semibold' : 'text-foreground'"
                :title="d.node.allocatable_pods ? t('nodes.podCapTitle', { max: d.node.allocatable_pods }) : undefined"
              >
                {{ d.node.pod_count }}<span class="text-muted-foreground font-normal"> / {{ d.node.allocatable_pods ?? '—' }}</span>
              </span>
            </div>
            <div v-if="d.node.allocatable_pods" class="mt-1 h-1 w-16 bg-muted rounded-full overflow-hidden">
              <div
                :class="cn(
                  // 正常容量走中性灰，超限走琥珀 —— 正常的那根不该是全页最重的形状。
                  'h-full rounded-full transition-[width] ease-app dur-base',
                  podOverloaded(d.node) ? 'bg-warning' : 'bg-muted-foreground/40',
                )"
                :style="{ width: `${podPct(d.node)}%` }"
              />
            </div>
            <div v-if="podOverloaded(d.node)" class="mt-1 max-w-[13rem] text-xs text-warning">
              {{ t('nodes.podOverCap', { count: podOverCount(d.node) }) }}
            </div>
          </div>
          <div class="flex items-baseline gap-1.5">
            <span class="text-muted-foreground">CPU</span>
            <span class="font-mono text-foreground">{{ d.cpu.cap }}</span>
          </div>
          <div class="flex items-baseline gap-1.5">
            <span class="text-muted-foreground">{{ t('nodes.memory') }}</span>
            <span class="font-mono text-foreground">{{ d.mem.cap }}</span>
          </div>
        </div>
      </li>
    </ul>

    <LoadingState v-else-if="!nodes.length && loading" :message="t('nodes.loading')" />
    <!--
      筛选无匹配**不是**「集群里没有节点」—— 后者是关于集群的一句假事实。
      所以它有自己的分支，并给出「清空筛选」这个出口。
    -->
    <EmptyState
      v-else-if="nodes.length && !nodeDisplays.length"
      :title="t('nodes.emptyFilteredTitle')"
      :description="t('nodes.emptyFilteredDescription', { total: nodes.length })"
    >
      <template #action>
        <Button variant="outline" size="sm" @click="statusFilter = 'all'; searchQuery = ''">
          {{ t('nodes.clearFilters') }}
        </Button>
      </template>
    </EmptyState>
    <EmptyState v-else :title="t('nodes.emptyTitle')" :description="t('nodes.emptyDescription')">
      <template #icon>
        <Server :size="32" :stroke-width="1.5" class="text-muted-foreground" />
      </template>
    </EmptyState>
  </div>
</template>
