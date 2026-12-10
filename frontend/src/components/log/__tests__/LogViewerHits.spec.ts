/**
 * 命中计数 n/N 的行为契约：高亮只解决「看到」，十几处命中要能「走完」。
 */
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import LogViewer from '../LogViewer.vue'
import type { LogLineOut } from '@/api/types'
import { getI18n } from '@/i18n'

const i18n = getI18n()

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  sessionStorage.clear()
})

function line(content: string, severity: LogLineOut['severity'] = 'info', container = 'main'): LogLineOut {
  return { timestamp: '2026-01-01T00:00:00Z', severity, container, content }
}

function mountLines() {
  return mount(LogViewer, {
    props: {
      lines: [
        line('timeout at a'),
        line('other'),
        line('timeout at b'),
        line('noise'),
        line('timeout at c'),
      ],
      unreadCount: 0,
    },
    global: { plugins: [i18n] },
  })
}

async function flushSearch(wrapper: ReturnType<typeof mount>) {
  await new Promise((r) => setTimeout(r, 140))
  await wrapper.vm.$nextTick()
}

function counter(wrapper: ReturnType<typeof mount>): string {
  return wrapper.findAll('div[role="status"]')
    .map((d) => d.text())
    .find((t) => /\d+\/\d+|–\/\d+/.test(t)) ?? ''
}

function hitButton(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper.findAll('button').find((b) => b.attributes('aria-label') === label)
}

describe('LogViewer 命中计数与跳转', () => {
  it('搜完即报「共几处」，走一处数一处', async () => {
    const w = mountLines()
    await w.find('input[aria-label="过滤日志"]').setValue('timeout')
    await flushSearch(w)
    expect(counter(w)).toContain('–/3')

    await hitButton(w, '下一处命中')!.trigger('click')
    expect(counter(w)).toContain('1/3')
    await hitButton(w, '下一处命中')!.trigger('click')
    expect(counter(w)).toContain('2/3')
    w.unmount()
  })

  it('到头环绕（n 走完回到 1，N 从 1 退到最后一处）', async () => {
    const w = mountLines()
    await w.find('input[aria-label="过滤日志"]').setValue('timeout')
    await flushSearch(w)
    const next = hitButton(w, '下一处命中')!
    const prev = hitButton(w, '上一处命中')!
    await next.trigger('click')
    await next.trigger('click')
    await next.trigger('click') // 3/3
    expect(counter(w)).toContain('3/3')
    await next.trigger('click') // 环绕
    expect(counter(w)).toContain('1/3')
    await prev.trigger('click') // 反向环绕
    expect(counter(w)).toContain('3/3')
    w.unmount()
  })

  it('没有文本条件（只有 level: 等字段）不显示命中计数', async () => {
    const w = mountLines()
    await w.find('input[aria-label="过滤日志"]').setValue('level:info')
    await flushSearch(w)
    expect(counter(w)).toBe('')
    w.unmount()
  })

  it('查询变了，旧的「第 n 处」作废', async () => {
    const w = mountLines()
    const input = w.find('input[aria-label="过滤日志"]')
    await input.setValue('timeout')
    await flushSearch(w)
    await hitButton(w, '下一处命中')!.trigger('click')
    expect(counter(w)).toContain('1/3')
    await input.setValue('timeout at b')
    await flushSearch(w)
    expect(counter(w)).toContain('–/1')
    w.unmount()
  })
})
