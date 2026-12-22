import { requireMotionAdmin } from '@/lib/app/motion-data'

export const dynamic = 'force-dynamic'

// Staff-only pages (platform admins). Kept outside every workspace and its navigation.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireMotionAdmin()
  return <main className="admin">{children}</main>
}
