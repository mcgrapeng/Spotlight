<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import {
  Search, Pause, Play, ChevronUp, ChevronDown, ChevronRight, ChevronsRight,
  Copy, X, Terminal, WrapText, Download, AlertCircle, HelpCircle,
  MoreHorizontal, Trash2, CircleX, Clock, Activity,
} from '@lucide/vue'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Tooltip } from '@/components/ui/tooltip'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { foldRuns, normalize } from '@/lib/logFold'
import { virtualWindow } from '@/lib/logVirtual'
import { chipClasses } from '@/lib/chip'
import { useLogFilters } from '@/composables/useLogFilters'
import { buildLogScope } from '@/lib/logScope'
import { parseLogQuery, compileText, hasInvalidRegex, type MatchOptions } from '@/lib/logQuery'
import { orderSelection, selectRange, toggleLines } from '@/lib/logSelection'
import { summarizeTraces, traceIdColor } from '@/lib/traceList'
import TraceList from '@/components/log/TraceList.vue'
import { useLogSeverityCounts, SEVERITY_FILTER_CHIPS, cumulativeSeverityCounts } from '@/composables/useLogSeverityCounts'
import { useLogKeyboardShortcuts } from '@/composables/useLogKeyboardShortcuts'
import { useDebouncer } from '@/composables/useDebouncer'
import { ansiToHtml, getAnsiFor } from '@/utils/ansiToHtml'
import { stripAnsi } from '@/domain/services/logFormat'
import { canRetry, logStreamState } from '@/domain/services/logStreamState'
import { haptic } from '@/domain/services/haptics'
import {
  nextRowControl,
  rowTabIndexes,
  type RowControl,
} from '@/domain/services/logRoving'
import { STORAGE_KEYS } from '@/storage-keys'
import { readJson, readItem, removeItem, writeItem, writeJson } from '@/lib/safeStorage'
import type { LogLineOut } from '@/api/types'

const props = withDefaults(defineProps<{
  lines: ReadonlyArray<LogLineOut>
  streaming?: boolean
  unreadCount?: number
  containers?: readonly string[]
  podName?: string
  namespace?: string
  /**
   * 阅读位置记忆的第三个维度。
   *
   * `default/nginx` 在几乎每个集群里都存在，而 cluster 不进键的话，两个集群
   * 的同一个 namespace/pod 会互相覆盖阅读位置。缺省为空串（单测、别的调用
   * 方），键仍然唯一。
   */
  cluster?: string
  error?: string | null
  /** 403 时缺哪个权限——有它就没有「重试」按钮：重试不会授予权限。 */
  errorPermission?: string | null
  downloadScope?: 'all' | 'visible'
  /** 当前回填窗口（tail）有多大——状态栏要如实说「只有最近 N 行」。 */
  windowLines?: number
  /** 窗口满了且还没放大过：给一个「加载更早」的出口。 */
  canLoadEarlier?: boolean
  /** Shared with usePodLogs: true = new lines are prepended immediately
   *  (auto-follow the tail); false = buffered as deferred backlog. The
   *  parent owns this ref so SSE flush and the UI pill stay in sync. */
  autoFollow?: boolean
  /** 时间窗口（`5m` / `1h` 等短格式，null = 不限）：决定屏幕是哪一段证据。 */
  since?: string | null
  /**
   * 证据窗口 —— 这块舞台装得下哪一段。
   *
   * 重启会换掉一次运行，所以一个重启了 284 次的 Pod，屏幕上的日志只覆盖
   * 最后这一次运行的输出，更早那些崩溃的现场不在这块屏幕里。这件事以前
   * 只字未提：刚启动的 Pod 和重启 284 次的 Pod 在界面上长得一模一样。
   *
   * 由调用方给（只有它读得到容器的 started_at），LogViewer 不猜、不推算。
   * 拿不到就什么都不显示 —— 不编一个窗口出来。
   */
  evidenceWindow?: string | null
}>(), {
  podName: '',
  namespace: '',
  cluster: '',
  since: null,
  error: null,
  errorPermission: null,
  downloadScope: 'visible',
  autoFollow: true,
  evidenceWindow: null,
})

const emit = defineEmits<{
  clear: []
  'update:streaming': [value: boolean]
  'update:autoFollow': [value: boolean]
  'consume-unread': []
  'update:filtered': [value: readonly LogLineOut[]]
  'update:scope': [value: string]
  'update:selectedLines': [value: readonly LogLineOut[]]
  'update:since': [value: string | null]
  retry: []
  'load-earlier': []
}>()

/**
 * 流的状态 —— 状态栏、工具栏、空态都读这一个值。
 *
 * 以前这三处各写一遍 `v-if` / `v-else-if` / `v-else` 的顺序，而顺序就是
 * 语义：错一处，同一块面板就会同时说「实时」和「连接已断开」。现在顺序在
 * `logStreamState()` 里，三处都是它的读者。
 */
const streamState = computed(() =>
  logStreamState({
    streaming: props.streaming ?? false,
    error: props.error ?? null,
    errorPermission: props.errorPermission ?? null,
  }),
)
/** 「重试」只在流真的断了时有意义；权限拒绝给它是骗人。 */
const retryable = computed(() => canRetry(streamState.value))

// `locale` is destructured so it can be listed in the row v-memo arrays below:
// v-memo skips the whole row subtree when its deps are equal, and the rows now
// carry translated chrome — without the locale they would keep the old language.
//
// `livePulse` is on the same list for the same reason: the newest-line dot
// breathes only while a line is arriving, and v-memo would otherwise freeze
// the dot at its first-rendered class and the pulse would never start.
const { t, locale } = useI18n()

// === State ===
const search = ref('')
/**
 * 过滤和高亮共用的那个词。
 *
 * 10k 行缓冲下每敲一个字符要跑一次全量 `toLowerCase().includes()` + 重建折叠
 * 组 + 重建 offsets + 重新量 DOM。实测首轮冷启动单个按键 91–153ms（热身后
 * 6–28ms），也就是第一次打字有能感觉到的滞后。
 *
 * 为什么是**一个** ref 而不是「输入框一个、过滤一个」：高亮
 * （applySearchHighlight）在渲染路径里逐行读这个词，而过滤决定哪些行存在。
 * 两个 ref 会让「按新词高亮 + 按旧词筛选」同时出现 120ms —— 屏幕上是一组
 * 自相矛盾的行。合成一个，两者永远一致。
 *
 * 输入框仍然绑 `search`（逐字符立即回显，没有输入延迟），只是重活跟
 * 120ms 后的这个词走。120ms 是 SSE flush 的合批周期（usePodLogs），两个
 * 合批周期对齐。
 */
const appliedSearch = ref('')
// 查询模式开关：正则 / 区分大小写 —— 是**模式**不是筛选（不进
// clearAllFilters），但与筛选同存（读者的口味，换 Pod 不丢）。
const caseSensitive = ref(false)
const regexMode = ref(false)
const regexInvalid = computed(() =>
  hasInvalidRegex(appliedSearch.value, { caseSensitive: caseSensitive.value, regex: regexMode.value }),
)
/**
 * 120ms 是 SSE flush 的合批周期（usePodLogs），两个合批周期对齐。
 *
 * maxWait：读者持续输入（拼音逐字、边想边打、按住退格）时每次按键都会重置
 * trailing 窗口，纯 debounce 会让结果**永远不更新** —— 输入框里是新词，屏幕上
 * 是旧结果。
 */
const searchDebouncer = useDebouncer({ wait: 120, maxWait: 600 })
watch(search, (v) => {
  // 清空立即生效：读者按 X 是「现在就要全量」，等 120ms 只会像卡住了。
  if (v === '') {
    searchDebouncer.cancel()
    appliedSearch.value = ''
    return
  }
  searchDebouncer.schedule(() => { appliedSearch.value = v })
})
// `autoFollow` is owned by the parent (PodDetailView shares the same ref
// with usePodLogs). We mirror it into a local ref so v-if / watchers can
// react synchronously; mutations are pushed back via 'update:autoFollow'.
const autoFollow = ref(props.autoFollow ?? true)
watch(() => props.autoFollow, (v) => {
  if (typeof v === 'boolean') autoFollow.value = v
})
/**
 * 窄屏默认折行。
 *
 * 实测 390px 上默认 nowrap 时日志区 `scrollWidth 2715 / clientWidth 374` ——
 * 横向溢出 2341px，而且没有任何提示（上一轮 critique 记过「移动端日志正文
 * 硬切无提示」，一直没修）。读者不知道右边还有内容，而被切掉的往往就是
 * 错误信息的后半句。
 *
 * 只改**默认值**：用户显式选过（localStorage 里有值）就听用户的。桌面上的
 * nowrap 是对的 —— 长行不折才能追 stack trace 的对齐。
 */
function initialWrapMode(): 'wrap' | 'nowrap' {
  const stored = readItem('local', STORAGE_KEYS.appLogWrap)
  if (stored === 'wrap' || stored === 'nowrap') return stored
  if (typeof window === 'undefined') return 'nowrap'
  return window.matchMedia('(max-width: 767px)').matches ? 'wrap' : 'nowrap'
}

const wrapMode = ref<'wrap' | 'nowrap'>(initialWrapMode())
watch(wrapMode, (m) => {
  // 写失败不影响已经生效的换行模式，只影响下次进页面。
  writeItem('local', STORAGE_KEYS.appLogWrap, m)
  // Wrapped rows are a different height than unwrapped ones; every cached
  // measurement is now wrong, so drop it and let the averages re-seed.
  groupHeights.clear()
  estSingleSum = 0
  estSingleCount = 0
  estRunSum = 0
  estRunCount = 0
  estSingle = lineHeight()
  estRun = lineHeight()
  nextTick(() => {
    rebuildOffsets()
    recomputeVirtualRange()
    scheduleSettle(captureAnchor())
  })
})
function toggleWrap() {
  wrapMode.value = wrapMode.value === 'wrap' ? 'nowrap' : 'wrap'
}
// ponytail: nowrap mode lets long lines trigger horizontal scroll on the
// grid row (ts + badge stay sticky on the left via `position: sticky`), so
// we drop text-ellipsis here. wrap mode still wraps inside col 3.
const wrapClass = computed(() =>
  wrapMode.value === 'wrap'
    ? 'whitespace-pre-wrap break-all'
    : 'whitespace-nowrap',
)
const scrollEl = ref<HTMLElement | null>(null)
/** 面板根元素：键盘 claim 按焦点是否在它里面判定（见 useLogKeyboardShortcuts）。 */
const panelEl = ref<HTMLElement | null>(null)
const searchInput = ref<InstanceType<typeof HTMLInputElement> | null>(null)
// === Reading position memory ===
//
// The reading position is stored as an IDENTITY: which group was at the top
// of the viewport, and how far into it. A pixel offset only means something
// relative to the model that produced it, and the model moves every time
// lines are prepended or trimmed, so a stored pixel drifts onto a different
// line every time the tab is switched back.
const scrollMemoryKey = computed(() =>
  STORAGE_KEYS.sessionLogScroll(props.cluster ?? '', props.namespace, props.podName),
)

interface ScrollMemory {
  key: string
  offset: number
}

function saveScrollMemory(): void {
  const el = scrollEl.value
  if (!el) return
  // At the top there is nothing to come back to: the newest line is the
  // position, and the follower owns it.
  if (el.scrollTop <= FOLLOW_EPSILON) {
    removeItem('session', scrollMemoryKey.value)
    return
  }
  const idx = indexAt(el.scrollTop)
  const g = groups.value[idx]
  if (!g) return
  // 写失败就丢掉这一帧的记忆 —— 读位置的代价是下一次挂载回到顶部，
  // 而不是把它写坏。
  writeJson('session', scrollMemoryKey.value, { key: g.key, offset: el.scrollTop - (offsetsBuf[idx] ?? 0) })
}

function readScrollMemory(): ScrollMemory | null {
  const m = readJson<Partial<ScrollMemory> | null>('session', scrollMemoryKey.value, null)
  if (typeof m?.key !== 'string' || typeof m?.offset !== 'number') return null
  return m as ScrollMemory
}

/** Put the reader back on the group they left, at the same distance into it. */
function restoreScrollMemory(): void {
  const mem = readScrollMemory()
  if (!mem) return
  const idx = groups.value.findIndex((g) => g.key === mem.key)
  if (idx < 0) return
  pendingRestore = { idx, offset: mem.offset }
  applyAnchor({ idx, delta: mem.offset })
}

// === Filtering ===
const minSeverity = ref(0)
// ponytail: 「未识别」是一个筛选，不是档位。
//
// 档位（INFO+/WARN+/ERROR+）是「severity >= rank」，而未识别的行没有
// severity 可比 —— 它们只能被单独挑出来。所以这是一个独立开关，不是
// 第五个 rank。
const unknownOnly = ref(false)

const { filtered, searchMatched, traceFilterActive } = useLogFilters({
  lines: toRef(props, 'lines'),
  search: appliedSearch,
  minSeverity,
  unknownOnly,
  caseSensitive,
  regexMode,
})

/** 恢复：把读者送回他离开的那个位置。 */
defineExpose({ revealLine })

// 折叠规则（normalize / foldRuns）在 lib/logFold.ts：纯函数，单独可测。

// === Trace_id extraction + hash → HSL hue (same UUID → same color) ===
const TRACE_ID_RE = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i
function extractTraceId(content: string): string | null {
  return content.match(TRACE_ID_RE)?.[1] ?? null
}
// traceIdColor 在 lib/traceList.ts：行竖条与 trace 列表的色块同一份 hash。

// ponytail: JSON cache must live BEFORE the WeakMap helpers — they call parseJson at
// decorate-time, and decorate runs when watch(displayedLines, {immediate:true}) tracks
// its source during setup. If jsonCache were still in TDZ, cachedIsJson would throw.
// ponytail: WeakMap keyed by LogLineOut — entries GC'd when the line drops out of the
// buffer. Map<string,> grew unboundedly across long sessions (audit T1).
const jsonCache = new WeakMap<LogLineOut, unknown>()
function parseJson(line: LogLineOut): unknown {
  const cached = jsonCache.get(line)
  if (cached !== undefined) return cached
  let parsed: unknown = null
  // A log line is JSON only if it opens with { or [. Asking JSON.parse and
  // catching the SyntaxError threw an exception PER LINE — 10,000 of them
  // on a full buffer — and the throw cost more than the rest of the
  // panel's work put together (measured: 1.4 s of a 2.1 s profile, with
  // the panel blocked for a quarter of a second while it happened).
  const first = line.content.trimStart()[0]
  if (first === '{' || first === '[') {
    try { parsed = JSON.parse(line.content) } catch { /* not JSON after all */ }
  }
  if (parsed === null || typeof parsed !== 'object') parsed = null
  jsonCache.set(line, parsed)
  return parsed
}

// ponytail: per-line WeakMap caches — auto-clean when lines drop out of the buffer.
// Decorate once per line; render path reads primitives off the line, no per-row
// regex/JSON.parse.
const traceIdCache = new WeakMap<LogLineOut, string | null>()
const isJsonCache = new WeakMap<LogLineOut, { isJson: boolean }>()
const sigCache = new WeakMap<LogLineOut, string>()

function cachedTraceId(line: LogLineOut): string | null {
  let v = traceIdCache.get(line)
  if (v === undefined) {
    v = extractTraceId(line.content)
    traceIdCache.set(line, v)
  }
  return v
}

function cachedIsJson(line: LogLineOut): boolean {
  let v = isJsonCache.get(line)
  if (!v) {
    v = { isJson: parseJson(line) !== null }
    isJsonCache.set(line, v)
  }
  return v.isJson
}

function cachedSig(line: LogLineOut): string {
  let s = sigCache.get(line)
  if (s === undefined) {
    s = normalize(line.content)
    sigCache.set(line, s)
  }
  return s
}

interface DecoratedLine {
  raw: LogLineOut
  traceId: string | null
  isJson: boolean
}

// ponytail: stable identity per LogLineOut object. Index-based group keys
// broke under prepend (SSE flush shifts every index) — virtual-scroll +
// v-memo then patched stale DOM refs and crashed with insertBefore(null).
// Ids survive prepends; distinct-but-identical payloads (history + SSE
// replay) also get distinct ids, so keys never collide.
const lineIdCache = new WeakMap<LogLineOut, string>()
let lineIdSeq = 0
function lineId(line: LogLineOut): string {
  let v = lineIdCache.get(line)
  if (v === undefined) {
    v = `l${++lineIdSeq}`
    lineIdCache.set(line, v)
  }
  return v
}
const decorated = computed<DecoratedLine[]>(() =>
  filtered.value.map(line => ({
    raw: line,
    traceId: cachedTraceId(line),
    isJson: cachedIsJson(line),
  })),
)

interface Group {
  kind: 'single' | 'run'
  /**
   * Stable identity of the group. It survives a prepend: a run's key is its
   * OLDEST line, and prepending only ever extends a run at its front.
   */
  key: string
  /** The group's lines, newest first. A 'single' group has exactly one. */
  lines: DecoratedLine[]
  expanded: boolean
}

const expanded = ref(new Set<string>())

/**
 * Signature used to decide whether two neighbouring lines fold together.
 *
 * Two lines fold only when their normalized text matches AND neither of
 * them is a JSON payload.
 *
 * `normalize()` maps every number to 'N', so
 * `{"msg":"json payload 399","n":39}` and `{"msg":"json payload 398","n":38}`
 * normalize to the same string. A busy structured log therefore folded into
 * a single row that displayed one payload and hid the other 39 behind a
 * JSON button whose state nothing rendered. A JSON line carries a unique
 * signature, so every payload keeps its own row and its own expander.
 */
function foldSig(line: DecoratedLine): string {
  return line.isJson ? '\u0000json\u0000' + lineId(line.raw) : cachedSig(line.raw)
}

const groups = computed<Group[]>(() =>
  // ponytail: 日志按时间正序渲染，最新的在最后（`kubectl logs -f` 的约定，
  // 追 stack trace 时不会每来一行就整体下移）。props.lines 是最新在前，
  // 所以组在这里反一次。组内的行保持最新在前：折叠行显示的是这一组里
  // 最新一条的时间戳，那是「它还在发生吗」的信号。
  foldRuns(
    displayedLines.value,
    foldSig,
    (l) => lineId(l.raw),
    (key) => expanded.value.has(key),
  ).reverse(),
)

// === Virtual scroll (NEWEST AT BOTTOM, the tail is the bottom) ===
//
// Virtualizing with a spacer above and below the rendered window is a
// promise: "the pixels outside the window are represented by that spacer".
// The browser audits the promise through two channels, and it caught the
// lie in both.
//
//   1. The total scroll height. When the model and the DOM disagree about
//      how tall the content is, the total changes every time the window
//      slides, and the scrollbar thumb breathes.
//   2. Native scroll anchoring. When the content above the viewport
//      resizes, the browser moves scrollTop to keep its anchor node in
//      place, so scrollTop walks backwards while the reader scrolls
//      forward. That is the flicker this panel was reported for.
//
// A flat LINE_HEIGHT could not hold that promise. Rows are 22px, 25.5px (a
// row carrying the JSON chip), 44px and up (wrapped text), and an expanded
// fold adds one row per folded line. So every group's height is measured
// from the DOM, and the spacers come from a prefix sum of those
// measurements. Groups that have never been rendered fall back to a per-kind
// average, which is what the scrollbar is made of until the reader gets
// there.
//
// The measurement reads ONE element per group. Every group renders inside a
// wrapper that carries the group's key, so the wrapper's height IS the
// group's height, and a sibling that forgets to be tagged cannot hide from
// the measurement. The previous revision tagged individual rows and summed
// them per key, and it left a 962px hole: folded runs and expanded JSON
// panels carried no key at all.
/**
 * 未渲染的组用这个估算高度（真实高度由 measureRendered 从 DOM 量）。
 *
 * 以前是写死的 22。现在字号档是 rem（tailwind.config.js），root 不是 16px
 * 时行高会变 —— 写死的 22 会让估算偏离真实值，偏移表跟着飘。
 *
 * 从 root 字号推：日志正文是 text-xs（0.75rem），行高 1rem + py-0.5（上下各
 * 2px）。默认 root=16px 时正好是 22。量不到时退回 22。
 *
 * 写成函数而不是模块级常量：下面 estSingle / estRun 在声明时就要读它，而
 * 那个时刻 document 可能还不存在（测试里根本没有 body）。
 *
 * **结果要缓存。** 这个函数在 `recomputeVirtualRange()` 里被调，而那个函数在
 * `onScroll` 里**每帧**都跑 —— 于是每帧都 createElement + appendChild +
 * getComputedStyle + remove，一次强制同步重排。值只依赖 root 字号（`text-xs`
 * 的 line-height 是 1rem），所以按 root 字号缓存即可。
 *
 * 读 `documentElement` 的 fontSize 只是解析计算样式，不触发那个探针的布局。
 */
let cachedLineHeight = 0
let cachedLineHeightRoot = -1

function lineHeight(): number {
  if (typeof document === 'undefined' || !document.body) return 22
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const rootKey = Number.isFinite(root) ? root : -1
  if (rootKey === cachedLineHeightRoot && cachedLineHeight > 0) return cachedLineHeight
  const probe = document.createElement('div')
  probe.className = 'text-xs'
  probe.style.cssText = 'position:absolute;visibility:hidden;height:auto;white-space:nowrap'
  probe.textContent = 'x'
  document.body.appendChild(probe)
  const lh = parseFloat(getComputedStyle(probe).lineHeight)
  probe.remove()
  // 行盒高 = line-height + py-0.5（上下各 2px）。1rem 在 root=16 时是 16px，
  // 加上 4px 的 padding 得到 22。
  const measured = Number.isFinite(lh) && lh > 0 ? lh + 4 : 22
  cachedLineHeight = measured
  cachedLineHeightRoot = rootKey
  return measured
}
const BUFFER = 8
// How close to the top still counts as "following the tail". Everything
// below it is history.
const FOLLOW_EPSILON = 4
// How far down the reader has to go before the follow is broken. A small
// band above this keeps a trackpad nudge from stopping the tail, and the
// anchor correction means a reader inside the band is not dragged around
// by the lines prepended above them.
const FOLLOW_BREAK = 50

// The window can only be computed once the scroller exists, because the
// viewport is part of the computation. The initial range covers the first
// screenful so the first paint is not an empty panel, and onMounted
// narrows it to what actually fits.
const virtualRange = ref({ start: 0, end: 100 })
const wrapEl = ref<HTMLElement | null>(null)

// Measured height per group key.
const groupHeights = new Map<string, number>()
// Per-kind estimate for groups that have never been rendered. A running
// average over the groups measured so far: a frozen average carries a
// systematic bias into every unrendered group, and the bias accumulates
// over thousands of groups until the scrollbar no longer describes the
// content. A running average converges instead, and once it has converged
// its per-update step is small enough to be invisible in the thumb.
//
// The sample is kept per group, so a group that is measured on every frame
// contributes once rather than once per frame.
let estSingleSum = 0
let estSingleCount = 0
let estRunSum = 0
let estRunCount = 0
let estSingle = 22
let estRun = 22
const estSamples = new Map<string, { h: number; run: boolean }>()

