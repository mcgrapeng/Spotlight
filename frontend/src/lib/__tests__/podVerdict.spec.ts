import { describe, expect, it } from 'vitest'
import {
  podAcuityClass,
  podMatchesFilter,
  podNeedsAttention,
  podNeedsStatusChip,
  podVerdictKind,
  podVerdictRank,
  podVerdictTone,
  restartCountOf,
} from '../podVerdict'

/** 容器全好、重启不多：判定没话可说。 */
const healthy = {
  phase: 'Running',
  restart_count: 0,
  containers: [{ ready: true, state: 'running', reason: null }],
}

/** 在跑但没就绪：就绪探针没过，需要人看一眼。 */
const watching = {
  phase: 'Running',
  restart_count: 0,
  containers: [{ ready: false, state: 'running', reason: null }],
}

/** 容器坏了，而 phase 还在撒谎说 Running。 */
const broken = {
  phase: 'Running',
  restart_count: 2,
  containers: [{ ready: false, state: 'waiting', reason: 'CrashLoopBackOff' }],
}

/**
 * 这一轮修复的主角：283 次重启、容器全就绪、phase=Running。
 *
 * 它就是 PRODUCT.md 开头那个案例的形态 —— dashboard 说它要人看一眼，
 * 而列表和详情页只读容器轴，于是说它没事。
 */
const noisy = {
  phase: 'Running',
  restart_count: 283,
  containers: [{ ready: true, state: 'running', reason: null }],
}

describe('podVerdictTone：两条轴折叠成一个答案', () => {
  it('容器坏了就是 error，重启次数不参与', () => {
    expect(podVerdictTone(broken)).toBe('error')
    expect(podVerdictTone({ ...broken, restart_count: 5000 })).toBe('error')
  })

  it('在跑但没就绪是 warning', () => {
    expect(podVerdictTone(watching)).toBe('warning')
  })

  it('重启多但容器全好，仍然是 warning —— 这是本模块存在的理由', () => {
    // 修复前：podTone(noisy.containers) 是 undefined，于是列表行是平的、
    // 「只看待处理」捞不到它、详情页给一颗绿色的「运行中 Running」。
    expect(podVerdictTone(noisy)).toBe('warning')
  })

  it('重启多永远不升级成 error —— 它没失败，它需要人', () => {
    expect(podVerdictTone({ ...noisy, restart_count: 21_320 })).toBe('warning')
  })

  it('健康时没话可说（undefined），不是 neutral', () => {
    expect(podVerdictTone(healthy)).toBeUndefined()
    expect(podVerdictTone({ phase: 'Running', containers: [] })).toBeUndefined()
    // 9 次重启还在正常档。
    expect(podVerdictTone({ ...healthy, restart_count: 9 })).toBeUndefined()
    // 10 次是第一条线。
    expect(podVerdictTone({ ...healthy, restart_count: 10 })).toBe('warning')
  })

  it('restarts 与 restart_count 两个字段名等价 —— 两套 API 不能让判定分叉', () => {
    expect(restartCountOf({ restarts: 283 })).toBe(283)
    expect(restartCountOf({ restart_count: 283 })).toBe(283)
    expect(podVerdictTone({ phase: 'Running', restarts: 283, containers: healthy.containers })).toBe('warning')
    expect(podVerdictTone({ phase: 'Running', containers: healthy.containers })).toBeUndefined()
  })
})

describe('podVerdictKind：判定是哪条轴说了话', () => {
  it('容器说的就报 container，界面因此说容器的 reason', () => {
    expect(podVerdictKind(broken)).toBe('container')
    expect(podVerdictKind(watching)).toBe('container')
  })

  it('只有重启多就报 restarts，界面因此说「频繁重启」', () => {
    expect(podVerdictKind(noisy)).toBe('restarts')
  })

  it('都没话说就是 null', () => {
    expect(podVerdictKind(healthy)).toBeNull()
  })
})

describe('podNeedsAttention：「只看待处理」的定义', () => {
  it('捞得到 283 次重启的那个 —— 修复前它被漏掉', () => {
    expect(podNeedsAttention(noisy)).toBe(true)
    expect(podNeedsAttention(broken)).toBe(true)
    expect(podNeedsAttention(watching)).toBe(true)
    expect(podNeedsAttention(healthy)).toBe(false)
  })
})

