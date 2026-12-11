<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { Plus, Star, Trash2, Pencil, AlertTriangle } from '@lucide/vue'
import { aiApi } from '@/api/endpoints'
import { useResource } from '@/composables/useResource'
import PageHeader from '@/components/common/PageHeader.vue'
import StatusChip from '@/components/common/StatusChip.vue'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import LoadingState from '@/components/common/LoadingState.vue'
import ErrorState from '@/components/common/ErrorState.vue'
import PermissionDenied from '@/components/common/PermissionDenied.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import AIProviderForm from '@/components/ai/AIProviderForm.vue'
import type { AIProviderOut, AIProviderIn } from '@/api/types'

const { t } = useI18n()

// Ponytail: 把 load() + onMounted 替换成 useResource,模板只读 `providers.length`
// → 用 computed 派生,避免每次 reactive 触发时全数组铺平。
const dialogOpen = ref(false)
const editing = ref<(Partial<AIProviderIn> & { id?: number }) | undefined>()

// ponytail: 删除确认从原生 confirm() 升级为内联 Dialog，与全站设计语言一致 (Audit §10.1)
const deleteConfirm = ref<{ id: number; name: string } | null>(null)
const deleting = ref(false)

const { data: _raw, loading, error, errorStatus, errorPermission, reload: load } = useResource<AIProviderOut[]>(
  () => aiApi.listProviders(),
)
const providers = computed(() => _raw.value ?? [])

/**
 * 没权限管理模型（403）。
 *
 * 列表区靠它换成 `PermissionDenied`，页头的「添加」也靠它不渲染 ——
 * 同一个事实，一个名字。
 */
const permissionDenied = computed(() => errorStatus.value === 403)

function openCreate() {
  editing.value = undefined
  dialogOpen.value = true
}

function openEdit(p: AIProviderOut) {
  editing.value = {
    id: p.id, name: p.name, provider: p.provider, model: p.model,
    api_base: p.api_base, temperature: p.temperature, max_tokens: p.max_tokens,
    is_default: p.is_default, enabled: p.enabled,
  }
  dialogOpen.value = true
}

/**
 * The backend sends a sentence for most failures, but an OBJECT for the
 * permission denial — printing an object gives the reader "[object Object]".
 */
function errorMessage(e: any): string {
  const detail = e?.response?.data?.detail
  if (typeof detail === 'string') return detail
  if (detail?.message) return detail.message
  return t('toast.providerActionFailed')
}

async function save(data: AIProviderIn) {
  try {
    if (editing.value?.id) {
      await aiApi.updateProvider(editing.value.id, data)
    } else {
      await aiApi.addProvider(data)
    }
    toast.success(t('toast.providerSaved', { name: data.name }))
    await load()
  } catch (e: any) {
    // The dialog closes on submit, so a rejected save used to vanish:
    // no toast, no change, no explanation.
    toast.error(errorMessage(e))
  }
}

function requestRemove(p: AIProviderOut) {
  deleteConfirm.value = { id: p.id, name: p.name }
}

async function confirmRemove() {
  // The dialog can be dismissed (Esc, the X, a click on the overlay) while
  // the request is in flight — and the parent then clears deleteConfirm.
  // Read the target NOW: after the await it may be gone, and a delete that
  // actually succeeded would be reported as a failure.
  const target = deleteConfirm.value
  if (!target) return
  deleting.value = true
  try {
    await aiApi.deleteProvider(target.id)
    toast.success(t('toast.providerDeleted', { name: target.name }))
    await load()  // simplest correct path; refetch from server
  } catch (e: any) {
    toast.error(errorMessage(e))
  } finally {
    deleting.value = false
    deleteConfirm.value = null
  }
}

async function setDefault(p: AIProviderOut) {
  try {
    await aiApi.setDefault(p.id)
    toast.success(t('toast.providerDefault', { name: p.name }))
    await load()
  } catch (e: any) {
    toast.error(e?.response?.data?.detail ?? t('toast.providerActionFailed'))
  }
}
</script>

