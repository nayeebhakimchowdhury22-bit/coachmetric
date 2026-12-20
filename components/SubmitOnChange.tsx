'use client'
import { useEffect, useRef } from 'react'

// Sends its form as soon as one of the form's drop-downs changes (and the search box on Enter), so the
// form's Apply button is hidden once this runs. Without JavaScript that button still shows and works.
export function SubmitOnChange() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const form = ref.current?.closest('form')
    if (!form) return
    form.dataset.auto = ''
    const on = (e: Event) => { if (e.target instanceof HTMLSelectElement) form.requestSubmit() }
    form.addEventListener('change', on)
    return () => { form.removeEventListener('change', on); delete form.dataset.auto }
  }, [])
  return <span ref={ref} hidden />
}
