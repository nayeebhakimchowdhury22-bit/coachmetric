'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { usableWorkout } from '@/app/c/[ws]/train/library/workout-link'

export type Hero = { kind: 'start' | 'feedback' | 'checkin' | 'rest' | 'done' | 'next' | 'none'; eyebrow: string; title: string; sub: string; href: string | null; cta: string | null; icon: IconName }

// Home's one dominant action, chosen on the server from the plan, check-ins and feedback. A workout left half-logged
// on this phone outranks everything (it lives only on the device), so the card checks for one when it appears.
export function HeroAction({ ws, hero, sessions }: { ws: string; hero: Hero; sessions: Record<string, string> }) {
  const [resume, setResume] = useState<string | null>(null)
  useEffect(() => { const s = usableWorkout(ws); setResume(s && sessions[s] ? s : null) }, [ws, sessions])
  const h: Hero = resume
    ? { kind: 'start', eyebrow: 'Workout in progress', title: sessions[resume]!, sub: 'Your sets are saved on this phone. Pick up where you left off.', href: `/c/${ws}/train?session=${resume}`, cta: 'Resume workout', icon: 'dumbbell' }
    : hero
  return (
    <section className={`hero hero-${h.kind}`} aria-labelledby="hero-t">
      <span className="hero-icon" aria-hidden="true"><Icon name={h.icon} size={22} /></span>
      <div className="hero-text">
        <span className="hero-eyebrow">{h.eyebrow}</span>
        <h2 id="hero-t">{h.title}</h2>
        <p>{h.sub}</p>
      </div>
      {h.href && h.cta ? <Link className="btn hero-go" href={h.href}>{h.cta}<Icon name="arrowRight" size={18} /></Link> : null}
    </section>
  )
}
