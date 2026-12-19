/** File đính kèm: kiểm tra loại / dung lượng và nén ảnh trước khi tải lên Google Drive. */

export const ALLOWED_MIME: Record<string, string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPG',
  'image/gif': 'GIF',
  'image/webp': 'WEBP',
  'application/pdf': 'PDF',
  'text/plain': 'TXT',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/vnd.ms-excel': 'Excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
}
const EXT_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf',
  txt: 'text/plain', doc: 'application/msword', xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export const DEFAULT_MAX_MB = 10
/** Ảnh nhỏ hơn mức này giữ nguyên, không nén. */
export const COMPRESS_MIN_BYTES = 300 * 1024
export const MAX_EDGE = 1600

/** Loại file thật: theo trình duyệt báo, thiếu thì đoán theo đuôi file. */
export function mimeOf(name: string, type: string): string {
  if (type && ALLOWED_MIME[type]) return type
  const ext = name.toLowerCase().split('.').pop() ?? ''
  return EXT_MIME[ext] ?? type ?? ''
}

/** Trả '' nếu hợp lệ, ngược lại là câu báo lỗi tiếng Việt. */
export function fileProblem(name: string, type: string, size: number, maxMb = DEFAULT_MAX_MB): string {
  const mime = mimeOf(name, type)
  if (!ALLOWED_MIME[mime]) return `${name}: chỉ đính kèm được ảnh (PNG, JPG, GIF, WEBP), PDF, Word, Excel hoặc TXT.`
  if (size <= 0) return `${name}: file rỗng.`
  if (size > maxMb * 1024 * 1024) return `${name}: vượt quá ${maxMb} MB.`
  return ''
}

/** Có nên nén ảnh này không (GIF động và ảnh đã nhỏ giữ nguyên). */
export function shouldCompress(type: string, size: number) {
  return ['image/png', 'image/jpeg', 'image/webp'].includes(type) && size >= COMPRESS_MIN_BYTES
}

/** Kích thước sau khi thu nhỏ: cạnh dài tối đa maxEdge, giữ tỷ lệ, không phóng to. */
export function fitSize(w: number, h: number, maxEdge = MAX_EDGE) {
  const long = Math.max(w, h)
  if (long <= maxEdge) return { w, h }
  const k = maxEdge / long
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

/** Đổi tên file khi nén sang WebP: anh.png → anh.webp; ảnh dán không tên → anh-dan-<giờ>.webp. */
export function webpName(name: string, now = new Date()) {
  const base = name && name !== 'image.png' ? name.replace(/\.[^.]+$/, '') : `anh-dan-${now.toISOString().slice(0, 19).replace(/[-:T]/g, '')}`
  return `${base}.webp`
}

/** Nén ảnh trên trình duyệt (WebP, chất lượng 0,8). Nén ra lớn hơn bản gốc thì giữ bản gốc. */
export async function compressImage(file: File): Promise<File> {
  if (!shouldCompress(file.type, file.size)) return file
  try {
    const bmp = await createImageBitmap(file)
    const { w, h } = fitSize(bmp.width, bmp.height)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.8))
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file
    return new File([blob], webpName(file.name), { type: 'image/webp' })
  } catch {
    return file
  }
}

export function fmtSize(n: number | null | undefined) {
  if (!n) return ''
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}
