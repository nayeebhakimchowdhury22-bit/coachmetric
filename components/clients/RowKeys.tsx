'use client'
import { useEffect } from 'react'

// List keyboard shortcuts: J and K move between rows, Enter opens the row (the browser follows the
// focused link), and P opens the row's preview when it has one. While a preview is open, J and K move it
// to the next or previous client. Ignored while typing or in a dialog.
export function RowKeys({ within }: { within: string }) {
  useEffect(() => {
    let g = 0 // G then a letter is the app's go-to shortcut, so a letter just after G is left to it
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      if (k === 'g' && !e.shiftKey) { g = Date.now(); return }
      if (g && Date.now() - g < 1500) { g = 0; return }
      if (k !== 'j' && k !== 'k' && k !== 'p') return
      // With a preview open, J and K step through the same filtered list inside the preview.
      const drawer = document.querySelector('.drawer')
      if (drawer && k !== 'p') {
        const to = drawer.querySelector<HTMLElement>(k === 'j' ? '[data-pvnext]' : '[data-pvprev]')
        if (to) { to.click(); e.preventDefault() }
        return
      }
      const root = document.querySelector(within)
      if (!root) return
      const rows = [...root.querySelectorAll<HTMLElement>('[data-row]')]
      if (!rows.length) return
      const cur = rows.findIndex((r) => r.contains(document.activeElement))
      if (k === 'p') {
        if (cur < 0) return
        rows[cur]!.querySelector<HTMLElement>('[data-preview]')?.click()
        e.preventDefault()
        return
      }
      const next = k === 'j' ? Math.min(rows.length - 1, cur + 1) : Math.max(0, cur < 0 ? 0 : cur - 1)
      const link = rows[next]!.querySelector<HTMLElement>('[data-primary]')
      link?.focus()
      link?.scrollIntoView({ block: 'nearest' })
      e.preventDefault()
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [within])
  return null
}
