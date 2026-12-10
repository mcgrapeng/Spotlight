import { http } from './client'
import { readSSE } from './sse'
import type {
  AIAnalyzeOut, AIProviderOut, AIProviderIn, ClusterOut, DashboardOut,
  EventOut, FavoriteOut, LogHistoryOut, LogLineOut,
  NamespaceOut, NodeOut, PodOut, PodListOut,
} from '@/api/types'

const ctx = (c?: string | null) => ({ params: { context: c || undefined } })

// Auth shapes live inline (not in types.gen.ts) because the OpenAPI types
// haven't been regenerated against the T7 plugin-backed endpoints yet.
export interface ProviderField {
  name: string
  label: string
  type: string      // "text" | "password" | "otp" | "textarea" | "checkbox"
  required: boolean
  /** One line under the label. The backend sends its own wording; the login
   * page prefers `login.fieldHint.<name>` and falls back to this. */
  hint?: string
}
export interface ProviderInfo {
  id: string
  label: string
  fields: ProviderField[]
}
export interface AuthSessionInfo {
  username: string
}
export interface AuthStatus {
  configured: boolean
  provider: ProviderInfo | null
  auth_required: boolean
  client_session: boolean
  session: AuthSessionInfo | null
}
export interface LoginResult {
  ok: boolean
  kube_clusters: string[]
  message: string
  /** Non-null when enumeration FAILED (not "there are none"). An empty
   * `kube_clusters` together with this set means the UI must NOT continue on
   * the host kubeconfig — that would show the server's cluster, not the
   * user's. */
  clusters_error: string | null
}
export interface ChooseClusterResult {
  ok: boolean
  cluster: string
  context: string
}

export const authApi = {
  status: () => http.get<AuthStatus>('/auth/status').then((r) => r.data),
  // Login can take a while when the cluster enforces MFA — `tsh` negotiates
  // certs, etc. — so override the 30s default with 60s so the user gets a
  // real error rather than an axios timeout.
  login: (username: string, fields: Record<string, string>) =>
    http.post<LoginResult>(
      '/auth/login', { username, fields }, { timeout: 60_000 },
    ).then((r) => r.data),
  chooseCluster: (cluster: string) =>
    http.post<ChooseClusterResult>(
      '/auth/cluster', { cluster }, { timeout: 60_000 },
    ).then((r) => r.data),
  kubeClusters: () =>
    http.get<string[]>('/auth/kube-clusters', { timeout: 15_000 }).then((r) => r.data),
  logout: () => http.post('/auth/logout').then((r) => r.data as { ok: boolean }),
}

export const clustersApi = {
  list: () => http.get<ClusterOut[]>('/clusters').then((r) => r.data),
}

export const namespacesApi = {
  list: (cluster?: string | null) =>
    http.get<NamespaceOut[]>('/namespaces', { params: { context: cluster || undefined } }).then((r) => r.data),
}

export const podsApi = {
  list: (params: {
    cluster?: string | null; namespace?: string | null;
    status?: string; search?: string; labelSelector?: string;
    signal?: AbortSignal;
  }) =>
    http.get<PodListOut>('/pods', {
      params: {
        context: params.cluster || undefined,
        namespace: params.namespace || undefined,
        status: params.status, search: params.search,
        label_selector: params.labelSelector,
      },
      signal: params.signal,
    }).then((r) => r.data),
  get: (cluster: string | null, namespace: string, name: string) =>
    http.get<PodOut>(`/pods/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`, ctx(cluster)).then((r) => r.data),
  stats: (cluster?: string | null, namespace?: string | null) =>
    http.get<DashboardOut>('/pods/stats', {
      params: { context: cluster || undefined, namespace: namespace || undefined },
    }).then((r) => r.data),
  historyLogs: (
    cluster: string | null, namespace: string, name: string,
    container?: string | null, tail = 500, since?: string,
  ) =>
    http.get<LogHistoryOut>(
      `/pods/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/logs`,
      { params: {
          context: cluster || undefined,
          container: container || undefined,
          tail_lines: tail,
          since: since || undefined,
      } },
    ).then((r) => r.data),
}

export const logsApi = {
  streamUrl: (
    cluster: string | null | undefined, namespace: string, name: string,
    container?: string | null, tail = 200,
  ) => {
    const qs = new URLSearchParams()
    if (cluster) qs.set('context', cluster)
    if (container) qs.set('container', container)
    qs.set('tail_lines', String(tail))
    return `/api/v1/pods/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/logs/stream?${qs.toString()}`
  },
}

export const eventsApi = {
  list: (params: { cluster?: string | null; namespace?: string | null; involved?: string; limit?: number }) =>
    http.get<EventOut[]>('/events', {
      params: {
        context: params.cluster || undefined,
        namespace: params.namespace || undefined,
        // Wire name is `involved`. `involved_name` is the RESPONSE field, and
        // sending it meant FastAPI dropped it — the filter did nothing.
        involved: params.involved || undefined,
        limit: params.limit || 200,
      },
    }).then((r) => r.data),
}

