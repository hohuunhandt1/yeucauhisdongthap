<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Check, ChevronLeft, ImagePlus, Lightbulb, ShieldAlert, Trash2, X } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { PRIORITIES, TASK_MODULES, TASK_TYPES, UNITS, normalize, type Priority, type TaskType } from '@/lib/domain'
import { canEdit } from '@/lib/workflow'
import { useProto } from '@/stores/proto'

const store = useProto()
const route = useRoute()
const router = useRouter()
const editing = computed(() => (route.params.id ? store.taskById(String(route.params.id)) : undefined))
const allowed = computed(() => !editing.value || canEdit(editing.value, store.actor))

const form = reactive({
  title: editing.value?.title ?? '',
  type: (editing.value?.type ?? 'PRINT') as TaskType,
  module: editing.value?.module ?? '',
  unitCodes: [...(editing.value?.unitCodes ?? [])],
  priority: (editing.value?.priority ?? 'MEDIUM') as Priority,
  situation: editing.value?.situation ?? '',
  expectation: editing.value?.expectation ?? '',
  menuPath: editing.value?.menuPath ?? '',
  rptCode: editing.value?.rptCode ?? '',
  labels: (editing.value?.labels ?? []).join(', '),
  assignee: '',
})
const touched = ref(false)
const errors = computed(() => ({
  title: form.title.trim().length < 10 ? 'Tiêu đề tối thiểu 10 ký tự, nêu rõ phiếu/báo cáo nào bị gì' : '',
  module: !form.module ? 'Chọn phân hệ' : '',
  unitCodes: !form.unitCodes.length ? 'Chọn ít nhất 1 đơn vị' : '',
  situation: form.situation.trim().length < 10 ? 'Mô tả tình huống phát sinh' : '',
}))
const valid = computed(() => Object.values(errors.value).every((e) => !e))

