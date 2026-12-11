/**
 * 这个 Pod 现在怎么样 —— 唯一的那个函数。
 *
 * 之前两条轴各说各话：
 *
 *   lib/container.ts 的 podTone()      —— 看容器（坏了 / 没就绪）
 *   lib/restart.ts 的 isNoisyRestarts() —— 看重启次数（>= 10）
 *
 * dashboard 的英雄行用后者说「3 个 Pod 频繁重启 / 283 次」，列表的
 * 「只看待处理」和详情页的病历条却只读前者。于是那个 283 次重启、容器
 * 全就绪的 Pod：仪表盘说它要人看一眼，列表说它没事（平的、无芯片、
 * 被「只看待处理」排除），详情页在同一个病历条上给出绿色「运行中 Running」
 * 加一个琥珀色的「重启 283」—— 同一行里两个答案。
 *
 * 这正是 PRODUCT.md 原则 1 点名的失败（「同一个事实的所有表达必须由同一
 * 个函数说出来」），也正是这个产品存在的理由：21,320 次重启的 Pod 仍然是
 * Running，phase 会撒谎，判定不会。
 *
 * 所以判定只有一个入口：podVerdictTone()。它折叠两条轴，取较劣者。所有
 * 说「这个 Pod 现在怎么样」的地方——列表行底、状态列、「只看待处理」、
 * 状态胶囊要不要出声、详情页标题、诊断格子、排序权重——都走它。
 *
 * 唯一不走它的是 **phase 原文**：读者要复制 `Running` 去敲 kubectl，所以
 * 那个字段值照原样显示。判定和字段并排站，不互相顶替（B 方案）。
 */
import {
  containerTone,
  podTone,
  type ContainerFacts,
  type ContainerTone,
} from './container'
import { isNoisyRestarts, restartTone, type RestartTone } from './restart'

/**
 * 判定函数读的 Pod 字段 —— 各处 API Pod 形状的公共子集。
 *
 * 重启次数在两套 API 里叫两个名字（`PodOut.restart_count` 与
 * `restart_top[].restarts`），判定不能因此分叉，所以这里两个都收。
 */
export type PodFacts = {
  phase?: string
  containers?: ContainerFacts[]
  restart_count?: number
  restarts?: number
}

/** 重启次数的统一读口。缺字段当 0 —— 不是「有很多次」。 */
export function restartCountOf(p: PodFacts): number {
  return p.restart_count ?? p.restarts ?? 0
}

/**
 * 这个 Pod 现在怎么样。
 *
 * 返回 undefined 表示「没话可说」：容器全好且重启不多。调用方按这个
 * 意思处理（健康行不出声、诊断格子是绿的、状态列留给 phase 自己的颜色），
 * 不要当成「读不到」——读不到是 containers 为空，那是另一回事。
 */
export function podVerdictTone(p: PodFacts): ContainerTone | undefined {
  const c = podTone(p.containers ?? [])
  if (c === 'error') return 'error'
  // 重启次数最多只能把结论提到「要人看一眼」，永远不提成「坏了」：
  // 重启了 21,320 次的 Pod 仍然是 Running，它没失败，它需要人。
  if (c === 'warning' || isNoisyRestarts(restartCountOf(p))) return 'warning'
  return c
}

/**
 * 判定的哪一条轴说了话。给界面用它决定「说哪句」：
 * 容器坏了说容器的 reason（CrashLoopBackOff），只有重启多就说「频繁重启」。
 */
export type PodVerdictKind = 'container' | 'restarts' | null

export function podVerdictKind(p: PodFacts): PodVerdictKind {
  const c = podTone(p.containers ?? [])
  if (c === 'error' || c === 'warning') return 'container'
  return isNoisyRestarts(restartCountOf(p)) ? 'restarts' : null
}

/** 要人看一眼的 Pod：判定说了话。 */
export function podNeedsAttention(p: PodFacts): boolean {
  return podVerdictTone(p) !== undefined
}

/**
 * 状态列的诊断格子（8×8 那枚）。四色与日志行同一套。
 *
 * 判定没话可说时是绿的，不是「未知灰」——那是「稳定」，不是「读不到」。
 */
