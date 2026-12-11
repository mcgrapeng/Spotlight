<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { toast } from 'vue-sonner'
import { Bot, Send, AlertTriangle, ChevronDown, ChevronRight, Copy, Check, ArrowRightLeft } from '@lucide/vue'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { useAiStore, type AiMode } from '@/stores/ai'
import MarkdownAnswer from './MarkdownAnswer.vue'
import { useClusterStore } from '@/stores/cluster'
import { aiApi, podsApi } from '@/api/endpoints'
import { cn, formatNumber } from '@/lib/utils'
import { modelEndpoint } from '@/lib/modelEndpoint'
import { readApiError } from '@/lib/apiError'
import { readItem, writeItem } from '@/lib/safeStorage'
import { STORAGE_KEYS } from '@/storage-keys'
import { isComposingEvent } from '@/composables/useKeyboardShortcuts'

/**
 * Docked beside the content instead of floating over it.
 *
 * On the Pod detail page the panel IS part of the task — you read the logs and
 * ask about them at the same time — so there it renders without a scrim, does
 * not trap focus, and the log stage gives up the width instead of being covered.
 */
defineProps<{ inline?: boolean }>()

/**
 * The AI panel.
 *
 * Two modes, one component, one result view:
 *
 *   ask     — a cluster-level question ("which pod is restarting in a
 *             loop?"). The panel assembles a compact context snapshot and
 *             the model answers from it. This is the question an on-call
 *             engineer has BEFORE they know which pod to open.
 *   analyze — a pod's log excerpt, answered with the log-analysis prompt.
 *             The pod detail page opens this same panel.
 *
 * The old LogAnalyzerDrawer was the second mode with its own chrome and its
 * own result markup; it is gone.
 */
const { t } = useI18n()
const route = useRoute()
const cluster = useClusterStore()
const ai = useAiStore()

const question = ref('')
const context = ref('')
const result = ref('')
const error = ref('')
const loading = ref(false)
const loadingContext = ref(false)
const noProvider = ref(false)
const showRawContext = ref(false)
const copied = ref(false)
const elapsedMs = ref<number | null>(null)
const answerModel = ref('')
/** 403 时缺哪个权限——后端说的是对象，直接塞进界面会渲染成 JSON。 */
const errorPermission = ref<string | null>(null)
/** 读不到 provider 时缺哪个权限——与「还没配模型」分开。 */
const providerPermission = ref<string | null>(null)

const provider = ref<{ id: number; name: string; provider: string; model: string; api_base?: string | null } | null>(null)

/**
 * 内容发去了哪里。
 *
 * Culprit 把日志片段（analyze）或集群快照（ask）发给使用者自己配置的
 * 模型。模型可能跑在集群内（Ollama / vLLM），也可能是外部 SaaS。
 * 产品不对部署位置设硬约束，所以这句话必须**按当前配置**说 —— 写死
 * 「第三方」在自托管场景下是假的，写死「都在内网」在 SaaS 场景下危险。
 */
/**
 * 判定依据是 provider 的**类型**（"ollama" / "openai"…），不是使用者
 * 给它起的名字。名字是随便写的——一个叫「本地模型」的 openai provider
 * 照样连的是厂商 API。传名字会让这句话反过来：叫「本地模型」的 ollama
 * 会被判成「走厂商公开 API」。
 */
const endpoint = computed(() => modelEndpoint(provider.value?.api_base, provider.value?.provider))
/** analyze 模式发的是日志原文；ask 模式发的是集群快照。两者敏感度不同。 */
const sendsRawContent = computed(() => ai.mode === 'analyze')

/**
 * 面板开着时换了范围（顶栏的集群 / 命名空间）。
 *
 * ask 的快照按「集群 + 命名空间」取的，analyze 的请求按当前集群发出去 ——
 * 两种都会把旧证据配上新范围。所以不重载（那会清掉正在写的答案），
 * 而是停掉提交并说清原因，让读者自己重开。
 */
const scopeKey = computed(() =>
  ai.mode === 'analyze'
    ? cluster.activeCluster
    : `${cluster.activeCluster}\u0000${cluster.activeNamespace}`,
)
const scopeStale = ref(false)
watch(scopeKey, () => {
  if (ai.open) scopeStale.value = true
})

const canSubmit = computed(() => {
  if (loading.value || !provider.value || scopeStale.value) return false
  if (ai.mode === 'ask') {
    // The context IS the question's grounding. Submitting before it has
    // loaded would ask the model with nothing to read.
    return question.value.trim().length > 0 && !loadingContext.value && context.value !== ''
  }
  // 没权限读日志时 logContent 是空的，按钮必须禁用 —— 但界面要说是权限，
  // 不是「这个 Pod 没有日志」。
  return !!(ai.pod?.logContent) && !ai.pod?.logPermission
})

/**
 * A compact snapshot of the cluster.
 *
 * Machine-facing, so the raw form stays in English: the model reads it, not
 * the reader. It is a summary rather than raw logs on purpose — the whole
 * value of a cluster-level question is that nobody has to read 287 pods
 * to answer it.
 *
 * The reader gets the human version: the panel used to paste the raw
 * markdown into a <pre> that filled 40% of the sheet, all of it addressed
 * to the model. What the reader needs is "which cluster, which namespace,
 * how big, how many broken" — that is now the first thing on the panel,
 * and the raw snapshot is one click away.
 */