// Prefix sum of group heights. offsets[i] is the distance from the top of
// the content to the top of group i; offsets[n] is the total height.
//
// A Float64Array OUTSIDE Vue's reactivity. Routing a ten-thousand entry
// table through a computed made every scroll event allocate a reactive
// array and re-render both spacers; the arithmetic itself is microseconds.
let offsetsBuf = new Float64Array(1)
const offsetsVersion = ref(0)

// The two spacers. Plain refs, written imperatively by syncSpacers().
const padTop = ref(0)
const padBottom = ref(0)

function heightOf(g: Group): number {
  const h = groupHeights.get(g.key)
  if (h !== undefined) return h
  return g.kind === 'run' ? estRun : estSingle
}

function rebuildOffsets(): void {
  const gs = groups.value
  const n = gs.length
  if (offsetsBuf.length < n + 1) {
    offsetsBuf = new Float64Array(Math.max(n + 1, 64))
  }
  let acc = 0
  offsetsBuf[0] = 0
  for (let i = 0; i < n; i++) {
    acc += heightOf(gs[i])
    offsetsBuf[i + 1] = acc
  }
  // offsetsBuf is deliberately outside Vue's reactivity, so anything that
  // reads it (the severity strip) needs this to know it moved.
  offsetsVersion.value++
}

/** Largest group index whose top edge is at or above `px`. */
function indexAt(px: number): number {
  const n = groups.value.length
  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (offsetsBuf[mid + 1] <= px) lo = mid + 1
    else hi = mid
  }
  return lo
}

function recomputeVirtualRange(): void {
  const el = scrollEl.value
  if (!el) return
  // 窗口的算法（跟随尾巴时必须含最后一组、不跟随时贴滚动位置、两头夹住）
  // 在 lib/logVirtual.ts：纯计算，单独可测。这里只管读 DOM 和发给渲染层。
  const next = virtualWindow({
    count: groups.value.length,
    scrollTop: el.scrollTop,
    viewportHeight: el.clientHeight,
    autoFollow: autoFollow.value,
    lineHeight: lineHeight(),
    buffer: BUFFER,
    indexAt,
  })
  if (next.start !== virtualRange.value.start || next.end !== virtualRange.value.end) {
    virtualRange.value = next
  }
  syncSpacers()
}

function syncSpacers(): void {
  const { start, end } = virtualRange.value
  padTop.value = offsetsBuf[start] ?? 0
  const tail = offsetsBuf[groups.value.length] ?? 0
  padBottom.value = Math.max(0, tail - (offsetsBuf[end] ?? 0))
}

// ── 严重度分布条 ─────────────────────────────────────────────────────────
// ponytail: 491 行里 17 个 ERROR 散在何处，这个面板原来答不出来 —— 顶部那排
// 计数只说「有多少」，不说「在哪」。offsetsBuf 是全量组的前缀和（真实测量 +
// 估算），所以这条能做到像素级准确：刻度位置就是那一组在内容里的偏移，点击
// 跳转用同一个数字，不存在「图上在这、跳过去不在这」的错位。分桶只做视觉
// 降噪，不改变定位精度。
const STRIP_BUCKETS = 120
const viewTop = ref(0)
const viewHeight = ref(0)

function syncViewMetrics(): void {
  const el = scrollEl.value
  if (!el) return
  viewTop.value = el.scrollTop
  viewHeight.value = el.clientHeight
}

function sevRank(s: string): number {
  const k = s.toLowerCase()
  if (SEV_FATAL_KEYS.has(k)) return 4
  if (SEV_ERROR_KEYS.has(k)) return 3
  if (k === 'warn' || k === 'warning') return 2
  return 0
}

const severityStrip = computed(() => {
  offsetsVersion.value // 依赖：offsets 变了要重算
  focusKey.value       // 依赖：光标换了位置要重算
  const gs = groups.value
  const n = gs.length
  const total = offsetsBuf[n] ?? 0
  if (n === 0 || total <= 0) return { total: 0, marks: [] as { top: number; kind: 'error' | 'warn' }[] }

  const bucketPx = total / STRIP_BUCKETS
  const ranks = new Int8Array(STRIP_BUCKETS)
  for (let i = 0; i < n; i++) {
    const r = sevRank(gs[i].lines[0].raw.severity)
    if (r === 0) continue
    const top = offsetsBuf[i]
    const bottom = offsetsBuf[i + 1]
    const b0 = Math.min(STRIP_BUCKETS - 1, Math.floor(top / bucketPx))
    const b1 = Math.min(STRIP_BUCKETS - 1, Math.max(b0, Math.floor((bottom - 0.01) / bucketPx)))
    for (let b = b0; b <= b1; b++) if (ranks[b] < r) ranks[b] = r
  }

  const marks: { top: number; kind: 'error' | 'warn' }[] = []
  for (let b = 0; b < STRIP_BUCKETS; b++) {
    if (ranks[b] === 0) continue
    marks.push({ top: (b / STRIP_BUCKETS) * 100, kind: ranks[b] >= 3 ? 'error' : 'warn' })
  }
  // 「下一个」光标在条上的位置：那一行可能在屏幕外（跟随尾部时第一个 ERROR
  // 在很上面），但条永远整条可见 —— 光标在哪一眼看得见。
  const focusIdx = focusKey.value ? gs.findIndex((g) => g.key === focusKey.value) : -1
  const cursorTop = focusIdx >= 0 && total > 0 ? (offsetsBuf[focusIdx] / total) * 100 : null
  return { total, marks, cursorTop }
})

/** Only worth showing when the content actually scrolls. */
const showStrip = computed(
  () => severityStrip.value.total > viewHeight.value * 1.5,
)

/**
 * 分布条对读屏说的位置：**行号**，不是像素。
 *
 * `role="slider"` 的 `aria-valuenow` / `aria-valuemax` 以前是
 * `Math.round(viewTop)` / `severityStrip.total` —— 两个像素数。读屏会念
 * 「滑块 43314，最大 44000」，而读者不知道 43314 是什么单位。
 *
 * 换成行号：`aria-valuetext` 是专门为「值本身不是一个能念的量」准备的。
 * 这里取的是**偏移表里的组下标**（`indexAt`），它与滚动的像素坐标同一套
 * 坐标系，所以仍然是精确的。
 */
const stripLine = computed(() => {
  if (groups.value.length === 0) return 0
  return indexAt(viewTop.value)
})
const stripTotalLines = computed(() => groups.value.length)

function stripFraction(e: { clientY: number }, strip: HTMLElement): number {
  const r = strip.getBoundingClientRect()
  if (r.height <= 0) return 0
  return Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
}

/**
 * 把滚动位置放到「手指所在的位置」—— 点击时用。
 *
 * Always instant. A smooth scroll across thousands of pixels is both slow and
 * self-defeating here: onScroll captures an anchor every frame and the settle
 * snaps the reader back to it, so the animation never arrives. A minimap jump
 * is a teleport — the same reason dragging a scrollbar is.
 */
function jumpFromStrip(e: PointerEvent): void {
  const el = scrollEl.value
  if (!el) return
  const total = offsetsBuf[groups.value.length] ?? 0
  if (total <= 0) return
  const target = stripFraction(e, e.currentTarget as HTMLElement) * total - el.clientHeight / 2
  scrollToPosition(
    Math.max(0, Math.min(total - el.clientHeight, target)),
    'correction',
  )
}

/**
 * 拖拽的滞回阈值（像素）。
 *
 * 分布条 24px 宽，而它在 390px 的手机上紧贴屏幕右缘。`pointerdown` 之前不
 * 判位移的话，手指落在条上（或者只是滑过它时手指停了一帧）就把 10000 行的
 * 滚动位置瞬移到落点 —— 而读者的意图可能只是把拇指停在那里。
 *
 * 6px：手指的静止抖动远小于它，而有意拖拽的第一步就超过它。这不是延迟：
 * 越过阈值之后每一步仍然 1:1 跟手。
 */
const STRIP_DRAG_THRESHOLD = 6

/** 指针按下时的位置，以及是否已经越过阈值。 */
let stripDownY: number | null = null
let stripMoved = false
/** 越过阈值那一刻的 scrollTop —— 增量拖拽的基准。 */
let dragStartTop = 0

/**
 * 拖拽中。
 *
 * 以前是模块级 `let`，于是两件事会把它卡在 true：元素消失（`showStrip`
 * 翻转成 false —— 内容变短到不需要滚动）而标志位留着；系统手势抢走指针
 * 而没有 `pointerup`（iOS 三指滑动、下拉通知中心）。
 *
 * 现在是 ref（模板能看到），`lostpointercapture` 收尾，元素消失时清掉。
 */
const stripDragging = ref(false)

/**
 * 把滚动位置放到「手指相对按下点的位移」对应的位置。
 *
 * **增量，不是绝对位置。** 绝对位置（`stripFraction(clientY)`）在手指拖出条
 * 之外时就卡住了 —— 条只有 24px 宽，手指往上滑 100px 之后它不再有任何
 * 反应，而读者想的是「我还在往上推」。增量让拖出条外仍能继续推。
 */
function dragFromStrip(e: PointerEvent): void {
  const el = scrollEl.value
  if (!el || stripDownY === null) return
  const total = offsetsBuf[groups.value.length] ?? 0
  if (total <= 0) return
  const strip = e.currentTarget as HTMLElement
  const r = strip.getBoundingClientRect()
  if (r.height <= 0) return
  // 条上 1px 对应内容里多少像素 —— 用拖拽起点的 scrollTop 推算，不读当前
  // scrollTop（否则每一帧都在累加自己的位移）。
  const pxPerStripPx = total / r.height
  const target = dragStartTop + (e.clientY - stripDownY) * pxPerStripPx
  scrollToPosition(
    Math.max(0, Math.min(total - el.clientHeight, target)),
    'correction',
  )
}

function onStripPointerDown(e: PointerEvent): void {
  stripDragging.value = true
  stripDownY = e.clientY
  stripMoved = false
  dragStartTop = scrollEl.value?.scrollTop ?? 0
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  // 不在这里跳：先看读者是要点一下还是拖（见 STRIP_DRAG_THRESHOLD）。
}
function onStripPointerMove(e: PointerEvent): void {
  if (!stripDragging.value || stripDownY === null) return
  if (!stripMoved) {
    if (Math.abs(e.clientY - stripDownY) < STRIP_DRAG_THRESHOLD) return
    stripMoved = true
    // 越过阈值的那一刻对齐到手指下 —— 之后才是增量拖拽。
    jumpFromStrip(e)
    stripDownY = e.clientY
    dragStartTop = scrollEl.value?.scrollTop ?? 0
    return
  }
  dragFromStrip(e)
}
function onStripPointerUp(e: PointerEvent): void {
  // 只有真正的 `pointerup` 才算点击。`pointercancel` / `lostpointercapture`
  // 是系统把指针抢走了（iOS 三指滑动、下拉通知中心）—— 那时读者没有「点一下」
  // 这个意图，跳过去等于替他做了一次他没要的长距离瞬移。
  const isRealUp = e.type === 'pointerup'
  const wasDragging = stripDragging.value
  const moved = stripMoved
  stripDragging.value = false
  stripDownY = null
  stripMoved = false
  // 没越过阈值就松手 = 点击：跳到手指落点（点一下仍然立即到位）。
  if (isRealUp && wasDragging && !moved) jumpFromStrip(e)
}

function onStripKey(e: KeyboardEvent): void {
  const el = scrollEl.value
  if (!el) return
  const total = offsetsBuf[groups.value.length] ?? 0
  const page = el.clientHeight
  let next: number | null = null
  if (e.key === 'ArrowDown') next = el.scrollTop + page * 0.25
  else if (e.key === 'ArrowUp') next = el.scrollTop - page * 0.25
  else if (e.key === 'PageDown') next = el.scrollTop + page
  else if (e.key === 'PageUp') next = el.scrollTop - page
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = total
  if (next === null) return
  e.preventDefault()
  scrollToPosition(Math.max(0, Math.min(total - page, next)), 'correction')
}

const renderedGroups = computed(() => {
  const { start, end } = virtualRange.value
  return groups.value.slice(start, end)
})

/**
 * Measure every group currently in the DOM.
 *
 * Returns true when the model and the DOM had drifted apart, which means
 * the spacers and the window have to be recomputed.
 */
function measureRendered(): boolean {
  const wrap = wrapEl.value
  if (!wrap) return false
  const rendered = renderedGroups.value
  let changed = false
  let i = 0
  for (const node of wrap.children) {
    const key = (node as HTMLElement).dataset.gkey
    if (key === undefined) continue
    const g = rendered[i++]
    if (!g) continue
    const h = (node as HTMLElement).getBoundingClientRect().height
    if (h <= 0) continue
    const prev = groupHeights.get(key)
    if (prev === undefined || Math.abs(prev - h) > 0.25) {
      groupHeights.set(key, h)
      changed = true
    }
    // Only a collapsed group is a fair sample of its kind: an expanded one
    // carries a row per folded line and would poison the estimate.
    if (!g.expanded) sampleForEstimate(key, h, g.kind === 'run')
  }
  const prevSingle = estSingle
  const prevRun = estRun
  if (estSingleCount > 0) estSingle = estSingleSum / estSingleCount
  if (estRunCount > 0) estRun = estRunSum / estRunCount
  if (Math.abs(estSingle - prevSingle) > 0.005 || Math.abs(estRun - prevRun) > 0.005) {
    changed = true
  }
  pruneMeasurements()
  return changed
}

/** Fold a group's height into the per-kind estimate, once per distinct height. */
function sampleForEstimate(key: string, h: number, isRun: boolean): void {
  const prev = estSamples.get(key)
  if (prev === undefined) {
    estSamples.set(key, { h, run: isRun })
    if (isRun) {
      estRunSum += h
      estRunCount++
    } else {
      estSingleSum += h
      estSingleCount++
    }
    return
  }
  if (Math.abs(prev.h - h) <= 0.25) return
  estSamples.set(key, { h, run: isRun })
  if (isRun) estRunSum += h - prev.h
  else estSingleSum += h - prev.h
}

/**
 * Drop the measurements of groups that are no longer in the buffer.
 *
 * The keys are per line object, and the buffer turns over, so without this
 * the map would grow for the life of the tab. A group that leaves the
 * buffer also leaves the estimate: its height would otherwise keep pulling
 * the average towards whatever it used to be.
 */
function pruneMeasurements(): void {
  if (groupHeights.size <= groups.value.length * 2 + 512) return
  const live = new Set<string>()
  for (const g of groups.value) live.add(g.key)
  for (const key of [...groupHeights.keys()]) {
    if (live.has(key)) continue
    groupHeights.delete(key)
    const sample = estSamples.get(key)
    if (sample === undefined) continue
    estSamples.delete(key)
    if (sample.run) {
      estRunSum -= sample.h
      estRunCount--
    } else {
      estSingleSum -= sample.h
      estSingleCount--
    }
  }
}

interface Anchor {
  /** Index of the group at the top of the viewport. */
  idx: number
  /** Distance from that group's top edge to the top of the viewport. */
  delta: number
  /** The reader was at the end of the content, not in the middle of it. */
  atBottom?: boolean
}

/**
 * Is the reader AT the tail?
 *
 * The follow MODE says "keep following"; this says "they are really there".
 * The two are not the same thing, and the difference is the reader's own
 * scroll: the tail-pin moves the scroll position to the bottom of the
 * content, so pinning a reader who is NOT at the tail throws their scroll
 * away — the row under the cursor jumps and falls back.
 *
 * It cannot be derived from the geometry either: the tail moves under the
 * reader as new lines arrive, so a reader who was at the tail a moment ago
 * is suddenly a few pixels above it. That is the tail growing, not the
 * reader leaving, and the follow has to carry them along with it.
 *
 * So it is a state, not a measurement: the reader is at the tail until they
 * move, and they are somewhere else once they do.
 */
let readerAtTail = true

/**
 * Pin the group the reader is looking at.
 *
 * Measuring a group replaces an estimate with its real height, which moves
 * every offset after it. Without a correction the content slides under the
 * cursor, which is the flicker. The anchor is the group whose box contains
 * the top of the viewport; once the measurements land we put it back at the
 * same distance from the top of the viewport, so the visible rows do not
 * move even though the rows below them just changed height.
 */
function captureAnchor(): Anchor | null {
  const el = scrollEl.value
  if (!el) return null
  const top = el.scrollTop
  if (groups.value.length === 0) return null
  // A follower AT THE TAIL is anchored to it BY DEFINITION. The geometric
  // test cannot be used here: the model's end and the DOM's end disagree
  // for a frame while the tail is being measured (the last group may be a
  // folded run of forty identical lines, estimated at one row and really
  // forty), so a follower would look like they had scrolled away and would
  // be stranded above the newest line.
  //
  // A follower who is NOT at the tail keeps their own position: the
  // geometric anchor holds their place in the content while the tail grows
  // under them, instead of the panel dragging them back to it.
  if (autoFollow.value && readerAtTail) {
    return { idx: groups.value.length - 1, delta: 0, atBottom: true }
  }
  const idx = indexAt(top)
  return { idx, delta: top - (offsetsBuf[idx] ?? 0) }
}

function applyAnchor(a: Anchor | null): void {
  const el = scrollEl.value
  if (!el || !a) return
  // 读者发起的平滑滚动在飞：校正让路（见 markReaderScroll）。
  //
  // 不让路的话，j/k 的动画会被同一帧的测量校正掐在半路。代价是这一帧里
  // 测量漂移不校正 —— 而滚动本来就在动，读者看不出几个像素的漂移。
  // 飞行落地后（120ms 没有新 scroll 事件）校正照旧。
  if (readerScrollInFlight()) return
  let next: number
  if (a.atBottom) {
    // The DOM's own bottom, not the model's. The spacers are the model,
    // but the model and the DOM disagree for a frame while the tail is
    // being measured, and a target past the DOM's scrollable height is
    // silently clamped to it — which is how a follower ends up a screenful
    // above the newest line.
    next = Math.max(0, el.scrollHeight - el.clientHeight)
  } else {
    next = (offsetsBuf[a.idx] ?? 0) + a.delta
  }
  // 'instant' is required, not cosmetic. A smooth scroll would animate
  // towards the corrected position and read as the content sliding around
  // under the cursor, which is the very thing being corrected.
  //
  // 阈值从 0.5px 抬到 2px：亚像素级的漂移不值得发一次 scrollTo —— 而每次
  // scrollTo 都会触发 onScroll -> 又一轮 settle，0.5px 的阈值让校正和测量
  // 互相喂。2px 在 22px 的行高里读不出来。
  if (Math.abs(next - el.scrollTop) > 2) {
    anchorAppliedAt = next
    el.scrollTo({ top: next, behavior: 'instant' as ScrollBehavior })
  }
}

// One settle per animation frame: measure what the DOM now holds, fold it
// into the model, and put the reader back where they were. The frame the
// scroll happened in is the frame the correction happens in, so the reader
// never sees the intermediate position.
let settleRaf = 0
let pendingAnchor: Anchor | null = null
// Pending scroll-position write, coalesced to one per animation frame. A
// wheel drag fires onScroll dozens of times a second and sessionStorage
// writes are synchronous main-thread work, so the persistence that was
// meant to be invisible was itself part of the stutter while scrolling.
let scrollRaf = 0

function scheduleSettle(anchor: Anchor | null): void {
  if (anchor) pendingAnchor = anchor
  if (settleRaf) return
  settleRaf = requestAnimationFrame(() => {
    settleRaf = 0
    settle()
  })
}

// A restore is expressed as a group's identity, not as a pixel offset: a
// pixel only means something relative to the model that produced it, and
// the model moves every time lines are prepended or trimmed. Once the
// group has been measured the offset can be applied exactly, so the
// restore is replayed after every model change until the reader takes
// over.
let pendingRestore: { idx: number; offset: number } | null = null
// Where the reader was, last time the scroller reported a position. A
// scroll event fires for two reasons: the reader moved, or the content
// changed size under them. Only the first ends the follow.
let lastScrollTop = 0
/**
 * 上一帧是不是在边界上 —— 触觉反馈的边沿检测（见 onScroll 里为什么不能每帧震）。
 */
let wasAtTop = false
let wasAtBottom = false
// Where the anchor correction last put the reader. A scroll event at that
// exact position is the correction's own echo, not the reader.
let anchorAppliedAt = -1
// Where the restore last put the reader. A scroll that lands somewhere
// else is the reader taking over, and the restore stops replaying.
let restoreAppliedAt = -1

function settle(): void {
  const anchor = pendingAnchor
  pendingAnchor = null
  if (measureRendered()) {
    rebuildOffsets()
    recomputeVirtualRange()
  }
  if (pendingRestore) {
    // The restore owns the position until the reader takes over: it is the
    // group they left, and the model is still settling towards it.
    const before = scrollEl.value?.scrollTop ?? 0
    applyAnchor({ idx: pendingRestore.idx, delta: pendingRestore.offset })
    restoreAppliedAt = scrollEl.value?.scrollTop ?? before
    return
  }
  applyAnchor(anchor)
}

// A group can change height without the window moving: a fold opens, a
// JSON panel expands, a web font swaps in. The observer catches those,
// because a height the model has never seen is exactly the blind spot that
// made the spacers lie about the content.
let resizeObserver: ResizeObserver | null = null

function onMotionPreferenceChange(e: MediaQueryListEvent): void {
  prefersReducedMotion.value = e.matches
}

/** Point the observer at the groups currently in the DOM. */
function observeRenderedGroups(): void {
  const ro = resizeObserver
  const wrap = wrapEl.value
  if (!ro || !wrap) return
  ro.disconnect()
  for (const node of wrap.children) {
    if ((node as HTMLElement).dataset.gkey !== undefined) ro.observe(node)
  }
}

watch(virtualRange, () => {
  nextTick(observeRenderedGroups)
})

function toggleExpand(key: string) {
  const s = new Set(expanded.value)
  if (s.has(key)) s.delete(key); else s.add(key)
  expanded.value = s
}

// === 行内 roving tabindex ===
//
// 实测（1440×900，49 个渲染组）：**98 个 Tab 停靠点** —— 每行两个（trace 竖条
// + JSON 切换），读者要按 98 次 Tab 才到状态栏。
//
// 现在每行只有一个控件在 Tab 序里，行内用左右方向键移动（见 logRoving.ts）。
// 「哪一个在 Tab 序里」是**状态**：读者走到 JSON，按 Tab 离开，再 Tab 回来落在
// JSON，而不是被重置回 trace。
//
// 状态按行的身份记（`group.key`），不按 DOM 下标 —— 虚拟滚动会换掉 DOM，而
// 行身份在 prepend / 裁剪下是稳定的（见 lineId）。
const activeControl = ref<Record<string, RowControl>>({})

