'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setNutrition } from '@/app/actions/settings'

// Turns nutrition on or off for the coach and every client. Nothing is deleted: turning it back on brings it all back.
export function NutritionSwitch({ ws, initial }: { ws: string; initial: boolean }) {
  const router = useRouter()
  const [on, setOn] = useState(initial)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const change = (next: boolean) => {
    setOn(next); setMsg(null)
    start(async () => {
      const r = await setNutrition(ws, next).catch(() => ({ ok: false as const, error: "We couldn't save that. Check your connection and try again." }))
      if (!r.ok) { setOn(!next); setMsg(r.error); return }
      setMsg(next ? 'Nutrition is on for you and your clients.' : 'Nutrition is off. Clients no longer see it.')
      router.refresh()
    })
  }
  return (
    <div className="nswitch">
      <label className="switchrow">
        <span><strong>Nutrition for my clients</strong><span className="small muted">Meal plans, food logging and MyFitnessPal, here and in every client’s portal. Turning it off hides them and keeps everything already saved.</span></span>
        <input type="checkbox" role="switch" checked={on} disabled={pending} onChange={(e) => change(e.target.checked)} aria-label="Nutrition for my clients" />
      </label>
      <p role="status" aria-live="polite" className="small">{msg}</p>
    </div>
  )
}
