'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// J opens the next check-in waiting for a reply and K the previous one, like the list shortcuts.
// Ignored while typing, in a dialog, with a modifier, or just after G (the go-to shortcut).
export function ReviewKeys({ next, prev }: { next: string | null; prev: string | null }) {
  const router = useRouter()
  useEffect(() => {
    let g = 0
    let gone = false // a key already sent us on; wait for that page rather than act on this one's links
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      if (k === 'g' && !e.shiftKey) { g = Date.now(); return }
      if (g && Date.now() - g < 1500) { g = 0; return }
      const to = k === 'j' ? next : k === 'k' ? prev : null
      if (!to || gone) return
      e.preventDefault()
      gone = true
      router.push(to)
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [next, prev, router])
  return null
}