/** 这一行有哪些控件（与模板里的 v-if 一一对应）。 */
function rowControls(
  hasTrace: boolean,
  hasJson: boolean,
  hasTruncate: boolean,
): RowControl[] {
  const out: RowControl[] = []
  if (hasTrace) out.push('trace')
  if (hasJson) out.push('json')
  if (hasTruncate) out.push('truncate')
  return out
}

/** 单行 / 折叠行那一行的控件集合。 */
function groupRowControls(g: Group): RowControl[] {
  const first = g.lines[0]
  return rowControls(
    !!first.traceId,
    first.isJson,
    plainLength(first.raw) > TRUNCATE_LIMIT,
  )
}

/** 展开的折叠行里某一行的控件集合（没有 JSON 芯片 —— 那是组头的事）。 */
function innerRowControls(line: DecoratedLine): RowControl[] {
  return rowControls(!!line.traceId, false, plainLength(line.raw) > TRUNCATE_LIMIT)
}

/**
 * 展开的折叠行里某一行的**身份**。
 *
 * 不能直接用 `group.key`：一个展开的折叠组里每一行都是自己的 roving 位置，
 * 共用一个 key 的话所有行的 tabindex 会跟着同一份状态走 —— 而方向键是把焦点
 * 移到**这一行**的下一个控件。
 */
function innerRowKey(groupKey: string, line: DecoratedLine): string {
  return `${groupKey} ${lineId(line.raw)}`
}

/**
 * 这一行某个控件的 tabindex。
 *
 * 模板里三处（单行组 / 折叠行 / 展开的折叠行内）都读它，所以三处不会各算
 * 一遍而对不上。
 */
function tabIndexFor(
  groupKey: string,
  control: RowControl,
  present: readonly RowControl[],
): number {
  return rowTabIndexes(present, activeControl.value[groupKey] ?? null)[control]
}

/**
 * 行内左右方向键。
 *
 * 走到头就停（不循环）：行内至多三个控件，循环会让读者分不清方向。
 * 找到了就把焦点移过去，并记住“这一行现在停在谁上”。
 */
function onRowControlKeydown(
  e: KeyboardEvent,
  groupKey: string,
  control: RowControl,
  present: readonly RowControl[],
): void {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  const next = nextRowControl(present, control, e.key === 'ArrowRight' ? 1 : -1)
  if (next === null) return
  e.preventDefault()
  e.stopPropagation()
  activeControl.value = { ...activeControl.value, [groupKey]: next }
  const row = (e.currentTarget as HTMLElement).closest('[data-gkey]')
  const target = row?.querySelector<HTMLElement>(`[data-row-control="${next}"]`)
  target?.focus()
}

// === Severity counts (4 aggregated buckets) ===
//
// The level chips count the lines the reader would GET if they clicked the
// chip: the current container, within the current search. They used to count
// the whole buffer, so with sidecar selected the chips still described the
// other container's lines — three numbers on screen, each about a different
// set than the one in front of the reader.
const counts = useLogSeverityCounts(computed(() => {
  const sc = selectedContainer.value
  if (!sc) return searchMatched.value
  return searchMatched.value.filter((l) => l.container === sc)
}))
// 芯片显示的是「点了之后会看到几行」，不是该档位自己的行数。
const chipCounts = computed(() => cumulativeSeverityCounts(counts.value))

// ponytail: 一枚和「全部」写着同一个数字的芯片不渲染。
//
// 「≥ INFO」在没有任何 debug 行时和「全部」是同一批行。两枚芯片写着同
// 一个数字，一枚黑底一枚灰字，读起来像两个状态而不是一个——这个面板早
// 就因为「全部」和「DEBUG」并排出现、两枚都自称激活而吃过亏（见下面
// 芯片组的注释）。
//
// 它正在被选中时不能消失：那样面板上就没有任何一枚激活的芯片了。计数
// 为 0 的芯片照旧留着（禁用状态），它们占着位置，位置就不会跳。
// How many lines "all levels" would show: the current container, within the
// current search. The chip next to it used to print the whole buffer's size.
const levelAllCount = computed(() => {
  const sc = selectedContainer.value
  const src = searchMatched.value
  return sc ? src.filter((l) => l.container === sc).length : src.length
})

const severityChips = computed(() =>
  SEVERITY_FILTER_CHIPS.filter((chip) => {
    if (minSeverity.value === chip.rank) return true
    return chipCounts.value[chip.bucket] !== levelAllCount.value
  }),
)

// The name of the severity filter, in the reader's words. The panel used to
// print the internal rank here ("severity ≥ 2") where the chip the reader
// clicked says "WARN+" — two names for one thing, one of them not a word.
const severityFilterLabel = computed(() => {
  const chip = SEVERITY_FILTER_CHIPS.find((c) => c.rank === minSeverity.value)
  return chip ? `≥ ${chip.bucket.toUpperCase()}` : ''
})

// === Additional filter pipeline: container ===
const selectedContainer = ref<string | null>(null)
const availableContainers = computed(() => props.containers ?? [])

// The container chips count the lines within the current LEVEL filter, so
// with ERROR+ active they say how many errors each container holds. They
// used to count the whole buffer, so the row stayed frozen while the level
// filter changed the rows underneath it.
const containerCounts = computed(() => {
  const c: Record<string, number> = {}
  for (const l of filtered.value) c[l.container] = (c[l.container] ?? 0) + 1
  return c
})

watch(availableContainers, (cs) => {
  if (selectedContainer.value && !cs.includes(selectedContainer.value)) {
    selectedContainer.value = null
  }
})

// ── 筛选持久化 ────────────────────────────────────────────────────────────
//
// 级别档位 / 未识别 / 容器以前完全不持久化：读者按 `e`（只看待处理）、选好
// 容器、看了一屏 —— 切到「事件」页签再切回来，或者关掉面板重开，全部归零。
// 折行模式是持久化的（`appLogWrap`），而**决定屏幕上剩下哪些行**的那几个
// 筛选不是。
//
// 写在这里（而不是各自声明的地方）是因为三个 ref 分在两个地方声明，而它们
// 是同一份状态的三个字段 —— 一份读写比三处各写一遍不容易漏。
//
// 搜索词故意不在里面：它每次都不同（`appLogSearchHistory` 已经管了「最近搜过
// 什么」），而把打到一半的词存下来会让输入框显得记得读者的半句话。
const filterStorageKey = computed(() =>
  STORAGE_KEYS.sessionLogFilter(props.cluster ?? '', props.namespace, props.podName),
)

interface StoredFilters {
  minSeverity?: number
  unknownOnly?: boolean
  container?: string | null
  caseSensitive?: boolean
  regexMode?: boolean
}

/** 读回来的值必须逐一校验：sessionStorage 里的东西可能是上一版写的。 */
function restoreFilters(): void {
  const m = readJson<Partial<StoredFilters> | null>('session', filterStorageKey.value, null)
  if (!m) return
  if (typeof m.minSeverity === 'number' && Number.isInteger(m.minSeverity) && m.minSeverity >= 0) {
    minSeverity.value = m.minSeverity
  }
  if (typeof m.unknownOnly === 'boolean') unknownOnly.value = m.unknownOnly
  if (typeof m.container === 'string') selectedContainer.value = m.container
  if (typeof m.caseSensitive === 'boolean') caseSensitive.value = m.caseSensitive
  if (typeof m.regexMode === 'boolean') regexMode.value = m.regexMode
  dropUnavailableContainer()
}

/**
 * 选中的容器不在可用列表里就丢掉。
 *
 * `watch(availableContainers)` 已经做了这件事，但它只在列表**变化**时跑 ——
 * 而 `restoreFilters()` 写的是一个当时还不存在于列表里的值（props 里的
 * containers 在 setup 期间已经是终值，watcher 不会为它再跑一次）。实测：
 * 存了 `container: 'gone'` 之后挂载，面板显示「1 行被过滤掉」，读者回来看到
 * 一个空面板，而不是他留下的那个筛选。
 *
 * 所以在两处都调：watcher 管「运行中列表变了」，这里管「恢复的值现在就不
 * 成立」。`availableContainers` 是 computed，同步可读。
 */
function dropUnavailableContainer(): void {
  const sc = selectedContainer.value
  if (sc && !availableContainers.value.includes(sc)) selectedContainer.value = null
}

// 挂载即读一次。watcher 只管「之后变了」，首次那份必须显式读 ——
// 少了这一句，存下来的筛选在重新打开面板时完全不生效（实测：存了
// `minSeverity: 3`，面板仍然两行都显示）。
restoreFilters()

/**
 * 写回。`watch` 的 flush 默认是 pre —— 同一个 tick 内的多次修改只写一次。
 *
 * 写在 watcher 里而不是每次操作里：三个 ref 有六处写点（两个 toggle 函数、
 * `clearAllFilters`、`e` 快捷键、容器芯片……），散着写必然漏一处。
 */
watch([minSeverity, unknownOnly, selectedContainer, caseSensitive, regexMode], ([sev, unknown, container, caseSens, regex]) => {
  // 全是默认值就不存 —— 存了也只是让下一次多读一次。
  if (sev === 0 && !unknown && !container && !caseSens && !regex) {
    removeItem('session', filterStorageKey.value)
    return
  }
  writeJson('session', filterStorageKey.value, {
    minSeverity: sev, unknownOnly: unknown, container,
    caseSensitive: caseSens, regexMode: regex,
  })
})

/**
 * 换了一个 Pod：旧 Pod 的筛选不属于新 Pod。
 *
 * `props.cluster` / `props.namespace` / `props.podName` 变了（父组件复用了
 * 同一个 LogViewer 实例时），筛选必须回到新 Pod 自己存的那份。容器名在
 * `watch(availableContainers)` 里已经清过，级别和「未识别」不会。
 */
watch(filterStorageKey, () => {
  minSeverity.value = 0
  unknownOnly.value = false
  selectedContainer.value = null
  caseSensitive.value = false
  regexMode.value = false
  restoreFilters()
})
// 列表变了也重新校验：恢复的值可能在这个 Pod 上成立、但容器在它运行期间被
// 删掉了（Pod 重启拉起另一个镜像）。
watch(availableContainers, dropUnavailableContainer)

const displayedLines = computed(() => {
  let lines = decorated.value
  const sc = selectedContainer.value
  if (sc) lines = lines.filter((l) => l.raw.container === sc)
  return lines
})

// === Auto-scroll (NEWEST AT BOTTOM → the tail is the bottom) ===
//
// The app owns scrollTop. The container carries no CSS scroll-behavior and
// native scroll anchoring is off, so nothing moves the scroll position
// behind the model's back.
//
//   - a reader command (jump to newest, jump to error, page) animates,
//     unless the reader asked for reduced motion;
//   - a correction (putting the reader back where the measurement moved
//     them) is instant, because an animated correction reads as the very
//     slide it is correcting.
const prefersReducedMotion = ref(false)
let motionQuery: MediaQueryList | null = null

function commandBehavior(): ScrollBehavior {
  return prefersReducedMotion.value ? 'instant' : 'smooth'
}

/**
 * 读者发起的平滑滚动正在飞。
 *
 * **P1-16。** 以前 `j` / `k` 发一次 `behavior: 'smooth'`，而同一帧里 `settle()`
 * 会量一次 DOM、把估算换成真值、偏移表整体移动 —— 然后 `applyAnchor` 发一次
 * `behavior: 'instant'` 的 `scrollTo`，把那个平滑滚动掐在半路。读者看到的
 * 是：按了 `j`，内容抖一下，停在一个不是他要去的地方。
 *
 * `applyAnchor` 里那段注释（「`instant` 是必须的，不是装饰」）说的是**校正**
 * 必须 instant，这仍然成立；但它没分清「读者在飞」和「读者静止」两种情况。
 * 所以给命令滚动开一个窗口：飞行期间校正让路，飞行结束后校正照旧。
 *
 * `performance.now()` 而不是固定时长的定时器：平滑滚动的时长由浏览器决定，
 * 估不准；而它停的时候一定不再发 scroll 事件，所以“最后一次 scroll 事件之后
 * 120ms 还没动”比任何固定时长都可靠。
 */
let readerScrollUntil = 0
/** 读者命令的滚动多久没动静就算落地了。 */
const READER_SCROLL_SETTLE_MS = 120

function markReaderScroll(): void {
  readerScrollUntil = performance.now() + READER_SCROLL_SETTLE_MS
}

/** True while a reader-commanded smooth scroll is still animating. */
function readerScrollInFlight(): boolean {
  return performance.now() < readerScrollUntil
}

function scrollToPosition(top: number, kind: 'command' | 'correction' = 'command'): void {
  const el = scrollEl.value
  if (!el) return
  if (kind === 'command') markReaderScroll()
  el.scrollTo({
    top,
    behavior: kind === 'correction' ? ('instant' as ScrollBehavior) : commandBehavior(),
  })
}

function jumpToBottom(instant = false) {
  const el = scrollEl.value
  if (!el) return
  scrollToPosition(
    Math.max(0, el.scrollHeight - el.clientHeight),
    instant ? 'correction' : 'command',
  )
  if (instant) {
    // The virtual window is chosen from the scroll position, so it has to
    // be recomputed after the jump. Without this the reader lands on the
    // spacer below the last rendered group instead of on the tail — the
    // panel would be at the bottom and still showing the oldest lines.
    recomputeVirtualRange()
  }
}

// 范围声明：过滤态 → 一句查询式 token 串，供 AI 分析当范围元数据。
// 面板预览和模型 prompt 头用同一句话，读者与模型看到同一个范围。
const logScope = computed(() => buildLogScope({
  search: appliedSearch.value,
  minSeverity: minSeverity.value,
  unknownOnly: unknownOnly.value,
  container: selectedContainer.value,
  since: props.since ?? null,
}))
watch(logScope, (v) => emit('update:scope', v), { immediate: true })

// === 行多选（「分析选中这几行」） ===
//
// 一行 = 读者看到的一行：折叠的重复行是一个整体，不会被切一半。
// Cmd/Ctrl+点击切换，Shift+点击选区（替换式，同文件管理器）。普通点击
// 不选行 —— 那是留给划词复制的。
const selectedLines = ref<Set<LogLineOut>>(new Set())
const selectionAnchor = ref<readonly LogLineOut[] | null>(null)

function isSelected(group: Group): boolean {
  return group.lines.every((l) => selectedLines.value.has(l.raw))
}

function onRowClick(e: MouseEvent, group: Group): void {
  if (!e.metaKey && !e.ctrlKey && !e.shiftKey) return
  e.preventDefault()
  const target = group.lines.map((l) => l.raw)
  // 内容签名做身份：computed 会重新生成对象，引用比较认不出同一行。
  const idOf = (l: LogLineOut) => `${l.timestamp}|${l.container}|${l.content}`
  if (e.shiftKey) {
    // 区间按显示顺序取 —— 折叠组按整组进出。
    const flat = groups.value.flatMap((g) => g.lines.map((l) => l.raw))
    selectedLines.value = selectRange(flat, selectionAnchor.value, target, idOf)
  } else {
    selectedLines.value = toggleLines(selectedLines.value, target)
    selectionAnchor.value = target
  }
}

function clearSelection(): void {
  selectedLines.value = new Set()
  selectionAnchor.value = null
}

watch(selectedLines, (sel) => {
  // 与 update:filtered 同一顺序（最新在前）；被筛掉的选中行排在最后而不
  // 消失 —— 「已选 10 行」发出去 7 行是撒谎。
  // 内容签名做身份：computed 重新生成对象时，同一行不会被算两次。
  const idOf = (l: LogLineOut) => `${l.timestamp}|${l.container}|${l.content}`
  emit('update:selectedLines', orderSelection(displayedLines.value.map((d) => d.raw), sel, idOf))
})

watch(displayedLines, (v) => {
  emit('update:filtered', v.map(d => d.raw))
  // The group list changed, so every offset moved. The model is rebuilt
  // before the window is recomputed, otherwise the window would be chosen
  // from stale offsets.
  rebuildOffsets()
  recomputeVirtualRange()
  scheduleSettle(captureAnchor())
}, { immediate: true })

// New lines arriving re-pin a follower through the anchor path
// (captureAnchor -> atBottom -> applyAnchor), which runs after the DOM has
// settled and knows the real bottom. An earlier version of this file also
// watched props.lines.length here, but the DOM had not re-rendered yet, so
// it resolved to the reader's current position and did nothing.

// === Live region ===
// The virtualized region is aria-live="off" (a scroll re-renders a window
// of rows, and a polite region would read all of them out). This is the
// half that matters: how many lines arrived.
const liveMessage = ref('')
let lastLineCount = 0
watch(() => props.lines.length, (n) => {
  const grew = n - lastLineCount
  lastLineCount = n
  if (grew > 0) liveMessage.value = t('log.newLines', { count: grew })
})

function onScroll() {
  if (!scrollEl.value) return
  const top = scrollEl.value.scrollTop
  syncViewMetrics()
  // 平滑滚动每帧都发 scroll 事件 —— 把窗口往后推，动画就不会被中途截断。
  // 只在**已经**有命令滚动在飞时推：读者自己的滚轮滚动不该关掉校正。
  if (readerScrollInFlight()) markReaderScroll()
  // A pending restore is the position the reader was last at. As soon as
  // they move away from it, they have taken over and the restore stops
  // replaying.
  if (pendingRestore) {
    if (Math.abs(top - restoreAppliedAt) > 1) pendingRestore = null
  }
  // Restore-on-remount: switching tabs unmounts the LogViewer; persist the
  // reading position so coming back resumes where the user was. The
  // position is stored as an IDENTITY (which group was at the top) rather
  // than as a pixel offset, because a pixel only means something relative
  // to the model that produced it, and the model moves every time lines
  // are prepended or trimmed. Coalesced to one write per frame: a wheel
  // drag fires onScroll dozens of times a second and sessionStorage.setItem
  // is synchronous main-thread work.
  if (scrollRaf === 0) {
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0
      saveScrollMemory()
    })
  }
  // Newest-at-bottom: the tail is the bottom of the scroller, so "how far
  // from the newest line am I" is the distance from the bottom.
  const distFromBottom = scrollEl.value.scrollHeight - scrollEl.value.clientHeight - top
  // Did the READER move, or did the content change size under them? The
  // tail growing (a new log line, a fold they opened) moves the bottom
  // away from a reader who is standing still, and the anchor correction
  // carries them along — that is not them leaving.
  const movedUp = top < lastScrollTop - 1
  // One-shot: the correction's own echo is consumed here, so a later
  // genuine scroll that happens to pass the same pixel is not mistaken for
  // one — and the reader is not yanked back to the tail.
  const corrected = anchorAppliedAt >= 0 && Math.abs(top - anchorAppliedAt) <= 1
  if (corrected) anchorAppliedAt = -1
  // 先读旧值再赋值 —— 下面要拿它判断“这一帧是不是读者自己动的”。
  const readerMoved = Math.abs(top - lastScrollTop) > 0.5
  lastScrollTop = top

  // 滚到头了 —— 内容没有了，一次最轻的确认（和 iOS 滚到头的回弹同一个作用）。
  //
  // **必须是边沿触发**：`onScroll` 每帧都跑，每帧震一次就是持续嗡嗡声。
  // 所以只在“上一帧不在边界、这一帧在”时震。
  //
  // **只在读者自己滚动时震。** 跟随尾巴的面板一直贴在底部，而每来一行新日志
  // 内容就变高、scrollTop 被校正推上去 —— 那不是“滚到头了”，是尾巴长了一行。
  // 不挡住的话，盯着一个活跃的 Pod 就是不停地震。
  const atTop = top <= 0
  const atBottom = distFromBottom <= 0
  if (readerMoved && !corrected && ((atTop && !wasAtTop) || (atBottom && !wasAtBottom))) {
    haptic('edge')
  }
  wasAtTop = atTop
  wasAtBottom = atBottom

  if (distFromBottom <= FOLLOW_EPSILON) {
    // The reader is at the tail. From here on the tail-pin is theirs: the
    // tail grows under them and the correction carries them along with it.
    readerAtTail = true
    // User is back at the tail — re-engage auto-follow and clear unread.
    if (!autoFollow.value) {
      autoFollow.value = true
      emit('update:autoFollow', true)
      emit('consume-unread')
    }
  } else if (movedUp && !corrected) {
    // The reader left the tail. A small band keeps the follow on — the tail
    // still follows them — but the panel must stop pinning them to the
    // bottom: from here on their own scroll is what moves the content.
    readerAtTail = false
    if (distFromBottom > FOLLOW_BREAK && autoFollow.value) {
      // User scrolled away from top — disable auto-follow, show unread pill.
      // The emit is mandatory, not just for the pill: `autoFollow` is a LOCAL
      // mirror of the ref PodDetailView shares with usePodLogs, and flush()
      // reads that shared one to decide prepend-vs-defer. Without this emit the
      // shared ref stayed `true`, so every incoming batch was spliced into the
      // top of `lines` while the user was reading history — the content moved
      // under their cursor on every flush. `deferred` never filled, so the pill
      // was dead too and returning to the top committed nothing.
      autoFollow.value = false
      emit('update:autoFollow', false)
    }
  }
  // The anchor's shape depends on the follow state, and the window is
  // chosen from it, so both come after the detection above.
  const anchor = captureAnchor()
  recomputeVirtualRange()
  // The groups that just scrolled in have never been measured. Measure
  // them once the DOM has settled, then put the reader back where the
  // measurement moved them.
  scheduleSettle(anchor)
}

function toggleAutoFollow() {
  autoFollow.value = !autoFollow.value
  emit('update:autoFollow', autoFollow.value)
  // 面板的工作方式变了（开始 / 停止跟尾巴）—— 一次轻敲确认（见 haptics.ts）。
  haptic('toggle')
  if (autoFollow.value) {
    // The reader asked for the tail, so the tail-pin is theirs from here.
    readerAtTail = true
    emit('consume-unread')
    jumpToBottom()
  }
}

// === Keyboard (owned by the panel while it is on screen) ===
const helpOpen = ref(false)