interface ClusterSnapshot {
  cluster: string
  namespace: string
  view: string
  total: number
  running: number
  failed: number
  // null = 读不到。这句话既显示在面板上，也发给模型：把读不到写成 0，
  // 模型就会据此说「集群有 0 个节点」。
  nodesReady: number | null
  nodesTotal: number | null
  warningEvents: number | null
  /**
   * 这份快照里点过名的 Pod（`namespace/name`）。
   *
   * 答案里的 Pod 名会被链接化，但只链接**这份列表里有的**名字 ——
   * 它们是模型真正读到的东西，所以链接一定指向真实存在的 Pod。见
   * `MarkdownAnswer.vue` 里为什么不能拿正则猜 Pod 名。
   */
  pods: string[]
}

const snapshot = ref<ClusterSnapshot | null>(null)
/** 事件入口自带上下文时的一句话摘要（不走集群快照）。 */
const presetSummary = ref('')

async function buildContext(): Promise<{ raw: string; summary: ClusterSnapshot }> {
  if (!cluster.activeCluster) throw new Error(t('ai.askNoActiveCluster'))
  // ponytail: 快照按命名空间取，和顶栏的选择器一致。
  //
  // 之前这里取的是全集群的统计，却把「命名空间」写成了当前选择的那个 ——
  // 于是「命名空间 kube-system · 287 个 Pod」里那 287 个是全集群的数。
  // 给模型看的那份上下文也一样：模型拿到「Namespace: kube-system」和一份
  // 全集群的 pod 清单，答案从一开始就建立在错的前提上。
  const stats = await podsApi.stats(cluster.activeCluster, cluster.activeNamespace)
  const ns = cluster.activeNamespace === '_all' ? 'all' : cluster.activeNamespace
  const lines: string[] = [
    `# Cluster: ${cluster.activeCluster || 'default'}`,
    `# Namespace: ${ns}`,
    `# View: ${String(route.name ?? 'unknown')}`,
    '',
    '## Pod phases',
    `total=${stats.total_pods} running=${stats.running} pending=${stats.pending} failed=${stats.failed} succeeded=${stats.succeeded}`,
    '',
    '## Nodes',
    `ready=${stats.nodes_ready}/${stats.nodes_total}`,
    '',
    '## Warning events',
    String(stats.warning_events),
  ]
  const noisy = (stats.restart_top ?? []).slice(0, 5)
  if (noisy.length) {
    lines.push('', '## Pods restarting most')
    for (const p of noisy) lines.push(`- ${p.pod} restarts=${p.restarts}`)
  }
  const warns = (stats.recent_warns ?? []).slice(0, 5)
  if (warns.length) {
    lines.push('', '## Recent warning events')
    for (const w of warns) lines.push(`- [${w.reason}] ${w.involved_kind}/${w.involved_name}: ${w.message}`)
  }
  // 快照里出现过的 Pod —— 答案里只有这些名字会被链接化。
  const namedPods = new Set<string>()
  for (const p of noisy) namedPods.add(p.pod)
  for (const w of warns) {
    if (w.involved_kind === 'Pod' && w.involved_name) {
      namedPods.add(`${w.namespace}/${w.involved_name}`)
    }
  }
  return {
    raw: lines.join('\n'),
    summary: {
      cluster: cluster.activeCluster || 'default',
      // ponytail: 给人看的那一句不能用 API 层的哨兵。
      //
      // 机器上下文（上面那份 markdown）用 "all" 是对的 —— 模型读的是
      // "Namespace: all"。但这一份 summary 是画在面板上给人看的，
      // 之前它把同一个 ns 拿来用，于是中文界面上写着「命名空间 all」。
      // utils/namespace.ts 里那条规矩早就写好了：哨兵值永远不该出现在
      // 界面上。Events 页和 Settings 页修过，AI 面板漏了。
      namespace: cluster.activeNamespace === '_all'
        ? t('namespace.all')
        : (cluster.activeNamespace ?? ns),
      view: String(route.name ?? 'unknown'),
      total: stats.total_pods,
      running: stats.running,
      failed: stats.failed,
      nodesReady: stats.nodes_ready ?? null,
      nodesTotal: stats.nodes_total ?? null,
      warningEvents: stats.warning_events ?? null,
      pods: [...namedPods],
    },
  }
}

// A sequence token: the panel can be opened again before the previous
// load resolves, and a stale answer must not overwrite a newer one.
let providerSeq = 0
let contextSeq = 0
let answerSeq = 0
/**
 * The in-flight stream, so closing the panel (or opening a new question)
 * actually stops the request instead of letting the provider keep billing
 * for an answer nobody will read.
 */
let answerAbort: AbortController | null = null
/**
 * 读者自己按了「停止」——abort 之后不该再报「超时」。
 *
 * ref 而非 let：`canRetry` 这个 computed 要读它（自己按了停止就不是失败，
 * 不该出「重试」）。写它的只有四处，全在本文件里。
 */
const userStopped = ref(false)
const ASK_TIMEOUT_MS = 90_000

/**
 * 发出去的日志片段有多大 —— 读者自己选。
 *
 * 以前是写死的 200。而这个面板的主打承诺就是「内容发到哪里」，面板上那句
 * 「最近 200 行 / N 字符」是读者判断“我发了多少”的唯一依据 —— 他想少发一点
 * （日志里有敏感内容），或者多发一点去找三小时前那次 OOMKilled，都做不到。
 *
 * 产品不对模型部署位置设硬约束（自托管 / 外部 SaaS 都可能），那么“发出去多少”
 * 也不该由产品替他决定。三档：100 / 200 / 500。
 *
 * 存个人偏好（不进 URL）：它不决定屏幕上剩下哪几行。
 */
