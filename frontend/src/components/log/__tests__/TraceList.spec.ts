/**
 * trace 列表组件：点一行 = 交出那条 trace。
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import TraceList from '../TraceList.vue'
import { getI18n } from '@/i18n'

const i18n = getI18n()
const A = '11111111-2222-3333-4444-555555555555'

describe('TraceList', () => {
  it('渲染摘要并交出被点的 traceId', async () => {
    i18n.global.locale.value = 'zh-CN'
    const w = mount(TraceList, {
      props: {
        traces: [{ traceId: A, lines: 3, errors: 1, firstSeen: '2026-01-01T00:00:01Z', lastSeen: '2026-01-01T00:00:05Z' }],
      },
      global: { plugins: [i18n] },
    })
    expect(w.text()).toContain(A.slice(0, 8))
    expect(w.text()).toContain('1 个错误')
    await w.find('button').trigger('click')
    expect(w.emitted('select')![0]![0]).toBe(A)
  })
})