function focusSearchInput() {
  searchInput.value?.focus()
}
/** Esc 在搜索框里：清空搜索 + 失焦，回到日志区。 */
function blurSearchInput() {
  search.value = ''
  appliedSearch.value = ''
  searchInput.value?.blur()
}
function toggleErrorsOnly() {
  // 3 = error rank (matches useLogFilters SEVERITY_RANK).
  minSeverity.value = minSeverity.value === 3 ? 0 : 3
  unknownOnly.value = false
}
function jumpToError(dir: 1 | -1) {
  const el = scrollEl.value
  if (!el) return
  const gs = groups.value
  if (gs.length === 0) return
  // 光标是「下一个错误」的唯一定义：它常驻在最早的那个 ERROR 上（最先出事
  // 的那行），而 g 是从视口往后找 —— 同一屏上两个答案。第一次按 g 先落到
  // 光标上，之后才往前走。
  const focusIdx = focusKey.value ? gs.findIndex((g) => g.key === focusKey.value) : -1
  if (focusIdx >= 0) {
    const top = offsetsBuf[focusIdx] ?? 0
    const bottom = offsetsBuf[focusIdx + 1] ?? top
    const inView = bottom > el.scrollTop && top < el.scrollTop + el.clientHeight
    if (!inView) {
      revealGroup(gs[focusIdx]!, focusIdx)
      return
    }
  }
  const cur = indexAt(el.scrollTop)
  let target = -1
  // The groups are oldest-first, so "newer" is a LARGER group index.
  // The previous implementation compared a LINE index against a pixel
  // offset computed from a flat 22px row, so it landed on an unrelated line
  // whenever the rows were not uniform.
  if (dir === 1) {
    for (let i = cur + 1; i < gs.length; i++) if (groupHasError(gs[i])) { target = i; break }
    if (target < 0) for (let i = cur - 1; i >= 0; i--) if (groupHasError(gs[i])) { target = i; break }
  } else {
    for (let i = cur - 1; i >= 0; i--) if (groupHasError(gs[i])) { target = i; break }
    if (target < 0) for (let i = cur + 1; i < gs.length; i++) if (groupHasError(gs[i])) { target = i; break }
  }
  if (target < 0) return
  revealGroup(gs[target], target)
}

/**
 * Is this line an ERROR?
 *
 * It used to include warnings. Then `e` (errors only) and `g` (jump to the
 * next error) meant different things: press `e`, then `g`, and the reader
 * landed on a warning out of 1,446 — while 20 actual errors waited further
 * down. Both now mean error, so the shortcut and the filter agree.
 */
function isErrorLine(l: DecoratedLine): boolean {
  return SEV_ERROR_KEYS.has(l.raw.severity.toLowerCase())
}

function groupHasError(g: Group): boolean {
  return g.lines.some(isErrorLine)
}

/**
 * Bring a group into view.
 *
 * A folded run shows only its first line, so a jump that lands on a fold
 * has to open it. Otherwise the command moves the reader to a row that
 * displays a count instead of the error they asked for.
 *
 * 跳转是 teleport，不是 smooth —— 和 `jumpFromStrip` 同一个理由。
 *
 * `scroll-behavior: auto`（面板自己那条 CSS）意味着程序化滚动不是动画，但
 * `behavior: 'smooth'` 会被显式调用。问题在于 settle：`onScroll` 每帧捕获
 * 锚点，而跳到从未渲染过的组时测量会把组的高从估算换成真值 —— 锚点校正
 * （instant）于是在动画途中把读者拉回去，于是平滑滚动停在半路。
 *
 * 跨数千像素的日志里，“跳到下一个错误”要的就是「现在就到位」；而平滑滚
 * 动在这里既慢又会被打断。
 *
 * @param at  组内要落在哪一行（0 = 组头）。缺省是第一个 ERROR 行 —— `g` / `G`
 *            的语义；而引用跳转要的是**模型引用的那一行**，它未必是 ERROR，
 *            也未必是折叠组的头。
 */
function revealGroup(g: Group, idx: number, at?: number): void {
  flashFocus(g.key)
  // 内容瞬移到了别处 —— 读者此刻正在重新定位自己，一次明确的落点确认。
  // g / G / 点分布条 / 点「下一个」都走这里，所以这一处就够。
  haptic('jump')
  const lineIdx = at ?? g.lines.findIndex(isErrorLine)
  const within = g.kind === 'run' && lineIdx > 0 ? lineIdx * estSingle : 0
  /**
   * 跳转目标留在视口顶**下面一行**，不贴顶。
   *
   * 贴顶（`offsetsBuf[idx]`）读起来像被裁掉了上半行：目标行紧挨着工具栏和
   * 容器芯片那一排，而读者刚从一个完全不同的位置跳过来 —— 他需要一眼确认
   * 「就是这一行」，而贴顶的那一行没有上下文。
   *
   * 一行上边距（`estSingle`）也给出了「上面还有内容」这个事实：贴顶时读者
   * 分不清这是第一行还是中间某一行。
   *
   * `Math.max(0, …)`：第一组时不能滚到负数。
   *
   * **必须是函数，不是常量。** 折叠组被展开后偏移表会重建（`rebuildOffsets`），
   * 所以展开那条路径上这个值只能在 nextTick 之后算 —— 提前算好的常量会落在
   * 一个已经不存在的偏移上。
   */
  const targetFor = () => Math.max(0, (offsetsBuf[idx] ?? 0) + within - estSingle)
  if (g.kind === 'run' && !g.expanded) {
    const s = new Set(expanded.value)
    s.add(g.key)
    expanded.value = s
    // Opening the fold changes the group's height, so the target is only
    // known once the extra rows have been laid out and measured.
    nextTick(() => {
      rebuildOffsets()
      recomputeVirtualRange()
      scrollToPosition(targetFor(), 'correction')
    })
    return
  }
  scrollToPosition(targetFor(), 'correction')
}

function jumpLine(dir: 1 | -1) {
  const el = scrollEl.value
  if (!el) return
  // `scrollBy` 不走 scrollToPosition，所以自己标记（见 markReaderScroll）。
  markReaderScroll()
  el.scrollBy({ top: dir * estSingle * 5, behavior: commandBehavior() })
}
function clearAll() {
  emit('clear')
}

// === 命中计数与逐命中跳转（n / N） ===
//
// 高亮只解决「看到」；十几处命中要能「走完」。命中 = 屏幕上会被高亮的行
//（内容命中查询的文本条件）。n 下一处、N 上一处，到头环绕；第一次按从视口
// 当前位置就近走，不把正在读中间的人扔回第一行。
//
// 当前命中不占「一屏一个最亮」（那是「下一个错误」光标的专属语义）——
// 落点用 flashFocus 的瞬时反馈，计数器说清 n/N。
const hitIndex = ref(-1)

const hitTargets = computed<Array<{ groupIdx: number; lineIdx: number }>>(() => {
  const { terms, legacy } = parseLogQuery(appliedSearch.value)
  const o: MatchOptions = { caseSensitive: caseSensitive.value, regex: regexMode.value }
  const checks = legacy !== null
    ? [compileText(legacy, o)]
    : terms.flatMap((t) => (!t.exclude && t.field === 'text' ? [compileText(t.value, o)] : []))
  if (!checks.length) return []
  const out: Array<{ groupIdx: number; lineIdx: number }> = []
  groups.value.forEach((g, gi) => {
    g.lines.forEach((l, li) => {
      if (checks.some((re) => re.test(l.raw.content))) out.push({ groupIdx: gi, lineIdx: li })
    })
  })
  return out
})

// 查询变了，旧的「第 n 处」没有意义。
watch([appliedSearch, caseSensitive, regexMode], () => {
  hitIndex.value = -1
})

function jumpToHit(dir: 1 | -1): void {
  const targets = hitTargets.value
  if (!targets.length) return
  let idx: number
  if (hitIndex.value >= 0) {
    idx = (hitIndex.value + dir + targets.length) % targets.length
  } else {
    const el = scrollEl.value
    const cur = el ? indexAt(el.scrollTop) : 0
    idx = -1
    if (dir === 1) {
      for (let i = 0; i < targets.length; i++) if (targets[i]!.groupIdx >= cur) { idx = i; break }
    } else {
      for (let i = targets.length - 1; i >= 0; i--) if (targets[i]!.groupIdx <= cur) { idx = i; break }
    }
    if (idx < 0) idx = dir === 1 ? 0 : targets.length - 1
  }
  hitIndex.value = idx
  const t = targets[idx]!
  revealGroup(groups.value[t.groupIdx]!, t.groupIdx, t.lineIdx)
}

// === 时间窗口（5m / 15m / 1h / 6h / 24h） ===
//
// 它决定屏幕上是哪一段证据 —— 换窗口就是重新回填（usePodLogs 盯 since
// 重拉），不是把旧行再筛一遍。「三小时前那次 OOMKilled」不再只靠 5000 行
// 窗口碰运气。
const TIME_RANGES = [
  { value: null, labelKey: 'log.timeRangeAll' },
  { value: '5m', labelKey: 'log.timeRange5m' },
  { value: '15m', labelKey: 'log.timeRange15m' },
  { value: '1h', labelKey: 'log.timeRange1h' },
  { value: '6h', labelKey: 'log.timeRange6h' },
  { value: '24h', labelKey: 'log.timeRange24h' },
] as const
const timeOpen = ref(false)
const timeRangeLabel = computed(() => {
  const hit = TIME_RANGES.find((r) => r.value === (props.since ?? null))
  return hit ? t(hit.labelKey) : props.since
})
function setTimeRange(v: string | null): void {
  timeOpen.value = false
  emit('update:since', v)
}

// === trace 面板（请求级排障的入口） ===
//
// trace 以前要「先撞见一行才知道有 trace」；列表让读者从「哪个请求出事了」
// 进入。点一行 = 现有的 trace 过滤（同 toggleTraceFilter）。
const traceListOpen = ref(false)

const traceSummaries = computed(() => {
  const entries: Array<{ traceId: string; timestamp: string; isError: boolean }> = []
  for (const g of groups.value) {
    for (const l of g.lines) {
      if (l.traceId) {
        entries.push({ traceId: l.traceId, timestamp: l.raw.timestamp, isError: isErrorLine(l) })
      }
    }
  }
  return summarizeTraces(entries)
})

function onTraceSelect(tid: string): void {
  traceListOpen.value = false
  toggleTraceFilter(tid)
}

useLogKeyboardShortcuts(
  {
    focusSearch: focusSearchInput,
    blurSearch: blurSearchInput,
    toggleErrorsOnly,
    togglePause: togglePause,
    // The `c` shortcut must ask before it clears, exactly like the ⋯ menu
    // does. It used to call clearAll() straight away, so the keyboard path
    // destroyed the screen without the confirmation the mouse path requires.
    clear: requestClear,
    jumpError: jumpToError,
    jumpHit: jumpToHit,
    jumpLine,
    toggleHelp: () => { helpOpen.value = !helpOpen.value },
  },
  () => panelEl.value,
)

async function copyAll() {
  // ponytail: 复制出来的是时间正序 —— 粘进 issue 的时候，第一行就该是
  // 最早的那条。displayedLines 是最新在前，所以这里反过来。
  const text = [...displayedLines.value]
    .reverse()
    .map(l => `${l.raw.timestamp} [${l.raw.severity.toUpperCase()}] [${l.raw.container}] ${l.raw.content}`)
    .join('\n')
  try {
    await navigator.clipboard.writeText(text)
    // ponytail: 复制是静默的 —— 用户按了 C 键，什么都没发生，只能自己
    // 去别的窗口粘贴才知道成没成。给一个瞬时确认。
    toast.success(t('toast.logsCopied', { count: displayedLines.value.length }))
  } catch (err) {
    console.error('clipboard', err)
    toast.error(t('toast.logsCopyFailed'))
  }
}

onMounted(() => {
  // Reduced motion reaches scroll animations too. The global stylesheet
  // shortens CSS animations and transitions, but a programmatic scroll is
  // neither, so the preference is honoured here.
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  prefersReducedMotion.value = motionQuery.matches
  motionQuery.addEventListener('change', onMotionPreferenceChange)
  // A group can change height without the window moving: a fold opens, a
  // JSON panel expands, a web font swaps in. The observer catches those,
  // because a height the model has never seen is exactly the blind spot
  // that made the spacers lie.
  //
  // 特性检测：`new ResizeObserver` 在没有这个 API 的环境里是 ReferenceError，
  // 而它跑在 onMounted 里 —— 那一抛会被 App.vue 的 onErrorCaptured 接住，
  // 于是整个内容区（包括日志舞台）被换成错误页。没有它只是量不到高度变化，
  // 面板仍然能用（onScroll 里仍然会量）。
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      syncViewMetrics()
      scheduleSettle(captureAnchor())
    })
  }
  // Now that the scroller exists, the window can be computed properly.
  rebuildOffsets()
  syncViewMetrics()
  recomputeVirtualRange()
  observeRenderedGroups()
  // Followers land on the newest line; readers resume their saved position
  // (tab switches remount this component and used to reset scrollTop to 0).
  if (autoFollow.value) {
    nextTick(() => jumpToBottom(true))
  } else {
    // The restore is replayed by settle() as the model is corrected, so it
    // lands on the same GROUP the reader left rather than on the same
    // pixel, which by then may mean a different line.
    nextTick(restoreScrollMemory)
  }
})

onUnmounted(() => {
  motionQuery?.removeEventListener('change', onMotionPreferenceChange)
  motionQuery = null
  resizeObserver?.disconnect()
  resizeObserver = null
  if (settleRaf) {
    cancelAnimationFrame(settleRaf)
    settleRaf = 0
  }
  // ponytail: 清理 search history debounce timer，避免 unmount 后还写 localStorage
  if (searchHistoryTimer) {
    clearTimeout(searchHistoryTimer)
    searchHistoryTimer = null
  }
  // `appliedSearch` 的待定写入由 `useDebouncer` 的 onScopeDispose 丢弃 ——
  // 面板卸载后不应再把一个词写进去（没人会看到它，而它会让下一次挂载时
  // filtered 算在旧词上）。这里不再重复清一次：那属于隐式行为，写在这里会让
  // 读代码的人以为定时器还归本组件管。
})

// === Visual helpers ===
// ponytail: 过滤器芯片上的图标原来是 ASCII 字符（`i` `!` `▲` `?`）——
// 那是等宽字体里的裸字形，不是图标：左边「全部」用的是 Lucide 的漏斗，
const SEV_CLASS: Record<string, string> = {
  trace: 'text-muted-foreground', debug: 'text-muted-foreground',
  info: 'text-foreground', notice: 'text-foreground',
  warn: 'text-warning', warning: 'text-warning',
  error: 'text-error', err: 'text-error',
  critical: 'text-error font-semibold', fatal: 'text-error font-bold',
  alert: 'text-error font-bold', emergency: 'text-error font-bold',
  unknown: 'text-foreground',
}
const SEV_ERROR_KEYS = new Set(['error', 'err', 'critical', 'fatal', 'alert', 'emergency'])
const SEV_FATAL_KEYS = new Set(['critical', 'fatal', 'alert', 'emergency'])

// ── 「下一个」光标 + 聚焦压暗 ─────────────────────────────────────────────
// ponytail: 分诊板的签名动作在日志舞台里的样子。
//
// 光标常驻在当前视图里第一个 ERROR 上 —— 这是「先看谁」在日志里的答案，
// 和总览板上那道光标是同一件事。跳到错误（g / 点分布条）时它跟过去，
// 并且其余行短暂压暗 2.6s：跳过去的那一下，读者要的是「这里」，不是整屏。
//
// 声明必须排在 SEV_* 常量之后：下面的 watch 带 immediate，会在 setup 期间
// 同步跑一次，早于这些 const 的初始化（TDZ）。
const focusKey = ref<string | null>(null)
const focusing = ref(false)
let focusTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 引用跳转落到的那一行（AI 答案里的角标点下来）。
 *
 * **与 `focusKey` 分开。** `focusKey` 是「下一个错误」的唯一定义（DESIGN.md
 * 的 One Bright Thing Rule：全界面只有一个最亮的东西），而引用跳转指向的行往往
 * 是 INFO —— 把光标从真错误上移走等于把读者的「先看谁」弄丢了。
 *
 * 但跳转**需要**视觉确认：实测（真实集群）scrollTop 正确变了（11697 → 6908）
 * 且不漂移，而 `.lamp-row` 数量为 0 —— 读者看不出自己到了哪一行。原先的做法是
 * `focusKey` 存下再还回去，而 `revealGroup` 正是靠 `flashFocus` 设置那个高亮的，
 * 于是引用跳转把自己的反馈一起抹掉了。
 */
const citedKey = ref<string | null>(null)
let citedTimer: ReturnType<typeof setTimeout> | null = null

/** 高亮持续多久（与跳到错误的压暗同一量级）。 */
const CITE_FLASH_MS = 2600

function flashCited(key: string): void {
  citedKey.value = key
  if (citedTimer) clearTimeout(citedTimer)
  citedTimer = setTimeout(() => { citedKey.value = null }, CITE_FLASH_MS)
}

function flashFocus(key: string): void {
  focusKey.value = key
  focusing.value = true
  if (focusTimer) clearTimeout(focusTimer)
  focusTimer = setTimeout(() => { focusing.value = false }, 2600)
}

// 分布条消失了就一定不在拖拽：否则下一次 pointermove 会在一块不存在的条上
// 触发跳转。
//
// **这个 watcher 必须放在 `focusKey` 之后。** `watch` 一个 computed 源时会
// **立即读它一次**来登记依赖，而 `showStrip` → `severityStrip` → `focusKey`
// —— `focusKey` 在本文件里晚 700 行才声明。放在上面就会在 setup 期间踩进
// TDZ（实测：`ReferenceError: Cannot access 'focusKey' before initialization`，
// 35 个用例全红）。和本文件里 `jsonCache` / `SEV_*` 那两处是同一个坑。
watch(showStrip, (v) => {
  if (!v) stripDragging.value = false
})

watch(groups, (gs) => {
  if (gs.length === 0) { focusKey.value = null; return }
  // 只在光标指向的组消失时重选 —— 流式日志不该让光标乱跳。
  if (focusKey.value && gs.some((g) => g.key === focusKey.value)) return
  focusKey.value = gs.find(groupHasError)?.key ?? null
}, { immediate: true })

onUnmounted(() => {
  if (focusTimer) clearTimeout(focusTimer)
  // `citedTimer`（引用跳转的高亮，2600ms）和 `scrollRaf`（滚动记忆的写入）
  // 原来没有清：面板卸载后它们照旧 fire，而那时组件已经不在树里 ——
  // 写一个已卸载组件的 ref 会触发一次 patch，happy-dom 下表现为
  // 「Cannot read properties of null (reading 'insertBefore')」
  // （Vitest 报的 unhandled rejection，测试全绿但每个文件都带一条错误）。
  //
  // `flashTimers` / `liveTimer` / `focusTimer` 一直有清 —— 这两个是漏的。
  if (citedTimer) clearTimeout(citedTimer)
  if (scrollRaf) {
    cancelAnimationFrame(scrollRaf)
    scrollRaf = 0
  }
})
function severityBorderFor(s: string): string {
  const k = s.toLowerCase()
  if (SEV_FATAL_KEYS.has(k)) return 'border-l-error'
  if (SEV_ERROR_KEYS.has(k)) return 'border-l-error/70'
  if (k === 'warn' || k === 'warning') return 'border-l-warning/60'
  // INFO 在这一列是绿（稳定），左缘的轨以前是蓝 —— 同一行两个颜色说同一件
  // 事。绿是 DESIGN.md 那套四色系统的说法，轨跟它对齐。
  if (k === 'info' || k === 'notice') return 'border-l-success/30'
  return 'border-l-transparent'
}

// ponytail: per-row opacity fade by age removed — a log panel's job is to
// make OLD lines readable (that's what scrolling back is for); fading them
// to 30% opacity made history look like a veil. The timestamp column already
// communicates recency.

/**
 * The newest line is the one that just arrived, so its pulse is the
 * product's only "something just happened" signal. Red when the line that
 * arrived is an error: at 3am that is the one thing worth interrupting
 * for.
 */
function isNewestLineError(group: Group): boolean {
  // Group.lines is newest-first, so lines[0] is the line that just arrived
  // — the same line the collapsed row renders.
  return isErrorLine(group.lines[0])
}

function isNewestLine(group: Group): boolean {
  // ponytail: under virtualization, v-for idx is local to the rendered slice —
  // compare against the head of the FULL group list so the pulse follows the
  // actual newest line, not "first row currently in viewport".
  return props.streaming && groups.value[groups.value.length - 1]?.key === group.key
}

// === 新到的错误行闪一次 ===
//
// 这一轮方向文档写的规则是「动效只在数据到达时发生：新 ERROR 行到达时
// severity chip 闪一次（200ms 内）」。这是整个产品承诺过的唯一一个动效
// 时刻，之前没有实现 —— SSE 推来一条新 ERROR，它就直接出现在列表里，
// 和历史行长得一模一样。
//
// 怎么知道哪些行是「新到的」？SSE 层把新批次 prepend 到 props.lines 的
// 数组头，所以新行在前面。用上一批的头做锚点：这一批的头变了，就从
// 头往后找到上一批的头，中间那些就是新到的。
const flashing = ref<Set<string>>(new Set())
const flashTimers = new Map<string, ReturnType<typeof setTimeout>>()
let seenHeadId: string | null = null
/** How long a newly arrived error row stays tinted. The animation itself is
 *  400ms; the class lives slightly longer so the animation can finish. */
const FLASH_MS = 450
/** Above this many new lines at once, it is a backlog flush, not an arrival. */
const FLASH_BATCH_LIMIT = 10

function flashErrors(ids: string[]) {
  if (!ids.length) return
  for (const id of ids) {
    const old = flashTimers.get(id)
    if (old) clearTimeout(old)
    flashTimers.set(id, setTimeout(() => {
      flashTimers.delete(id)
      const next = new Set(flashing.value)
      next.delete(id)
      flashing.value = next
    }, FLASH_MS))
  }
  flashing.value = new Set([...flashing.value, ...ids])
}

// ponytail: 「实时」那个点只在真的有新行到达时闪。
//
// 之前它跟着 streaming 状态永远在呼吸 —— 连接开着就闪，30 秒没有一行
// 日志也闪。凌晨三点一块屏幕上有个一直在闪的绿点，是纯粹的注意力税，
// 而且它不携带任何信息（它一直在闪，所以「闪」本身说明不了什么）。
//
// 现在它只在收到新行之后的 2 秒里闪：闪 = 刚刚有东西进来了。
//
// 行首「最新一行」那个点用的是同一个信号。它以前自己挂着 animate-pulse，
// 于是连接开着它就永远在呼吸 —— 同一份注意力税交了两遍，而且第二个
// 呼吸的点在每一行上，比状态栏那个更靠近读者的视线。
const livePulse = ref(false)
let liveTimer: ReturnType<typeof setTimeout> | null = null
function markLive() {
  livePulse.value = true
  if (liveTimer) clearTimeout(liveTimer)
  liveTimer = setTimeout(() => { livePulse.value = false }, 2000)
}

