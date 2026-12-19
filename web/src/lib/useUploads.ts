/** Hàng đợi tải file lên Google Drive cho 1 task: kiểm tra → nén ảnh → tải từng file, có tiến trình. */
import { ref } from 'vue'
import { uploadAttachment } from '@/api/tasks'
import { compressImage, fileProblem } from '@/lib/files'

export interface UploadItem {
  key: number
  name: string
  size: number
  pct: number
  state: 'waiting' | 'uploading' | 'done' | 'error'
  error?: string
  preview: string | null
  file: File
  /** Mã file sau khi tải lên xong. */
  id?: number
}

let seq = 0

export function useUploads(maxMb = 10) {
  const items = ref<UploadItem[]>([])

  /** Thêm file vào hàng chờ; trả về danh sách lỗi (file sai loại / quá lớn). */
  async function add(list: FileList | File[]): Promise<string[]> {
    const errors: string[] = []
    for (const raw of Array.from(list)) {
      const named = raw.name ? raw : new File([raw], 'image.png', { type: raw.type })
      const problem = fileProblem(named.name, named.type, named.size, Infinity)
      if (problem) {
        errors.push(problem)
        continue
      }
      const file = await compressImage(named)
      const again = fileProblem(file.name, file.type, file.size, maxMb)
      if (again) {
        errors.push(again)
        continue
      }
      items.value.push({
        key: ++seq, name: file.name, size: file.size, pct: 0, state: 'waiting', file,
        preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      })
    }
    return errors
  }

  function remove(key: number) {
    const it = items.value.find((x) => x.key === key)
    if (it?.preview) URL.revokeObjectURL(it.preview)
    items.value = items.value.filter((x) => x.key !== key)
  }

  /** Tải lần lượt các file đang chờ (hoặc lỗi) lên task. Trả số file lỗi. */
  async function uploadAll(taskId: string, onEach?: () => void): Promise<number> {
    let failed = 0
    for (const it of items.value.filter((x) => x.state === 'waiting' || x.state === 'error')) {
      it.state = 'uploading'
      it.pct = 0
      it.error = undefined
      try {
        it.id = (await uploadAttachment(taskId, it.file, (p) => (it.pct = p))).id
        it.state = 'done'
        onEach?.()
      } catch (e) {
        it.state = 'error'
        it.error = (e as Error).message
        failed++
      }
    }
    return failed
  }

  function clearDone() {
    for (const it of items.value.filter((x) => x.state === 'done')) remove(it.key)
  }
  function dispose() {
    items.value.forEach((x) => x.preview && URL.revokeObjectURL(x.preview))
    items.value = []
  }

  return { items, add, remove, uploadAll, clearDone, dispose }
}
