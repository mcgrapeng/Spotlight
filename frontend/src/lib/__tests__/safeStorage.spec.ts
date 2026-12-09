/**
 * 改名迁移（spotlight:* → culprit:*）的行为契约：
 * 老用户的偏好必须搬过去，且迁移幂等、不覆盖新键。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { migrateLegacyStorageKeys, readItem, writeItem } from '../safeStorage'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('migrateLegacyStorageKeys', () => {
  it('把 spotlight:* 搬到 culprit:*（localStorage 与 sessionStorage）', () => {
    localStorage.setItem('spotlight:pod-table-density', 'compact')
    localStorage.setItem('spotlight.theme-mode', 'dark')
    sessionStorage.setItem('spotlight:log-search-history', '["oom"]')

    migrateLegacyStorageKeys()

    expect(readItem('local', 'culprit:pod-table-density')).toBe('compact')
    expect(readItem('local', 'culprit.theme-mode')).toBe('dark')
    expect(readItem('session', 'culprit:log-search-history')).toBe('["oom"]')
  })

  it('搬完删掉老键', () => {
    localStorage.setItem('spotlight:log-wrap', 'on')
    migrateLegacyStorageKeys()
    expect(localStorage.getItem('spotlight:log-wrap')).toBeNull()
  })

  it('幂等：第二次运行没有老键可搬，也不影响新键', () => {
    localStorage.setItem('spotlight:log-wrap', 'on')
    migrateLegacyStorageKeys()
    writeItem('local', 'culprit:log-wrap', 'off')
    migrateLegacyStorageKeys()
    expect(readItem('local', 'culprit:log-wrap')).toBe('off')
  })

  it('新键已存在时不覆盖（以新键为准）', () => {
    localStorage.setItem('spotlight:log-wrap', 'old')
    localStorage.setItem('culprit:log-wrap', 'new')
    migrateLegacyStorageKeys()
    expect(readItem('local', 'culprit:log-wrap')).toBe('new')
  })

  it('没有老键时什么都不做', () => {
    migrateLegacyStorageKeys()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
})