describe('podAcuityClass：诊断格子四色与日志行同一套', () => {
  it('error 红 / warning 琥珀 / 没话可说是绿（稳定，不是未知灰）', () => {
    expect(podAcuityClass(broken)).toBe('bg-error')
    expect(podAcuityClass(watching)).toBe('bg-warning')
    expect(podAcuityClass(noisy)).toBe('bg-warning')
    expect(podAcuityClass(healthy)).toBe('bg-success')
  })
})

describe('podNeedsStatusChip', () => {
  // 290 行里 273 个是 Running，每行一枚描边绿胶囊 —— 绿墙把真正要看的
  // 那几个埋了。状态胶囊只在「有话可说」时出现。
  it('健康运行中的 Pod 不显示状态胶囊', () => {
    expect(podNeedsStatusChip(healthy)).toBe(false)
  })

  it('判定偏离健康的要显示', () => {
    expect(podNeedsStatusChip(watching)).toBe(true)
    expect(podNeedsStatusChip(broken)).toBe(true)
  })

  it('重启多也要显示 —— 修复前它连胶囊都不出声', () => {
    expect(podNeedsStatusChip(noisy)).toBe(true)
  })

  it('phase 不是 Running 的要显示 —— 等待中、已成功也是事实', () => {
    expect(podNeedsStatusChip({ phase: 'Pending', containers: [{ ready: false, state: 'waiting', reason: 'ContainerCreating' }] })).toBe(true)
    expect(podNeedsStatusChip({ phase: 'Succeeded', containers: [{ ready: false, state: 'terminated', reason: 'Completed' }] })).toBe(true)
  })

  it('读不到容器状态时不装懂 —— 显示胶囊', () => {
    expect(podNeedsStatusChip({ phase: 'Running', containers: [] })).toBe(true)
    expect(podNeedsStatusChip({ phase: 'Running' })).toBe(true)
  })
})

describe('podMatchesFilter', () => {
  // P1 修复守卫：真正坏掉的那个 Pod phase 往往还是 Running（289 个里 273 个
  // 是 Running）—— 按 phase 筛「失败」永远得 0 条。筛选必须走判定。
  const scheduling = {
    phase: 'Pending',
    containers: [{ ready: false, state: 'waiting', reason: 'ContainerCreating' }],
  }

  it('「坏了」命中判定为 error 的 Pod，不管 phase 说什么', () => {
    expect(podMatchesFilter(broken, 'error')).toBe(true)
    expect(podMatchesFilter(watching, 'error')).toBe(false)
    expect(podMatchesFilter(healthy, 'error')).toBe(false)
    expect(podMatchesFilter(scheduling, 'error')).toBe(false)
  })

  it('「需要人看一眼」命中在跑但没就绪的，也命中重启多的', () => {
    expect(podMatchesFilter(watching, 'warning')).toBe(true)
    expect(podMatchesFilter(noisy, 'warning')).toBe(true)
    expect(podMatchesFilter(broken, 'warning')).toBe(false)
  })

  it('「正常」命中健康的和还在调度的', () => {
    expect(podMatchesFilter(healthy, 'ok')).toBe(true)
    expect(podMatchesFilter(scheduling, 'ok')).toBe(true)
    expect(podMatchesFilter(broken, 'ok')).toBe(false)
    expect(podMatchesFilter(watching, 'ok')).toBe(false)
    expect(podMatchesFilter(noisy, 'ok')).toBe(false)
  })

  it('「全部」什么都命中', () => {
    for (const p of [broken, watching, healthy, scheduling, noisy]) {
      expect(podMatchesFilter(p, 'all')).toBe(true)
    }
  })

  it('phase 值按字段匹配 —— Dashboard 深链 ?status=Failed 的兼容路径', () => {
    const failed = {
      phase: 'Failed',
      containers: [{ ready: false, state: 'terminated', reason: 'Error' }],
    }
    expect(podMatchesFilter(failed, 'Failed')).toBe(true)
    expect(podMatchesFilter(broken, 'Failed')).toBe(false)
  })
})

describe('podVerdictRank：排序用的判定严重度', () => {
  it('坏了 > 要人看一眼 > 正常，重启多算「要人看一眼」', () => {
    expect(podVerdictRank(broken)).toBe(2)
    expect(podVerdictRank(watching)).toBe(1)
    expect(podVerdictRank(noisy)).toBe(1)
    expect(podVerdictRank(healthy)).toBe(0)
  })
})
