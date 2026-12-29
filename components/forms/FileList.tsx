import type { ReactNode } from 'react'
import { Icon } from '@/components/Icon'
import { sizeText } from '@/lib/app/video'

export type FileRow = { id: string; name: string; size_bytes: number }

// Documents on the intake, each downloaded under its own name. `action` is the coach's Remove button.
export function FileList({ ws, files, action }: { ws: string; files: FileRow[]; action?: (f: FileRow) => ReactNode }) {
  return (
    <ul className="filelist">
      {files.map((f) => (
        <li key={f.id}>
          <Icon name="paperclip" size={16} />
          <a href={`/intake-file/${ws}/${f.id}`} download>{f.name}</a>
          <span className="small muted">{sizeText(f.size_bytes)}</span>
          {action?.(f)}
        </li>
      ))}
    </ul>
  )
}
