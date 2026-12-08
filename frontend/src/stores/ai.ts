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
  logContent: string
  /**
   * 读不到这个 Pod 的日志时缺的权限（`pods.logs`）。
   *
   * 没有它，面板会把「没权限读」显示成「最近 0 行 / 0 字符」并静默禁用
   * 按钮 —— 那是关于这个 Pod 的一句假事实。
   */
  logPermission?: string | null
}

export const useAiStore = defineStore('ai', () => {
  const open = ref(false)
  const mode = ref<AiMode>('ask')
  const pod = ref<AiPodRequest | null>(null)
  /**
   * Bumped on every open. The panel watches this instead of `open`, because
   * asking for a cluster question while the panel is already open on a pod
   * changes the mode without changing `open` — and the panel has to
   * reload its context for the new mode.
   */
  const requestId = ref(0)

  /** Open the panel for a cluster-level question. */
  function openAsk() {
    mode.value = 'ask'
    pod.value = null
    requestId.value++
    open.value = true
  }

  /** Open the panel on a pod's log excerpt. */
  function openAnalyze(request: AiPodRequest) {
    mode.value = 'analyze'
    pod.value = request
    requestId.value++
    open.value = true
  }

  function close() {
    open.value = false
    // The excerpt can be hundreds of lines; it does not outlive the panel.
    pod.value = null
  }

  return { open, mode, pod, requestId, openAsk, openAnalyze, close }
})
