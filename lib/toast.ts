// Small confirmation messages ("Saved", "Invitation copied"). Client-side only.
// toast() shows one now; toastAfterNav() shows one on the next page, for actions that redirect.
export type ToastTone = 'ok' | 'bad'
export const TOAST_EVENT = 'cm-toast'
const NEXT = 'cm-toast-next'

export function toast(text: string, tone: ToastTone = 'ok') {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { text, tone } }))
}

export function toastAfterNav(text: string, tone: ToastTone = 'ok') {
  try { sessionStorage.setItem(NEXT, JSON.stringify({ text, tone })) } catch { /* private mode: no toast */ }
}

export function takePendingToast(): { text: string; tone: ToastTone } | null {
  try {
    const v = sessionStorage.getItem(NEXT)
    if (!v) return null
    sessionStorage.removeItem(NEXT)
    const p = JSON.parse(v)
    return typeof p?.text === 'string' ? { text: p.text.slice(0, 160), tone: p.tone === 'bad' ? 'bad' : 'ok' } : null
  } catch { return null }
}