watch(() => props.lines, (next) => {
  if (!next.length) {
    seenHeadId = null
    return
  }
  const headId = lineId(next[0]!)
  if (seenHeadId === null) {
    seenHeadId = headId
    return
  }
  if (headId === seenHeadId) return
  // 上一批的头现在排在新行之后，它的位置就是新行的数量。
  // 只扫前面 200 行：缓冲区满了以后旧行会被挤掉，找不到锚点就干脆不闪，
  // 总比把整个缓冲区都闪一遍好。
  let addedCount = 0
  const limit = Math.min(next.length, 200)
  for (let i = 0; i < limit; i++) {
    if (lineId(next[i]!) === seenHeadId) {
      addedCount = i
      break
    }
  }
  seenHeadId = headId
  if (!addedCount) return
  markLive()
  // ponytail: 一次只闪一条。
  // 读者翻完历史回到顶部时，SSE 层会把攒着的整个 backlog 一次性 prepend
  // 进来 —— 那时候 addedCount 是几百，「新到的」是几百行，整个面板一起
  // 闪红半秒，和「一条错误刚到」是两回事。所以超过阈值就不闪，闪也只闪
  // 头几条。
  if (addedCount > FLASH_BATCH_LIMIT) return
  const errorIds: string[] = []
  for (let i = 0; i < addedCount; i++) {
    const line = next[i]!
    // 只闪错误，不闪 warn：集群里 warn 的量级通常是 error 的十倍，
    // 每一行都闪一次等于什么都没闪。
    if (SEV_ERROR_KEYS.has(line.severity.toLowerCase())) errorIds.push(lineId(line))
  }
  flashErrors(errorIds.slice(0, FLASH_BATCH_LIMIT))
}, { immediate: true })

onUnmounted(() => {
  for (const timer of flashTimers.values()) clearTimeout(timer)
  flashTimers.clear()
  if (liveTimer) clearTimeout(liveTimer)
})

/** True when this group contains a line that just arrived as an error. */
function groupFlashes(group: Group): boolean {
  if (!flashing.value.size) return false
  for (const l of group.lines) {
    if (flashing.value.has(lineId(l.raw))) return true
  }
  return false
}

/**
 * 到达闪光：动画，或减少动态效果下的静态色块。
 *
 * 全局的 `animation-duration: 0.01ms`（prefers-reduced-motion）把 400ms 的
 * 闪光压成看不见 ——「新错误行到达」的反馈整个消失。减少动态效果去掉的
 * 是运动，不是状态：同一扇窗口里换成静态色块，窗口结束同样消失。
 */
function arrivalFlashClass(group: Group): string {
  if (!groupFlashes(group)) return ''
  return prefersReducedMotion.value ? 'bg-error/25' : 'animate-log-flash'
}

// === Severity badge (per-row label, replaces single-char icon) ===
// ponytail: 走 @/lib/chip 的统一外观。之前这里自己写了一套 class：
// border-error/40 的 alpha 边框（别处用的是 border-error-border token），
// 同一个 ERROR 在日志里和在别处渲染成两种颜色。现在全站一个来源。
const SEV_BADGE_CLASS: Record<string, string> = {
  critical: chipClasses({ tone: 'error', variant: 'solid', size: 'xs' }),
  fatal: chipClasses({ tone: 'error', variant: 'solid', size: 'xs' }),
  alert: chipClasses({ tone: 'error', variant: 'solid', size: 'xs' }),
  emergency: chipClasses({ tone: 'error', variant: 'solid', size: 'xs' }),
  error: chipClasses({ tone: 'error', size: 'xs' }),
  err: chipClasses({ tone: 'error', size: 'xs' }),
  warn: chipClasses({ tone: 'warning', size: 'xs' }),
  warning: chipClasses({ tone: 'warning', size: 'xs' }),
  // ponytail: INFO is the noise, so it gets no surface.
  //
  // On a busy pod 95% of the rows are INFO, and a pill on every one of them
  // turned a wall of log lines into a wall of badges — the eye had nothing
  // to land on. The WORD stays (it is what the eye scans); the surface goes,
  // so ERROR and WARN are the only rows that raise their voice.
  info: chipClasses({ tone: 'neutral', variant: 'bare', size: 'xs' }),
  notice: chipClasses({ tone: 'neutral', variant: 'bare', size: 'xs' }),
  trace: chipClasses({ tone: 'neutral', variant: 'bare', size: 'xs' }),
  debug: chipClasses({ tone: 'neutral', variant: 'bare', size: 'xs' }),
  // ponytail: 未识别也是裸的。
  //
  // 真实集群里输出没有级别词的 Pod 很常见（Attu、纯 stdout 的应用）。
  // 那种 Pod 的每一行都会戴一枚灰底药丸，于是整个面板又是一堵灰墙 ——
  // 和 INFO 底色当初要去掉的是同一个毛病。「未识别」这一档的计数在
  // 上面那排芯片里已经写着，行首的 `?` 只需要说「没有级别」就够了。
  unknown: chipClasses({ tone: 'neutral', variant: 'bare', size: 'xs' }),
}
const SEV_BADGE_TEXT: Record<string, string> = {
  critical: 'CRIT', fatal: 'FATAL', alert: 'ALERT', emergency: 'EMRG',
  error: 'ERROR', err: 'ERROR',
  warn: 'WARN', warning: 'WARN',
  info: 'INFO', notice: 'NOTI',
  trace: '[T]', debug: '[D]',
  unknown: '?',
}
function sevBadgeClass(s: string): string {
  return SEV_BADGE_CLASS[s.toLowerCase()] ?? chipClasses({ tone: 'neutral', variant: 'bare', size: 'xs' })
}
function sevBadgeText(s: string): string {
  return SEV_BADGE_TEXT[s.toLowerCase()] ?? '?'
}
/** True for a line the classifier could not place — no severity to compare. */
function isUnknownSeverity(s: string): boolean {
  return s.toLowerCase() === 'unknown'
}

/**
 * The solid cell in the severity column — the triage board's contribution.
 *
 * A column of cells reads as one colour band when you scan it, which a column
 * of pills cannot do (every radius breaks the band into sweets). Four colours
 * only, meaning the same four things everywhere in the product: act now (red)
 * / look at it (amber) / stable (green) / no level (grey).
 */
function acuityCellClass(s: string): string {
  const k = s.toLowerCase()
  if (SEV_FATAL_KEYS.has(k) || SEV_ERROR_KEYS.has(k)) return 'bg-error'
  if (k === 'warn' || k === 'warning') return 'bg-warning'
  if (k === 'info' || k === 'notice') return 'bg-success'
  if (k === 'trace' || k === 'debug') return 'bg-muted-foreground/40'
  return 'bg-muted-foreground/25'
}

// === Local timezone HH:MM:SS (hover shows UTC + offset) ===
const localTimeFmt = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})
const utcDateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'UTC',
})
/**
 * The apiserver stamps nanoseconds ("…42.005646139Z"). The ECMAScript
 * date-time format allows three fractional digits, so a nine-digit stamp is
 * not portable — a browser that rejects it renders the raw UTC string in
 * the time column instead of a local time. Trim to milliseconds.
 */
function toDate(ts: string): Date | null {
  const d = new Date(ts.replace(/(\.\d{3})\d+/, '$1'))
  return Number.isNaN(d.getTime()) ? null : d
}
function fmtLocalTime(ts: string): string {
  const d = toDate(ts)
  return d ? localTimeFmt.format(d) : ts
}
/**
 * The full UTC stamp, date included.
 *
 * The time column shows HH:MM:SS, so a pod that has been up for days has
 * lines from two different days that look identical. The date used to be
 * visible only because the application printed its own timestamp into the
 * line — and that prefix is now stripped, so the tooltip is where the date
 * lives.
 */
