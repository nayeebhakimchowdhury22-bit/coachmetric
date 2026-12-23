import { env } from '@/lib/env'
import { guestEvent, icsFile, readDiaryToken } from '@/lib/demo/calendar'

export const dynamic = 'force-dynamic'

// The calendar file for a booked demo. The link is signed (lib/demo/calendar.ts) and holds only the time.
export function GET(request: Request) {
  const e = env(), start = readDiaryToken(new URL(request.url).searchParams.get('t'), e.CRON_SECRET)
  if (!start) return new Response('This link doesn’t work.', { status: 404 })
  return new Response(icsFile(guestEvent(start, e.DEMO_MEETING_URL)), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="coachmetric-demo.ics"', 'Cache-Control': 'no-store' },
  })
}
