/**
 * State for the AI panel.
 *
 * One panel serves two questions: "which pod is broken" (a cluster-level
 * question, answered from a context snapshot) and "why is this pod broken"
 * (answered from its log excerpt). The pod detail page opens the same panel
 * the rest of the app uses, so there is one result view and one way in.
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'

export type AiMode = 'ask' | 'analyze'

export interface AiPodRequest {
  namespace: string
  name: string
  /**
   * 时间正序（最早在前）的日志正文。
   *
   * 面板取「最后 200 行」当片段，prompt 也告诉模型 most recent last ——
   * 两件事都建立在正序上。日志数组本身是最新在前，调用方负责反转。
   */
  /**
   * 打开时预填进提问框的那个问题。
   *
   * 「为什么」不该由读者自己起头。分诊板已经知道这个 Pod 的判定是什么
   * （「频繁重启」/「坏了」），那就把它写成问题带进来，读者可以改。
   * 空话（「发生了什么」）等于把工作推回给读者。
   */
  question?: string
  logContent: string
  /**
   * 范围声明：这些行是怎么筛出来的（`level>=error · container=app · trace=…`）。
   * 面板展示它，prompt 头也带上它 —— 不说清范围，模型会把「只有 error 行」
   * 误当成「日志只有 error」，根因判断建立在错的前提上。
   */
  scope?: string
  /**
   * 读不到这个 Pod 的日志时缺的权限（`pods.logs`）。
   *
   * 没有它，面板会把「没权限读」显示成「最近 0 行 / 0 字符」并静默禁用
   * 按钮 —— 那是关于这个 Pod 的一句假事实。
   */
  logPermission?: string | null
  /**
   * 证据窗口：这些日志来自哪个实例（容器的 `started_at` + 重启次数）。
   *
   * 一个重启 284 次的 Pod 只留着最后一次运行的输出，而答案里的 `L12` 指向的
   * 是**那一次**运行。读者看到带行号的引用，很容易把「模型说这一行说明 X」
   * 当成「这一行说明 X」—— 而上一轮崩溃的行根本不在片段里。
   *
   * 面板只把它当事实陈述出来（它来自我们自己的 `started_at`，不是模型的话），
   * 不替模型加「可能不对」之类的空话。
   */
  evidenceWindow?: string | null
}

export const useAiStore = defineStore('ai', () => {
  const open = ref(false)
  const mode = ref<AiMode>('ask')
  const pod = ref<AiPodRequest | null>(null)
  /**
   * 这一次打开是不是键盘唤起的 —— 键盘唤起时不播滑入动画。
   *
   * 键盘动作每天要重复上百次，动画让动作显得慢、跟手断开（Raycast 的命令面板
   * 零动画就是这个原因）。鼠标 / 触屏点「问 AI」照旧滑入 —— 那是偶尔一次的
   * 抽屉，200ms 的滑入在那里读作「它从哪来」。
   *
   * 每次 open* 都显式写它，所以不会留上一轮的旧值。
   */
  const instant = ref(false)
  /**
   * Bumped on every open. The panel watches this instead of `open`, because
   * asking for a cluster question while the panel is already open on a pod
   * changes the mode without changing `open` — and the panel has to
   * reload its context for the new mode.
   */
  const requestId = ref(0)
  /**
   * 预填进提问框的问题。
   *
   * 分诊板上的「问 AI」入口带着一个已经写好的问题（“为什么这 3 个 Pod 在频繁
   * 重启？”）—— 那是读者看着屏幕已经知道的东西，让他再打一遍是在把工作推回
   * 给他。主动性就是这种形状：不是 AI 自己跳出来，而是入口出现在他正在看的
   * 那一行旁边，而且已经知道该问什么。
   *
   * 面板重置时读它一次就清掉 —— 预填只属于**这一次**打开，否则下次从 ⌘J
   * 进来提问框里还留着一句别人的问题。
   */
  const prefill = ref<string | null>(null)

  /**
   * 预置的 ask 上下文（事件入口）：问题关于的是这份事件原文，不是集群快照。
   * 面板拿它就不再去抓 stats —— 两份上下文不能混（同 buildContext 的教训）。
   */
  const askContext = ref<{ raw: string; summary: string } | null>(null)

  /**
   * 读者点了答案里的引用角标 —— 请日志面板跳到那一行。
   *
   * 面板渲染在 `App.vue`（不是 `PodDetailView` 的子组件），所以这条请求要经过
   * store 才能到日志面板。两个字段：原文 + 一个递增的序号 —— 序号是必需的，
   * 因为同一个 Pod 的两次引用可能指向同一行（同一份原文），只靠值变化就丢
   * 了第二次。
   */
  const citeLine = ref<string | null>(null)
  const citeSeq = ref(0)

  /** Ask the log viewer to reveal a quoted line. */
  function requestCite(text: string) {
    const q = text.trim()
    if (!q) return
    citeLine.value = q
    citeSeq.value++
  }

  /** 日志面板处理完了（或找不到那一行）。 */
  function clearCite() {
    citeLine.value = null
  }

  /** Open the panel for a cluster-level question. */
  function openAsk(
    question?: string,
    preset?: { context: string; summary: string },
    opts?: { instant?: boolean },
  ) {
    mode.value = 'ask'
    pod.value = null
    askContext.value = preset ? { raw: preset.context, summary: preset.summary } : null
    prefill.value = question?.trim() ? question.trim() : null
    requestId.value++
    instant.value = opts?.instant === true
    open.value = true
  }

  /** Open the panel on a pod's log excerpt. */
  function openAnalyze(request: AiPodRequest, opts?: { instant?: boolean }) {
    mode.value = 'analyze'
    pod.value = request
    askContext.value = null
    // 预填判定问出来的那个问题，读者可以改。和 openAsk 的 prefill 同一个
    // 通道、同一个消费点（AIPanel 把它放进提问框然后清掉）。
    prefill.value = request.question?.trim() ? request.question.trim() : null
    requestId.value++
    instant.value = opts?.instant === true
    open.value = true
  }

  /**
   * 面板开着时日志过滤变了 —— 片段跟着屏幕走。
   *
   * 最常见的排错流程是「过滤出错误行 → 问 AI → 再过滤 → 再问」；以前第二问
   * 发的还是打开面板那一瞬间的旧快照，读者屏幕上明明是新的七行。片段与范围
   * 都更新，但只在「正在分析的就是这个 Pod」时 —— 别处的刷新不串台。
   */
  function refreshAnalyzeSource(namespace: string, name: string, logContent: string, scope: string) {
    const p = pod.value
    if (!open.value || mode.value !== 'analyze' || !p) return
    if (p.namespace !== namespace || p.name !== name) return
    p.logContent = logContent
    p.scope = scope
  }

  function close() {
    open.value = false
    // The excerpt can be hundreds of lines; it does not outlive the panel.
    pod.value = null
    prefill.value = null
    askContext.value = null
  }

  return {
    open, mode, pod, requestId, prefill, askContext, instant,
    citeLine, citeSeq, requestCite, clearCite,
    openAsk, openAnalyze, close, refreshAnalyzeSource,
  }
})
