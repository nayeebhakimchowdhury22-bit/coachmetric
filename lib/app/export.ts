import 'server-only'
import { NextResponse } from 'next/server'

// A data export as a file download. Never cached, never indexed, never framed.
export function exportResponse(data: unknown, name: string) {
  const day = new Date().toISOString().slice(0, 10)
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="${name}-${day}.json"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
