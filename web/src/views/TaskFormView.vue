<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { Check, ChevronLeft, ImagePlus, Loader2, RotateCw, ShieldAlert, Trash2, X } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { PRIORITIES, TASK_MODULES, TASK_TYPES, UNITS, normalize, type Priority, type TaskType } from '@/lib/domain'
import { fmtSize } from '@/lib/files'
import { useUploads } from '@/lib/useUploads'
import { ApiError, driveStatus, getTask, saveTask, type TaskFull } from '@/api/tasks'
import { supabase } from '@/lib/supabase'
import { useProto } from '@/stores/proto'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'

const store = useProto() // thông báo nổi
const auth = useAuth()
const people = usePeople()
const route = useRoute()
const router = useRouter()
const qc = useQueryClient()
const editId = computed(() => (route.params.id ? String(route.params.id).toUpperCase() : ''))
const isDev = computed(() => auth.profile?.role === 'DEV')

/* ---------- Tải task khi sửa ---------- */
const loaded = ref<TaskFull | null>(null)
const loading = ref(false)
const loadError = ref('')
const canEdit = ref(true)

interface FormState {
  title: string
  type: TaskType
  module: string
  unitCodes: string[]
  priority: Priority
  description: string
  expectation: string
  menuPath: string
  rptCode: string
  labels: string
  dueDate: string
  assignee: string
  templateId: string
}
const blank = (): FormState => ({
  title: '', type: isDev.value ? 'BUG' : 'PRINT', module: '', unitCodes: [], priority: 'MEDIUM', description: '', expectation: '',
  menuPath: '', rptCode: '', labels: '', dueDate: '', assignee: '', templateId: '',
})
const form = reactive<FormState>(blank())
const snapshot = ref(JSON.stringify(form))
const dirty = computed(() => JSON.stringify(form) !== snapshot.value || uploads.items.value.some((x) => x.state !== 'done'))

