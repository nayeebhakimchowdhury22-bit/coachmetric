import { toCsv } from '@/lib/import/csv'

// A starter file with invented people. Columns are exactly the ones the import accepts.
export function GET() {
  const body = toCsv([['name', 'email'], ['Sam Example', 'sam@example.com'], ['Jo Example', 'jo@example.com']])
  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="coachmetric-client-list.csv"',
      'cache-control': 'no-store',
    },
  })
}