function fmtUtcDateTime(ts: string): string {
  const d = toDate(ts)
  return d ? utcDateTimeFmt.format(d) + 'Z' : ts
}
function tzOffset(): string {
  const off = -new Date().getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const h = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')
  const m = String(Math.abs(off) % 60).padStart(2, '0')
  return `UTC${sign}${h}:${m}`
}
/** The same offset, short enough for a chip: "UTC+8", "UTC+5:30", "UTC". */
function tzShort(): string {
  const off = -new Date().getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const h = Math.floor(Math.abs(off) / 60)
  const m = Math.abs(off) % 60
  return `UTC${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c] as string,
  )
}

function togglePause() {
  emit('update:streaming', !props.streaming)
  haptic('toggle')
}

function setSeverity(rank: number) {
  minSeverity.value = minSeverity.value === rank ? 0 : rank
  unknownOnly.value = false
}

function toggleUnknownOnly() {
  unknownOnly.value = !unknownOnly.value
  if (unknownOnly.value) minSeverity.value = 0
}

function clearSearch() {
  search.value = ''
}

// === Recent search history (sessionStorage, last 10, debounced 1.5s) ===
const RECENT_KEY = STORAGE_KEYS.appLogSearchHistory
const MAX_RECENT = 10

// ponytail: 存的是 JSON 数组，而 `JSON.parse` 对半截字符串抛 SyntaxError ——
// 这个赋值在组件 setup 里，没有 error boundary 的话那一抛就是整页空白。
// `readJson` 解析失败按「没存过」处理。
//
// `session` 而不是 `local`：「最近搜过什么」是这一轮排错的上下文，和筛选 /
// 阅读位置同一个寿命（见 storage-keys.ts 里 appLogSearchHistory 的注释）。
const recentSearches = ref<string[]>(readJson<string[]>('session', RECENT_KEY, []))
// The overflow menu and the clear confirmation. Both live here because
// "clear the screen" destroys what the reader is looking at, and the
// overflow menu is where the action moved to.
const moreOpen = ref(false)
const clearConfirmOpen = ref(false)
let searchHistoryTimer: ReturnType<typeof setTimeout> | null = null

watch(search, (v, old) => {
  const q = v.trim()
  if (!q || q === old?.trim()) return
  if (searchHistoryTimer) clearTimeout(searchHistoryTimer)
  searchHistoryTimer = setTimeout(() => {
    const next = [q, ...recentSearches.value.filter(s => s !== q)].slice(0, MAX_RECENT)
    recentSearches.value = next
    writeJson('session', RECENT_KEY, next)
  }, 1500)
})

function requestClear() {
  moreOpen.value = false
  clearConfirmOpen.value = true
}

function confirmClear() {
  clearConfirmOpen.value = false
  clearAll()
}

function applyRecent(q: string) {
  search.value = q
  moreOpen.value = false
}

function clearRecent() {
  if (searchHistoryTimer) clearTimeout(searchHistoryTimer)
  recentSearches.value = []
  removeItem('session', RECENT_KEY)
}

// === JSON auto-detect + pretty-print ===
// ponytail: primitives rejected by JSON.parse('42') === 42 fall through this guard;
// only objects/arrays get a badge (numbers/strings/booleans/null alone are too noisy)
// (jsonCache/parseJson/isJson live above near decorated — they're needed at decorate
// time and jsonCache must be initialized before the watch tracks displayedLines)

interface JsonLineHtml { num: number; indent: number; html: string }
// ponytail: WeakMap keyed by LogLineOut — entries GC'd when the line drops out of the
// buffer. Map<string,> grew unboundedly across long sessions (audit T1).
const jsonLinesCache = new WeakMap<LogLineOut, JsonLineHtml[]>()

function tokenizeJsonLine(line: string): string {
  return line
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(
      /("(?:\\.|[^"\\])*")(\s*:)?|(\b(?:true|false|null)\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
      (m, str, colon, bool, num) => {
        if (str !== undefined) {
          return colon !== undefined
            ? `<span class="text-info">${str}</span>${colon}`
            : `<span class="text-success">${str}</span>`
        }
        if (bool !== undefined) return `<span class="text-error">${bool}</span>`
        if (num !== undefined) return `<span class="text-warning">${num}</span>`
        return m
      },
    )
}

function formatJsonLines(line: LogLineOut): JsonLineHtml[] {
  const cached = jsonLinesCache.get(line)
  if (cached) return cached
  const parsed = parseJson(line)
  if (parsed === null) return []
  const text = JSON.stringify(parsed, null, 2)
  const out: JsonLineHtml[] = []
  for (const [i, srcLine] of text.split('\n').entries()) {
    const m = srcLine.match(/^( *)/)
    const indent = (m?.[1].length ?? 0) / 2
    const stripped = srcLine.slice(m?.[1].length ?? 0)
    out.push({ num: i + 1, indent, html: tokenizeJsonLine(stripped) })
  }
  jsonLinesCache.set(line, out)
  return out
}

// ponytail: trace-id 竖条的 class —— 三处（单行 / 折叠行 / 展开的折叠行）
// 原本各写一遍，改一处漏两处是必然的。
//
// **命中区必须是真实的盒子，不能靠伪元素撑。** 之前写的是 `w-1`（4px）加
// `before:-right-5`：伪元素确实把可点区域拉到了 24px，但伪元素**不计入
// `getBoundingClientRect`** —— 指针命中、读屏和自动化测试看到的都还是 4px，
// 而那 20px 盖在左边 sticky 的时间戳列上，触屏上是在抢时间戳的点击。
// 实测（1440×900，39 个渲染组）：`getBoundingClientRect()` = 4 × 24px。
//
// 现在拆成两层：外层 button 是 24px 宽的**透明真实盒子**（WCAG 2.5.8 的
// 24×24 下限），内层 span 只负责那 4px 的视觉条与 hover/focus 加宽。
//
// 竖条自己是纯背景色，没有文字也没有边框，所以键盘用户看不到它在哪 ——
// 加 `focus-visible` 环。聚焦时也加宽到 6px，和 hover 同一个反馈。
//
// **加宽走 `scaleX(1.5)` 而不是 `w-1.5`。** 两者视觉上完全一样（实测：都是
// 4 → 6px，左缘都在 3px 不动，圆角像素不变形），但 `width` 是布局属性，每帧
// 都要重排一次盒子；`transform` 只走合成器。`transform-origin: left` 保证
// 加宽是向右长的，不会往左吃掉时间戳列。
//
// 这根竖条在一屏 500 行里最多有 500 个实例，所以它每帧的代价不是一次，
// 是五百次。
const TRACE_HIT_CLASS =
  'group absolute left-0 top-1/2 -translate-y-1/2 h-6 w-6 z-10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background'
const TRACE_VISUAL_CLASS =
  'absolute left-[3px] top-0 bottom-0 w-1 origin-left group-hover:scale-x-150 group-focus-visible:scale-x-150 opacity-50 dark:opacity-40 group-hover:opacity-100 group-focus-visible:opacity-100 transition-[transform,opacity] ease-app dur-fast rounded-full'

// ponytail: 1.2em = 2 monospace chars at our font; gradient draws a 1px line
// at the right edge of each tile, visually marking indent boundaries without
// text overlap. Using em so it scales with text size.
const JSON_GUIDE_STYLE = {
  backgroundImage:
    'linear-gradient(to right, transparent 0 calc(1.2em - 1px), rgba(127,127,127,0.18) calc(1.2em - 1px) 1.2em, transparent 1.2em 100%)',
  backgroundSize: '1.2em 100%',
  backgroundRepeat: 'repeat-x',
  backgroundPosition: '0 0',
} as const

const jsonExpanded = ref(new Set<string>())
function toggleJson(key: string) {
  const s = new Set(jsonExpanded.value)
  if (s.has(key)) s.delete(key); else s.add(key)
  jsonExpanded.value = s
}

// === JSON field chips (top-level keys from the first JSON object line) ===
const jsonFieldChips = computed<string[]>(() => {
  for (const l of props.lines) {
    const parsed = parseJson(l)
    if (parsed !== null && !Array.isArray(parsed)) {
      return Object.keys(parsed as Record<string, unknown>)
    }
  }
  return []
})

function applyFieldFilter(key: string) {
  // ponytail: the query is a plain substring, so it has to be a substring
  // that actually occurs in a JSON log line.
  //
  // It used to be `key=`. JSON lines spell the field `"level":"ERROR"` —
  // never `level=` — so every field chip filtered to ZERO lines: the whole
  // chip row was a dead control for exactly the case it exists to serve.
  // `"level":` is in the line, and it works for numbers too (`"n":5000`).
  //
  // 追加而不是覆盖：一个字段条件不该吃掉读者已经写下的其他条件
  //（原来直接 search.value = '"key":'，搜索框里的一切都被抹掉）。
  const token = `"${key}":`
  const q = search.value.trim()
  if (q.split(/\s+/).includes(token)) return
  search.value = q ? `${q} ${token}` : token
}
function clearFieldFilter() {
  // 只摘掉字段 token（`"key":`），其余条件原样保留。
  search.value = search.value
    .split(/\s+/)
    .filter((tok) => tok && !/^"[^"]+":$/.test(tok))
    .join(' ')
}

// === Long line truncation (> TRUNCATE_LIMIT chars → show first N + expand) ===
// ponytail: uses content as key so identical lines share expand state; tradeoff
// is map/set size scales with unique long lines. 500 chars is enough to render
// ~6 wrapped lines on the typical viewport.
const TRUNCATE_LIMIT = 500
const truncatedExpanded = ref(new Set<string>())

function toggleTruncate(content: string) {
  const s = new Set(truncatedExpanded.value)
  if (s.has(content)) s.delete(content); else s.add(content)
  truncatedExpanded.value = s
}

// === ANSI-aware line rendering (preserves pod-supplied colors) ===
// ponytail: ansiToHtml does the heavy lifting. For truncation we slice on
// plain-char count, then find the safe byte offset in the raw content so
// we don't cut through an ANSI sequence.
const ANSI_TRUNC_SCAN_RE = /\x1b\[[0-9;]*[a-zA-Z]/g
function safeCutAt(content: string, plainLimit: number): number {
  let plain = 0
  let i = 0
  ANSI_TRUNC_SCAN_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ANSI_TRUNC_SCAN_RE.exec(content)) !== null) {
    if (plain + (m.index - i) >= plainLimit) return i + (plainLimit - plain)
    plain += m.index - i
    i = m.index + m[0].length
  }
  if (plain + (content.length - i) >= plainLimit) return i + (plainLimit - plain)
  return content.length
}
function plainLength(line: LogLineOut): number {
  return getAnsiFor(line).plain.length
}
function lineHtml(line: LogLineOut): string {
  const expanded = truncatedExpanded.value.has(line.content)
  const parts = getAnsiFor(line)
  if (expanded || parts.plain.length <= TRUNCATE_LIMIT) return applySearchHighlight(parts.html)
  const cut = safeCutAt(line.content, TRUNCATE_LIMIT)
  const { html: cutHtml } = ansiToHtml(line.content.slice(0, cut))
  return applySearchHighlight(cutHtml) + '<span class="text-muted-foreground/60 select-none">…</span>'
}
const MARK = '<mark class="bg-warning/30 text-foreground rounded-sm px-0.5">$1</mark>'
function applySearchHighlight(html: string): string {
  const q = appliedSearch.value.trim()
  if (!q) return html
  // ponytail: skip highlight when filter is a `trace:` lookup — the visible
  // content never contains the bare query string, only an embedded UUID, so
  // highlighting wastes a regex pass per row.
  if (traceFilterActive.value) return html
  // 高亮查询里 include 的文本条件；字段条件（level:…）的值不硬塞进内容。
  // 悬空引号等不构成语法时整串按老语义高亮。
  const { terms, legacy } = parseLogQuery(q)
  const words = legacy !== null
    ? [legacy]
    : terms.flatMap((t) => (!t.exclude && t.field === 'text' ? [t.value] : []))
  if (!words.length) return html
  // 高亮跑在 escapeHtml 之后的文本上：正则模式的模式也按转义后的形态配
  // （日志排错的模式几乎不含 HTML 特殊字符）。非法正则回落字面量。
  const o: MatchOptions = { caseSensitive: caseSensitive.value, regex: regexMode.value }
  const src = words.map((w) => compileText(escapeHtml(w), o).source).join('|')
  const re = new RegExp(`(${src})`, o.caseSensitive ? 'g' : 'gi')
  // Only the text BETWEEN tags is content. The HTML carries class names —
  // `text-red-600` — and replacing every match in the whole string put the
  // <mark> INSIDE the class attribute, so searching for "red" (or "text",
  // or "600") broke the span's colour.
  return html
    .split(/(<[^>]*>)/)
    .map((part) => (part.startsWith('<') ? part : part.replace(re, MARK)))
    .join('')
}

// === Trace-id chip click → filter to that trace ===
function toggleTraceFilter(tid: string | null) {
  if (!tid) return
  const current = search.value.trim().toLowerCase()
  const want = `trace:${tid.toLowerCase()}`
  if (current === want) {
    search.value = ''
  } else {
    search.value = want
  }
}

// === Download .log (filtered or all) ===
function downloadLogs() {
  // Chronological, like the clipboard copy: the file you attach to an
  // issue starts with the first line, not the last.
  const source = (props.downloadScope === 'all' ? props.lines : filtered.value).slice().reverse()
  const text = source.map((l) => stripAnsi(l.content)).join('\n') + '\n'
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const podPart = props.podName
    ? `pod-${props.namespace ? `${props.namespace}-` : ''}${props.podName}.log`
    : (props.namespace ? `pod-${props.namespace}.log` : 'pod.log')
  a.href = url
  a.download = podPart
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // ponytail: revoke on next tick so the click can complete before the URL
  // becomes invalid. Calling revokeObjectURL synchronously after .click() works
  // in Chrome but Safari sometimes races; deferring is the documented pattern.
  setTimeout(() => URL.revokeObjectURL(url), 0)
  toast.success(t('toast.logsDownloaded', { count: source.length }))
}

function clearAllFilters() {
  search.value = ''
  minSeverity.value = 0
  unknownOnly.value = false
}

/**
 * 跳到某一行 —— AI 答案里的引用角标点下来时用。
 *
 * **按内容找，不按行号。** 角标上的 `L42` 是「发给模型的那份片段里的第 42
 * 行」，而这份片段与面板现在的缓冲是两个东西：读者可能已经滚过、SSE 又推了
 * 新行、筛选也变了。行号在这三件事之后什么都不指向，而原文能重新定位。
 *
 * **筛选挡住它时先清筛选。** 那一行可能因为「只看待处理」或搜索词而不
 * 在屏幕上 —— 而读者点角标的意思是「我要看这一行」。清筛选是唯一能兑现
 * 那个意思的办法；不声不响地什么都不发生是最坏的答案（读者会以为引用是
 * 假的）。
 *
 * **找不到就什么都不做，并且说出来。** 那一行可能已经从缓冲里滚出去了
 * （超出 10000 行的上限）。不弹一个「已跳到」的假确认 —— 跳过去就真跳到了。
 *
 * @param text 模型逐字引用的那一行（已去首尾空白）。
 */
function revealLine(text: string): void {
  const needle = text.trim()
  if (!needle) return
  const find = () => {
    const line = displayedLines.value.find((l) => l.raw.content.trim() === needle)
    if (!line) return null
    const key = lineId(line.raw)
    const gi = groups.value.findIndex((g) => g.lines.some((l) => lineId(l.raw) === key))
    if (gi < 0) return null
    const g = groups.value[gi]!
    // 组内下标：`revealGroup` 靠它算折叠组里的偏移。
    const at = g.lines.findIndex((l) => lineId(l.raw) === key)
    return { g, gi, at }
  }
  const jump = (hit: { g: Group; gi: number; at: number }) => {
    /**
     * 先关自动跟随。
     *
     * **实测（真实集群）：** 被引用行被搜索词挡住 → 这里清掉筛选 → 49 组行回来
     * → 跟随还开着，于是尾巴一长位置就被钉回底部（`atBottom: true`），刚跳到的
     * 那一行被推走，`cite-row` 一个都不剩。
     *
     * 读者点角标的意思是「我要看这一行」，跟随的语义是「我要看最新的」—— 冲突时
     * 跳转必须赢，否则清筛选反而把读者送到了他没点的地方。
     *
     * `emit` 是必须的，不只是为了让「未读」药丸出现：`autoFollow` 是
     * PodDetailView 与 usePodLogs 共享的 ref，`flush()` 读它决定新批次是插到
     * 上面还是攒着 —— 不通知的话父组件那份仍是 true，行会继续挤上来。
     */
    if (autoFollow.value) {
      autoFollow.value = false
      emit('update:autoFollow', false)
    }
    // 不动 `focusKey`：它是「下一个错误」的唯一定义（见上面那个 watch），
    // 而引用跳转指向的行未必是 ERROR —— 把光标从真错误上移走等于把读者
    // 的「先看谁」弄丢了。`revealGroup` 自己会调 `flashFocus`，所以先存后还。
    const keep = focusKey.value
    revealGroup(hit.g, hit.gi, hit.at)
    focusKey.value = keep
    // 但跳转本身要有视觉确认 —— 用独立的 citedKey（见它的注释）。
    flashCited(hit.g.key)
  }
  let hit = find()
  if (!hit) {
    // 被筛选挡住了：清掉再找一次。
    const hadFilters = search.value !== '' || minSeverity.value > 0
      || unknownOnly.value || selectedContainer.value !== null
    if (!hadFilters) {
      toast.error(t('log.citeLineGone'))
      return
    }
    clearAllFilters()
    selectedContainer.value = null
    void nextTick(() => {
      const again = find()
      if (!again) {
        toast.error(t('log.citeLineGone'))
        return
      }
      jump(again)
    })
    return
  }
  jump(hit)
}

// ponytail: keep help content out of the template to avoid re-listing the same
// key map as the keyboard composable. Single source of truth for the help popover.
// computed (not a plain array) so a locale switch re-renders the labels.
const helpRows = computed(() => [
  { key: 'f / /', label: t('log.help.focusSearch') },
  { key: 'e', label: t('log.help.errorsOnly') },
  { key: 'p', label: t('log.help.pause') },
  { key: 'c', label: t('log.help.clear') },
  { key: 'g / G', label: t('log.help.jumpError') },
  { key: 'n / N', label: t('log.help.jumpHit') },
  { key: 'j / k', label: t('log.help.scroll') },
  { key: '?', label: t('log.help.toggle') },
])
</script>

<template>
  <div ref="panelEl" class="flex flex-col h-full rounded-card border border-border bg-card overflow-hidden font-mono text-xs">
    <!-- Severity filter chips (4 aggregated buckets: ERROR / WARN / INFO / DEBUG) -->
    <!-- ponytail: 窄屏上这排芯片换行，不横向滚。

         事故的时候要按的是 ERROR+。横向滚动的话它在 390px 上完全在屏幕
         外，而且没有滚动提示 —— 读者看到的是「全部 / INFO+ / WARN+」，以
         为没有错误可筛。换成两行，所有芯片全在视野里。

         计数是 0 的档位不渲染：那一档没有行可筛，占着位置只会让人以为
         「可筛但没筛」。没有错误行这件事，日志正文里本来就看得见。
         （行的形状会随数据变 —— 这是代价：宁可让行跳一下，也不摆一个
         点不动的空档位。）
    -->


    <!--
      ponytail: 容器页签改成药丸，和级别芯片同族。

      全站的规则定了：**筛选器用药丸，页签用下划线**。

      这一行是筛选器（看哪个容器的日志），不是页签 —— 它切的是同一份
      日志的视角，底下那张表始终在。原来它是下划线样式，于是同一个
      面板里出现了两种下划线：上面这排容器，下面那个面板自己的标签栏。

      改完，这一行的容器芯片和上面那排级别芯片是同一种东西 —— 都在
      筛选要看的行；页面级页签（下划线）留在 Pod 详情那一层。
    -->
    <div
      v-if="availableContainers.length > 1"
      class="flex items-center gap-1.5 px-3 py-2 border-b border-border bg-background shrink-0 overflow-x-auto whitespace-nowrap"
      role="group"
      :aria-label="t('log.containerFilterLabel')"
    >
      <span class="text-xs text-muted-foreground label-caps shrink-0 mr-1">{{ t('log.container') }}</span>
      <button
        type="button"
        :aria-pressed="selectedContainer === null"
        :class="cn(
          'inline-flex items-center gap-1 px-2 py-0.5 min-h-6 rounded-md border text-xs font-medium transition-colors ease-app dur-fast active:bg-muted/60 touch-target',
          selectedContainer === null
            ? 'border-foreground dark:border-accent bg-foreground text-background dark:bg-accent dark:text-accent-foreground'
            : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
        )"
        @click="selectedContainer = null"
      >
        {{ t('log.containerAll') }}
        <!-- 计数是次要信息，但不能用 opacity 降权（DESIGN.md：透明度会把对比度
             一起拉下去）。层级靠字重：标签是按钮的 font-medium，计数是 normal。 -->
        <span class="tabular-nums font-normal">{{ filtered.length.toLocaleString() }}</span>
      </button>
      <button
        v-for="c in availableContainers"
        :key="c"
        type="button"
        :aria-pressed="selectedContainer === c"
        :title="c"
        :class="cn(
          'inline-flex items-center gap-1 px-2 py-0.5 min-h-6 rounded-md border text-xs font-medium transition-colors ease-app dur-fast active:bg-muted/60 max-w-[180px] truncate',
          selectedContainer === c
            ? 'border-foreground dark:border-accent bg-foreground text-background dark:bg-accent dark:text-accent-foreground'
            : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
        )"
        @click="selectedContainer = c"
      >
        {{ c }}
        <span class="tabular-nums font-normal shrink-0">{{ (containerCounts[c] ?? 0).toLocaleString() }}</span>
      </button>
    </div>

    <!-- Toolbar -->
    <!--
      ponytail: 严重度芯片与搜索/动作并成一行。

      原来是两行（芯片一行、搜索一行），吃掉日志舞台 40px。芯片是筛选器、
      搜索是入口、动作是控制，三者没有先后关系，排成一行才符合「一行是
      一件事」；窄屏 flex-wrap 自然折行，芯片组自己可横向滚。
    -->
    <div class="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-border bg-muted shrink-0">
      <!-- data-filter：级别芯片组的稳定锚点（工具栏上的开关按钮也是
           aria-pressed，测试要能把「筛选档位」与「模式开关」分开数）。 -->
      <div class="flex flex-wrap items-center gap-1 shrink-0" data-filter="severity">
      <button
        type="button"
        :aria-pressed="minSeverity === 0"
        :class="cn(
          'inline-flex items-center gap-1.5 px-2 py-0.5 min-h-6 rounded-md border transition-colors ease-app dur-fast active:bg-muted/60 text-xs touch-target',
          minSeverity === 0
            ? 'border-foreground dark:border-accent bg-foreground text-background dark:bg-accent dark:text-accent-foreground'
            : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
        )"
        @click="setSeverity(0)"
      >
        {{ t('log.filterAll') }}
        <span class="tabular-nums">{{ levelAllCount.toLocaleString() }}</span>
      </button>
      <span class="text-muted-foreground/50 mx-0.5">·</span>
      <button
        v-for="chip in severityChips"
        v-show="chipCounts[chip.bucket] > 0"
        :key="chip.bucket"
        type="button"
        :aria-pressed="minSeverity === chip.rank"
        :class="cn(
          'inline-flex items-center gap-1 px-2 py-0.5 min-h-6 rounded-md border transition-colors ease-app dur-fast active:bg-muted/60 text-xs touch-target',
          minSeverity === chip.rank
            ? 'border-foreground dark:border-accent bg-foreground text-background dark:bg-accent dark:text-accent-foreground'
            : cn(
                'border-transparent hover:bg-accent hover:text-foreground',
                SEV_CLASS[chip.bucket] ?? 'text-muted-foreground',
              ),
        )"
        @click="setSeverity(chip.rank)"
        :title="t('log.severityLines', { bucket: chip.bucket, count: chipCounts[chip.bucket].toLocaleString() })"
      >
        <span class="uppercase tracking-wider">{{ chip.bucket }}+</span>
        <span class="tabular-nums">{{ chipCounts[chip.bucket].toLocaleString() }}</span>
      </button>
      <!--
        ponytail: 「未识别」这一枚。

        分类器认不出来的行（真实的 MCP 日志是 ℹ️ emoji 风格，认不出来）
        以前被算进 INFO，于是芯片写着「INFO+ 513」—— 513 行全都没被读懂，
        芯片却说它们都是 INFO 及以上。读者按 ERROR+ 过滤得到 0 行，面板
        告诉他「没有错误」。

        现在未识别是独立的一档，有自己的芯片和自己的计数。它不是第四个
        rank（未识别的行没有 severity 可比），是一个单独的筛选。

        但与「全部」同数时不渲染 —— 和 severityChips 同一条规则：500 行
        全未识别时，「未识别 500」与「全部 500」是同一批行，两枚芯片写着
        同一个数字却像两个状态，点了列表一动不动 —— 读者看到的就是一个
        坏控件。选中时照旧保留（选中态不能从面板上消失）。
      -->
      <button
        v-show="counts.unknown > 0 && (unknownOnly || counts.unknown !== levelAllCount)"
        type="button"
        :aria-pressed="unknownOnly"
        :class="cn(
          'inline-flex items-center gap-1 px-2 py-0.5 min-h-6 rounded-md border transition-colors ease-app dur-fast active:bg-muted/60 text-xs touch-target',
          unknownOnly
            ? 'border-foreground dark:border-accent bg-foreground text-background dark:bg-accent dark:text-accent-foreground'
            : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
        )"
        @click="toggleUnknownOnly()"
        :title="t('log.severityUnknownLines', { count: counts.unknown.toLocaleString() })"
      >
        <span>{{ t('log.severityUnknown') }}</span>
        <span class="tabular-nums">{{ counts.unknown.toLocaleString() }}</span>
      </button>      </div>
      <!--
        ponytail: 窄屏上搜索框自己占一行。

        390 宽时这一行放不下：搜索框被压到 21px（只剩一个放大镜图标），
        帮助按钮被挤到第三行孤零零地挂着。手机上搜日志是主路径，搜索框
        不能是 21px。order-last + w-full：窄屏它排到最后独占一行，sm 以上
        回到原来的位置和宽度。
      -->
      <div class="relative min-w-0 w-full sm:w-auto sm:flex-1 order-last sm:order-none">
        <Search :size="14" class="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" :stroke-width="1.75" />
        <Input
          ref="searchInput"
          v-model="search"
          :placeholder="t('log.searchPlaceholder')"
          class="pl-8 pr-8 h-7 text-xs"
          :aria-label="t('log.searchLabel')"
        />
        <!--
          ponytail: 清除按钮以前是一个裸的 14px 图标，命中区就是图标本身
          （实测 14×14），而 a11y 门禁量不到它 —— 夹具里没有搜索词，这个
          按钮从来不渲染。现在给它一个 24×24 的真实盒子（WCAG 2.5.8）：
          图标不动，按钮居中，盒子透明。
        -->
        <button
          v-if="search"
          type="button"
          @click="clearSearch"
          class="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-target"
          :aria-label="t('log.clearFilterLabel')"
        >
          <X :size="14" :stroke-width="1.75" />
        </button>
      </div>
      <!--
        ponytail: trace 筛选的可见指示。

        点行左缘那条竖条会把搜索框写成 `trace:<uuid>`，于是屏幕上只剩下几行
        —— 而搜索框里那串 `trace:` 前缀对读者不是自解释的，390px 上搜索框在
        第二行，读者甚至不一定看得到它。「为什么只剩这几行」因此没有答案。

        一枚说人话的芯片：它存在 = 这个筛选在生效，点它清除。
      -->
      <!--
        查询模式开关：正则（.*）与区分大小写（Aa）。它们只作用于裸词/短语
        （level: / container: 的语义不变），非法正则按字面匹配并在旁边说一句。
      -->
      <div class="inline-flex items-center rounded-md border border-input shrink-0">
        <!--
          正则 / 大小写：窄屏上只有 `.*` / `Aa` 两个缩写，没有可读的文字
          （`hidden sm:inline`），而它们的 `aria-label` 读屏才念。原生 `title`
          触屏上不出现，缩写就没了唯一的解释。
        -->
        <Tooltip :content="t('log.regexToggle')">
          <template #trigger>
            <button
              type="button"
              :aria-pressed="regexMode"
              :aria-label="t('log.regexToggle')"
              :class="cn(
                // 共享中缝的两段控件：横向外扩会让两枚的命中区重叠一半（z 序上面
                // 那枚吃掉下面那枚），所以给**真实宽度**而不是伪元素外扩。
                // 实测 320/390px 下它们是 27×44 / 26×44 —— 高度够、宽度差 17/18px，
                // 而 44pt 是双向的。`min-w-11`（44px）把宽度补上，视觉上只是多了
                // 几像素留白。
                'inline-flex items-center justify-center gap-1 min-h-7 min-w-11 px-1.5 rounded-l-md rounded-r-none border-r border-input/60 text-xs font-mono touch-target-y transition-colors ease-app dur-fast',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                regexMode ? 'bg-foreground text-background dark:bg-accent dark:text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
              )"
              @click="regexMode = !regexMode"
            >
              <span aria-hidden="true">.*</span>
              <span class="hidden sm:inline">{{ t('log.regexToggle') }}</span>
            </button>
          </template>
        </Tooltip>
        <Tooltip :content="t('log.caseToggle')">
          <template #trigger>
            <button
              type="button"
              :aria-pressed="caseSensitive"
              :aria-label="t('log.caseToggle')"
              :class="cn(
                'inline-flex items-center justify-center gap-1 min-h-7 min-w-11 px-1.5 rounded-r-md rounded-l-none text-xs font-mono touch-target-y transition-colors ease-app dur-fast',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                caseSensitive ? 'bg-foreground text-background dark:bg-accent dark:text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
              )"
              @click="caseSensitive = !caseSensitive"
            >
              <span aria-hidden="true">Aa</span>
              <span class="hidden sm:inline">{{ t('log.caseToggle') }}</span>
            </button>
          </template>
        </Tooltip>
      </div>
      <span
        v-if="regexInvalid"
        class="text-xs text-warning shrink-0 whitespace-nowrap"
        role="status"
      >{{ t('log.invalidRegex') }}</span>
      <!--
        命中计数 n/N + 逐命中跳转。高亮只解决「看到」，十几处命中要能
        「走完」。计数常驻在搜索框旁 —— 「共几处、走到第几处」是搜完之后
        最先要回答的问题。
      -->
      <div
        v-if="hitTargets.length"
        class="inline-flex items-center gap-0.5 shrink-0"
        role="status"
        :aria-label="t('log.hitCounter', { n: hitIndex >= 0 ? hitIndex + 1 : 0, total: hitTargets.length })"
      >
        <!--
          命中导航的两枚。原来靠原生 `title`：不可样式化、延迟固定、触屏上
          完全不出现。换成 Tooltip 后首枚延迟 400ms、后续瞬开。
        -->
        <Tooltip :content="t('log.hitPrev')">
          <template #trigger>
            <button
              type="button"
              :aria-label="t('log.hitPrev')"
              class="inline-flex items-center justify-center min-h-6 min-w-6 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-target-y"
              @click="jumpToHit(-1)"
            >
              <ChevronUp :size="12" :stroke-width="2" />
            </button>
          </template>
        </Tooltip>
        <span class="text-xs tabular-nums text-muted-foreground min-w-[2.75rem] text-center">
          {{ (hitIndex >= 0 ? hitIndex + 1 : '–') }}/{{ hitTargets.length }}
        </span>
        <Tooltip :content="t('log.hitNext')">
          <template #trigger>
            <button
              type="button"
              :aria-label="t('log.hitNext')"
              class="inline-flex items-center justify-center min-h-6 min-w-6 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-target-y"
              @click="jumpToHit(1)"
            >
              <ChevronDown :size="12" :stroke-width="2" />
            </button>
          </template>
        </Tooltip>
      </div>
      <!--
        时间窗口：决定屏幕上是哪一段证据。它是**窗口**不是筛选 —— 换窗口
        就重新回填；范围声明（AI 的 # Scope）也带上它。
      -->
      <Popover v-model:open="timeOpen">
        <PopoverTrigger as-child>
          <Button
            variant="ghost"
            size="xs"
            class="shrink-0 gap-1 touch-target-x"
            :aria-label="t('log.timeRangeLabel')"
            :title="t('log.timeRangeLabel')"
          >
            <Clock :size="12" :stroke-width="1.75" />
            <span class="text-xs">{{ timeRangeLabel }}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent class="w-[180px] p-1" align="start">
          <button
            v-for="r in TIME_RANGES"
            :key="r.value ?? 'all'"
            type="button"
            class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs rounded-sm hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :aria-pressed="(since ?? null) === r.value"
            @click="setTimeRange(r.value)"
          >
            <span class="flex-1">{{ t(r.labelKey) }}</span>
          </button>
        </PopoverContent>
      </Popover>
      <button
        v-if="traceFilterActive"
        type="button"
        @click="clearSearch"
        :class="cn(
          'inline-flex items-center gap-1.5 px-2 py-0.5 min-h-6 rounded-md border text-xs font-medium transition-colors ease-app dur-fast shrink-0 touch-target-y',
          'border-foreground dark:border-accent bg-foreground text-background dark:bg-accent dark:text-accent-foreground',
        )"
        :title="t('log.traceFilterTitle')"
      >
        <span>{{ t('log.traceFilterActive') }}</span>
        <X :size="12" :stroke-width="2" aria-hidden="true" />
      </button>
      <!--
        ponytail: 工具栏右侧原来是一排 6 个同权重的图标。

        暂停 / 跟随是**状态**（流在跑吗、跟不跟），值班时真会按；复制 / 下载
        是**导出**，一周用一次。四个图标并排时读者分不清哪个是日常、哪个是
        偶尔，而 14px 的图标本身不说明任何事（悬停才有 title）。

        现在常驻的只有那两个状态开关，合成一枚两段控件；导出进「⋯」菜单，
        那里每一项都有文字。

        **`overflow-hidden` 从容器上拿掉。** 两枚按钮是 28px 高，而触屏命中区
        （`.touch-target-y`）要上下各外扩 8px 到 44px —— 容器上的
        `overflow-hidden` 会把那个外扩裁掉，命中区等于没加。圆角改由两枚按钮
        自己承担（`rounded-l-md` / `rounded-r-md`），所以 hover 底色仍然不会
        溢出容器的圆角，一个像素都不变。
      -->
      <div class="inline-flex items-center rounded-md border border-input">
        <!--
          暂停 / 跟随：两枚纯图标按钮（只有一个 Chevron / Pause 字形），而它们
          各自带一个键盘快捷键（`P` / `K`）写在说明里 —— 那个键在界面上没有
          别的地方出现过。
        -->
        <Tooltip :content="streaming ? t('log.pauseLabel') : t('log.resumeLabel')">
          <template #trigger>
            <Button
              variant="ghost"
              size="xs"
              @click="togglePause"
              :aria-label="streaming ? t('log.pauseLabel') : t('log.resumeLabel')"
              :class="cn('rounded-l-md rounded-r-none border-r border-input/60 min-w-11 touch-target-y', !streaming && 'text-warning')"
            >
              <Pause v-if="streaming" :size="14" :stroke-width="1.75" />
              <Play v-else :size="14" :stroke-width="1.75" />
            </Button>
          </template>
        </Tooltip>
        <Tooltip :content="autoFollow ? t('log.followOffLabel') : t('log.followOnLabel')">
          <template #trigger>
            <Button
              variant="ghost"
              size="xs"
              @click="toggleAutoFollow"
              :aria-label="autoFollow ? t('log.followOffLabel') : t('log.followOnLabel')"
              :class="cn('rounded-r-md rounded-l-none min-w-11 touch-target-y', !autoFollow && (unreadCount ?? 0) > 0 && 'text-warning')"
            >
              <ChevronDown v-if="autoFollow" :size="14" :stroke-width="1.75" />
              <ChevronUp v-else :size="14" :stroke-width="1.75" />
            </Button>
          </template>
        </Tooltip>
      </div>
      <!--
        ponytail: 工具栏收成「两个状态 + 一个溢出菜单 + 一个帮助」。
        之前是九个同权重的图标按钮：凌晨三点没人记得住 ChevronUp 是「跟随」，
        而清空屏幕的 X 和搜索框里的清除 X 是同一个字形。两个意思不同的 X
        并排放在一排图标里，是这个面板最难读的地方。
        搜索历史、导出、换行、清屏进「⋯」菜单，每一项都带文字。
      -->
      <Popover v-model:open="moreOpen">
        <PopoverTrigger as-child>
          <Button
            variant="ghost"
            size="xs"
            class="touch-target-x"
            :aria-label="t('log.moreActions')"
            :title="t('log.moreActions')"
          >
            <MoreHorizontal :size="14" :stroke-width="1.75" />
          </Button>
        </PopoverTrigger>
        <PopoverContent class="w-[260px] p-0" align="end">
          <div v-if="recentSearches.length > 0" class="py-1">
            <div class="px-3 py-1 text-xs label-caps text-muted-foreground">
              {{ t('log.searchHistoryLabel') }}
            </div>
            <button
              v-for="q in recentSearches"
              :key="q"
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-mono hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              @click="applyRecent(q)"
            >
              <span class="flex-1 truncate">{{ q }}</span>
            </button>
            <div class="border-t border-border p-1">
              <Button variant="ghost" size="sm" class="w-full" @click="clearRecent">
                {{ t('log.searchHistoryClearAll') }}
              </Button>
            </div>
          </div>
          <div class="border-t border-border p-1">
            <button
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
              :disabled="!displayedLines.length"
              @click="moreOpen = false; copyAll()"
            >
              <Copy :size="14" :stroke-width="1.75" class="text-muted-foreground shrink-0" />
              <span class="flex-1">{{ t('log.copyAllLabel') }}</span>
            </button>
            <button
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
              :disabled="!filtered.length"
              @click="moreOpen = false; downloadLogs()"
            >
              <Download :size="14" :stroke-width="1.75" class="text-muted-foreground shrink-0" />
              <span class="flex-1">{{ t('log.downloadLabel') }}</span>
            </button>
            <button
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
              :disabled="!traceSummaries.length"
              :aria-label="t('log.traceListLabel')"
              @click="moreOpen = false; traceListOpen = true"
            >
              <Activity :size="14" :stroke-width="1.75" class="text-muted-foreground shrink-0" />
              <span class="flex-1">{{ t('log.traceListLabel') }}</span>
              <span class="text-xs text-muted-foreground tabular-nums">{{ traceSummaries.length }}</span>
            </button>
          </div>
          <div class="border-t border-border p-1">
            <button
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              @click="moreOpen = false; toggleWrap()"
            >
              <WrapText v-if="wrapMode === 'wrap'" :size="14" :stroke-width="1.75" class="text-muted-foreground shrink-0" />
              <ChevronsRight v-else :size="14" :stroke-width="1.75" class="text-muted-foreground shrink-0" />
              <span class="flex-1">{{ t('log.menuToggleWrap') }}</span>
              <span class="text-xs text-muted-foreground">
                {{ wrapMode === 'wrap' ? t('log.wrapStateOn') : t('log.wrapStateOff') }}
              </span>
            </button>
            <button
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-error hover:bg-error/10 focus-visible:bg-error/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              :disabled="!lines.length"
              :aria-label="t('log.clearLabel')"
              @click="requestClear"
            >
              <Trash2 :size="14" :stroke-width="1.75" class="shrink-0" />
              <span class="flex-1">{{ t('log.menuClear') }}</span>
            </button>
          </div>
        </PopoverContent>
      </Popover>
      <Popover v-model:open="helpOpen">
        <PopoverTrigger as-child>
          <!--
            ponytail: 触屏上没有快捷键，这枚按钮在窄屏不出现。

            390 宽时它把工具栏顶成三行（芯片 / 开关+菜单+帮助 / 搜索）。
            用 max-sm:hidden 而不是 hidden sm:inline-flex —— Button 内部用
            cn() 合并变体类，`hidden` 和变体里的 `inline-flex` 同属 display
            组，会被 twMerge 静默删掉（这个坑在下面级别徽章那处踩过）。
          -->
          <Button
            variant="ghost"
            size="xs"
            class="max-sm:hidden"
            :aria-label="t('log.shortcutsHelpLabel')"
            :title="t('log.shortcutsTitle')"
          >
            <HelpCircle :size="14" :stroke-width="1.75" />
          </Button>
        </PopoverTrigger>
        <PopoverContent class="w-[260px] p-3" align="end">
          <div class="text-xs font-semibold label-caps text-muted-foreground mb-2">{{ t('log.shortcutsHeading') }}</div>
          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs font-mono">
            <template v-for="row in helpRows" :key="row.key">
              <kbd class="px-1.5 py-0.5 rounded-sm border border-border bg-muted text-xs">{{ row.key }}</kbd>
              <span class="text-muted-foreground self-center">{{ row.label }}</span>
            </template>
          </dl>
          <!--
            搜索语法写在这里而不是占位符里：占位符里的前缀示例会让读者
            以为「必须这么写」，而直接输关键词本来就能用（占位符已经说清
            匹配什么）。语法是可选的高级用法 —— 想学的人按 ? 就能找到。
          -->
          <p class="mt-2 pt-2 border-t border-border text-xs text-muted-foreground leading-relaxed">
            {{ t('log.help.querySyntax') }}
          </p>
        </PopoverContent>
      </Popover>
    </div>

    <!-- JSON field filter chips (top-level keys from the first JSON object line) -->
    <div
      v-if="jsonFieldChips.length > 0"
      class="flex items-center gap-1 px-3 py-1.5 border-b border-border bg-muted overflow-x-auto shrink-0 whitespace-nowrap"
    >
      <span class="text-xs text-muted-foreground shrink-0 mr-1">{{ t('log.field') }}</span>
      <button
        v-for="key in jsonFieldChips"
        :key="key"
        type="button"
        class="inline-flex items-center px-2 min-h-6 rounded-md border border-transparent text-xs text-muted-foreground hover:bg-accent hover:text-foreground hover:border-foreground/20 transition-colors ease-app dur-fast"
        :title="t('log.filterField', { field: key })"
        @click="applyFieldFilter(key)"
      >
        {{ key }}
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1 px-2 min-h-6 rounded-md border border-transparent text-xs text-muted-foreground hover:bg-accent hover:text-error hover:border-error/30 transition-colors ease-app dur-fast ml-auto"
        :title="t('log.clearFieldFilter')"
        :aria-label="t('log.clearFieldFilter')"
        @click="clearFieldFilter"
      >
        <X :size="12" :stroke-width="1.75" />
        {{ t('log.clearFieldFilter') }}
      </button>
    </div>

    <!-- ponytail: the error banner belongs to the PANEL, not to the log
         stream. It used to sit inside the scrollable region, where it took
         flow space the virtual model knew nothing about, so every offset
         was shifted by the banner's height whenever an error was showing,
         and the banner scrolled away from the thing it was reporting on.

         It only shows when there are still logs on screen — a partial
         failure (one container's stream died, the others are fine). When
         the whole fetch failed there is nothing to show, and the empty
         area below carries the message and the retry instead. Two error
         surfaces for one failure is one too many. -->
    <div
      v-if="error && displayedLines.length > 0"
      class="flex items-center gap-3 px-3 py-2 bg-error/10 border-b border-error/30 text-error shrink-0"
      role="alert"
    >
      <AlertCircle :size="14" :stroke-width="2" />
      <span class="flex-1 text-xs font-medium">{{ error }}</span>
      <!-- 权限类错误没有「重试」：重试不会授予权限。 -->
      <Button
        v-if="retryable"
        variant="outline"
        size="xs"
        class="text-xs border-error-border text-error hover:bg-error-bg"
        @click="emit('retry')"
        :aria-label="t('state.retry')"
      >
        {{ t('state.retry') }}
      </Button>
    </div>

    <!-- Log area (NEWEST AT BOTTOM) - fold groups, virtualized -->
    <!--
      The scroll container owns no scroll behaviour of its own. A CSS
      `scroll-behavior: smooth` turns every programmatic scroll into an
      animation, and the animation is interrupted whenever the virtual
      window changes the content height underneath it, so a jump to the end
      of the log used to land hundreds of pixels short. Native scroll
      anchoring is switched off for the same reason: the browser re-anchors
      when the content above the viewport resizes, which moves scrollTop on
      its own and fights the model's own correction.
    -->
    <!--
      The "N new" pill lives OUTSIDE the scroll container, pinned to the
      bottom of the log area. It used to be absolutely positioned inside the
      scroller, which meant it sat at the top of the scrollable content and
      scrolled out of view the moment the reader moved down — the one
      affordance that tells them how much they missed was the one they
      could not see.
    -->
    <!--
      行多选条：选了几行就一直说选了几行 —— 「分析选中这几行」的入口。
      提示写在条里而不是只写在帮助面板：选择的语法（⌘/Ctrl/Shift+点击）
      不是可发现的，读者按下第一下之前需要知道它。
    -->
    <div
      v-if="selectedLines.size"
      class="flex items-center gap-2 px-3 py-1 border-b border-border bg-muted/30 text-xs"
      role="status"
    >
      <span class="font-medium text-foreground">{{ t('log.selectedCount', { count: selectedLines.size }) }}</span>
      <span class="text-muted-foreground hidden md:inline">{{ t('log.selectionHint') }}</span>
      <button
        type="button"
        class="ml-auto inline-flex items-center gap-1 px-2 min-h-6 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-target-y"
        @click="clearSelection"
      >
        <X :size="12" :stroke-width="2" aria-hidden="true" />
        {{ t('log.clearSelection') }}
      </button>
    </div>
    <div class="relative flex-1 min-h-0 flex">
    <!--
      sticky 的时间戳 / 严重度列必须跟这块滚动区同色（都是 bg-background）。
      它们以前是 bg-card，而滚动区是 bg-background —— 亮色下 #FFFFFF vs
      #FAFAFA 看不出来，暗色下是 rgb(21,27,35) vs rgb(11,14,19)，横向滚动时
      文字从 sticky 列下面滑过，那两列读成一块比底更亮的方块（实测对比
      1.116:1）。主主题是暗色，所以这个不一致只在最常用的主题下显形。
    -->
    <div
      id="culprit-log-scroll"
      ref="scrollEl"
      class="log-scroll h-full flex-1 min-w-0 overflow-auto bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      role="log"
      aria-live="off"
      :aria-label="t('log.outputLabel')"
      tabindex="0"
      @scroll="onScroll"
    >
      <div
        v-if="displayedLines.length === 0"
        class="flex flex-col items-center justify-center h-full px-4 text-center text-muted-foreground font-sans"
      >
        <!-- ponytail: three explicit branches so the message always reads true.
             Without filter + lines=[] + streaming=true → "等待" (pods haven't
             written yet); without filter + paused → "已暂停"; with filter but
             filtered=[] (lines exist) → "无匹配" + a one-click reset. -->
        <!--
          ponytail: 第四个分支 —— 出错。
          之前这里只有三个分支，于是「读取失败」和「暂无日志」会同时出现：
          上面一条红条说「Request failed with status code 500」，下面一块
          空白区说「暂无日志 · 等待容器输出…」。两句话互相矛盾，读者只能
          猜哪个是真的。

          现在这一块是失败的唯一出口：文案用 error 本身（后端说的原话，
          比如「Pod 或容器不存在」），「重试」按钮也在这里。上面那条红条
          只在还有日志可看的时候出现（部分容器失败），两种情况不再同时
          出现，也不再用两个词说同一件事。
        -->
        <template v-if="error">
          <CircleX :size="32" class="mb-3 opacity-40 text-error" :stroke-width="1.5" />
          <p class="text-sm font-medium text-foreground mb-1">
            {{ error }}
          </p>
          <p v-if="errorPermission" class="text-xs text-muted-foreground mb-2">
            {{ t('permission.hint', { permission: errorPermission }) }}
          </p>
          <!-- `retryable` 而不是 `!errorPermission`：同一个判断在模板里出现过
               三次，漏一处就是给权限类错误配了一个「重试」按钮。 -->
          <Button v-if="retryable" variant="outline" size="xs" @click="emit('retry')">
            {{ t('state.retry') }}
          </Button>
        </template>
        <template v-else-if="lines.length === 0">
          <Terminal :size="32" class="mb-3 opacity-30" :stroke-width="1.5" />
          <p class="text-sm font-medium text-foreground mb-1">
            {{ t('log.emptyTitle') }}
          </p>
          <p class="text-xs text-muted-foreground">
            {{ streamState === 'live' ? t('log.emptyWaiting') : t('log.emptyPaused') }}
          </p>
        </template>
        <template v-else>
          <Search :size="32" class="mb-3 opacity-30" :stroke-width="1.5" />
          <p class="text-sm font-medium text-foreground mb-1">
            {{ t('log.emptyFilteredTitle') }}
          </p>
          <p class="text-xs text-muted-foreground mb-3">
            <!-- 空态描述的是**已生效**的筛选，所以读 appliedSearch：读者看到的
                 行数是按它算的，描述若用未生效的 search 会自相矛盾。 -->
            {{ t('log.filteredOut', { count: lines.length.toLocaleString() }) }}{{ appliedSearch || minSeverity > 0 ? t('log.currentFilter') : '' }}{{ appliedSearch ? t('log.filterQuery', { query: appliedSearch }) : '' }}{{ appliedSearch && minSeverity > 0 ? ' + ' : '' }}{{ minSeverity > 0 ? severityFilterLabel : '' }}
          </p>
          <Button variant="outline" size="xs" class="text-xs" @click="clearAllFilters">
            <X :size="12" :stroke-width="2" class="mr-1" />
            {{ t('log.clearFilters') }}
          </Button>
        </template>
      </div>
      <div v-else ref="wrapEl" class="relative">
        <div :style="{ height: padTop + 'px' }" aria-hidden="true" />
        <div
          v-for="group in renderedGroups"
          :key="group.key"
          :data-gkey="group.key"
          class="log-group"
        >
          <template v-if="group.kind === 'single'">
            <!-- ponytail: 窄屏这一行只有两列：时间 + 内容。

                 级别徽章是第三列的占位，窄屏上没有第三列 —— 它必须整个
                 消失，而不是缩在内容列里。

                 以前写的是 `hidden sm:inline-flex`，但 cn() 是
                 twMerge(clsx(...))：chipClasses() 返回的 `inline-flex`
                 和 `hidden` 在同一个 display 组里，后来的那个赢，hidden
                 被静默删掉。徽章于是留在了窄屏上，占着内容列的 1fr，
                 正文被挤到第二行、压成 88px。`max-sm:hidden` 活下来了
                 （变体不同 = 不是同一组），窄屏才真的隐藏。
            -->
            <div
              :class="cn(
                'grid grid-cols-[5.5rem_1fr] sm:grid-cols-[5.5rem_4.5rem_1fr] gap-x-3 items-baseline px-3 leading-[1.375rem] min-h-[1.375rem] border-l-[3px] relative severity-row',
                'hover:bg-muted/40 transition-[color,background-color,border-color,opacity] ease-app dur-fast',
                severityBorderFor(group.lines[0].raw.severity),
                arrivalFlashClass(group),
                group.key === focusKey && 'lamp-row',
                group.key === citedKey && 'cite-row',
                isSelected(group) && 'sel-row',
                focusing && group.key !== focusKey && 'opacity-50',
              )"
              @click="onRowClick($event, group)"
              v-memo="[group.lines[0].raw.content, group.lines[0].raw.severity, jsonExpanded.has(`${group.key}`), group.lines[0].traceId, truncatedExpanded.has(group.lines[0].raw.content), wrapMode, locale, arrivalFlashClass(group), livePulse, focusKey, focusing, citedKey, selectedLines]"
            >
              <!-- 「下一个」光标：常驻在当前视图第一个 ERROR 上。 -->
              <span v-if="group.key === focusKey" class="next-cursor" aria-hidden="true" />
              <button
                v-if="group.lines[0].traceId"
                type="button"
                data-row-control="trace"
                :tabindex="tabIndexFor(group.key, 'trace', groupRowControls(group))"
                @keydown="onRowControlKeydown($event, group.key, 'trace', groupRowControls(group))"
                @click.stop="toggleTraceFilter(group.lines[0].traceId)"
                :class="TRACE_HIT_CLASS"
                :title="t('log.filterTraceTitle', { traceId: group.lines[0].traceId })"
                :aria-label="t('log.filterTraceLabel', { traceId: group.lines[0].traceId })"
              >
                <span
                  :class="TRACE_VISUAL_CLASS"
                  :style="{ background: traceIdColor(group.lines[0].traceId) }"
                  aria-hidden="true"
                />
              </button>
              <span
                v-if="isNewestLine(group)"
                :class="cn(
                  'absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 h-2 w-2 rounded-full',
                  isNewestLineError(group) ? 'bg-error' : 'bg-success',
                  livePulse && 'animate-pulse',
                )"
                aria-hidden="true"
              />
              <!-- Col 1: timestamp (sticky) -->
              <span
                class="sticky left-0 bg-background text-xs text-muted-foreground font-mono tabular-nums select-none whitespace-nowrap px-2 py-0.5 z-10"
                :title="`${fmtUtcDateTime(group.lines[0].raw.timestamp)} · ${tzOffset()}`"
              >
                {{ fmtLocalTime(group.lines[0].raw.timestamp) }}
              </span>
              <!-- Col 2: severity badge (sticky) -->
              <span
                class="max-sm:hidden sm:inline-flex sticky left-[6.25rem] bg-background z-10 items-center gap-1.5 font-mono tracking-wide whitespace-nowrap"
                :title="isUnknownSeverity(group.lines[0].raw.severity) ? t('log.severityUnknownRow') : undefined"
              >
                <!--
                  严重度是格子，不是胶囊：实心方块 + 词。方块让整列读成一条
                  色带，词留给需要确认的人。未识别的行是一颗暗灰格 —— 它说
                  「这行没有级别」，但不再抢 ERROR 的眼睛。
                -->
                <span
                  class="acuity-cell"
                  :class="acuityCellClass(group.lines[0].raw.severity)"
                  aria-hidden="true"
                />
                <span
                  v-if="!isUnknownSeverity(group.lines[0].raw.severity)"
                  :class="sevBadgeClass(group.lines[0].raw.severity)"
                >
                  {{ sevBadgeText(group.lines[0].raw.severity) }}
                </span>
              </span>
              <!-- Col 3: content (inline-prefix chips + ANSI-colored text + truncate toggle) -->
              <div class="flex items-baseline gap-2 min-w-0">
                <!--
                  窄屏没有严重度那一列（grid 只有两列），那一列的格子和词被
                  max-sm:hidden 一起收掉 —— 于是窄屏上严重度只剩左缘 3px 的
                  颜色轨，纯靠颜色。词搬到这里，窄屏也读得到级别。
                -->
                <span
                  v-if="!isUnknownSeverity(group.lines[0].raw.severity)"
                  :class="cn(sevBadgeClass(group.lines[0].raw.severity), 'sm:hidden shrink-0')"
                >
                  {{ sevBadgeText(group.lines[0].raw.severity) }}
                </span>
                <span
                  v-if="group.lines[0].raw.container && group.lines[0].raw.container !== '—'"
                  class="shrink-0 inline-flex items-center max-w-[140px] text-xs font-mono text-muted-foreground truncate"
                  :title="group.lines[0].raw.container"
                >{{ group.lines[0].raw.container }}</span>
                <button
                  v-if="group.lines[0].isJson"
                  type="button"
                  data-row-control="json"
                  :tabindex="tabIndexFor(group.key, 'json', groupRowControls(group))"
                  @keydown="onRowControlKeydown($event, group.key, 'json', groupRowControls(group))"
                  @click="toggleJson(`${group.key}`)"
                  class="shrink-0 inline-flex items-center gap-0.5 px-1.5 min-h-6 rounded-sm text-xs font-bold uppercase tracking-wider bg-info-bg text-info border border-info-border hover:bg-info/20 transition-colors ease-app dur-fast"
                  :title="jsonExpanded.has(`${group.key}`) ? t('log.collapseJson') : t('log.expandJson')"
                  :aria-expanded="jsonExpanded.has(`${group.key}`)"
                  :aria-label="t('log.toggleJsonLabel')"
                >
                  JSON
                  <ChevronDown v-if="!jsonExpanded.has(`${group.key}`)" :size="12" :stroke-width="2" />
                  <ChevronUp v-else :size="12" :stroke-width="2" />
                </button>
                <span class="flex-1 min-w-0 font-mono text-foreground" :class="wrapClass" :title="wrapMode === 'nowrap' ? group.lines[0].raw.content : undefined" v-html="lineHtml(group.lines[0].raw)" />
                <button
                  v-if="plainLength(group.lines[0].raw) > TRUNCATE_LIMIT"
                  type="button"
                  data-row-control="truncate"
                  :tabindex="tabIndexFor(group.key, 'truncate', groupRowControls(group))"
                  @keydown="onRowControlKeydown($event, group.key, 'truncate', groupRowControls(group))"
                  class="shrink-0 mt-0.5 px-1.5 py-0.5 rounded-sm text-xs font-medium border border-info-border text-info hover:bg-info/10 transition-colors ease-app dur-fast"
                  :title="truncatedExpanded.has(group.lines[0].raw.content) ? t('log.collapse') : t('log.expandRemaining', { count: (plainLength(group.lines[0].raw) - TRUNCATE_LIMIT).toLocaleString() })"
                  @click.stop="toggleTruncate(group.lines[0].raw.content)"
                >
                  {{ truncatedExpanded.has(group.lines[0].raw.content) ? t('log.collapse') : t('log.moreChars', { count: (plainLength(group.lines[0].raw) - TRUNCATE_LIMIT).toLocaleString() }) }}
                </button>
              </div>
            </div>
            <div
              v-if="group.lines[0].isJson && jsonExpanded.has(`${group.key}`)"
              class="ml-[11.5rem] mr-3 mb-1 mt-1 px-3 py-2 rounded-md bg-muted/40 border border-border text-xs overflow-x-auto font-mono"
            >
              <div
                v-for="jl in formatJsonLines(group.lines[0].raw)"
                :key="jl.num"
                class="flex items-start gap-2 leading-[1.7] hover:bg-background/40 -mx-1 px-1 rounded-sm"
              >
                <span class="shrink-0 w-7 text-right text-muted-foreground tabular-nums select-none text-xs mt-px">{{ jl.num }}</span>
                <span
                  class="flex-1 min-w-0 whitespace-pre"
                  :style="JSON_GUIDE_STYLE"
                  v-html="jl.html"
                />
              </div>
            </div>
          </template>
          <template v-else>
            <div
              :class="cn(
                'grid grid-cols-[5.5rem_1fr] sm:grid-cols-[5.5rem_4.5rem_1fr] gap-x-3 items-baseline px-3 leading-[1.375rem] min-h-[1.375rem] border-l-[3px] cursor-pointer select-none relative group/fold fold-row severity-row',
                'hover:bg-muted/40 active:bg-muted/60 transition-[color,background-color,border-color,opacity] ease-app dur-fast',
                severityBorderFor(group.lines[0].raw.severity),
                arrivalFlashClass(group),
                group.key === focusKey && 'lamp-row',
                group.key === citedKey && 'cite-row',
                isSelected(group) && 'sel-row',
                focusing && group.key !== focusKey && 'opacity-50',
              )"
              v-memo="[group.lines.length, group.expanded, group.lines[0].raw.content, group.lines[0].traceId, wrapMode, locale, arrivalFlashClass(group), livePulse, focusKey, focusing, citedKey, selectedLines]"
              role="button"
              tabindex="0"
              :aria-expanded="group.expanded"
              @click="toggleExpand(group.key)"
              @keydown.enter.prevent="toggleExpand(group.key)"
              @keydown.space.prevent="toggleExpand(group.key)"
            >
              <!-- 「下一个」光标：折叠组被聚焦时也要有。 -->
              <span v-if="group.key === focusKey" class="next-cursor" aria-hidden="true" />
              <!--
                ponytail: 竖条在折叠行里是**嵌在 role="button" 里的**真实
                button。`@click.stop` 只拦 click，拦不住 keydown —— 键盘聚焦
                竖条按 Enter，事件冒泡到外层 `@keydown.enter.prevent="toggleExpand"`
                于是一次按键做了两件事：过滤 trace **并且**展开折叠组。
                键盘用户没法只做其中一件。

                所以内层把 Enter / Space 停掉（`stop` 而不 `prevent`：默认行为
                仍要保留，button 自己会响应 click）。展开行里那处竖条没有
                role="button" 的祖先，不需要。
              -->
              <button
                v-if="group.lines[0].traceId"
                type="button"
                data-row-control="trace"
                :tabindex="tabIndexFor(group.key, 'trace', groupRowControls(group))"
                @click.stop="toggleTraceFilter(group.lines[0].traceId)"
                @keydown.enter.stop
                @keydown.space.stop
                @keydown="onRowControlKeydown($event, group.key, 'trace', groupRowControls(group))"
                :class="TRACE_HIT_CLASS"
                :title="t('log.filterTraceTitle', { traceId: group.lines[0].traceId })"
                :aria-label="t('log.filterTraceLabel', { traceId: group.lines[0].traceId })"
              >
                <span
                  :class="TRACE_VISUAL_CLASS"
                  :style="{ background: traceIdColor(group.lines[0].traceId) }"
                  aria-hidden="true"
                />
              </button>
              <span
                v-if="isNewestLine(group)"
                :class="cn(
                  'absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 h-2 w-2 rounded-full',
                  isNewestLineError(group) ? 'bg-error' : 'bg-success',
                  livePulse && 'animate-pulse',
                )"
                aria-hidden="true"
              />
              <span
                class="sticky left-0 bg-background text-xs text-muted-foreground font-mono tabular-nums select-none whitespace-nowrap px-2 py-0.5 z-10"
                :title="`${fmtUtcDateTime(group.lines[0].raw.timestamp)} · ${tzOffset()}`"
              >
                {{ fmtLocalTime(group.lines[0].raw.timestamp) }}
              </span>
              <span
                class="max-sm:hidden sm:inline-flex sticky left-[6.25rem] bg-background z-10 items-center gap-1.5 font-mono tracking-wide whitespace-nowrap"
                :title="isUnknownSeverity(group.lines[0].raw.severity) ? t('log.severityUnknownRow') : undefined"
              >
                <!--
                  严重度是格子，不是胶囊：实心方块 + 词。方块让整列读成一条
                  色带，词留给需要确认的人。未识别的行是一颗暗灰格 —— 它说
                  「这行没有级别」，但不再抢 ERROR 的眼睛。
                -->
                <span
                  class="acuity-cell"
                  :class="acuityCellClass(group.lines[0].raw.severity)"
                  aria-hidden="true"
                />
                <span
                  v-if="!isUnknownSeverity(group.lines[0].raw.severity)"
                  :class="sevBadgeClass(group.lines[0].raw.severity)"
                >
                  {{ sevBadgeText(group.lines[0].raw.severity) }}
                </span>
              </span>
              <div class="flex items-baseline gap-2 min-w-0">
                <span
                  v-if="group.lines[0].raw.container && group.lines[0].raw.container !== '—'"
                  class="shrink-0 inline-flex items-center max-w-[140px] text-xs font-mono text-muted-foreground truncate"
                  :title="group.lines[0].raw.container"
                >{{ group.lines[0].raw.container }}</span>
                <span
                  v-if="!group.expanded"
                  class="relative flex-1 min-w-0 font-mono truncate"
                >
                  <span v-html="lineHtml(group.lines[0].raw)" class="font-mono text-foreground" :class="wrapClass" :title="wrapMode === 'nowrap' ? group.lines[0].raw.content : undefined" />
                  <!-- ponytail: hover preview — when a user hovers the collapsed
                       content cell, float a tooltip showing up to 3 distinct
                       timestamps.

                       展开 / 收起靠 `.fold-row:hover .fold-tip`（见 scoped
                       style）：显示有 250ms 的意图延迟，鼠标扫过日志时不再每个
                       折叠行都弹一次 320–640px 的浮层 —— 扫视是这个面板里
                       最高频的动作，那串浮层是纯粹的注意力税。

                       收起是立刻的：鼠标移开是明确的动作。 -->
                  <span
                    class="fold-tip pointer-events-none absolute left-0 top-full mt-1 z-30 flex-col gap-1 p-2 rounded-md border border-border bg-popover text-popover-foreground shadow-md min-w-[320px] max-w-[640px]"
                    role="tooltip"
                  >
                    <span class="text-xs label-caps text-muted-foreground mb-0.5">
                      {{ t('log.foldTooltip', { count: group.lines.length }) }}
                    </span>
                    <span
                      v-for="(l, i) in group.lines.slice(0, 3)"
                      :key="i"
                      class="flex gap-2 text-xs font-mono"
                    >
                      <span class="text-muted-foreground tabular-nums shrink-0">{{ fmtLocalTime(l.raw.timestamp) }}</span>
                      <span class="truncate text-muted-foreground">{{ stripAnsi(l.raw.content).slice(0, 120) }}</span>
                    </span>
                    <span
                      v-if="group.lines.length > 3"
                      class="text-xs text-muted-foreground italic"
                    >
                      {{ t('log.foldMore', { count: group.lines.length }) }}
                    </span>
                  </span>
                </span>
                <span v-else class="flex-1 min-w-0 font-mono text-foreground" :class="wrapClass" :title="wrapMode === 'nowrap' ? group.lines[0].raw.content : undefined" v-html="lineHtml(group.lines[0].raw)" />
                <!-- ponytail: large ×N badge on the left of the row signals
                     "this is folded". Color follows severity for instant
                     scanability — error fold = red, warn = amber, etc. -->
                <span
                  :class="cn(
                    'shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-bold tabular-nums transition-colors ease-app dur-fast',
                        severityBorderFor(group.lines[0].raw.severity),
                  )"
                  :title="t('log.foldTitle', { count: group.lines.length })"
                >
                  <ChevronDown v-if="group.expanded" :size="12" :stroke-width="2" />
                  <ChevronRight v-else :size="12" :stroke-width="2" />
                  ×{{ group.lines.length }}
                </span>
              </div>
            </div>
            <!-- 展开的折叠行。这里原来包着一个 `<Transition name="fade-fast">`，
                 而那套 CSS 规则对 `display: contents` 无效（实测），所以它什么
                 也没做 —— 详见文件底部那块注释。不留一个指向空规则的 Transition。 -->
            <div v-if="group.expanded" class="contents">
                <template v-for="(line, li) in group.lines.slice(1)" :key="`${group.key}:${li}`">
                  <div
                    class="grid grid-cols-[5.5rem_1fr] sm:grid-cols-[5.5rem_4.5rem_1fr] gap-x-3 items-baseline pl-7 pr-3 leading-[1.375rem] min-h-[1.375rem] border-l-[3px] border-l-foreground/20 text-foreground relative severity-row"
                    v-memo="[line.raw.content, line.raw.severity, line.traceId, truncatedExpanded.has(line.raw.content), wrapMode, locale]"
                  >
                  <button
                    v-if="line.traceId"
                    type="button"
                    data-row-control="trace"
                    :tabindex="tabIndexFor(innerRowKey(group.key, line), 'trace', innerRowControls(line))"
                    @keydown="onRowControlKeydown($event, innerRowKey(group.key, line), 'trace', innerRowControls(line))"
                    @click.stop="toggleTraceFilter(line.traceId)"
                    :class="TRACE_HIT_CLASS"
                    :title="t('log.filterTraceTitle', { traceId: line.traceId })"
                    :aria-label="t('log.filterTraceLabel', { traceId: line.traceId })"
                  >
                    <span
                      :class="TRACE_VISUAL_CLASS"
                      :style="{ background: traceIdColor(line.traceId) }"
                      aria-hidden="true"
                    />
                  </button>
                  <span
                    class="sticky left-0 bg-background text-xs text-muted-foreground font-mono tabular-nums select-none whitespace-nowrap px-2 py-0.5 z-10"
                    :title="`${fmtUtcDateTime(line.raw.timestamp)} · ${tzOffset()}`"
                  >
                    {{ fmtLocalTime(line.raw.timestamp) }}
                  </span>
                  <span class="max-sm:hidden sticky left-[6.25rem] bg-background z-10" />
                  <div class="flex items-baseline gap-2 min-w-0">
                    <span class="flex-1 min-w-0 font-mono text-foreground" :class="wrapClass" :title="wrapMode === 'nowrap' ? line.raw.content : undefined" v-html="lineHtml(line.raw)" />
                    <button
                      v-if="plainLength(line.raw) > TRUNCATE_LIMIT"
                      type="button"
                      data-row-control="truncate"
                      :tabindex="tabIndexFor(innerRowKey(group.key, line), 'truncate', innerRowControls(line))"
                      @keydown="onRowControlKeydown($event, innerRowKey(group.key, line), 'truncate', innerRowControls(line))"
                      class="shrink-0 mt-0.5 px-1.5 py-0.5 rounded-sm text-xs font-medium border border-info-border text-info hover:bg-info/10 transition-colors ease-app dur-fast"
                      :title="truncatedExpanded.has(line.raw.content) ? t('log.collapse') : t('log.expandRemaining', { count: (plainLength(line.raw) - TRUNCATE_LIMIT).toLocaleString() })"
                      @click.stop="toggleTruncate(line.raw.content)"
                    >
                      {{ truncatedExpanded.has(line.raw.content) ? t('log.collapse') : t('log.moreChars', { count: (plainLength(line.raw) - TRUNCATE_LIMIT).toLocaleString() }) }}
                    </button>
                  </div>
                  </div>
                </template>
            </div>
          </template>
        </div>
        <div :style="{ height: padBottom + 'px' }" aria-hidden="true" />
      </div>
    </div>

    <!--
      严重度分布条：这一屏 491 行里，17 个 ERROR 散在哪里。
      刻度位置来自 offsetsBuf —— 与滚动位置同一套像素坐标，所以点击跳转是精确的。
      只在内容真的需要滚动时出现：能一屏看完的日志不需要它。

      命中区是 `w-6`（24px）的真实盒子，不是 `w-3.5` + 伪元素外扩：实测
      `getBoundingClientRect()` 报的是 14px，WCAG 2.5.8 的下限是 24px。内部的
      轨道和刻度都是 `right-*` 绝对定位，盒子变宽不会让它们移位。
    -->
    <div
      v-if="showStrip"
      class="relative w-6 shrink-0 select-none cursor-pointer group touch-none"
      role="slider"
      aria-orientation="vertical"
      :aria-valuenow="stripLine"
      :aria-valuemin="0"
      :aria-valuemax="stripTotalLines"
      :aria-valuetext="t('log.severityMapValue', { line: stripLine, total: stripTotalLines })"
      :aria-label="t('log.severityMapLabel')"
      :title="t('log.severityMapTitle')"
      tabindex="0"
      @pointerdown="onStripPointerDown"
      @pointermove="onStripPointerMove"
      @pointerup="onStripPointerUp"
      @pointercancel="onStripPointerUp"
      @lostpointercapture="onStripPointerUp"
      @keydown="onStripKey"
    >
      <!-- 轨道：整条流都在，所以是一条贯穿的淡线，而不是每个刻度都画底。 -->
      <span class="absolute inset-y-1 right-1 w-px bg-border/70" aria-hidden="true" />
      <!-- 光标在条上的位置（那一行可能不在屏幕里，但条整条可见）。 -->
      <span
        v-if="severityStrip.cursorTop !== null"
        class="absolute inset-x-0 h-[2px] lamp-tick"
        :style="{ top: severityStrip.cursorTop + '%' }"
        aria-hidden="true"
      />
      <span
        v-for="(m, i) in severityStrip.marks"
        :key="i"
        class="absolute right-0.5 w-2.5 rounded-full"
        :class="m.kind === 'error' ? 'bg-error' : 'bg-warning/80'"
        :style="{ top: m.top + '%', height: '2px' }"
        aria-hidden="true"
      />
    </div>

      <!-- "N new" pill when auto-follow is off and new lines arrived -->
      <button
        v-if="!autoFollow && (unreadCount ?? 0) > 0"
        type="button"
        class="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-foreground text-background text-xs font-medium shadow-md hover:opacity-90 transition-opacity ease-app dur-fast"
        @click="toggleAutoFollow"
      >
        <ChevronDown :size="12" :stroke-width="2" />
        {{ t('log.newLines', { count: unreadCount }) }}
      </button>
    </div>

    <!--
      The virtualized region is marked `aria-live="off"`: every scroll
      re-renders a window of rows, and a polite region would read all of
      them out. A separate, visually hidden region names what actually
      changed, which is the useful half of the announcement.
    -->
    <div class="sr-only" aria-live="polite" aria-atomic="true">{{ liveMessage }}</div>

    <!--
      Status bar.

      窄屏原来两组控件互压：`实时` 被挾成竖排两个字，`自动跟随 ⌄` 盖住
      `加载更早（最多 50…`。根因是没有 flex-wrap，而各个短语又是会折行的
      flex 项。

      现在容器能折行、短语不折行（whitespace-nowrap）：390px 下它们竖着
      堆起来，谁也不盖谁。DESIGN.md：手机上一块区域随内容长高，而不是让
      东西叠在东西上。
    -->
    <div class="px-3 py-1.5 border-t border-border bg-muted text-xs text-muted-foreground flex flex-wrap justify-between items-center gap-x-2 gap-y-1 shrink-0 font-sans">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        <span class="tabular-nums whitespace-nowrap">
          <span class="text-foreground font-medium">{{ displayedLines.length.toLocaleString() }}</span>
          <span v-if="appliedSearch || minSeverity > 0"> / {{ lines.length.toLocaleString() }}</span>
          {{ t('log.linesUnit') }}
        </span>
        <!--
          The time column is local time, and nothing on screen said so. A
          reader comparing a log line against a chart, an alert, or another
          machine had to hover the cell to find out which zone they were
          looking at. The zone is now stated once, in the panel's own status
          bar.
        -->
        <!-- Inherits the status bar's own colour: at 80% opacity the chip
             measured 4.17:1 on the dark bar's surface, under the 4.5 AA
             floor. -->
        <span aria-hidden="true">·</span>
        <span class="shrink-0 whitespace-nowrap" :title="t('log.localTimeHint')">
          {{ t('log.localTime', { tz: tzShort() }) }}
        </span>
        <!--
          窗口只装得下最近 N 行 —— 这件事以前只字未提，而「更早的日志」
          也没有任何动作能得到。状态栏说清窗口多大，并给一个出口。
        -->
        <!--
          证据窗口说在缓冲区大小前面：先知道「这是哪一段」，再知道「这一段
          有多大」。它只陈述调用方给的事实，不解释 k8s 的日志行为。

          **允许折行，不允许被裁。** 实测 320px：「当前实例：mcp 12-11 13:56
          (282 次重启) · renderer 09-09 00:26 (2 次重启)」宽 401px，而外层是
          `overflow-x: hidden` —— 靠 `shrink-0 whitespace-nowrap` 撑出去的
          94px 既不产生滚动条也不可见，证据窗口这句话在窄屏上静默消失。
          而它恰恰是这一页最要紧的一句（它说的是「更早的崩溃不在这块屏幕
          里」）。

          `min-w-0 break-words` 而不是 `whitespace-nowrap`：一句话可以折行，
          不可以少字。`title` 仍然给全文。
        -->
        <template v-if="evidenceWindow">
          <span class="min-w-0 break-words" :title="evidenceWindow">{{ evidenceWindow }}</span>
          <span aria-hidden="true">·</span>
        </template>
        <template v-if="windowLines">
          <span aria-hidden="true">·</span>
          <span class="shrink-0 whitespace-nowrap">{{ t('log.windowFull', { lines: windowLines.toLocaleString() }) }}</span>
          <Button
            v-if="canLoadEarlier"
            variant="ghost"
            size="xs"
            class="h-6 px-1.5 text-xs touch-target whitespace-nowrap"
            @click="emit('load-earlier')"
          >
            {{ t('log.loadEarlier') }}
          </Button>
        </template>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <!--
          四种状态，不是两种；顺序在 `logStreamState()` 里，不在这里。

          连接断了的时候写「已暂停」是在撒谎 —— 「暂停」是读者自己按的，而
          这里是他没按但流断了。事故时读者正是靠这行字判断「是我暂停的」还是
          「工具断了」。而 403 既不是暂停也不是断开：重试不会授予权限，而
          「连接已断开」会把读者引去查网络，方向是错的。
        -->
        <!-- 状态短语不折行：`实时` 曾被挾成竖排两个字，那是两个汉字而不是一个词。 -->
        <span v-if="streamState === 'denied'" class="flex items-center gap-1 text-error whitespace-nowrap">
          <span class="h-1.5 w-1.5 rounded-full bg-error" />
          {{ t('log.denied') }}
        </span>
        <span v-else-if="streamState === 'disconnected'" class="flex items-center gap-1 text-error whitespace-nowrap">
          <span class="h-1.5 w-1.5 rounded-full bg-error" />
          {{ t('log.disconnected') }}
        </span>
        <span v-else-if="streamState === 'live'" class="flex items-center gap-1 text-success whitespace-nowrap">
          <span class="h-1.5 w-1.5 rounded-full bg-success" :class="livePulse ? 'animate-pulse' : ''" />
          {{ t('log.live') }}
        </span>
        <span v-else class="text-warning whitespace-nowrap">{{ t('log.paused') }}</span>
        <span class="hidden sm:inline text-muted-foreground">·</span>
        <span v-if="!autoFollow" class="whitespace-nowrap">{{ t('log.scrollHint') }}</span>
        <span v-else class="whitespace-nowrap">{{ t('log.autoFollow') }} <ChevronDown :size="12" :stroke-width="2" class="inline -mb-px" /></span>
      </div>
    </div>

    <!--
      Clearing the screen destroys what the reader is looking at, and it sits
      next to "copy all" — two different risk levels side by side. It asks
      first.
    -->
    <!--
      trace 面板：每行一个请求。点一行只看它 —— 请求级排障从
      「哪个请求出事了」进入，而不是从「哪一行碰巧带着 trace」。
    -->
    <Dialog :open="traceListOpen" @update:open="(v) => (traceListOpen = v)">
      <DialogContent class="sm:max-w-md font-sans">
        <DialogTitle>{{ t('log.traceListTitle') }}</DialogTitle>
        <p class="text-xs text-muted-foreground mb-2">{{ t('log.traceListHint') }}</p>
        <TraceList
          v-if="traceSummaries.length"
          :traces="traceSummaries"
          @select="onTraceSelect"
        />
        <p v-else class="py-6 text-center text-sm text-muted-foreground">{{ t('log.traceListEmpty') }}</p>
      </DialogContent>
    </Dialog>

    <Dialog :open="clearConfirmOpen" @update:open="(v) => (clearConfirmOpen = v)">
      <DialogContent class="sm:max-w-sm font-sans">
        <DialogTitle>{{ t('log.clearConfirmTitle') }}</DialogTitle>
        <p class="text-sm text-muted-foreground">{{ t('log.clearConfirmBody') }}</p>
        <div class="mt-3 flex justify-end gap-2">
          <Button variant="outline" size="sm" @click="clearConfirmOpen = false">
            {{ t('log.clearConfirmCancel') }}
          </Button>
          <Button variant="destructive" size="sm" @click="confirmClear">
            {{ t('log.clearConfirmOk') }}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>

<style scoped>
/*
  The scroll container owns its own scroll position.

  `scroll-behavior: auto` because a CSS smooth scroll turns every
  programmatic scroll into an animation, and that animation is interrupted
  whenever the virtual window changes the content height underneath it, so
  a jump to the end of the log landed hundreds of pixels short.

  `overflow-anchor: none` because native scroll anchoring re-anchors when
  the content above the viewport resizes, moving scrollTop on its own and
  fighting the model's own correction. That fight is the flicker.
*/
.log-scroll {
  scroll-behavior: auto;
  overflow-anchor: none;
}

/*
  折叠行的 hover 预览：显示要**意图**，收起不要。
  ──────────────────────────────────────────────────────────────────
  原来这两个变体是直接切 `display` 的（`group-hover/fold:flex`），零延迟：
  鼠标扫过日志时每经过一个折叠行就弹一次 320–640px 的浮层，而扫视是这个
  面板里最高频的动作。

  AppLayout 的轨展开用的是 JS 定时器（因为纯 `transition-delay` 只推迟起点，
  取消不了）。这里不需要取消：tooltip 没有累积副作用，扫过时它在 250ms 内
  就收了，和「掠过时根本没出现」在视觉上不可区分。

  **为什么是 animation 而不是 transition。** 试过 `transition: visibility` ——
  不成立：从 `display: none` 变为已渲染的元素没有起始计算样式，过渡根本不会
  开始（所以 delay 是空的）。animation 不一样：元素变为已渲染时动画照常启动，
  而 `fill-mode: backwards` 会在延迟期间套用第一个关键帧（不可见）。于是
  「不 hover 时仍是 `display: none`」和「出现前先等 250ms」两件事同时成立。

  **时长必须≈0、延迟必须写在 `animation-delay` 上。** 写成 `250ms both`（时长
  250ms、无延迟）看着像延迟，其实不是：`visibility` 是离散属性，
  hidden→visible 在 progress > 0 的那一刻就翻了 —— 实际延迟是零。

  保留 `display: none` 是必须的：改成常驻的 `visibility: hidden` 会让这个
  320px 宽的绝对定位盒子计入滚动宽度，在 nowrap 模式下凭空多出一条横向滚动条。

  收起不需要任何规则：hover 结束 → `display: none` → 立刻消失。

  键盘（`:focus-visible`）不加延迟：Tab 过来是一个已经完成的动作。

  减少动态效果下 `animation-duration` 被压到 0.01ms，但 `animation-delay` 不在
  那条媒体查询里 —— 延迟照旧，backwards 照旧隐藏。行为不变。
*/
.fold-tip {
  display: none;
}
.fold-row:hover .fold-tip {
  display: flex;
  animation: fold-tip-reveal 1ms 250ms both;
}
.fold-row:focus-visible .fold-tip {
  display: flex;
}
@keyframes fold-tip-reveal {
  from { visibility: hidden; }
  to { visibility: visible; }
}

/* ponytail: 折叠行的展开 / 收起 —— **没有动画，而这是实测的结果**。
   这里原来是一套 `.fade-fast-*`（opacity + max-height + transform，150ms），
   而它包的那个元素是 `class="contents"`。

   `display: contents` 不生成盒子，于是三个声明全部无效（实测，Chromium）：
     max-height: 0   → 包装器高度 68px，与不加声明时一模一样（block 则是 0px）
     transform       → getComputedStyle 解析成 `none`
     opacity: 0      → 子行照旧画出 26400 个红色像素（截图读回）

   所以那套规则从来没生效过：折叠只是靠 Vue 的移除延迟「看起来」有动画，
   而展开是瞬间的。写在这里的是这个事实，不是又一套不生效的声明。

   要真的做出展开动画，得把 Transition 的子元素换成真实盒子 —— 而折叠行是
   `grid` 里的直接子项（`display: contents` 正是为了不破坏那个网格），换盒子
   会把子行挤出网格列。DESIGN.md 的 Don't 也写着「不做入场编排动画，动效只
   该在状态变化时发生」，而展开一行日志不是状态变化，是读者自己点的。

   留这块注释是为了下一个人不重踏：要么接受它没有动画，要么先想清楚怎么在
   不破网格的前提下放一个真实盒子。 */
</style>
