'use client'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Icon } from '../Icon'
import { TOAST_EVENT, takePendingToast, type ToastTone } from '@/lib/toast'

type T = { id: number; text: string; tone: ToastTone }
let seq = 0

// One polite live region for confirmations. Each message stays four seconds, or until closed.
export function Toaster() {
  const [items, setItems] = useState<T[]>([])
  const path = usePathname()
  useEffect(() => {
    const add = (text: string, tone: ToastTone) => {
      const id = ++seq
      setItems((xs) => [...xs.slice(-2), { id, text, tone }])
      window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4000)
    }
    const on = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.text) add(String(d.text), d.tone === 'bad' ? 'bad' : 'ok') }
    window.addEventListener(TOAST_EVENT, on)
    const pending = takePendingToast()
    if (pending) add(pending.text, pending.tone)
    return () => window.removeEventListener(TOAST_EVENT, on)
  }, [path])
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          <Icon name={t.tone === 'bad' ? 'alert' : 'checkCircle'} size={16} />
          <span>{t.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}><Icon name="x" size={14} /></button>
        </div>
      ))}
    </div>
  )
}
