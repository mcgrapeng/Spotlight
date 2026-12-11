<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { KeyRound, LogIn, Loader2, RefreshCw, Server } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import AppSelect from '@/components/ui/AppSelect.vue'
import LogoMark from '@/components/common/LogoMark.vue'
import ThemeToggle from '@/components/common/ThemeToggle.vue'
import LocaleSwitcher from '@/i18n/LocaleSwitcher.vue'
import { useAuthStore } from '@/stores/auth'
import type { ProviderField } from '@/api/endpoints'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const { t, te } = useI18n()

const username = ref('')
// One reactive bag per field, named by f.name — empty string default so the
// final payload `fields` is always shaped exactly like the provider wants.
const fieldValues = reactive<Record<string, string>>({})
const cluster = ref('')

const availableClusters = computed(() => auth.pendingClusters)
const fields = computed<ProviderField[]>(() => auth.status?.provider?.fields ?? [])

/**
 * Open deployment (no auth plugin, nothing required): anyone may enter.
 * The bearer-only copy below belongs to token deployments and would lie
 * here, so offer the way in instead of a dead-end card.
 */
const openDeployment = computed(
  () => auth.status?.auth_required === false
    && availableClusters.value.length === 0
    && fields.value.length === 0,
)

/**
 * The label of a provider field.
 *
 * The backend sends one (the auth plugin's own wording — the built-in
 * plugins wrote it in Chinese, so an English login screen showed
 * 「MFA 一次性码」). The field NAME is the stable machine-readable part,
 * so the frontend owns the wording: its own translation when it has one,
 * the backend's otherwise — which keeps third-party plugins working.
 */
function fieldLabel(f: ProviderField): string {
  const key = `login.field.${f.name}`
  return te(key) ? t(key) : f.label
}

/** Same rule as the label: the frontend owns the wording when it has one. */
function fieldHint(f: ProviderField): string {
  const key = `login.fieldHint.${f.name}`
  if (te(key)) return t(key)
  return f.hint ?? ''
}

function inputTypeFor(f: ProviderField): string {
  if (f.type === 'password') return 'password'
  // 'otp' and 'text' both render as <input type="text">; the difference is
  // picked up by inputmode/autocomplete attrs below.
  return 'text'
}

function autoCompleteFor(f: ProviderField): string {
  if (f.type === 'password') return 'current-password'
  if (f.type === 'otp') return 'one-time-code'
  return 'off'
}

function clearForm() {
  username.value = ''
  for (const f of fields.value) fieldValues[f.name] = ''
  cluster.value = ''
}

function redirectAfterLogin() {
  // `next` is attacker-controlled (it comes from the URL). Only a same-origin
  // absolute path is allowed: a protocol-relative "//evil.com" survives
  // vue-router's resolver and pushState sends the browser to that origin,
  // right after a real, successful login, which makes for convincing phishing.
  // The lookahead also rejects backslashes because the WHATWG URL parser
  // treats "\" as "/" in a path — "/\evil.com" resolves cross-origin too.
  // It fails closed either way (pushState throws), but there is no reason to
  // lean on the throw.
  const raw = route.query.next
  const next = typeof raw === 'string' && /^\/(?![/\\])/.test(raw) ? raw : '/dashboard'
  router.replace(next)
}

async function submitAuth() {
  if (!username.value.trim() || auth.busy) return
  // Snapshot only the fields the provider asked for — empty strings are
  // intentional so optional fields like `otp` arrive as `""`, not undefined.
  // A textarea is the exception: its content is a document (a kubeconfig), and
  // trimming it would rewrite what the user pasted.
  const payload: Record<string, string> = {}
  for (const f of fields.value) {
    const raw = fieldValues[f.name] ?? ''
    payload[f.name] = f.type === 'textarea' ? raw : raw.trim()
  }
  const r = await auth.login(username.value.trim(), payload)
  if (!r) return
  if (r.clusters_error) {
    // We do not know what this account can reach. Continuing would land the
    // user on the server's own kubeconfig — the admin cluster — while they
    // believe they are looking at their own. Stay here and let them retry.
    return
  }
  if (r.kube_clusters.length === 0) {
    // Token plugin or Teleport genuinely returning zero clusters — straight in.
    clearForm()
    redirectAfterLogin()
    return
  }
  if (r.kube_clusters.length === 1) {
    const ok = await auth.chooseCluster(r.kube_clusters[0])
    if (ok) {
      clearForm()
      redirectAfterLogin()
    }
  }
  // else: render the cluster-picker form (v-if on availableClusters.length > 1)
}

async function submitPick() {
  if (!cluster.value || auth.busy) return
  const ok = await auth.chooseCluster(cluster.value.trim())
  if (ok) {
    clearForm()
    redirectAfterLogin()
  }
}

