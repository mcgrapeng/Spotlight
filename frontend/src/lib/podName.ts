/**
 * Pod 名里的哈希后缀。
 *
 * ReplicaSet/StatefulSet 起的 Pod 名带两段哈希（lumen-lumen-service-85598c7564-fvq7l
 * → 部署名 + rs 哈希 + pod 哈希）。工作负载被重建，名字里的哈希就变了：
 * lumen-lumen-service-566b6cf577-d6zhl 是同一个服务。
 */

/** 一段像哈希的尾巴：5–10 位小写字母数字（rs 哈希 10 位、pod 哈希 5 位）。 */
const HASH_SEGMENT = /^[a-z0-9]{5,10}$/

/**
 * 剥掉两段连续像哈希的尾巴，得到「工作负载名」。
 *
 * 旧书签 404 时，读者要找的是「这个东西」，不是那个已经消失的名字 ——
 * 按前缀找得到重建后的那个 Pod。
 *
 * 只剥两段（rs 起名带两段），免得把正常的名字段也剥掉：只有一段像哈希
 * 时原样返回。
 */
export function workloadPrefix(name: string): string {
  const parts = name.split('-')
  if (parts.length < 3) return name
  let end = parts.length
  let stripped = 0
  while (end > 1 && stripped < 2 && HASH_SEGMENT.test(parts[end - 1])) {
    end -= 1
    stripped += 1
  }
  return stripped === 2 ? parts.slice(0, end).join('-') : name
}

/**
 * 病历条上的名字：一行放不下时保住**两端**，不是只保前缀。
 *
 * 同一个 ReplicaSet 的两个 Pod 只差尾巴：
 *
 *   fab-agent-chart-54d6cdc684-tf5xl
 *   fab-agent-chart-54d6cdc684-x2kl
 *
 * CSS 的 `truncate` 打在末尾，两条都变成 `fab-agent-…` —— 读者看不出
 * 自己在读谁的日志。把省略号打在中间，rs 哈希和 pod 哈希都还在，两行
 * 一眼分得开。
 *
 * 同时它守着另一条契约：名字只占一行。DESIGN.md 的 Pod 详情是 log-first
 * 的（日志舞台占视口 77%），实测 390px 下名字折 5 行时日志只剩 3 行。
 * 所以这里在**一个**行内把两端都保住，而不是靠换行。
 *
 * `max` 是字符预算，不是像素。14px 等宽的前进宽约 8.4px，36 字符 ≈ 302px
 * —— 390px 减去侧距和返回键后那一行是 318px，刚好不触发 CSS 截断。
 * 短名字原样返回，什么都不损失。
 */
export function shortenMiddle(name: string, max: number): string {
  if (max <= 1 || name.length <= max) return name
  // 尾巴优先保哈希段（5–10 位），没有哈希段就只保最后几个字符。
  const lastSegment = name.split('-').pop() ?? ''
  const tail = Math.max(3, Math.min(Math.floor(max / 3), lastSegment.length || 4))
  const head = Math.max(1, max - tail - 1)
  return `${name.slice(0, head)}…${name.slice(name.length - tail)}`
}