const EXCERPT_OPTIONS = [100, 200, 500] as const

function readStoredExcerptLines(): number {
  const raw = Number(readItem('local', STORAGE_KEYS.appAiExcerptLines))
  return (EXCERPT_OPTIONS as readonly number[]).includes(raw) ? raw : 200
}

const excerptLines = ref<number>(readStoredExcerptLines())
watch(excerptLines, (v) => {
  writeItem('local', STORAGE_KEYS.appAiExcerptLines, String(v))
})

const logExcerpt = computed(() => {
  const content = ai.pod?.logContent ?? ''
  const lines = content.split('\n')
  const excerpt = lines.slice(-excerptLines.value)
  return { text: excerpt.join('\n'), lines: excerpt.length, chars: excerpt.join('\n').length }
})

/**
 * 读不到 provider 有两种成因：「还没配」和「没权限读」。
 *
 * 之前一律当成「没配」——于是没有 ai.use 的用户每次打开面板都被告知
 * 「请先配置模型」，并被指向一个他自己同样进不去的设置页。真相是权限，
 * 而界面把他引向了错误的动作。
 */
async function loadProvider(): Promise<void> {
  const mine = ++providerSeq
  try {
    const providers = await aiApi.listProviders()
    if (mine !== providerSeq) return
    provider.value = providers.find((p) => p.enabled) ?? null
    noProvider.value = !provider.value
    providerPermission.value = null
  } catch (e) {
    if (mine !== providerSeq) return
    provider.value = null
    const { status, permission } = readApiError(e)
    providerPermission.value = status === 403 ? permission : null
    noProvider.value = providerPermission.value === null
  }
}

async function loadContext(): Promise<void> {
  const mine = ++contextSeq
  loadingContext.value = true
  try {
    // 事件入口自带上下文（Pod 的事件原文）：不再抓集群快照 —— 两份上下文
    // 不能混，模型回答的必须是读者带着来的那一份。
    const preset = ai.askContext
    if (preset) {
      if (mine !== contextSeq) return
      context.value = preset.raw
      snapshot.value = null
      presetSummary.value = preset.summary
      return
    }
    presetSummary.value = ''
    const { raw, summary } = await buildContext()
    if (mine !== contextSeq) return
    context.value = raw
    snapshot.value = summary
  } catch (e: any) {
    if (mine !== contextSeq) return
    error.value = e?.message ?? t('ai.askContextFailed')
  } finally {
    if (mine === contextSeq) loadingContext.value = false
  }
}

// The panel is opened by the command palette, by the pod detail page, or by
// the keyboard. Each of those arrives with a different mode, and the mode
// decides what has to be loaded before the reader can ask anything.
// Every open is a fresh request: the panel resets, reloads the provider
// and — in ask mode — the cluster snapshot. Watching the request counter
// rather than `open` means asking from a different mode while the panel
// is already up also reloads.
/**
 * 上一次问答。
 *
 * 实测：问「哪个 pod 在反复重启？」→ 答案流出 390 字符 → Esc → 重开，问题
 * 和答案全没了。ask 模式要跑几十秒、花的是模型的钱，而误触一次 Esc 是最
 * 容易发生的事 —— 对照这个面板的兄弟设计：日志面板为了「切 tab 不丢阅读
 * 位置」写了一整套身份锚定，而这里的答案是完全 ephemeral 的。
 *
 * 所以关闭不再等于丢弃。答案存在组件实例里（面板在 App.vue 常驻，不随路由
 * 卸载），同一种模式重开时原样还回去。
 *
 * 模式变了就不还：analyze 的答案配 ask 的输入框是自相矛盾的画面，所以键里
 * 带 mode。
 */
interface LastExchange {
  mode: AiMode
  question: string
  result: string
  answerModel: string
  elapsedMs: number | null
}
const lastExchange = ref<LastExchange | null>(null)
/**
 * 界面上这条答案是「还回来的上一条」，不是刚问出来的。
 *
 * 没有这个标记，读者会把上一条当成他新问题的答案 —— 一句关于另一个问题的
 * 话，读起来像是对他现在这个问题的回答。实测重开时上下文已经重新抓过
 * （8 告警→7），上一条的依据确实可能已经过时。
 */
const restored = ref(false)

/** 存下当前这条：只在真的有答案时存（空答案存了也没用）。 */
function rememberExchange(): void {
  if (!result.value) return
  lastExchange.value = {
    mode: ai.mode,
    question: question.value,
    result: result.value,
    answerModel: answerModel.value,
    elapsedMs: elapsedMs.value,
  }
}

/** 还回上一条——只在模式相同时。 */
function restoreExchange(): void {
  const last = lastExchange.value
  if (!last || last.mode !== ai.mode) return
  question.value = last.question
  result.value = last.result
  answerModel.value = last.answerModel
  elapsedMs.value = last.elapsedMs
  restored.value = true
}

/** 「新问题」：读者确实要重问，而不是误触了 Esc。 */
function startNewQuestion(): void {
  lastExchange.value = null
  restored.value = false
  result.value = ''
  question.value = ''
  error.value = ''
  errorPermission.value = null
  answerModel.value = ''
  elapsedMs.value = null
  copied.value = false
  if (ai.mode === 'ask') void loadContext()
}

