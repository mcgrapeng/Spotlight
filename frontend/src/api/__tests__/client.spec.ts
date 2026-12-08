import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InternalAxiosRequestConfig } from 'axios'

// The interceptor re-lists the clusters when the backend answers 409. The
// cluster list itself goes through the same guard, so a session with no
// cluster chosen answered 409 there too — and the interceptor fired again,
// and again, forever.
//
// The 409 path must force the network: the cached list is exactly what made
// the backend answer 409, so re-reading it would loop forever inside the TTL.
const { recoverFromUnknownContext, clearCachedSnapshots, requireLogin } = vi.hoisted(() => ({
  recoverFromUnknownContext: vi.fn(() => Promise.resolve()),
  clearCachedSnapshots: vi.fn(),
  requireLogin: vi.fn(),
}))
vi.mock('@/stores/cluster', () => ({
  useClusterStore: () => ({ recoverFromUnknownContext, clearCachedSnapshots }),
}))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ requireLogin }) }))

import { http } from '@/api/client'

function answerWith(status: number): string[] {
  const calls: string[] = []
  // axios leaves the settling to the adapter, so the fake one has to reject
  // the error statuses itself — the way the real adapter does.
  http.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    calls.push(config.url ?? '')
    const response = {
      data: { detail: 'boom' },
      status,
      statusText: 'x',
      headers: {},
      config,
    }
    if (!config.validateStatus || config.validateStatus(status)) return response
    const err: any = new Error(`Request failed with status code ${status}`)
    err.config = config
    err.response = response
    err.isAxiosError = true
    throw err
  }
  return calls
}

describe('the 409 handler', () => {
  beforeEach(() => {
    recoverFromUnknownContext.mockClear()
    clearCachedSnapshots.mockClear()
    requireLogin.mockClear()
  })

  it('re-lists the clusters when some other request is what failed', async () => {
    answerWith(409)
    await expect(http.get('/pods')).rejects.toBeTruthy()
    expect(recoverFromUnknownContext).toHaveBeenCalledTimes(1)
  })

  it('does not re-list the clusters when the cluster list itself is what failed', async () => {
    const calls = answerWith(409)
    await expect(http.get('/clusters')).rejects.toBeTruthy()
    expect(recoverFromUnknownContext).not.toHaveBeenCalled()
    expect(calls).toEqual(['/clusters'])
  })
})

describe('the 401 handler', () => {
  beforeEach(() => {
    recoverFromUnknownContext.mockClear()
    clearCachedSnapshots.mockClear()
    requireLogin.mockClear()
  })

  it('drops the cached snapshots of whoever used this browser before', async () => {
    answerWith(401)
    await expect(http.get('/pods')).rejects.toBeTruthy()
    expect(requireLogin).toHaveBeenCalledTimes(1)
    // Otherwise the next person to log in here inherits the previous user's
    // namespaces — no error, just someone else's data.
    expect(clearCachedSnapshots).toHaveBeenCalledTimes(1)
  })

  it('leaves a failed login attempt alone', async () => {
    answerWith(401)
    await expect(http.post('/auth/login', {})).rejects.toBeTruthy()
    expect(requireLogin).not.toHaveBeenCalled()
    expect(clearCachedSnapshots).not.toHaveBeenCalled()
  })
})
