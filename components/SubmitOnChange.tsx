'use client'
import { useEffect, useRef } from 'react'

// Sends its form as soon as one of the form's drop-downs changes. Without JavaScript the form's own
// Apply button still works, so this is only a shortcut.
export function SubmitOnChange() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const form = ref.current?.closest('form')
    if (!form) return
    const on = (e: Event) => { if (e.target instanceof HTMLSelectElement) form.requestSubmit() }
    form.addEventListener('change', on)
    return () => form.removeEventListener('change', on)
  }, [])
  return <span ref={ref} hidden />
}
