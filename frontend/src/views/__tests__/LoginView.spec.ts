/**
 * Login page regressions.
 *
 * Both bugs here were invisible to e2e because every e2e reached /login via
 * the router guard bouncing off a protected page — the exact path that used to
 * populate `auth.status`.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import LoginView from '@/views/LoginView.vue'
import { authApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { getI18n } from '@/i18n'

vi.mock('@/api/endpoints', () => ({
  authApi: {
    status: vi.fn(),
    login: vi.fn(),
    chooseCluster: vi.fn(),
    kubeClusters: vi.fn(),
    logout: vi.fn().mockResolvedValue({ ok: true }),
  },
}))

// `next` is read off the route, so the two redirect tests need to vary it.
// A mutable object behind a plain mock keeps the route read reactive.
const routeQuery: { next?: string } = {}
const routerReplace = vi.fn()
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: routeQuery }),
  useRouter: () => ({ replace: routerReplace }),
}))

const teleportStatus = {
  configured: true,
  provider: {
    id: 'teleport',
    label: 'Teleport',
    fields: [
      { name: 'password', label: '密码', type: 'password', required: true },
      { name: 'otp', label: 'MFA 一次性码', type: 'otp', required: false },
    ],
  },
  auth_required: true,
  client_session: false,
  session: null,
}

const credentialsStatus = {
  configured: true,
  provider: {
    id: 'credentials',
    label: '集群凭证',
    fields: [
      { name: 'kubeconfig', label: 'kubeconfig', type: 'textarea', required: false, hint: '三选一：…' },
      { name: 'server', label: 'API Server 地址', type: 'text', required: false },
      { name: 'bearer_token', label: 'Bearer Token', type: 'password', required: false },
      { name: 'cluster_user', label: '集群账号', type: 'text', required: false },
      { name: 'cluster_password', label: '集群密码', type: 'password', required: false },
      { name: 'insecure', label: '跳过 TLS 证书校验', type: 'checkbox', required: false, hint: '自签证书…' },
    ],
  },
  auth_required: true,
  client_session: false,
  session: null,
}

async function mountLogin(pinia: Pinia) {
  const wrapper = mount(LoginView, {
    global: { plugins: [pinia, getI18n()] },
  })
  await flushPromises()
  return wrapper
}

describe('LoginView', () => {
  let pinia: Pinia

  beforeEach(() => {
    // One instance for both the store the test primes and the component the
    // test mounts — two Pinia instances means the component reads a store the
    // test never wrote to.
    pinia = createPinia()
    setActivePinia(pinia)
    // The i18n singleton resolves from navigator.language, which is en-US under
    // happy-dom. Pin it so the assertions below describe one known locale.
    getI18n().global.locale.value = 'zh-CN'
    routerReplace.mockClear()
    delete routeQuery.next
    vi.clearAllMocks()
    vi.mocked(authApi.logout).mockResolvedValue({ ok: true })
  })

  it('renders the provider credential fields', async () => {
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    // The username input plus one per provider field.
    const inputs = wrapper.findAll('input')
    const ids = inputs.map((i) => i.attributes('id')).filter(Boolean)
    expect(ids).toContain('login-user')
    expect(ids).toContain('login-password')
    expect(ids).toContain('login-otp')
  })

  it('renders exactly one field for the token plugin', async () => {
    vi.mocked(authApi.status).mockResolvedValue({
      configured: true,
      provider: {
        id: 'token', label: '访问令牌',
        fields: [{ name: 'token', label: '访问令牌', type: 'password', required: true }],
      },
      auth_required: true, client_session: false, session: null,
    } as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    const ids = wrapper.findAll('input').map((i) => i.attributes('id')).filter(Boolean)
    expect(ids).toContain('login-token')
    expect(ids).not.toContain('login-password')
  })

  it('labels the credential fields in the interface\'s language', async () => {
    // The labels used to come from the auth plugin, which wrote them in
    // Chinese — so an English login screen showed 「MFA 一次性码」 next to
    // "Sign in". The field NAME is the stable part, so the frontend owns
    // the wording and the backend's label is only a fallback.
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    getI18n().global.locale.value = 'en-US'
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    expect(wrapper.text()).toContain('Password')
    expect(wrapper.text()).toContain('MFA one-time code')
    expect(wrapper.text()).not.toContain('一次性码')
  })

  it('falls back to the backend label for a field it has no wording for', async () => {
    // A third-party auth plugin can ask for fields this build has never
    // heard of. Its own label is better than a raw key.
    vi.mocked(authApi.status).mockResolvedValue({
      configured: true,
      provider: {
        id: 'custom', label: 'Custom',
        fields: [{ name: 'sso_ticket', label: 'SSO 工单', type: 'text', required: true }],
      },
      auth_required: true, client_session: false, session: null,
    } as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    expect(wrapper.text()).toContain('SSO 工单')
  })

  it('explains the bearer-only mode instead of showing a dead form', async () => {
    // API_TOKEN set but no plugin: there is nothing to type, and submitting
    // used to POST an empty fields object for a 503.
    vi.mocked(authApi.status).mockResolvedValue({
      configured: false, provider: null,
      auth_required: true, client_session: false, session: null,
    } as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    expect(wrapper.text()).toContain('Authorization')
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('sends only the fields the provider asked for', async () => {
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({
      ok: true, kube_clusters: [], message: 'ok', clusters_error: null,
    })
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('#login-password').setValue('secret')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(authApi.login).toHaveBeenCalledWith('alice', {
      password: 'secret',
      otp: '',          // optional field still sent as an explicit empty string
    })
  })

  it('stays put and offers a retry when cluster enumeration fails', async () => {
    // An empty `kube_clusters` plus `clusters_error` means "we could not ask".
    // Walking through would land the user on the server's own kubeconfig — the
    // admin cluster — while they think it is theirs.
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({
      ok: true, kube_clusters: [], message: 'ok', clusters_error: 'tsh kube ls 失败',
    } as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('#login-password').setValue('secret')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(routerReplace).not.toHaveBeenCalled()          // did not walk in
    expect(wrapper.text()).toContain('tsh kube ls')
    expect(wrapper.text()).toContain('重试')
    expect(auth.required).toBe(true)                     // guard still armed
  })

  it('proceeds normally when there are genuinely zero clusters', async () => {
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({
      ok: true, kube_clusters: [], message: 'ok', clusters_error: null,
    } as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('#login-password').setValue('secret')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(routerReplace).toHaveBeenCalledWith('/dashboard')
  })

  it('retry recovers and shows the cluster picker', async () => {
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({
      ok: true, kube_clusters: [], message: 'ok', clusters_error: 'boom',
    } as any)
    vi.mocked(authApi.kubeClusters).mockResolvedValue(['prod-east', 'staging-eu'] as any)

    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)
    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('#login-password').setValue('secret')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const retry = wrapper.findAll('button').find((b) => b.text().includes('重试'))
    expect(retry).toBeTruthy()
    await retry!.trigger('click')
    await flushPromises()

    expect(auth.clustersError).toBeNull()
    expect(auth.pendingClusters).toEqual(['prod-east', 'staging-eu'])
    expect(wrapper.find('#login-cluster').exists()).toBe(true)
  })

  it('retry that fails again keeps the error visible', async () => {
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({
      ok: true, kube_clusters: [], message: 'ok', clusters_error: 'boom',
    } as any)
    vi.mocked(authApi.kubeClusters).mockRejectedValue(
      { response: { data: { detail: { message: 'still down' } } } } as any,
    )

    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)
    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('#login-password').setValue('secret')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const retry = wrapper.findAll('button').find((b) => b.text().includes('重试'))
    await retry!.trigger('click')
    await flushPromises()

    expect(auth.clustersError).toBe('still down')
    expect(routerReplace).not.toHaveBeenCalled()
  })

  it('ignores a protocol-relative next parameter', async () => {
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({ ok: true, kube_clusters: [], message: "ok", clusters_error: null })
    routeQuery.next = '//evil.com'

    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('#login-password').setValue('secret')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(routerReplace).toHaveBeenCalledWith('/dashboard')
  })

  it('honours a same-origin next path', async () => {
    vi.mocked(authApi.status).mockResolvedValue(teleportStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({ ok: true, kube_clusters: [], message: "ok", clusters_error: null })
    routeQuery.next = '/pods'

    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('#login-password').setValue('secret')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(routerReplace).toHaveBeenCalledWith('/pods')
  })

  // ── credentials plugin: the user brings their own cluster credentials ──
  it('renders a textarea, a checkbox and the hints for the credentials plugin', async () => {
    vi.mocked(authApi.status).mockResolvedValue(credentialsStatus as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    expect(wrapper.find('textarea#login-kubeconfig').exists()).toBe(true)
    expect(wrapper.find('input#login-insecure').attributes('type')).toBe('checkbox')
    expect(wrapper.find('input#login-server').exists()).toBe(true)
    expect(wrapper.find('input#login-bearer_token').attributes('type')).toBe('password')
    // The hint wording belongs to the frontend, like the labels.
    expect(wrapper.text()).toContain('三选一')
  })

  it('sends a pasted kubeconfig verbatim and the TLS checkbox as a string', async () => {
    // The kubeconfig IS the credential: trimming it would rewrite what the
    // user pasted, and the backend writes the bytes it receives.
    vi.mocked(authApi.status).mockResolvedValue(credentialsStatus as any)
    vi.mocked(authApi.login).mockResolvedValue({
      ok: true, kube_clusters: [], message: 'ok', clusters_error: null,
    } as any)
    const auth = useAuthStore()
    await auth.refreshStatus()
    const wrapper = await mountLogin(pinia)

    const yaml = 'apiVersion: v1\nkind: Config\ncontexts: []\n'
    await wrapper.find('#login-user').setValue('alice')
    await wrapper.find('textarea#login-kubeconfig').setValue(yaml)
    await wrapper.find('input#login-insecure').setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(authApi.login).toHaveBeenCalledWith('alice', {
      kubeconfig: yaml,
      server: '',
      bearer_token: '',
      cluster_user: '',
      cluster_password: '',
      insecure: 'true',
    })
  })
})
