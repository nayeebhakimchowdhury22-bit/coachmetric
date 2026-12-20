'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Icon } from '@/components/Icon'
import { usableWorkout } from '../workout-link'

// Shown only when a workout is in progress on this device; the logger's typed sets are untouched by browsing.
export function BackToWorkout({ ws }: { ws: string }) {
  const [sid, setSid] = useState<string | null>(null)
  useEffect(() => { setSid(usableWorkout(ws)) }, [ws])
  if (!sid) return null
  return <Link className="mlib-back" href={`/c/${ws}/train?session=${sid}`}><Icon name="arrowLeft" size={16} /> Back to your workout</Link>
}