watch(
  () => ai.requestId,
  () => {
    // ponytail: 以前这里只清了界面，没动正在跑的流。于是「问一个问题 →
    // 关掉面板 → 再打开」之后，上一条流的后续片段会落进新面板里 ——
    // 一个用户没问过的问题，答案自己长了出来。answerSeq 递增作废旧流，
    // abort 直接把它掐掉。
    //
    // 先把已有的答案存下来：上一条流被 abort 了，但它已经写出来的部分还是
    // 读者花时间等来的，不能随手丢。
    rememberExchange()
    answerSeq++
    answerAbort?.abort()
    answerAbort = null
    // loading 不在重置清单里，于是「提问中重开面板」之后旧 submit 的 finally
    // 因 answerSeq 已变而跳过，loading 永远停在 true —— 按钮再也不能点了。
    loading.value = false
    userStopped.value = false
    scopeStale.value = false
    resetDeltas()
    result.value = ''
    error.value = ''
    errorPermission.value = null
    question.value = ''
    context.value = ''
    snapshot.value = null
    provider.value = null
    noProvider.value = false
    providerPermission.value = null
    showRawContext.value = false
    copied.value = false
    elapsedMs.value = null
    answerModel.value = ''
    void loadProvider()
    if (ai.mode === 'ask') void loadContext()
    // 预填优先于「还回上一条」：一个带着问题进来的入口，它带来的问题是
    // 读者此刻想问的，而上一条是他上一次问的。两者只能留一个。
    if (ai.prefill) {
      question.value = ai.prefill
      restored.value = false
      ai.prefill = null
    } else {
      // 清完之后把上一条还回来（模式相同时）。
      restoreExchange()
    }
  },
)

/**
 * 流式答案按帧合批。
 *
 * 每个 delta 都重解析整篇 markdown、重建整棵 vnode 树，而答案在几十秒里
 * 一直变长 —— 近似 O(n²)。实测（400 段 delta）：一个 674ms 的长任务。
 * 缓冲 delta、每帧 flush 一次，解析次数从「每 delta 一次」降到「每帧一次」。
 */
let deltaBuffer = ''
let flushHandle = 0

function flushDeltas(mine: number): void {
  if (flushHandle) { cancelAnimationFrame(flushHandle); flushHandle = 0 }
  if (mine !== answerSeq) { deltaBuffer = ''; return }
  if (!deltaBuffer) return
  result.value += deltaBuffer
  deltaBuffer = ''
}

function onDelta(text: string, mine: number): void {
  if (mine !== answerSeq) return
  deltaBuffer += text
  if (flushHandle) return
  flushHandle = requestAnimationFrame(() => {
    flushHandle = 0
    flushDeltas(mine)
  })
}

/** 新的一次提问/重开/关闭：缓冲属于上一条流，不能留给下一条。 */
function resetDeltas(): void {
  if (flushHandle) { cancelAnimationFrame(flushHandle); flushHandle = 0 }
  deltaBuffer = ''
}

async function submit(): Promise<void> {
  // 新提交就是新答案：上一条已经让位，「还回来的」标记跟着消失。
  restored.value = false
  lastExchange.value = null
  result.value = ''
  answerModel.value = ''
  elapsedMs.value = null
  await runRequest()
}

/**
 * 发一次请求 —— submit() 和「重试」共用。
 *
 * 抽出来是因为这两条路径对已有内容的处理**不一样**：新提交要清空，重试要
 * 保留。ask 模式是流式的，一次跑几十秒，中途超时或网络抖动时答案已经写出
 * 了一部分 —— 重试如果从头清空，读者就丢了那段已经花钱等来的内容。所以
 * `runRequest` 不动 `result`，由调用方决定。
 */
async function runRequest(): Promise<void> {
  // 没有可用的 provider：说「还没配」，不发请求。重试路径上它也会出现 ——
  // provider 是异步拉回来的，面板开着时它可能被删掉。
  const p = provider.value
  if (!p) {
    noProvider.value = true
    return
  }
  const mine = ++answerSeq
  answerAbort?.abort()
  const controller = new AbortController()
  answerAbort = controller
  userStopped.value = false
  resetDeltas()
  const timer = setTimeout(() => controller.abort(), ASK_TIMEOUT_MS)
  loading.value = true
  error.value = ''
  errorPermission.value = null
  const started = Date.now()
  try {
    if (ai.mode === 'analyze' && ai.pod) {
      // 分析也流式：几百行日志的分析经常跑过 45s 的后端硬超时，整包 JSON
      // 意味着超时即全丢；流式至少保住已写出的部分（同 ask 的理由）。
      await aiApi.analyzeStream(
        cluster.activeCluster,
        ai.pod.namespace,
        ai.pod.name,
        p.id,
        logExcerpt.value.text.split('\n'),
        question.value.trim() || t('ai.analyzePrompt'),
        ai.pod.scope ?? '',
        (text) => onDelta(text, mine),
        controller.signal,
      )
      // 流的最后一段不能留在缓冲里等下一帧 —— 答案已经写完了。
      flushDeltas(mine)
      if (mine !== answerSeq) return
      answerModel.value = p.model
      elapsedMs.value = Date.now() - started
    } else {
      // Streamed: the answer is rendered as the model writes it. A cluster
      // question takes tens of seconds, and a spinner for that long is
      // indistinguishable from a hang.
      await aiApi.askStream(
        p.id,
        question.value.trim(),
        context.value,
        (text) => onDelta(text, mine),
        controller.signal,
      )
      // 流的最后一段不能留在缓冲里等下一帧 —— 答案已经写完了。
      flushDeltas(mine)
      if (mine !== answerSeq) return
      answerModel.value = p.model
      elapsedMs.value = Date.now() - started
    }
  } catch (e: any) {
    if (mine !== answerSeq) return
    // fetch 断掉是 AbortError，axios 断掉是 CanceledError —— 同一个动作。
    const aborted = e?.name === 'AbortError' || e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED'
    if (aborted) {
      // 读者自己按了「停止」：那不是失败，也不用报错。
      if (!userStopped.value) error.value = t('ai.askTimeout')
    } else {
      // 后端的 detail 在权限拒绝时是一个对象
      // （{code, permission, message}）——直接塞进界面会渲染出原始 JSON。
      const { status, message, permission } = readApiError(e)
      errorPermission.value = permission
      error.value = e?.code === 'ECONNABORTED'
        ? t('ai.askTimeout')
        : message ?? e?.message ?? (status ? `HTTP ${status}` : t('ai.analyzeFailed'))
    }
  } finally {
    clearTimeout(timer)
    if (mine === answerSeq) {
      loading.value = false
      answerAbort = null
    }
  }
}