/** Gợi ý "mẫu này đã từng sửa": tìm task cũ có tiêu đề / RPT code gần giống. */
const similar = computed(() => {
  const words = normalize(form.title).split(/\s+/).filter((w) => w.length > 3)
  if (words.length < 2 && !form.rptCode) return []
  return store.visibleTasks
    .filter((t) => t.id !== editing.value?.id)
    .map((t) => {
      const n = normalize(t.title)
      const score = words.filter((w) => n.includes(w)).length + (form.rptCode && t.rptCode === form.rptCode ? 5 : 0)
      return { t, score }
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.t)
})

const unitQ = ref('')
const unitOptions = computed(() => UNITS.filter((u) => !unitQ.value || normalize(u.name + ' ' + u.short + ' ' + u.aliases.join(' ')).includes(normalize(unitQ.value))))
function toggleUnit(c: string) {
  form.unitCodes = form.unitCodes.includes(c) ? form.unitCodes.filter((x) => x !== c) : [...form.unitCodes, c]
}

/* Ảnh dán Ctrl+V / kéo thả file (bản mẫu: chỉ xem trước trên máy, không tải lên) */
const files = ref<{ name: string; url: string | null; size: number }[]>([])
function addFiles(list: FileList | File[]) {
  for (const f of Array.from(list)) {
    if (f.size > 5 * 1024 * 1024) {
      store.toast(`${f.name} vượt quá 5 MB`, 'error')
      continue
    }
    files.value.push({ name: f.name || 'anh-dan.png', url: f.type.startsWith('image/') ? URL.createObjectURL(f) : null, size: f.size })
  }
}
function onPaste(e: ClipboardEvent) {
  const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
  if (imgs.length) addFiles(imgs)
}
const dragOver = ref(false)
onBeforeUnmount(() => files.value.forEach((f) => f.url && URL.revokeObjectURL(f.url)))

const canSelf = computed(() => store.me.role === 'LEAD' || (store.me.role === 'BA' && store.me.canSelfApprove))
function save(mode: 'draft' | 'submit' | 'self') {
  touched.value = true
  if (mode !== 'draft' && !valid.value) {
    store.toast('Còn thiếu thông tin bắt buộc', 'error')
    return
  }
  if (mode === 'draft' && !form.title.trim()) {
    store.toast('Nhập tiêu đề trước khi lưu nháp', 'error')
    return
  }
  if (mode === 'self' && !form.assignee) {
    store.toast('Chọn DEV thực hiện để tự duyệt', 'error')
    return
  }
  const t = store.saveTask(
    {
      id: editing.value?.id,
      title: form.title.trim(),
      type: form.type,
      module: form.module || 'Khác',
      unitCodes: form.unitCodes,
      priority: form.priority,
      situation: form.situation.trim(),
      expectation: form.expectation.trim(),
      menuPath: form.menuPath.trim(),
      rptCode: form.rptCode.trim(),
      labels: form.labels.split(',').map((s) => s.trim()).filter(Boolean),
      ...(mode === 'self' ? { assignee: form.assignee } : {}),
    },
    mode,
  )
  router.push({ path: '/tasks', query: { task: t.id } })
}
const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`)
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 py-6 sm:px-6" @paste="onPaste">
    <button class="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink" @click="router.back()"><ChevronLeft class="size-4" />Quay lại</button>
    <div class="mb-5 flex flex-wrap items-center gap-3">
      <h1 class="text-xl font-semibold">{{ editing ? `Sửa ${editing.id}` : 'Tạo yêu cầu mới' }}</h1>
      <StatusBadge v-if="editing" :status="editing.status" full />
    </div>

    <div v-if="!allowed" class="card p-8 text-center text-muted">Bạn không được sửa task này ở trạng thái hiện tại.</div>

    <div v-else class="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div class="card space-y-5 p-5 sm:p-6">
        <label class="block">
          <span class="field-label">Tiêu đề <span class="text-red-600">*</span></span>
          <input v-model="form.title" class="input h-10 text-[15px]" placeholder="VD: Phiếu in Giấy ra viện thiếu mã ICD bệnh kèm theo" />
          <span v-if="touched && errors.title" class="mt-1 block text-xs text-red-600">{{ errors.title }}</span>
        </label>

        <div v-if="similar.length" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/40">
          <div class="flex items-center gap-1.5 text-[13px] font-semibold text-amber-900 dark:text-amber-300"><Lightbulb class="size-4" />Mẫu này đã từng có yêu cầu tương tự</div>
          <ul class="mt-1.5 space-y-1 text-[13px]">
            <li v-for="t in similar" :key="t.id" class="flex items-center gap-2">
              <RouterLink :to="{ query: { task: t.id } }" class="font-mono text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">{{ t.id }}</RouterLink>
              <span class="truncate">{{ t.title }}</span><StatusBadge :status="t.status" size="sm" class="ml-auto shrink-0" />
            </li>
          </ul>
        </div>

        <div class="grid gap-4 sm:grid-cols-3">
          <label>
            <span class="field-label">Loại <span class="text-red-600">*</span></span>
            <select v-model="form.type" class="input"><option v-for="[v, l] in TASK_TYPES" :key="v" :value="v">{{ l }}</option></select>
          </label>
          <label>
            <span class="field-label">Phân hệ <span class="text-red-600">*</span></span>
            <select v-model="form.module" class="input"><option value="" disabled>Chọn…</option><option v-for="m in TASK_MODULES" :key="m">{{ m }}</option></select>
            <span v-if="touched && errors.module" class="mt-1 block text-xs text-red-600">{{ errors.module }}</span>
          </label>
          <div>
            <span class="field-label">Ưu tiên</span>
            <div class="grid grid-cols-4 gap-1 rounded-lg bg-surface-2 p-1">
              <button v-for="[v, l] in PRIORITIES" :key="v" type="button" class="rounded-md py-1 text-xs font-medium" :class="form.priority === v ? 'bg-surface shadow-sm' : 'text-muted'" @click="form.priority = v">{{ l }}</button>
            </div>
          </div>
        </div>

        <div>
          <span class="field-label">Đơn vị <span class="text-red-600">*</span> <span class="font-normal text-muted">(chọn nhiều)</span></span>
          <div class="rounded-lg border border-line">
            <div class="flex flex-wrap gap-1.5 border-b border-line p-2">
              <span v-for="c in form.unitCodes" :key="c" class="inline-flex items-center gap-1 rounded-md bg-brand-600 py-0.5 pr-1 pl-2 text-xs font-medium text-white">
                {{ UNITS.find((u) => u.code === c)?.short }}<button type="button" class="rounded hover:bg-white/20" @click="toggleUnit(c)"><X class="size-3.5" /></button>
              </span>
              <input v-model="unitQ" class="min-w-32 flex-1 bg-transparent px-1 text-[13px] outline-none" placeholder="Gõ tên hoặc cách viết tắt (VD: TTYT TNG)…" />
            </div>
            <div class="grid max-h-40 grid-cols-1 overflow-y-auto p-1 sm:grid-cols-2 scroll-thin">
              <button v-for="u in unitOptions" :key="u.code" type="button" class="flex items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-surface-2" @click="toggleUnit(u.code)">
                <span class="flex size-4 shrink-0 items-center justify-center rounded border" :class="form.unitCodes.includes(u.code) ? 'border-brand-600 bg-brand-600 text-white' : 'border-line'"><Check v-if="form.unitCodes.includes(u.code)" class="size-3" /></span>
                <span class="truncate" :title="u.name">{{ u.short }}</span>
              </button>
            </div>
          </div>
          <span v-if="touched && errors.unitCodes" class="mt-1 block text-xs text-red-600">{{ errors.unitCodes }}</span>
        </div>

        <label class="block">
          <span class="field-label">Tình huống phát sinh <span class="text-red-600">*</span></span>
          <textarea v-model="form.situation" rows="4" class="input" placeholder="Ở đơn vị nào, màn hình/phiếu nào, thao tác gì thì gặp lỗi gì…"></textarea>
          <span v-if="touched && errors.situation" class="mt-1 block text-xs text-red-600">{{ errors.situation }}</span>
        </label>
        <label class="block">
          <span class="field-label">Mong muốn</span>
          <textarea v-model="form.expectation" rows="3" class="input" placeholder="Kết quả đúng phải như thế nào, căn cứ văn bản/mẫu nào…"></textarea>
        </label>

        <div class="grid gap-4 sm:grid-cols-2">
          <label><span class="field-label">Đường dẫn menu</span><input v-model="form.menuPath" class="input" placeholder="Nội trú > In ấn > Giấy ra viện" /></label>
          <label><span class="field-label">Mẫu phiếu / RPT code</span><input v-model="form.rptCode" class="input font-mono" placeholder="RPT_123" /></label>
        </div>
        <label class="block"><span class="field-label">Nhãn <span class="font-normal text-muted">(cách nhau dấu phẩy)</span></span><input v-model="form.labels" class="input" placeholder="TT22, Gấp Sở" /></label>

        <div>
          <span class="field-label">Đính kèm</span>
          <label
            class="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-6 text-center text-[13px] transition"
            :class="dragOver ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/40' : 'border-line text-muted hover:border-brand-300'"
            @dragover.prevent="dragOver = true"
            @dragleave="dragOver = false"
            @drop.prevent="dragOver = false; addFiles($event.dataTransfer?.files ?? [])"
          >
            <ImagePlus class="size-6" />
            <span><b class="text-ink">Kéo thả file</b>, bấm để chọn, hoặc <b class="text-ink">dán ảnh Ctrl+V</b> ở bất kỳ đâu trên trang</span>
            <span class="text-xs">Ảnh, PDF, Word, Excel · tối đa 5 MB · ảnh tự nén trước khi tải lên</span>
            <input type="file" multiple class="hidden" @change="addFiles(($event.target as HTMLInputElement).files ?? [])" />
          </label>
          <div class="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            <ShieldAlert class="size-4 shrink-0" />Che họ tên, mã bệnh nhân, CCCD trên ảnh chụp trước khi đính kèm.
          </div>
          <div v-if="files.length" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div v-for="(f, i) in files" :key="i" class="group relative overflow-hidden rounded-lg border border-line">
              <img v-if="f.url" :src="f.url" class="h-24 w-full object-cover" alt="" />
              <div v-else class="flex h-24 items-center justify-center bg-surface-2 text-xs text-muted">{{ f.name.split('.').pop()?.toUpperCase() }}</div>
              <div class="truncate px-2 py-1 text-[11px]">{{ f.name }} · {{ fmtSize(f.size) }}</div>
              <button class="absolute top-1 right-1 rounded-md bg-black/60 p-1 text-white opacity-0 group-hover:opacity-100" @click="files.splice(i, 1)"><Trash2 class="size-3.5" /></button>
            </div>
          </div>
        </div>
      </div>

      <aside class="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div class="card space-y-3 p-5">
          <h3 class="font-semibold">Gửi yêu cầu</h3>
          <template v-if="!editing || editing.status === 'DRAFT' || editing.status === 'NEED_INFO'">
            <UiButton variant="primary" class="w-full" @click="save('submit')">{{ editing?.status === 'NEED_INFO' ? 'Gửi duyệt lại' : 'Gửi Team Lead duyệt' }}</UiButton>
            <template v-if="canSelf && (!editing || editing.status === 'DRAFT')">
              <div class="flex items-center gap-2 text-xs text-muted"><span class="h-px flex-1 bg-line"></span>hoặc<span class="h-px flex-1 bg-line"></span></div>
              <select v-model="form.assignee" class="input"><option value="">Chọn DEV để tự duyệt…</option><option v-for="p in store.activePeople('DEV')" :key="p.id" :value="p.id">{{ p.name }}</option></select>
              <UiButton variant="outline" class="w-full" @click="save('self')">Tự duyệt &amp; giao DEV</UiButton>
            </template>
            <UiButton variant="ghost" class="w-full" @click="save('draft')">Lưu nháp</UiButton>
          </template>
          <UiButton v-else variant="primary" class="w-full" @click="save('draft')">Lưu thay đổi</UiButton>
        </div>
        <div class="card p-5 text-[13px] text-muted">
          <h3 class="mb-2 font-semibold text-ink">Mẹo viết yêu cầu nhanh duyệt</h3>
          <ul class="list-disc space-y-1 pl-4">
            <li>Nêu đúng tên phiếu/báo cáo và đơn vị.</li>
            <li>Dán ảnh chụp lỗi (đã che thông tin bệnh nhân).</li>
            <li>Ghi rõ căn cứ: thông tư, mẫu của Sở, email đơn vị.</li>
          </ul>
        </div>
      </aside>
    </div>
  </div>
</template>
