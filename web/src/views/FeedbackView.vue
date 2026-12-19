<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { MessageSquarePlus } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import FeedbackDialog from '@/components/app/FeedbackDialog.vue'
import { FEEDBACK_KINDS, FEEDBACK_STATUS, listFeedback, replyFeedback, type FeedbackRow, type FeedbackStatus } from '@/api/admin'
import { timeAgo } from '@/lib/format'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'

/** Góp ý: người dùng xem góp ý của mình và câu trả lời; Team Lead xem tất cả, đổi trạng thái, trả lời. */
const auth = useAuth()
const ui = useUi()
const router = useRouter()
const qc = useQueryClient()
const lead = computed(() => auth.isLead)
const scope = ref<'all' | 'mine'>(lead.value ? 'all' : 'mine')
const status = ref<'' | FeedbackStatus>('')
const q = useQuery({
  queryKey: computed(() => ['feedback', scope.value]),
  queryFn: () => listFeedback(scope.value === 'mine' ? auth.profile?.id ?? null : null),
  enabled: computed(() => !!auth.profile),
})
const rows = computed(() => (q.data.value ?? []).filter((f) => !status.value || f.status === status.value))
const counts = computed(() => Object.fromEntries(FEEDBACK_STATUS.map(([k]) => [k, (q.data.value ?? []).filter((f) => f.status === k).length])))
const KIND = Object.fromEntries(FEEDBACK_KINDS)
const STATUS = Object.fromEntries(FEEDBACK_STATUS)
const TONE: Record<FeedbackStatus, string> = {
  NEW: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-300',
  DOING: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300',
  DONE: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300',
  WONTFIX: 'bg-surface-2 text-muted',
}
const compose = ref(false)

/* Trả lời (Team Lead) */
const editing = ref<number | null>(null)
const draft = reactive({ status: 'DONE' as FeedbackStatus, reply: '' })
const busy = ref(false)
function startReply(f: FeedbackRow) {
  editing.value = f.id
  Object.assign(draft, { status: f.status === 'NEW' ? 'DONE' : f.status, reply: '' })
}
async function send(f: FeedbackRow, onlyStatus?: FeedbackStatus) {
  busy.value = true
  try {
    await replyFeedback(f.id, onlyStatus ?? draft.status, onlyStatus ? undefined : draft.reply)
    ui.toast(onlyStatus || !draft.reply.trim() ? 'Đã đổi trạng thái' : 'Đã trả lời, người gửi nhận được thông báo')
    editing.value = null
    await qc.invalidateQueries({ queryKey: ['feedback'] })
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="mr-2 text-xl font-semibold">Góp ý / báo lỗi</h1>
      <div v-if="lead" class="flex rounded-lg border border-line p-0.5 text-[13px]">
        <button v-for="[k, l] in [['all', 'Tất cả'], ['mine', 'Của tôi']] as const" :key="k" class="rounded-md px-3 py-1 font-medium" :class="scope === k ? 'bg-brand-600 text-white' : 'text-muted hover:text-ink'" @click="scope = k">{{ l }}</button>
      </div>
      <UiButton size="sm" variant="primary" class="ml-auto" @click="compose = true"><MessageSquarePlus />Gửi góp ý</UiButton>
    </div>
    <div class="flex flex-wrap gap-1 text-[13px]">
      <button class="rounded-md px-2.5 py-1" :class="!status ? 'bg-surface-2 font-medium' : 'text-muted hover:bg-surface-2'" @click="status = ''">Tất cả ({{ q.data.value?.length ?? 0 }})</button>
      <button v-for="[k, l] in FEEDBACK_STATUS" :key="k" class="rounded-md px-2.5 py-1" :class="status === k ? 'bg-surface-2 font-medium' : 'text-muted hover:bg-surface-2'" @click="status = k">{{ l }} ({{ counts[k] }})</button>
    </div>

    <ul class="space-y-3">
      <li v-for="f in rows" :key="f.id" class="card p-4 text-[13px]">
        <div class="flex flex-wrap items-center gap-2">
          <UserAvatar v-if="f.user_id" :id="f.user_id" with-name />
          <span class="rounded bg-surface-2 px-1.5 py-0.5 text-xs">{{ KIND[f.kind] }}</span>
          <span class="rounded px-1.5 py-0.5 text-xs font-medium" :class="TONE[f.status]">{{ STATUS[f.status] }}</span>
          <span class="text-xs text-muted">#{{ f.id }} · {{ timeAgo(f.created_at) }}</span>
          <button v-if="f.task_id" class="font-mono text-xs text-brand-700 hover:underline dark:text-brand-300" @click="router.push({ query: { task: f.task_id } })">{{ f.task_id }}</button>
          <span v-if="f.page" class="truncate font-mono text-xs text-muted" :title="f.page">{{ f.page }}</span>
        </div>
        <p class="mt-2 whitespace-pre-wrap">{{ f.body }}</p>
        <div v-if="f.reply" class="mt-3 rounded-lg border-l-2 border-brand-500 bg-brand-50/60 px-3 py-2 dark:bg-brand-950/30">
          <div class="mb-0.5 text-xs text-muted">Trả lời<template v-if="f.replied_at"> · {{ timeAgo(f.replied_at) }}</template></div>
          <p class="whitespace-pre-wrap">{{ f.reply }}</p>
        </div>
        <template v-if="lead">
          <div v-if="editing === f.id" class="mt-3 space-y-2">
            <textarea v-model="draft.reply" rows="3" maxlength="5000" class="input" placeholder="Trả lời người gửi (để trống nếu chỉ đổi trạng thái)" />
            <div class="flex flex-wrap items-center gap-2">
              <select v-model="draft.status" class="input h-8 w-40"><option v-for="[k, l] in FEEDBACK_STATUS" :key="k" :value="k">{{ l }}</option></select>
              <UiButton size="sm" variant="primary" :disabled="busy" @click="send(f)">Lưu</UiButton>
              <UiButton size="sm" variant="ghost" @click="editing = null">Hủy</UiButton>
            </div>
          </div>
          <div v-else class="mt-3 flex flex-wrap gap-2">
            <UiButton size="sm" @click="startReply(f)">Trả lời</UiButton>
            <UiButton v-if="f.status === 'NEW'" size="sm" variant="ghost" :disabled="busy" @click="send(f, 'DOING')">Đang xử lý</UiButton>
          </div>
        </template>
      </li>
      <li v-if="!rows.length" class="card p-10 text-center text-[13px] text-muted">{{ q.isPending.value ? 'Đang tải…' : 'Chưa có góp ý nào.' }}</li>
    </ul>
    <FeedbackDialog v-model:open="compose" />
  </div>
</template>