onUnmounted(() => {
  answerAbort?.abort()
  resetDeltas()
})

/**
 * ⌘/Ctrl + Enter 提交。
 *
 * 输入法组合期间按的 Enter 是「上屏」，不是「提交」—— 中文用户打一个带
 * 从句的问题时，⌘Enter 可能在组词中途被按到，直接把半截拼音发了出去
 * （而这个问题要跑几十秒、花模型的钱）。
 */
function onQuestionKeydown(e: KeyboardEvent): void {
  if (isComposingEvent(e)) return
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault()
    void submit()
  }
}

/** 读者按「停止」：掐掉在飞的请求，不等它跑完。 */
function stop(): void {
  userStopped.value = true
  answerAbort?.abort()
}

/**
 * 这次失败值不值得一个「重试」按钮。
 *
 * 两种失败不能给：
 *   - 权限拒绝（403）：重试不会授予权限。同一条规则已经守在日志面板、
 *     Pod 列表、事件页上，而这个面板的权限拒绝还是裸文字。
 *   - 读者自己按了「停止」：那是他要的结果，不是失败（`userStopped` 为真
 *     时 `error` 甚至是空的，所以这一条其实是防御性的）。
 *
 * 另外：上下文过期（`scopeStale`）时也不能重试 —— 重试会把旧证据配新范围，
 * 而面板已经停掉提交并说清原因了。
 */
const canRetry = computed(() =>
  !!error.value && !errorPermission.value && !userStopped.value && !scopeStale.value,
)

// 关面板要真的停掉在飞的请求 —— 注释一直这么写，但 watch 的是 requestId
// 而不是 open，所以「关掉」从来不会 abort，模型继续计费到超时。
watch(
  () => ai.open,
  (open) => {
    if (open) return
    answerSeq++
    answerAbort?.abort()
    answerAbort = null
    loading.value = false
    resetDeltas()
  },
)

async function copyAnswer() {
  try {
    await navigator.clipboard.writeText(result.value)
    copied.value = true
    toast.success(t('toast.aiAnswerCopied'))
    setTimeout(() => { copied.value = false }, 2000)
  } catch {
    toast.error(t('toast.aiAnswerCopyFailed'))
  }
}

const contextSummary = computed(() => {
  if (presetSummary.value) return presetSummary.value
  const s = snapshot.value
  if (!s) return ''
  return t('ai.askContextSummary', {
    cluster: s.cluster,
    namespace: s.namespace,
    nodes:
      s.nodesReady === null || s.nodesTotal === null
        ? t('dashboard.nodesUnreadable')
        : t('dashboard.nodesReadyCount', { ready: s.nodesReady, total: s.nodesTotal }),
    warnings:
      s.warningEvents === null
        ? t('ai.warningsUnreadable')
        : t('ai.warningsCount', { count: formatNumber(s.warningEvents) }),
    total: formatNumber(s.total),
    running: formatNumber(s.running),
    failed: formatNumber(s.failed),
  })
})

const answerMeta = computed(() => {
  if (!answerModel.value && elapsedMs.value === null) return ''
  const seconds = elapsedMs.value !== null ? (elapsedMs.value / 1000).toFixed(1) : '—'
  return t('ai.answerMeta', { model: answerModel.value || '—', seconds })
})

/**
 * 答案里可以被链接的 Pod 名。
 *
 * ask 模式：快照里点过名的那些（模型读到的就是这些）。
 * analyze 模式：只有当前这个 Pod —— 而那个名字在标题里，不在正文里，
 * 所以这里其实用不上；传空列表就不会产生任何链接（`MarkdownAnswer` 对
 * 空列表直接跳过链接化）。
 *
 * 还原上一条答案时（`restored`）不能链接：那份快照可能已经不在了，
 * 而「还回来的上一条」上面已经挂着一条「依据可能已过时」的警告 ——
 * 再给一个点了会 404 的链接就是自相矛盾。
 */
const linkablePods = computed<string[]>(() => {
  if (restored.value) return []
  if (ai.mode === 'ask') return snapshot.value?.pods ?? []
  return []
})

/**
 * 发给模型的那份日志片段 —— 让答案里的逐字引用能标出「发出去的第 N 行」。
 *
 * 和 `linkablePods` 同样的两个限制：
 *   - 只在 analyze 模式（ask 模式的上下文是集群快照，不是日志行，没有行号）
 *   - `restored` 的上一条答案不给：那份片段可能已经不在了，而上面已经挂着
 *     一条「依据可能已过时」的警告 —— 再给一个指向旧片段的行号就是自相矛盾。
 */
