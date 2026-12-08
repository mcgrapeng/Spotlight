import axios from 'axios'

export const http = axios.create({
  baseURL: '/api/v1',
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

http.interceptors.response.use(
  (r) => r,
  async (err) => {
    // Session expired / never established: bounce the app back to /login
    // on the next navigation (router guard reads `required`). Login
    // attempts themselves also answer 401 — leave those to the form.
    const url: string = err?.config?.url ?? ''
    if (err?.response?.status === 401 && !url.includes('/auth/login')) {
      const { useAuthStore } = await import('@/stores/auth')
      useAuthStore().requireLogin()
      // 会话没了，localStorage 里 `cached:` 下的快照属于上一个用户。只做
      // requireLogin() 的话，下一个人登录同一浏览器会直接吃到别人的
      // 命名空间列表 —— 不报错，只是数据是别人的。
      const { useClusterStore } = await import('@/stores/cluster')
      useClusterStore().clearCachedSnapshots()
    }
    // 409 = the backend cannot find the context this session is asking for,
    // which almost always means the browser is holding a cluster name from a
    // previous login. Re-listing drops an unresolvable selection and picks a
    // real one, which changes `activeCluster` — and the pages watching it
    // reload themselves. Without this the 409 was a dead end: the detail said
    // "reselect" and nothing did.
    // Not when the cluster list itself is what failed: in exactly the same
    // state (no cluster chosen yet) it answers 409 too, so re-listing would
    // answer 409 again and the interceptor would fire forever.
    if (err?.response?.status === 409 && !url.includes('/clusters')) {
      const { useClusterStore } = await import('@/stores/cluster')
      await useClusterStore().recoverFromUnknownContext().catch(() => {})
    }
    return Promise.reject(err)
  },
)
