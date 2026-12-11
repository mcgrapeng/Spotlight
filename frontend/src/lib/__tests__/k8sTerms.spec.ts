import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { EXPLAINED_TERMS, hasExplanation } from '../k8sTerms'
import { getI18n } from '@/i18n'

const i18n = getI18n()

/** vue-i18n 找不到键时返回键本身 —— 这就是「缺翻译」的判据。 */
function tr(locale: 'zh-CN' | 'en-US', key: string): string {
  i18n.global.locale.value = locale
  return i18n.global.t(key)
}

describe('K8s term explanations', () => {
  it('explains the terms a first-timer meets on a broken pod', () => {
    // 这几个是「凌晨三点的 Pod 详情页」上最常见的死因。
    for (const term of ['CrashLoopBackOff', 'ImagePullBackOff', 'OOMKilled', 'BackOff']) {
      expect(hasExplanation(term), term).toBe(true)
    }
  })

  it('does not explain a term it does not know', () => {
    // 猜一个解释比不解释更糟：读者会以为它说的是真的。
    expect(hasExplanation('SomeBrandNewReason')).toBe(false)
    expect(hasExplanation('')).toBe(false)
    expect(hasExplanation(null)).toBe(false)
    expect(hasExplanation(undefined)).toBe(false)
  })

  it('keeps phases out — they are already bilingual', () => {
    // phase 由 PodStatusPill 显示成「运行中 Running」，不需要解释。
    //
    // 而且 `Failed` 一词两义：作为 phase 是「容器以失败结束」，作为事件
    // reason 是「某个动作失败了」。混在一张表里会给读者一个错的解释，
    // 而错的解释比没有解释更糟。
    for (const phase of ['Running', 'Pending', 'Succeeded', 'Unknown']) {
      expect(hasExplanation(phase), phase).toBe(false)
    }
    // 事件意义上的 Failed 是收着的。
    expect(hasExplanation('Failed')).toBe(true)
  })

  it('covers the reasons a real cluster actually emits', () => {
    // 取自真实集群的 400 条事件：故障类的、生命周期类的、节点类的。
    const real = [
      'Scheduled', 'Pulling', 'Pulled', 'Created', 'Started', 'SuccessfulCreate',
      'SuccessfulUpdate', 'SuccessfulDelete', 'SawCompletedJob', 'ScalingReplicaSet',
      'Killing', 'Unhealthy', 'FailedToRetrieveImagePullSecret', 'FailedScheduling',
      'FailedMount', 'Evicted', 'NodeNotReady', 'KubeletNotReady', 'NodeHasDiskPressure',
      'NodeHasMemoryPressure', 'NetworkNotReady', 'InvalidImageName', 'FailedAttachVolume',
      'InspectFailed', 'ContainersNotReady', 'PodCompleted',
    ]
    for (const term of real) {
      expect(hasExplanation(term), term).toBe(true)
    }
  })

  // 清单原本只收 K8s 核心 reason，于是 `FindingPod` 点不开 —— 而它是本集群
  // 500 条事件里的 10 条、仪表盘「最近活动」那张卡 8 行里的 7 行：仪表盘上
  // 最显眼的那个词恰恰是没解释的那一个。
  //
  // 收录标准从此是「这个集群真的会出现什么」，而解释写的是核对过真实事件
  // 之后的语义（正文「Couldn't find target pod pg-main-2」、对象
  // `Backup/pg-main-daily-*`），不是猜一个听起来合理的意思。
  it('covers the reason this cluster emits most on the dashboard', () => {
    expect(hasExplanation('FindingPod')).toBe(true)
  })

  it('lists every term only once', () => {
    expect(new Set(EXPLAINED_TERMS).size).toBe(EXPLAINED_TERMS.length)
  })

  it('has an explanation in BOTH languages', () => {
    // 文案在 i18n 文件里，而清单在这里。两边会漂——所以这个守卫必须有。
    // 少一种语言，英文界面下的解释就等于没有（它会渲染成键名本身）。
    for (const locale of ['zh-CN', 'en-US'] as const) {
      for (const term of EXPLAINED_TERMS) {
        const what = tr(locale, `term.explain.${term}.what`)
        const next = tr(locale, `term.explain.${term}.next`)
        expect(what, `${locale} ${term}.what`).not.toBe(`term.explain.${term}.what`)
        expect(next, `${locale} ${term}.next`).not.toBe(`term.explain.${term}.next`)
        expect(what.trim().length, `${locale} ${term}.what`).toBeGreaterThan(0)
        expect(next.trim().length, `${locale} ${term}.next`).toBeGreaterThan(0)
      }
    }
  })

  it('does not leave a Chinese sentence in the English copy', () => {
    // 英文界面下弹出一句中文，对英文用户是无效的帮助。
    for (const term of EXPLAINED_TERMS) {
      const what = tr('en-US', `term.explain.${term}.what`)
      expect(/[\u4e00-\u9fff]/.test(what), `${term}.what still has Chinese`).toBe(false)
    }
  })

  // DESIGN.md 和 PRODUCT.md 都写了「N 个词」，而那个 N 会漂：加了词就忘了改
  // 文档，或者反过来。实测文档写的是 40 而清单已经有 40 个 —— 加一个就错了。
  //
  // 两份文档在仓库根（frontend/ 的上一级），所以是 `../`。
  it('matches the count both documents claim', () => {
    const docs = [
      readFileSync(resolve('..', 'DESIGN.md'), 'utf8'),
      readFileSync(resolve('..', 'PRODUCT.md'), 'utf8'),
    ]
    for (const doc of docs) {
      // 两处写法不同：DESIGN.md 是「`lib/k8sTerms.ts` 只列收录了哪些词（41 个）」，
      // PRODUCT.md 是「收录清单在 `lib/k8sTerms.ts`（41 个词）」。所以取
      // 「k8sTerms.ts」后面最近的括号里的数字，而不是固定一种句式。
      const m = doc.match(/k8sTerms\.ts`[^\n]{0,40}?[（(](\d+) 个/)
      expect(m, 'no 「N 个词」 claim found in the document').not.toBeNull()
      expect(Number(m![1]), 'the document claims a different term count').toBe(EXPLAINED_TERMS.length)
    }
  })
})