/** Re-query the cluster list after a failed enumeration. On success fall
 *  through to the normal post-login handling. */
async function onRetryClusters() {
  const ok = await auth.retryClusters()
  if (!ok) return
  if (availableClusters.value.length === 0) {
    clearForm()
    redirectAfterLogin()
    return
  }
  if (availableClusters.value.length === 1) {
    const picked = await auth.chooseCluster(availableClusters.value[0])
    if (picked) {
      clearForm()
      redirectAfterLogin()
    }
  }
  // else: the picker renders on the next tick.
}
</script>

<template>
  <div class="min-h-dvh flex flex-col items-center justify-center px-4 py-8">
    <Card class="w-full max-w-sm p-0 overflow-hidden">
      <CardContent class="p-8">
        <div class="text-center mb-6">
          <div
            class="inline-flex h-12 w-12 rounded-card items-center justify-center mb-3 text-foreground"
            aria-hidden="true"
          >
            <LogoMark :size="36" />
          </div>
          <h1 class="text-2xl font-bold tracking-tight">Culprit</h1>
          <p class="text-sm text-muted-foreground mt-1">{{ t('nav.tagline') }}</p>
          <p
            v-if="auth.status?.session?.username"
            class="mt-2 text-xs text-muted-foreground font-mono break-all"
          >
            {{ auth.status.session.username }}
          </p>
        </div>

        <!-- Open deployment: nothing to log in with, and the app lets the
             reader straight in. -->
        <div v-if="openDeployment" class="space-y-3">
          <p class="text-sm text-muted-foreground">{{ t('login.openHint') }}</p>
          <Button class="w-full" @click="router.push('/dashboard')">
            {{ t('login.openEnter') }}
            <LogIn :size="14" class="ml-1.5" />
          </Button>
        </div>

        <!-- Step 1: plugin auth. Empty `fields` means the server accepts an
             API_TOKEN but has no login plugin — nothing to type here. -->
        <div v-else-if="availableClusters.length === 0 && fields.length === 0" class="space-y-3">
          <p class="text-sm text-muted-foreground">{{ t('login.bearerOnly') }}</p>
          <p class="text-xs text-muted-foreground font-mono break-all bg-muted/40 border border-border rounded-md px-3 py-2">
            Authorization: Bearer &lt;API_TOKEN&gt;
          </p>
        </div>

        <!-- Cluster enumeration failed. We do not know what this account can reach,
             and proceeding would silently show the server's own kubeconfig,
             so offer a retry instead of letting them walk in there.

             This must come BEFORE the credential form: enumeration failure also
             yields zero clusters, so a later branch would match first and the
             login form would swallow it — the user would be invited to log in
             again, which is exactly the loop that looks like a wrong password. -->
        <div v-else-if="auth.clustersError" class="space-y-3">
          <p class="text-sm text-error" role="alert">{{ auth.clustersError }}</p>
          <p class="text-xs text-muted-foreground">{{ t('login.clustersUnavailableHint') }}</p>
          <Button
            class="w-full"
            :loading="auth.busy"
            @click="onRetryClusters"
          >
            <template #icon>
              <RefreshCw :size="14" :stroke-width="1.75" />
            </template>
            {{ t('login.retryClusters') }}
          </Button>
        </div>

        <form
          v-else-if="availableClusters.length === 0"
          class="space-y-3"
          @submit.prevent="submitAuth"
        >
          <div>
            <label class="text-sm font-medium mb-1.5 block" for="login-user">
              {{ t('login.username') }}
            </label>
            <Input
              id="login-user"
              v-model="username"
              type="text"
              autocomplete="username"
              :placeholder="t('login.usernamePlaceholder')"
              :disabled="auth.busy"
              required
            />
          </div>

          <!-- Dynamic fields driven by provider.fields — token plugin shows
               ONE token field, teleport shows password + optional otp, the
               credentials plugin shows a kubeconfig textarea plus the
               API-Server alternatives and a TLS checkbox. -->
          <div v-for="f in fields" :key="f.name">
            <!-- A checkbox carries its own label; a label above it would say
                 the same thing twice. -->
            <template v-if="f.type === 'checkbox'">
              <label class="flex items-center gap-2 text-sm" :for="`login-${f.name}`">
                <input
                  :id="`login-${f.name}`"
                  v-model="fieldValues[f.name]"
                  type="checkbox"
                  true-value="true"
                  false-value=""
                  class="h-4 w-4 rounded-sm border-input accent-foreground"
                  :disabled="auth.busy"
                >
                <span>{{ fieldLabel(f) }}</span>
                <span
                  v-if="!f.required"
                  class="text-xs font-normal text-muted-foreground"
                >{{ t('login.optional') }}</span>
              </label>
              <p v-if="fieldHint(f)" class="text-xs text-muted-foreground mt-1">
                {{ fieldHint(f) }}
              </p>
            </template>

            <template v-else>
              <label class="text-sm font-medium mb-1.5 block" :for="`login-${f.name}`">
                {{ fieldLabel(f) }}
                <span
                  v-if="!f.required"
                  class="text-xs font-normal text-muted-foreground ml-1"
                >{{ t('login.optional') }}</span>
              </label>
              <p v-if="fieldHint(f)" class="text-xs text-muted-foreground mb-1.5">
                {{ fieldHint(f) }}
              </p>

              <textarea
                v-if="f.type === 'textarea'"
                :id="`login-${f.name}`"
                v-model="fieldValues[f.name]"
                rows="7"
                spellcheck="false"
                class="flex w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs leading-relaxed ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="auth.busy"
              />

              <div v-else :class="f.type === 'otp' ? 'relative' : ''">
                <KeyRound
                  v-if="f.type === 'otp'"
                  :size="14"
                  :stroke-width="1.75"
                  class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  :id="`login-${f.name}`"
                  v-model="fieldValues[f.name]"
                  :type="inputTypeFor(f)"
                  :inputmode="f.type === 'otp' ? 'numeric' : undefined"
                  :autocomplete="autoCompleteFor(f)"
                  :pattern="f.type === 'otp' ? '[0-9]*' : undefined"
                  :maxlength="f.type === 'otp' ? 9 : undefined"
                  :class="f.type === 'otp' ? 'pl-8' : ''"
                  :disabled="auth.busy"
                  :required="f.required"
                  :placeholder="f.type === 'otp' ? t('login.otpPlaceholder') : ''"
                />
              </div>
            </template>
          </div>

          <p v-if="auth.error" class="text-sm text-error" role="alert">
            {{ auth.error }}
          </p>
          <Button type="submit" class="w-full" :loading="auth.busy">
            <template #icon>
              <LogIn :size="14" :stroke-width="1.75" />
            </template>
            {{ auth.busy ? t('login.submitting') : t('login.submit') }}
          </Button>
        </form>

        <!-- Step 2: pick a kube cluster -->
        <form
          v-else-if="availableClusters.length > 0"
          class="space-y-3"
          @submit.prevent="submitPick"
        >
          <i18n-t
            keypath="login.verifiedAs"
            tag="div"
            class="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          >
            <template #user>
              <span class="font-mono">{{ auth.status?.session?.username ?? auth.status?.provider?.id ?? 'plugin' }}</span>
            </template>
          </i18n-t>
          <div>
            <label class="text-sm font-medium mb-1.5 block" for="login-cluster">
              {{ t('login.clusterLabel') }}
              <span class="text-xs font-normal text-muted-foreground ml-1">
                {{ t('login.clusterCount', { count: availableClusters.length }) }}
              </span>
            </label>
            <AppSelect
              id="login-cluster"
              v-model="cluster"
              :options="availableClusters.map((c) => ({ value: c, label: c }))"
              :disabled="auth.busy"
              :placeholder="t('login.clusterPlaceholder')"
              :leading-icon="Server"
              class="w-full"
            />
          </div>
          <p v-if="auth.error" class="text-sm text-error" role="alert">
            {{ auth.error }}
          </p>
          <Button type="submit" class="w-full" :loading="auth.busy" :disabled="!cluster">
            <template #icon>
              <LogIn :size="14" :stroke-width="1.75" />
            </template>
            {{ auth.busy ? t('login.connecting') : t('login.connect') }}
          </Button>
          <button
            type="button"
            class="text-xs text-muted-foreground hover:text-foreground"
            :disabled="auth.busy"
            @click="auth.logout(); clearForm()"
          >
            {{ t('login.relogin') }}
          </button>
        </form>
      </CardContent>
    </Card>

    <!--
      偏好（主题 / 语言）。

      这一页现在不套应用外壳（见 App.vue 的 `isBareRoute`），而偏好原来只住在
      侧栏底部和设置页 —— 于是未登录的读者在这张页面上一个都改不了。界面语言
      跟随浏览器，所以读不懂当前语言的人恰恰是最需要切换器的那一个，而它不
      在他看得见的任何地方。

      放在卡片**下面**，不是卡片里：它们不属于登录这件事，也不该在一张窄卡里
      和凭据字段抢位置。
    -->
    <div class="mt-6 flex items-center gap-2">
      <ThemeToggle />
      <LocaleSwitcher />
    </div>
  </div>
</template>
