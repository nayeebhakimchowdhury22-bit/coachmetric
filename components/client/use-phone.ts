'use client'
import { useSyncExternalStore } from 'react'

// The client portal's phone layout applies below 768px, the same breakpoint as the CSS.
const Q = '(max-width: 767px)'
const subscribe = (fn: () => void) => { const m = window.matchMedia(Q); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn) }

// null on the server and during hydration, when the width isn't known: both layouts are in the HTML then and CSS
// shows the right one (.ph-only / .dk-only). Straight afterwards only the matching one stays mounted, so a page
// never holds two live forms, repeated ids or a second save handler.
export const usePhone = (): boolean | null => useSyncExternalStore<boolean | null>(subscribe, () => window.matchMedia(Q).matches, () => null)