export function podAcuityClass(p: PodFacts): string {
  const t = podVerdictTone(p)
  if (t === 'error') return 'bg-error'
  if (t === 'warning') return 'bg-warning'
  return 'bg-success'
}

/**
 * 这个 Pod 要不要显示状态胶囊。
 *
 * 290 行里 273 个是 Running，每行一枚描边绿胶囊 —— 那是一面绿墙，把真正
 * 坏掉的那几个埋在几页之外。凌晨三点扫这一列，异常该自己跳出来。
 *
 * 所以「健康且在跑」的 Pod 不出声：胶囊只在有话可说时出现 —— 判定偏离
 * 健康（坏了 / 要人看一眼 / 重启太多），或者 phase 不是 Running（等待中、
 * 已成功，这些同样是读者要读的事实）。判定从不下场：读不到容器状态时
 * 显示胶囊，不装作一切正常。
 *
 * 重启轴原来不在这里：283 次重启、容器全就绪的 Pod 连胶囊都不出声，
 * 于是它在列表里彻底隐形，「只看待处理」也捞不到它。
 */
export function podNeedsStatusChip(p: PodFacts): boolean {
  const containers = p.containers ?? []
  if (!containers.length) return true
  if (p.phase !== 'Running') return true
  if (isNoisyRestarts(restartCountOf(p))) return true
  return containers.some((c) => containerTone(c) !== 'success')
}

/**
 * 状态筛选：判定桶（error 坏了 / warning 需要人看一眼 / ok 正常）。
 *
 * 筛选必须走判定 —— phase 会撒谎：289 个 Pod 里 273 个是 Running，按 phase
 * 筛「失败」得 0 条，而唯一真正坏掉的那个就在 Running 里。判定只在前端
 * （podVerdictTone），所以筛选也在前端做：同一个筛选控件一半语义在服务端、
 * 一半在客户端，迟早对不上。
 *
 * phase 值（?status=Failed）按字段匹配。分诊板的行动行现在走判定桶
 * （?status=error / ?attention=1），这条分支是**旧书签的兼容路径**：外部
 * 链接里存着 ?status=Failed 的不能断，而它数的确实就是 phase=Failed。
 */
export function podMatchesFilter(p: PodFacts, filter: string): boolean {
  if (filter === 'all') return true
  const tone = podVerdictTone(p)
  if (filter === 'error' || filter === 'warning') return tone === filter
  if (filter === 'ok') return tone !== 'error' && tone !== 'warning'
  return p.phase === filter
}

/** 排序用的判定严重度：坏了 > 要人看一眼 > 正常。 */
export function podVerdictRank(p: PodFacts): number {
  const tone = podVerdictTone(p)
  return tone === 'error' ? 2 : tone === 'warning' ? 1 : 0
}

/**
 * 判定桶汇总。分诊板数的就是这几个数，所以它必须从**同一个**数组、
 * 过**同一个**函数算出来。
 *
 * 之前板子上的行动行自己算自己的（phase 计数 + isNoisyRestarts），于是
 * 一个 ImagePullBackOff、重启不到 10 次的 Pod 哪一行行动行都上不了，而
 * 列表把它染红、算进「只看待处理」。同一个问题的两个答案。
 *
 * 这也让板子和列表**结构上不可能**不一致：只要两者读同一份数组就不可能。
 * 把计数放到后端则会复制一份判定策略，那是另一个会漂的实现。
 */
export function verdictBuckets<T extends PodFacts>(pods: T[]): {
  error: T[]
  warning: T[]
  ok: T[]
} {
  const error: T[] = []
  const warning: T[] = []
  const ok: T[] = []
  for (const p of pods) {
    const tone = podVerdictTone(p)
    if (tone === 'error') error.push(p)
    else if (tone === 'warning') warning.push(p)
    else ok.push(p)
  }
  return { error, warning, ok }
}

/**
 * 重启次数在两套判定里的位置，供需要单独说重启轴的地方用（重启条、
 * 名次表）。颜色仍然只有琥珀 / 中性两种 —— 见 lib/restart.ts。
 */
export function podRestartTone(p: PodFacts): RestartTone {
  return restartTone(restartCountOf(p))
}