<template>
  <PageHeader :title="t('route.ai')" :subtitle="t('ai.subtitle')">
    <!--
      403 时不渲染「添加」。

      实测：把 ai.manage 裁掉之后，页面正文正确换成「没有权限查看 AI 模型设置」
      （没有重试按钮），而右上角那枚「Add provider」仍然是实的、可点的 ——
      一个明确没权限的人看到了一个可用的创建入口，点了会打开一张他提交不了
      的表单。

      `permissionDenied` 就是正文那个判断，同一个事实；这里只是让页头的
      动作跟着它走，而不是两处各说一套。
    -->
    <template v-if="!permissionDenied" #actions>
      <Button size="sm" @click="openCreate">
        <Plus :size="14" :stroke-width="1.75" class="mr-1" />
        {{ t('ai.addTitle') }}
      </Button>
    </template>
    <template v-if="!permissionDenied" #extra>
      <p class="text-xs text-muted-foreground">
        {{ t('ai.oneEnabledHint') }}
      </p>
    </template>
  </PageHeader>

  <LoadingState v-if="loading && providers.length === 0" />
  <!-- 权限不足：不给「重试」——重试不会授予权限。 -->
  <PermissionDenied
    v-else-if="permissionDenied"
    :permission="errorPermission"
    :subject="t('ai.subject')"
  />
  <ErrorState v-else-if="error" :message="error" @retry="load" />
  <EmptyState
    v-else-if="providers.length === 0"
    :title="t('ai.emptyTitle')"
    :description="t('ai.emptyDescription')"
  />

  <div v-else class="space-y-3">
    <Card v-for="p in providers" :key="p.id" class="p-0">
      <CardContent class="p-4">
        <!--
          ponytail: 一行说完。凭据和动作原来另起一行（mt-3），于是这张卡
          高 96px，上半行有内容、下半行只有两枚图标悬在右边 —— 读起来像
          卡片没写完。凭据 + 动作合成一组一起靠右：宽屏一行，窄屏整组换行
          仍然靠右，不会出现「左边一行字、右边一行孤零零的图标」。
        -->
        <div class="flex flex-wrap items-center gap-3">
          <StatusChip
            v-if="p.enabled"
            tone="success"
            size="sm"
            :label="t('ai.enabled')"
          />
          <span
            v-if="p.is_default"
            class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-xs font-semibold bg-foreground text-background"
          >
            <Star :size="12" :stroke-width="1.75" fill="currentColor" />
            {{ t('ai.isDefault') }}
          </span>
          <span class="font-mono text-sm font-semibold">{{ p.name }}</span>
          <span class="text-xs px-1.5 py-0.5 rounded-sm bg-muted text-muted-foreground font-mono">{{ p.provider }}</span>
          <span class="text-xs text-muted-foreground font-mono">{{ p.model }}</span>
          <div class="ml-auto flex items-center gap-1">
            <span class="mr-2 text-xs text-muted-foreground font-mono">{{ p.api_key_masked }}</span>
            <Button v-if="!p.is_default" variant="ghost" size="sm" @click="setDefault(p)">
              {{ t('ai.setDefault') }}
            </Button>
            <Button variant="ghost" size="sm" @click="openEdit(p)" :aria-label="t('ai.edit')">
              <Pencil :size="12" :stroke-width="1.75" />
            </Button>
            <Button variant="ghost" size="sm" @click="requestRemove(p)" :aria-label="t('ai.delete')">
              <Trash2 :size="12" :stroke-width="1.75" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  </div>

  <AIProviderForm v-model:open="dialogOpen" :initial="editing" @save="save" />

  <!-- 删除确认（reka Dialog：自带焦点陷阱 / Esc / 遮罩关闭） -->
  <Dialog
    :open="!!deleteConfirm"
    @update:open="(v) => { if (!v) deleteConfirm = null }"
  >
    <DialogContent class="sm:max-w-sm">
      <DialogTitle class="flex items-start gap-3">
        <span class="inline-flex items-center justify-center size-9 rounded-md shrink-0 bg-error/10 text-error">
          <AlertTriangle :size="16" :stroke-width="1.75" aria-hidden="true" />
        </span>
        {{ t('ai.deleteTitle') }}
      </DialogTitle>
      <i18n-t keypath="ai.deleteDescription" tag="p" class="text-sm text-muted-foreground">
        <template #name>
          <span class="font-mono text-foreground">{{ deleteConfirm?.name }}</span>
        </template>
      </i18n-t>
      <div class="mt-3 flex justify-end gap-2">
        <Button variant="outline" size="sm" :disabled="deleting" @click="deleteConfirm = null">
          {{ t('ai.cancel') }}
        </Button>
        <Button variant="destructive" size="sm" :disabled="deleting" @click="confirmRemove">
          <Trash2 :size="14" :stroke-width="1.75" class="mr-1" />
          {{ deleting ? t('ai.deleting') : t('ai.delete') }}
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
