// Which build is live. Open pages compare it with their own (components/NewVersion.tsx). Nothing private: a commit id.
export const dynamic = 'force-dynamic'
export const GET = () => Response.json({ build: process.env.APP_BUILD }, { headers: { 'Cache-Control': 'no-store' } })