function fill(t: TaskFull) {
  Object.assign(form, {
    title: t.title, type: t.type, module: t.module ?? '', unitCodes: [...t.unit_codes], priority: t.priority, description: t.description,
    expectation: t.expectation, menuPath: t.menu_path, rptCode: t.rpt_code, labels: t.labels.join(', '), dueDate: t.due_date ?? '',
    assignee: t.assignee ?? '', templateId: t.template_id ? String(t.template_id) : '',
  } satisfies FormState)
  snapshot.value = JSON.stringify(form)
  loaded.value = t
}
async function load() {
  if (!editId.value) {
    Object.assign(form, blank())
    snapshot.value = JSON.stringify(form)
    loaded.value = null
    return
  }
  loading.value = true
  loadError.value = ''
  try {
    const d = await getTask(editId.value)
    if (!d) throw new ApiError('NOT_FOUND', `Không tìm thấy task ${editId.value} hoặc bạn không có quyền xem.`)
    canEdit.value = d.perms.edit
    fill(d.task)
  } catch (e) {
    loadError.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
watch(editId, load, { immediate: true })

/* ---------- Mẫu phiếu ---------- */
interface Template { id: number; name: string; type: string | null; module: string | null; rpt_code: string | null; units_applied: string[]; note: string | null }
const templates = useQuery({
  queryKey: ['templates'],
  queryFn: async () => {
    const { data } = await supabase!.from('templates').select('id,name,type,module,rpt_code,units_applied,note').order('name')
    return (data ?? []) as Template[]
  },
  staleTime: 5 * 60_000,
})
function applyTemplate(idStr: string) {
  form.templateId = idStr
  const t = templates.data.value?.find((x) => String(x.id) === idStr)
  if (!t) return
  if (t.type && !isDev.value) form.type = t.type as TaskType
  if (t.module) form.module = t.module
  if (t.rpt_code) form.rptCode = t.rpt_code
  if (!form.unitCodes.length && t.units_applied.length) form.unitCodes = [...t.units_applied]
}

/* ---------- Kiểm tra ---------- */
const touched = ref(false)
const serverError = ref('')
const conflict = ref(false)
const errors = computed(() => ({
  title: !form.title.trim() ? 'Nhập tiêu đề' : form.title.trim().length < 10 ? 'Tiêu đề tối thiểu 10 ký tự, nêu rõ phiếu/báo cáo nào bị gì' : form.title.length > 300 ? 'Tối đa 300 ký tự' : '',
  module: !form.module ? 'Chọn phân hệ' : '',
  unitCodes: !form.unitCodes.length ? 'Chọn ít nhất 1 đơn vị' : '',
  description: form.description.trim().length < 10 ? 'Mô tả tình huống phát sinh (tối thiểu 10 ký tự)' : '',
}))
const valid = computed(() => Object.values(errors.value).every((e) => !e))

const unitQ = ref('')
const unitOptions = computed(() => UNITS.filter((u) => !unitQ.value || normalize(u.name + ' ' + u.short + ' ' + u.code + ' ' + u.aliases.join(' ')).includes(normalize(unitQ.value))))
function toggleUnit(c: string) {
  form.unitCodes = form.unitCodes.includes(c) ? form.unitCodes.filter((x) => x !== c) : [...form.unitCodes, c]
}
function onUnitEnter() {
  if (unitOptions.value.length === 1) {
    toggleUnit(unitOptions.value[0].code)
    unitQ.value = ''
  }
}

/* ---------- File đính kèm (tải lên sau khi lưu task) ---------- */
const uploads = useUploads()
const drive = useQuery({ queryKey: ['drive-status'], queryFn: driveStatus, staleTime: 60_000 })
const canAttach = computed(() => !!drive.data.value?.connected)
const dragOver = ref(false)
async function addFiles(list: FileList | File[]) {
  if (!canAttach.value) return store.toast('Team Lead chưa kết nối Google Drive nên chưa đính kèm file được.', 'error')
  const errs = await uploads.add(list)
  errs.forEach((e) => store.toast(e, 'error'))
}
function onPaste(e: ClipboardEvent) {
  const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
  if (imgs.length) {
    e.preventDefault()
    addFiles(imgs)
  }
}
onBeforeUnmount(() => uploads.dispose())

/* ---------- Lưu ---------- */
const saving = ref(false)
const devs = computed(() => people.active('DEV'))
async function save() {
  touched.value = true
  serverError.value = ''
  conflict.value = false
  if (!valid.value) {
    store.toast('Còn thiếu thông tin bắt buộc', 'error')
    return
  }
  saving.value = true
  try {
    const p: Record<string, unknown> = {
      title: form.title.trim(), description: form.description.trim(), expectation: form.expectation.trim(), type: form.type,
      module: form.module, unit_codes: form.unitCodes, priority: form.priority, menu_path: form.menuPath.trim(), rpt_code: form.rptCode.trim(),
      labels: form.labels.split(',').map((s) => s.trim()).filter(Boolean), due_date: form.dueDate || null, template_id: form.templateId || null,
    }
    if (!isDev.value) p.assignee = form.assignee || null
    if (loaded.value) {
      p.id = loaded.value.id
      p.version = loaded.value.version
    }
    const t = await saveTask(p)
    snapshot.value = JSON.stringify(form)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    qc.invalidateQueries({ queryKey: ['task', t.id] })
    if (uploads.items.value.length) {
      const failed = await uploads.uploadAll(t.id)
      if (failed) store.toast(`${failed} file chưa tải lên được, mở task để thử lại.`, 'error')
    }
    store.toast(loaded.value ? `Đã lưu ${t.id}` : `Đã tạo ${t.id} (nháp)`)
    saved = true
    router.push({ path: '/tasks', query: { task: t.id } })
  } catch (e) {
    const err = e as ApiError
    serverError.value = err.message
    conflict.value = err.code === 'CONFLICT'
  } finally {
    saving.value = false
  }
}
async function reloadLatest() {
  conflict.value = false
  serverError.value = ''
  await load()
  store.toast('Đã tải bản mới nhất; nhập lại phần bạn vừa sửa', 'info')
}

/* ---------- Rời trang khi chưa lưu ---------- */
let saved = false
onBeforeRouteLeave(() => saved || !dirty.value || confirm('Bạn có thay đổi chưa lưu. Rời trang và bỏ thay đổi?'))
const beforeUnload = (e: BeforeUnloadEvent) => {
  if (dirty.value && !saved) e.preventDefault()
}
window.addEventListener('beforeunload', beforeUnload)
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

const typeOptions = computed(() => (isDev.value ? TASK_TYPES.filter(([v]) => v === 'BUG') : TASK_TYPES))
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 py-6 sm:px-6" @paste="onPaste">
    <button class="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink" @click="router.back()"><ChevronLeft class="size-4" />Quay lại</button>
    <div class="mb-5 flex flex-wrap items-center gap-3">
      <h1 class="text-xl font-semibold">{{ editId ? `Sửa ${editId}` : 'Tạo yêu cầu mới' }}</h1>
      <StatusBadge v-if="loaded" :status="loaded.status" full />
    </div>

    <div v-if="loading" class="card flex items-center justify-center p-10 text-muted"><Loader2 class="mr-2 size-5 animate-spin" />Đang tải…</div>
    <div v-else-if="loadError" class="card space-y-3 p-8 text-center"><p class="text-muted">{{ loadError }}</p><UiButton size="sm" @click="load"><RotateCw />Thử lại</UiButton></div>
    <div v-else-if="!canEdit" class="card p-8 text-center text-muted">Bạn không được sửa task này ở trạng thái hiện tại.</div>

    <div v-else class="grid gap-6 lg:grid-cols-[1fr_300px]">
      <form class="card space-y-5 p-5 sm:p-6" novalidate @submit.prevent="save">
        <label v-if="templates.data.value?.length" class="block">
          <span class="field-label">Mẫu phiếu <span class="font-normal text-muted">(điền sẵn loại, phân hệ, RPT code)</span></span>
          <select class="input" :value="form.templateId" @change="applyTemplate(($event.target as HTMLSelectElement).value)">
            <option value="">Không dùng mẫu</option>
            <option v-for="t in templates.data.value" :key="t.id" :value="String(t.id)">{{ t.name }}</option>
          </select>
        </label>

        <label class="block">
          <span class="field-label">Tiêu đề <span class="text-red-600">*</span></span>
          <input v-model="form.title" maxlength="300" class="input h-10 text-[15px]" :class="touched && errors.title && 'border-red-400'" placeholder="VD: Phiếu in Giấy ra viện thiếu mã ICD bệnh kèm theo" />
          <span v-if="touched && errors.title" class="mt-1 block text-xs text-red-600">{{ errors.title }}</span>
        </label>

        <div class="grid gap-4 sm:grid-cols-3">
          <label>
            <span class="field-label">Loại <span class="text-red-600">*</span></span>
            <select v-model="form.type" class="input" :disabled="isDev"><option v-for="[v, l] in typeOptions" :key="v" :value="v">{{ l }}</option></select>
          </label>
          <label>
            <span class="field-label">Phân hệ <span class="text-red-600">*</span></span>
            <select v-model="form.module" class="input" :class="touched && errors.module && 'border-red-400'"><option value="" disabled>Chọn…</option><option v-for="m in TASK_MODULES" :key="m">{{ m }}</option></select>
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
          <div class="rounded-lg border" :class="touched && errors.unitCodes ? 'border-red-400' : 'border-line'">
            <div class="flex flex-wrap gap-1.5 border-b border-line p-2">
              <span v-for="c in form.unitCodes" :key="c" class="inline-flex items-center gap-1 rounded-md bg-brand-600 py-0.5 pr-1 pl-2 text-xs font-medium text-white">
                {{ UNITS.find((u) => u.code === c)?.short ?? c }}<button type="button" class="rounded hover:bg-white/20" :aria-label="`Bỏ ${c}`" @click="toggleUnit(c)"><X class="size-3.5" /></button>
              </span>
              <input v-model="unitQ" class="min-w-32 flex-1 bg-transparent px-1 text-[13px] outline-none" placeholder="Gõ tên hoặc cách viết tắt (VD: TTYT TNG)…" @keydown.enter.prevent="onUnitEnter" />
            </div>
            <div class="grid max-h-40 grid-cols-1 overflow-y-auto p-1 sm:grid-cols-2 scroll-thin">
              <button v-for="u in unitOptions" :key="u.code" type="button" class="flex items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-surface-2" @click="toggleUnit(u.code)">
                <span class="flex size-4 shrink-0 items-center justify-center rounded border" :class="form.unitCodes.includes(u.code) ? 'border-brand-600 bg-brand-600 text-white' : 'border-line'"><Check v-if="form.unitCodes.includes(u.code)" class="size-3" /></span>
                <span class="truncate" :title="u.name">{{ u.short }}</span>
              </button>
              <p v-if="!unitOptions.length" class="px-2 py-1 text-[13px] text-muted">Không có đơn vị khớp.</p>
            </div>
          </div>
          <span v-if="touched && errors.unitCodes" class="mt-1 block text-xs text-red-600">{{ errors.unitCodes }}</span>
        </div>

        <label class="block">
          <span class="field-label">Tình huống phát sinh <span class="text-red-600">*</span></span>
          <textarea v-model="form.description" rows="5" maxlength="20000" class="input" :class="touched && errors.description && 'border-red-400'" placeholder="Ở đơn vị nào, màn hình/phiếu nào, thao tác gì thì gặp lỗi gì…"></textarea>
          <span v-if="touched && errors.description" class="mt-1 block text-xs text-red-600">{{ errors.description }}</span>
        </label>
        <label class="block">
          <span class="field-label">Mong muốn</span>
          <textarea v-model="form.expectation" rows="3" maxlength="20000" class="input" placeholder="Kết quả đúng phải như thế nào, căn cứ văn bản/mẫu nào…"></textarea>
        </label>

        <div class="grid gap-4 sm:grid-cols-2">
          <label><span class="field-label">Đường dẫn menu</span><input v-model="form.menuPath" maxlength="500" class="input" placeholder="Nội trú > In ấn > Giấy ra viện" /></label>
          <label><span class="field-label">Mẫu phiếu / RPT code</span><input v-model="form.rptCode" maxlength="300" class="input font-mono" placeholder="RPT_123" /></label>
          <label><span class="field-label">Nhãn <span class="font-normal text-muted">(cách nhau dấu phẩy)</span></span><input v-model="form.labels" class="input" placeholder="TT22, Gấp Sở" /></label>
          <label><span class="field-label">Hạn mong muốn</span><input v-model="form.dueDate" type="date" class="input" /></label>
        </div>

        <div>
          <span class="field-label">Đính kèm</span>
          <div v-if="drive.data.value && !canAttach" class="rounded-lg border border-dashed border-line px-4 py-4 text-center text-[13px] text-muted">
            Chưa đính kèm được file: Team Lead chưa kết nối Google Drive.
          </div>
          <label
            v-else
            class="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-6 text-center text-[13px] transition"
            :class="dragOver ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/40' : 'border-line text-muted hover:border-brand-300'"
            @dragover.prevent="dragOver = true"
            @dragleave="dragOver = false"
            @drop.prevent="dragOver = false; addFiles($event.dataTransfer?.files ?? [])"
          >
            <ImagePlus class="size-6" />
            <span><b class="text-ink">Kéo thả file</b>, bấm để chọn, hoặc <b class="text-ink">dán ảnh Ctrl+V</b> ở bất kỳ đâu trên trang</span>
            <span class="text-xs">Ảnh, PDF, Word, Excel, TXT · tối đa 10 MB · ảnh tự nén · tải lên khi bấm Lưu</span>
            <input type="file" multiple class="hidden" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" @change="addFiles(($event.target as HTMLInputElement).files ?? []); ($event.target as HTMLInputElement).value = ''" />
          </label>
          <div class="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            <ShieldAlert class="size-4 shrink-0" />Che họ tên, mã bệnh nhân, CCCD trên ảnh chụp trước khi đính kèm.
          </div>
          <div v-if="uploads.items.value.length" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div v-for="f in uploads.items.value" :key="f.key" class="group relative overflow-hidden rounded-lg border border-line">
              <img v-if="f.preview" :src="f.preview" class="h-24 w-full object-cover" alt="" />
              <div v-else class="flex h-24 items-center justify-center bg-surface-2 text-xs text-muted">{{ f.name.split('.').pop()?.toUpperCase() }}</div>
              <div class="truncate px-2 py-1 text-[11px]">{{ f.name }} · {{ fmtSize(f.size) }}</div>
              <div v-if="f.state === 'uploading'" class="absolute inset-x-0 bottom-0 h-1 bg-brand-600" :style="{ width: f.pct + '%' }"></div>
              <div v-if="f.state === 'error'" class="px-2 pb-1 text-[11px] text-red-600">{{ f.error }}</div>
              <button v-if="f.state !== 'uploading'" type="button" class="absolute top-1 right-1 rounded-md bg-black/60 p-1 text-white opacity-0 group-hover:opacity-100" aria-label="Bỏ file" @click="uploads.remove(f.key)"><Trash2 class="size-3.5" /></button>
            </div>
          </div>
        </div>
      </form>

      <aside class="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div class="card space-y-3 p-5">
          <h3 class="font-semibold">{{ loaded ? 'Lưu thay đổi' : 'Lưu yêu cầu' }}</h3>
          <label v-if="!isDev && (!loaded || ['DRAFT', 'PENDING_APPROVAL', 'NEED_INFO'].includes(loaded.status) || auth.profile?.role === 'LEAD')" class="block">
            <span class="field-label">DEV thực hiện <span class="font-normal text-muted">(không bắt buộc)</span></span>
            <select v-model="form.assignee" class="input">
              <option value="">Chưa chọn</option>
              <option v-for="p in devs" :key="p.id" :value="p.id">{{ p.name || p.email }}</option>
            </select>
          </label>
          <div v-if="serverError" class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            {{ serverError }}
            <button v-if="conflict" type="button" class="mt-1.5 block font-medium underline" @click="reloadLatest">Tải bản mới nhất</button>
          </div>
          <UiButton variant="primary" class="w-full" :disabled="saving" @click="save"><Loader2 v-if="saving" class="animate-spin" />{{ loaded ? 'Lưu thay đổi' : 'Lưu nháp' }}</UiButton>
          <p v-if="!loaded || loaded.status === 'DRAFT'" class="text-xs text-muted">Task mới được lưu ở trạng thái Nháp. Nút "Gửi Team Lead duyệt" và "Tự duyệt" có ở Tuần 4.</p>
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
