'use client'
import { useEffect } from 'react'

// Ctrl+K (Cmd+K on a Mac) jumps to the "Find a client" box, wherever you are.
export function SearchShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const box = document.querySelector<HTMLInputElement>('.navsearch input')
        if (box && box.offsetParent !== null) { e.preventDefault(); box.focus(); box.select() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return null
}