const citedExcerpt = computed<string>(() => {
  if (restored.value) return ''
  if (ai.mode !== 'analyze') return ''
  return logExcerpt.value.text
})
</script>

<template>
  <Sheet :open="ai.open" :modal="!inline" @update:open="(v) => (ai.open = v)">
    <!--
      停靠时**不抢焦点**。

      面板在这一页是非模态的（无遮罩、`aria-modal` 为 null、外部元素仍可聚焦），
      而 reka 的 DialogContent 默认会把焦点移到自己的第一个可聚焦元素 —— 实测
      面板一开，`document.activeElement` 变成右上角那枚关闭 X。后果是日志面板的
      `j` / `k` / `g` 立刻失效：`useLogKeyboardShortcuts` 按焦点判定，而焦点已经
      不在日志里了 —— 「看着日志问问题」这件事正好被面板自己打断。

      `trapFocus` 一起关掉：非模态面板不该把 Tab 困在自己里面（Tab 应该能从
      面板流到日志区）。Esc 仍能关面板（`escapeKeyDown` 不受影响）。

      reka 的 FocusScope 尊重 `mountEvent.defaultPrevented`（见
      node_modules/reka-ui/dist/FocusScope/FocusScope.js 的
      dispatchMountAutoFocus），所以 `.prevent` 就够。
    -->
    <SheetContent side="right" :inline="inline"
      :instant="ai.instant"
      :trap-focus="!inline"
      @open-auto-focus="(e) => { if (inline) e.preventDefault() }"
      :class="inline
        ? 'p-0 gap-0 sm:max-w-none sm:w-[360px] !top-[var(--app-header-h)] !h-[calc(100dvh-var(--app-header-h))] !border-l !shadow-none'
        : 'w-full sm:w-[520px] p-0 gap-0'">
      <SheetHeader class="px-4 py-3 border-b border-border">
        <SheetTitle class="flex items-center gap-2">
          <Bot :size="18" :stroke-width="1.75" />
          {{ ai.mode === 'analyze' ? t('ai.logAnalysisTitle') : t('ai.askTitle') }}
        </SheetTitle>
        <SheetDescription>
          {{ ai.mode === 'analyze' ? t('ai.logAnalysisDescription') : t('ai.askDescription') }}
        </SheetDescription>
      </SheetHeader>

      <!--
        数据流向告知。放在标题正下方、输入框之上 —— 读者点「提问」之前
        就该看到内容要去哪，而不是答完才知道。

        三种情况分开说，因为它们的严重程度不同：
          本机 / 内网   —— 不会离开你的网络
          外部地址      —— 会离开集群
          默认路由      —— 走 LiteLLM 的默认端点，通常是厂商的公开 API
      -->
      <div
        v-if="provider"
        class="flex items-start gap-2 border-b border-border bg-muted/40 px-4 py-2 text-xs"
      >
        <ArrowRightLeft :size="13" :stroke-width="1.75" class="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p class="text-muted-foreground">
          <template v-if="sendsRawContent">{{ t('ai.sendsLogsTo') }}</template>
          <template v-else>{{ t('ai.sendsContextTo') }}</template>
          <!-- &nbsp;：Vue 会把模板里换行之间的纯空白节点删掉，
               名字和模型名会粘成一坨「我的内网模型qwen2.5-72b」。 -->
          <span class="font-medium text-foreground">{{ provider.name }}&nbsp;</span>
          <span class="font-mono">{{ provider.model }}</span>
          <template v-if="endpoint.local">
            <template v-if="endpoint.host">
              {{ t('ai.endpointLocal', { host: endpoint.host }) }}
            </template>
            <template v-else>
              {{ t('ai.endpointLocalNoAddress') }}
            </template>
          </template>
          <template v-else-if="endpoint.defaultRoute">
            {{ t('ai.endpointDefaultRoute') }}
          </template>
          <template v-else>
            {{ t('ai.endpointExternal', { host: endpoint.host }) }}
          </template>
        </p>
      </div>

      <div class="flex-1 overflow-auto p-4 space-y-4">
        <!--
          「还没配模型」是**状态**，不是错误。

          原来它是一条琥珀告警（role="alert"）：把「还没做」画成「出错了」，
          而凌晨三点的读者会以为是自己操作失败。而它是全新安装打开这个面板
          时看到的第一样东西 —— 按峰终定律，「并告诉你为什么」这句承诺的
          最后一次印象不该是一条配置警告。

          所以它现在是中性的，并说清配好之后能得到什么（PRODUCT.md 里写
          的那两种问题），然后只给一个动作。告警色只留给真出了错的时刻。
        -->
        <div
          v-if="noProvider"
          class="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs"
          role="status"
        >
          <Bot :size="14" :stroke-width="1.75" class="mt-px shrink-0 text-muted-foreground" />
          <span class="leading-relaxed">
            <span class="font-medium text-foreground">{{ t('ai.noProvider') }}</span>
            <span class="block mt-1 text-muted-foreground">{{ t('ai.noProviderHint') }}</span>
            <router-link to="/ai" class="mt-1 inline-block underline underline-offset-2 text-foreground">{{ t('ai.askConfigure') }}</router-link>
          </span>
        </div>

        <!--
          没权限读 provider：不是「还没配模型」，也不该把读者指向一个
          他同样进不去的设置页。
        -->
        <div
          v-else-if="providerPermission"
          class="flex items-start gap-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning"
          role="alert"
        >
          <AlertTriangle :size="14" :stroke-width="1.75" class="mt-px shrink-0" />
          <span>{{ t('ai.askAdmin', { permission: providerPermission }) }}</span>
        </div>

        <template v-if="ai.mode === 'analyze' && ai.pod">
          <!--
            没权限读这个 Pod 的日志：说「没权限」，不说「最近 0 行」。
            后者是关于这个 Pod 的一句假事实，而读者会据此去做别的检查。
          -->
          <div
            v-if="ai.pod.logPermission"
            class="flex items-start gap-2 rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning"
            role="alert"
          >
            <AlertTriangle :size="14" :stroke-width="1.75" class="mt-px shrink-0" />
            <span>{{ t('ai.askAdmin', { permission: ai.pod.logPermission }) }}</span>
          </div>
          <div v-else>
            <!--
              发出去多少 —— 读者自己选。

              这个面板的主打承诺是「内容发到哪里」，而「发出去多少」同样是读者
              的决定：日志里有敏感内容时他想少发，找三小时前那次 OOMKilled 时他
              想多发。三档，写进个人偏好。
            -->
            <div class="mb-2 flex items-center gap-2">
              <h4 class="text-xs font-semibold text-muted-foreground label-caps">
                {{ t('ai.logExcerpt', { count: logExcerpt.chars, lines: logExcerpt.lines }) }}
              </h4>
              <div
                class="ml-auto inline-flex items-center rounded-md border border-border p-0.5"
                role="group"
                :aria-label="t('ai.excerptSizeLabel')"
              >
                <button
                  v-for="n in EXCERPT_OPTIONS"
                  :key="n"
                  type="button"
                  :aria-pressed="excerptLines === n"
                  :class="cn(
                    'inline-flex items-center justify-center min-h-6 px-2 rounded-sm text-xs tabular-nums transition-colors ease-app dur-fast',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background',
                    excerptLines === n
                      ? 'bg-foreground text-background dark:bg-accent dark:text-accent-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )"
                  @click="excerptLines = n"
                >{{ n }}</button>
              </div>
            </div>
            <p
              v-if="ai.pod?.scope"
              class="mb-1.5 text-xs font-mono text-muted-foreground"
            >{{ t('ai.scopeLabel') }} {{ ai.pod.scope }}</p>
            <pre class="text-xs font-mono bg-muted p-3 rounded-md overflow-auto max-h-[240px] whitespace-pre-wrap">{{ logExcerpt.text }}</pre>
          </div>
          <!--
            分析什么 —— 读者也可以自己定。
            默认问题（根因/异常/建议）只是 placeholder：时间段、级别、
            trace 这些“分析任意片段”的另一半，最快就是先用问题表达
            （“只看 17:42 前后那段 OOMKilled”）。留空提交 = 默认分析。
          -->
          <div>
            <label for="ai-analyze-question" class="text-xs font-semibold text-muted-foreground mb-2 block label-caps">
              {{ t('ai.askQuestionLabel') }}
            </label>
            <Textarea
              id="ai-analyze-question"
              v-model="question"
              :rows="3"
              :placeholder="t('ai.analyzePrompt')"
              :aria-label="t('ai.askQuestionLabel')"
              @keydown="onQuestionKeydown"
            />
            <p class="mt-1 text-xs text-muted-foreground">{{ t('ai.analyzeQuestionHint') }}</p>
          </div>
        </template>

        <template v-else>
          <div>
            <h4 class="text-xs font-semibold text-muted-foreground mb-2 label-caps">
              {{ t('ai.askContextLabel') }}
            </h4>
            <p v-if="loadingContext" class="text-xs text-muted-foreground">
              {{ t('ai.askContextLoading') }}
            </p>
            <template v-else>
              <!-- ponytail: 人话摘要。原来的面板把整份机器快照（英文
                   markdown，给模型看的）直接糊在面板上，占掉四成高度，
                   读者一句都用不上。先给一句「哪个集群、多少 Pod、多少
                   告警」，原始快照收进一个折叠里。 -->
              <p class="text-sm text-foreground">{{ contextSummary }}</p>
              <button
                type="button"
                class="mt-1.5 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm"
                :aria-expanded="showRawContext"
                @click="showRawContext = !showRawContext"
              >
                <ChevronDown v-if="showRawContext" :size="12" :stroke-width="2" aria-hidden="true" />
                <ChevronRight v-else :size="12" :stroke-width="2" aria-hidden="true" />
                {{ showRawContext ? t('ai.askContextHide') : t('ai.askContextShow') }}
              </button>
              <pre
                v-if="showRawContext"
                class="mt-2 text-xs font-mono bg-muted p-3 rounded-md overflow-auto max-h-[200px] whitespace-pre-wrap"
              >{{ context }}</pre>
            </template>
          </div>
          <div>
            <label for="ai-question" class="text-xs font-semibold text-muted-foreground mb-2 block label-caps">
              {{ t('ai.askQuestionLabel') }}
            </label>
            <!-- ponytail: 多行。回车换行，⌘/Ctrl+回车提交 ——
                 凌晨三点要打的多半是带从句的问题，一行输入框装不下。
                 Esc 留给 Sheet（关面板），面板关掉时在飞的请求会被 abort。 -->
            <Textarea
              id="ai-question"
              v-model="question"
              :rows="3"
              :placeholder="t('ai.askQuestionPlaceholder')"
              :aria-label="t('ai.askQuestionLabel')"
              @keydown="onQuestionKeydown"
            />
            <p class="mt-1 text-xs text-muted-foreground">{{ t('ai.askSubmitHint') }}</p>
          </div>
        </template>

        <div v-if="result">
          <!--
            还回来的上一条要说清它是上一条。
            实测：重开面板时上下文已经重新抓过（8 告警→7），所以上一条的依据
            可能已经过时 —— 不说清的话，读者会把一句关于旧问题的答案当成他
            现在这个问题的答案。
          -->
          <p
            v-if="restored"
            class="mb-2 rounded-md border border-warning-border bg-warning-bg px-2 py-1 text-xs text-warning"
            role="status"
          >
            {{ t('ai.restoredAnswer') }}
          </p>
          <div class="flex items-center gap-2 mb-2">
            <h4 class="text-xs font-semibold text-muted-foreground label-caps">{{ t('ai.answerLabel') }}</h4>
            <!--
              还回来的上一条要能看出来，并能主动丢掉。
              没有这个出口，读者就被锁在上一条里 —— 而他重开面板往往是因为
              想问别的。
            -->
            <button
              v-if="!loading"
              type="button"
              class="ml-auto text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm"
              @click="startNewQuestion"
            >
              {{ t('ai.newQuestion') }}
            </button>
          </div>
          <!--
            ponytail: 答案按 markdown 排版，但绝不走 v-html。
            LLM 的输出是不可信文本，所以这里渲染的是 @/utils/markdown 解析出来
            的树，由 MarkdownAnswer 变成元素 —— 整条路径上没有 HTML 字符串，
            注入是结构上不可能，而不是「大概没事」。
            之前是 {{ result }} 直接放在 whitespace-pre-wrap 的 div 里，模型写的
            **粗体**、- 列表、# 标题全是字符。这是产品最有说服力的那个功能，
            而答案却是整个界面上唯一像终端 dump 的地方。
          -->
          <div aria-live="polite" :aria-busy="loading">
            <MarkdownAnswer
              :text="result"
              :pods="linkablePods"
              :excerpt="citedExcerpt"
              @cite="ai.requestCite"
            />
            <span v-if="loading" class="animate-pulse" aria-hidden="true">▍</span>
          </div>
          <!--
            证据边界：答案里的 `L12` 指的是**哪一次**运行。

            一个重启 284 次的 Pod 只留最后一次运行的输出，而答案里的行号指向
            的就是那一次 —— 上一轮崩溃的行根本不在片段里。读者看到带行号的
            引用，很容易把「模型说这一行说明 X」当成「这一行说明 X」。

            只陈述我们自己有的事实（容器的 `started_at` + 重启次数），不加
            「AI 可能出错」之类的空话 —— 那是免责声明，不是证据边界。拿不到
            `started_at` 时整条不出现。
          -->
          <p
            v-if="!loading && result && ai.pod?.evidenceWindow"
            class="mt-2 text-xs text-muted-foreground"
          >
            {{ t('ai.evidenceWindow', { window: ai.pod.evidenceWindow }) }}
          </p>
          <div v-if="!loading" class="mt-2 flex items-center gap-3">
            <span v-if="answerMeta" class="text-xs text-muted-foreground tabular-nums">{{ answerMeta }}</span>
            <Button
              variant="ghost"
              size="xs"
              class="ml-auto"
              :aria-label="t('ai.answerCopy')"
              @click="copyAnswer"
            >
              <Check v-if="copied" :size="12" :stroke-width="2" />
              <Copy v-else :size="12" :stroke-width="2" />
              {{ copied ? t('ai.answerCopied') : t('ai.answerCopy') }}
            </Button>
          </div>
        </div>

        <div v-if="error" class="text-sm text-error" role="alert">
          {{ error }}
          <span v-if="errorPermission" class="block mt-1 text-xs text-muted-foreground">
            {{ t('ai.askAdmin', { permission: errorPermission }) }}
          </span>
          <!--
            失败之后读者要能重试。ask 模式跑几十秒、花模型的钱，而他写好的
            问题还在框里 —— 没这个按钮他得自己重新按一次提交（或者更糟：
            以为问题出在提问上，去改写问题）。

            重试不清空已有答案：`runRequest` 不动 `result`，所以流式写到一半
            超时的那部分文字还在。

            权限拒绝不出这个按钮（`canRetry`）—— 重试不会授予权限。
          -->
          <div v-if="canRetry" class="mt-2">
            <Button variant="outline" size="xs" @click="runRequest">
              {{ t('ai.retry') }}
            </Button>
          </div>
        </div>

        <div v-if="loading && !result" class="flex items-center justify-center py-8 text-muted-foreground">
          <Bot :size="16" :stroke-width="1.75" class="mr-2 animate-pulse" />
          {{ t('ai.analyzing') }}
        </div>
      </div>

      <div class="border-t border-border p-3">
        <p v-if="scopeStale" class="mb-2 text-xs text-warning" role="alert">
          {{ t('ai.scopeStale') }}
        </p>
        <!-- 在飞的时候给的是「停止」，不是「提问」—— 等待几十秒里唯一能做的
             有意义的事就是掐掉它。 -->
        <Button v-if="loading" variant="outline" class="w-full" @click="stop">
          {{ t('ai.stop') }}
        </Button>
        <Button v-else class="w-full" :disabled="!canSubmit" @click="submit">
          <template #icon>
            <Send :size="14" :stroke-width="1.75" />
          </template>
          {{ ai.mode === 'analyze' ? t('ai.analyze') : t('ai.askSubmit') }}
        </Button>
      </div>
    </SheetContent>
  </Sheet>
</template>
