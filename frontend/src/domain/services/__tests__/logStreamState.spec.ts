/**
 * 日志流的状态机。
 *
 * DESIGN.md：「同一块面板不能同时说两种状态。」而这句话以前靠模板里三处
 * `v-if` / `v-else-if` / `v-else` 的**顺序**保证（状态栏、工具栏、空态各写
 * 一遍）。这里把顺序收成一个函数，三处都从同一个值派生。
 */
import { describe, expect, it } from 'vitest'
import { canRetry, isReaderPaused, logStreamState, type LogStreamInputs } from '../logStreamState'

const base: LogStreamInputs = { streaming: true, error: null, errorPermission: null }

describe('logStreamState', () => {
  it('is live while the stream runs and nothing failed', () => {
    expect(logStreamState(base)).toBe('live')
  })

  it('is paused when the reader pressed pause', () => {
    expect(logStreamState({ ...base, streaming: false })).toBe('paused')
  })

  // 「暂停」是读者自己按的，而这里是他没按但流断了 —— 两者必须分清，
  // 事故时读者正是靠这行字决定去查网络还是去按播放。
  it('is disconnected, not paused, when the stream died', () => {
    expect(logStreamState({ ...base, streaming: false, error: '日志连接中断' }))
      .toBe('disconnected')
    // 即使父组件的 streaming 还停在 true（它可能还没被 end/error 分支写掉），
    // 有 error 就不该说「实时」—— 一块面板不能同时说两种状态。
    expect(logStreamState({ ...base, streaming: true, error: '日志连接中断' }))
      .toBe('disconnected')
  })

  // 403 时说「连接已断开」会把读者引去查网络 —— 方向是错的。
  it('prefers denied over disconnected', () => {
    expect(logStreamState({
      streaming: false,
      error: '没有权限：pods.logs',
      errorPermission: 'pods.logs',
    })).toBe('denied')
  })

  it('ignores an empty permission string', () => {
    // 后端没给权限名时它是 ''，不是 null —— 空串不该把它判成 denied。
    expect(logStreamState({ ...base, streaming: false, error: 'boom', errorPermission: '' }))
      .toBe('disconnected')
  })
})

describe('canRetry', () => {
  // 重试不会授予权限。
  it('is false for a permission denial', () => {
    expect(canRetry('denied')).toBe(false)
  })

  it('is true for a dead stream', () => {
    expect(canRetry('disconnected')).toBe(true)
  })

  it('is false when nothing failed', () => {
    expect(canRetry('live')).toBe(false)
    expect(canRetry('paused')).toBe(false)
  })
})

describe('isReaderPaused', () => {
  // 只有读者自己按的才配得上「已暂停」这三个字。
  it('is true only for the reader pressing pause', () => {
    expect(isReaderPaused('paused')).toBe(true)
    expect(isReaderPaused('live')).toBe(false)
    expect(isReaderPaused('disconnected')).toBe(false)
    expect(isReaderPaused('denied')).toBe(false)
  })
})

// 这条是 DESIGN.md 那条规则的形状：四个状态两两互斥，且每一个都有它自己的
// 读者动作。加第五个状态而忘了改模板时，这里会提醒。
describe('the four states are mutually exclusive', () => {
  const cases: Array<[LogStreamInputs, string]> = [
    [{ streaming: true, error: null, errorPermission: null }, 'live'],
    [{ streaming: false, error: null, errorPermission: null }, 'paused'],
    [{ streaming: false, error: 'x', errorPermission: null }, 'disconnected'],
    [{ streaming: false, error: 'x', errorPermission: 'pods.logs' }, 'denied'],
  ]
  it.each(cases)('%j -> %s', (input, expected) => {
    expect(logStreamState(input)).toBe(expected)
  })
})
