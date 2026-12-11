/**
 * The colour of a container's status dot.
 *
 * Two places draw it — the Pods table and the pod detail page — and they
 * disagreed about what "not ready" means. One of them painted every
 * waiting container amber, which quietly made amber mean "normal, still
 * starting" as well as "needs attention" — the same thing the amber
 * action card means, one column over.
 *
 * So amber is NOT for "still starting". It is for the case that is neither
 * starting nor working:
 *
 *   ready               green  — it is running and serving
 *   running, not ready  amber  — it is up but not serving. The readiness
 *                                   probe is failing. This is a signal.
 *   broken              red    — CrashLoopBackOff, Error, OOMKilled
 *   other               grey   — still being scheduled or pulled.
 *                                   Normal, not a signal.
 *
 * The amber case used to be grey, and that was a false negative: a pod
 * whose readiness probe had been failing for 62 days was painted exactly
 * like a pod that was still pulling its image.
 */
export type ContainerTone = 'success' | 'warning' | 'error' | 'neutral'

/** 判定函数读的容器字段 —— 各处 API 容器形状的公共子集。 */
export type ContainerFacts = {
  ready?: boolean
  state?: string
  reason?: string | null
}

const TONE_CLASS: Record<ContainerTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
  neutral: 'bg-muted-foreground/50',
}

export function containerTone(c: ContainerFacts): ContainerTone {
  // 故障原因先看，ready 后看。
  //
  // 之前 `if (c.ready) return 'success'` 排在最前面，于是 ready 一旦
  // 为真，后面的 reason 判定根本没机会跑。而 reason 才是「这个容器
  // 到底怎么了」的答案：state 是 waiting 就说明它没在运行，ready 不
  // 可能比 reason 更权威。ready 是 K8s 的一个瞬时快照，reason 是
  // 状态机给出的结论 —— 这个产品自己的原则就是「phase 会撒谎，判定
  // 不会」（lib/restart.ts 同理：21,320 次重启的 Pod 仍然是 Running，
  // 它没失败，它只是需要人看一眼）。
  const reason = (c.reason ?? '').toLowerCase()
  if (c.state === 'waiting' && reason === 'crashloopbackoff') return 'error'
  if (c.state === 'terminated' && (reason === 'error' || reason === 'oomkilled')) return 'error'
  // A container that cannot be pulled or configured is broken, not "still
  // starting". It was amber before amber was reserved for "needs
  // attention" — but a failed image pull IS something to act on, so it
  // joins the error tier rather than the neutral one.
  if (
    reason === 'imagepullbackoff' ||
    reason === 'errimagepull' ||
    reason === 'createcontainerconfigerror' ||
    reason === 'createcontainererror'
  ) return 'error'
  if (c.ready) return 'success'
  // 在跑，但没就绪：就绪探针没过。它既不是「还在起步」，也不是「坏了」
  // —— 它是「起来了但不提供服务」，这是需要人看一眼的那种状态。
  if (c.state === 'running') return 'warning'
  return 'neutral'
}

/**
 * 一个 Pod 的容器轴判定：容器的判定优先，最坏优先。
 *
 * 这只是**两条轴里的一条**。完整的「这个 Pod 现在怎么样」在
 * `@/lib/podVerdict` —— 那里把容器轴和重启轴折叠成一个答案，列表行底、
 * 状态列、「只看待处理」、状态胶囊、详情页标题、诊断格子、排序权重全走它。
 * 直接调这里的 podTone 会重演那个 bug：283 次重启、容器全就绪的 Pod
 * 在仪表盘说要人看一眼，在列表却是平的。
 *
 * 仍然导出，因为容器轴本身有它的用处（「几个容器是好的」、状态点、
 * 容器一句话描述都只需要它）。
 */
export function podTone(
  containers: ContainerFacts[],
): ContainerTone | undefined {
  if (!containers.length) return undefined
  let worst: ContainerTone | undefined
  for (const c of containers) {
    const t = containerTone(c)
    if (t === 'error') return 'error'
    if (t === 'warning') worst = 'warning'
  }
  return worst
}

export function containerDotClass(c: ContainerFacts): string {
  return TONE_CLASS[containerTone(c)]
}

/**
 * 容器的一句话描述：名字 + 状态 + 原因。
 *
 * 描述和判定必须同源。之前 tooltip 用的是 `c.ready`，圆点用的是
 * containerTone —— 于是一个红点的悬停文字写着「ready」。同一个容器，
 * 颜色说坏了、悬停说好，两个答案。
 *
 * `readyLabel` 由调用方给（文案走 i18n，不在 lib 里绑死语言）。
 */
export function containerStateText(
  c: { name: string; ready?: boolean; state?: string; reason?: string | null },
  readyLabel: string,
  notReadyLabel?: string,
): string {
  const tone = containerTone(c)
  const state =
    tone === 'success' ? readyLabel
      : tone === 'warning' ? `${c.state ?? 'running'}${notReadyLabel ? ` (${notReadyLabel})` : ''}`
        : (c.state ?? '')
  return `${c.name}: ${state}${c.reason ? ` (${c.reason})` : ''}`
}