export const nodesApi = {
  list: (cluster?: string | null) =>
    http.get<NodeOut[]>('/nodes', { params: { context: cluster || undefined } }).then((r) => r.data),
}

export const favoritesApi = {
  list: () => http.get<FavoriteOut[]>('/favorites').then((r) => r.data),
  add: (payload: Omit<FavoriteOut, 'id' | 'created_at'>) =>
    http.post<FavoriteOut>('/favorites', payload).then((r) => r.data),
  remove: (id: number) => http.delete(`/favorites/${id}`),
}

export const aiApi = {
  listProviders: () => http.get<AIProviderOut[]>('/ai/providers').then((r) => r.data),
  addProvider: (p: AIProviderIn) => http.post<AIProviderOut>('/ai/providers', p).then((r) => r.data),
  updateProvider: (id: number, p: AIProviderIn) =>
    http.put<AIProviderOut>(`/ai/providers/${id}`, p).then((r) => r.data),
  deleteProvider: (id: number) => http.delete(`/ai/providers/${id}`),
  setDefault: (id: number) =>
    http.post<AIProviderOut>(`/ai/providers/${id}/default`).then((r) => r.data),
  ask: (providerId: number, question: string, context: string) =>
    http.post<AIAnalyzeOut>('/ai/ask', {
      provider_id: providerId, question, context,
    }, { timeout: 60_000 }).then((r) => r.data),
  /**
   * The same question, answered token by token.
   *
   * A cluster-level question takes the model tens of seconds. A spinner for
   * that long looks exactly like a hang, so the panel renders the answer as
   * it is written. `fetch` rather than `EventSource` because the request
   * carries a body.
   */
  askStream: async (
    providerId: number,
    question: string,
    context: string,
    onDelta: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const resp = await fetch('/api/v1/ai/ask/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ provider_id: providerId, question, context }),
      signal,
    })
    if (!resp.ok) {
      if (resp.status === 401) {
        const { useAuthStore } = await import('@/stores/auth')
        useAuthStore().requireLogin()
      }
      const body = await resp.json().catch(() => null)
      // 抛成 axios 的形状：403 的 detail 是对象（{code, permission, message}），
      // 直接 new Error(detail) 会在界面上渲染成 "[object Object]"，而
      // readApiError 认得这个形状，能把权限名和那句话读出来。
      throw Object.assign(new Error(`HTTP ${resp.status}`), {
        response: { status: resp.status, data: body },
      })
    }
    for await (const frame of readSSE(resp)) {
      if (frame.event === 'delta') {
        const { text } = JSON.parse(frame.data) as { text: string }
        if (text) onDelta(text)
      } else if (frame.event === 'error') {
        const { detail } = JSON.parse(frame.data) as { detail: string }
        throw new Error(detail)
      }
    }
  },
  analyze: (cluster: string | null, namespace: string, name: string,
             providerId: number, logLines: string[], question: string,
             scope: string, signal?: AbortSignal) =>
    http.post<AIAnalyzeOut>(
      `/ai/analyze/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
      { provider_id: providerId, question, log_lines: logLines, scope: scope || undefined },
      { params: { context: cluster || undefined }, timeout: 90_000, signal },
    ).then((r) => r.data),
  /**
   * The same analysis, delivered token by token.
   *
   * Streaming is not for the looks: a 500-line analysis regularly runs past
   * the backend's hard timeout, and a whole-JSON answer means the reader
   * loses everything the model already wrote. Mirrors `askStream` —
   * `fetch` rather than `EventSource` because the request carries a body.
   */
  analyzeStream: async (
    cluster: string | null, namespace: string, name: string,
    providerId: number, logLines: string[], question: string, scope: string,
    onDelta: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const resp = await fetch(
      `/api/v1/ai/analyze/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/stream`
        + `?context=${encodeURIComponent(cluster || '')}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ provider_id: providerId, question, log_lines: logLines, scope: scope || undefined }),
        signal,
      },
    )
    if (!resp.ok) {
      if (resp.status === 401) {
        const { useAuthStore } = await import('@/stores/auth')
        useAuthStore().requireLogin()
      }
      const body = await resp.json().catch(() => null)
      // 同 askStream：抛成 axios 的形状，readApiError 才读得出权限名与人话。
      throw Object.assign(new Error(`HTTP ${resp.status}`), {
        response: { status: resp.status, data: body },
      })
    }
    for await (const frame of readSSE(resp)) {
      if (frame.event === 'delta') {
        const { text } = JSON.parse(frame.data) as { text: string }
        if (text) onDelta(text)
      } else if (frame.event === 'error') {
        const { detail } = JSON.parse(frame.data) as { detail: string }
        throw new Error(detail)
      }
    }
  },
}
