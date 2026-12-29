// Documents a coach attaches to the intake: limits and names, shared by the uploader, the actions and the email job.
// The database checks the same limits again (migration 0052).
export const INTAKE_BUCKET = 'intake-files'
export const INTAKE_MAX_FILES = 5
export const INTAKE_MAX_BYTES = 10 * 1024 * 1024
export const INTAKE_TOTAL_BYTES = 15 * 1024 * 1024

// By the file's ending, not what the browser says: Windows reports CSVs as Excel files, for one.
const TYPES: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', csv: 'text/csv', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
}
export const INTAKE_ACCEPT = Object.keys(TYPES).map((x) => `.${x}`).join(',')
export const fileType = (name: string): string | null => TYPES[/\.([a-z]+)$/i.exec(name.trim())?.[1]?.toLowerCase() ?? ''] ?? null

// A name that is safe in an email and on any computer, keeping its ending.
export function cleanName(name: string): string {
  const s = name.replace(/[\u0000-\u001f\u007f-\u009f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
  const dot = s.lastIndexOf('.')
  return dot > 0 && s.length > 120 ? s.slice(0, 120 - (s.length - dot)).trimEnd() + s.slice(dot) : s
}

export function fileProblem(f: { name: string; size: number }, have: { size: number }[]): string | null {
  if (!fileType(f.name)) return `${f.name} isn't a kind of file you can attach. Use PDF, Word, Excel, PowerPoint, text or an image.`
  if (!f.size) return `${f.name} is empty.`
  if (f.size > INTAKE_MAX_BYTES) return `${f.name} is over 10 MB. Make it smaller and try again.`
  if (have.length >= INTAKE_MAX_FILES) return 'You can attach up to 5 documents. Remove one first.'
  if (have.reduce((n, x) => n + x.size, 0) + f.size > INTAKE_TOTAL_BYTES) return 'Together the documents can be up to 15 MB, so the email arrives. Remove one or use a smaller file.'
  return null
}
