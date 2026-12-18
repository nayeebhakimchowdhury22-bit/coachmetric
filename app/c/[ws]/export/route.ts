import { NextResponse } from 'next/server'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { exportResponse } from '@/lib/app/export'

// The signed-in client's own data in this workspace. The database decides whose data it is.
export async function GET(_req: Request, { params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params
  if (!z.uuid().safeParse(ws).success) return new NextResponse(null, { status: 404 })
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('export_my_data', { ws })
  if (error?.message?.includes('rate_limited')) return new NextResponse('Too many downloads. Please try again in an hour.', { status: 429, headers: { 'cache-control': 'no-store' } })
  if (error || !data) return new NextResponse(null, { status: 404, headers: { 'cache-control': 'no-store' } })
  return exportResponse(data, 'my-coachmetric-data')
}
