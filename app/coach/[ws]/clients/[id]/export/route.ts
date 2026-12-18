import { NextResponse } from 'next/server'
import { z } from 'zod'
import { userClient } from '@/lib/supabase/server'
import { exportResponse } from '@/lib/app/export'

// One client's record, for the business owner (with a second factor, checked in the database).
export async function GET(_req: Request, { params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params
  if (!z.uuid().safeParse(ws).success || !z.uuid().safeParse(id).success) return new NextResponse(null, { status: 404 })
  const supabase = await userClient()
  const { data, error } = await supabase.rpc('export_client_data', { client: id })
  if (error?.message?.includes('rate_limited')) return new NextResponse('Too many downloads. Please try again in an hour.', { status: 429, headers: { 'cache-control': 'no-store' } })
  if (error || !data) return new NextResponse(null, { status: 404, headers: { 'cache-control': 'no-store' } })
  return exportResponse(data, 'client-data')
}
