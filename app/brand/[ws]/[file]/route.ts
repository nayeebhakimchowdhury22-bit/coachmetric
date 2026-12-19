import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { env } from '@/lib/env'
import { brandAssetPath, parseAssetFile } from '@/lib/app/logo-check'
import { DEFAULT_BRAND } from '@/lib/app/brand'

// Coach logos and app icons, plus the Home Screen manifest for a workspace's client app.
// Signed-out requests are fine: a phone fetches the manifest and icons without the session cookie, and
// email apps load the logo the same way. The database hands back an image only for the live fingerprint.
const anon = () => {
  const e = env()
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
}
const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } })
const locked = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-site' }

export async function GET(_req: Request, { params }: { params: Promise<{ ws: string; file: string }> }) {
  const { ws, file } = await params
  if (!z.uuid().safeParse(ws).success) return notFound()

  if (file === 'manifest.webmanifest') {
    const { data, error } = await anon().rpc('brand_card', { ws })
    const card = (data as { name: string; brand_color: string; logo_version: string | null }[] | null)?.[0]
    if (error || !card) return notFound()
    const v = card.logo_version
    const icons = v
      ? [{ src: brandAssetPath(ws, v, '192'), sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: brandAssetPath(ws, v, '512'), sizes: '512x512', type: 'image/png', purpose: 'any' }]
      : [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }]
    const manifest = {
      id: `/c/${ws}`, name: card.name, short_name: card.name.slice(0, 24), start_url: `/c/${ws}`, scope: `/c/${ws}`,
      display: 'standalone', background_color: '#ffffff', theme_color: /^#[0-9a-f]{6}$/.test(card.brand_color) ? card.brand_color : DEFAULT_BRAND, icons,
    }
    return new Response(JSON.stringify(manifest), { headers: { ...locked, 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=300' } })
  }

  const asset = parseAssetFile(file)
  if (!asset) return notFound()
  const { data, error } = await anon().rpc('brand_asset', { ws, p_version: asset.version, p_kind: asset.kind })
  if (error || typeof data !== 'string' || !data) return notFound()
  const bytes = Buffer.from(data, 'base64')
  // The database stores PNGs only; check once more before saying so.
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return notFound()
  return new Response(new Uint8Array(bytes), {
    headers: { ...locked, 'Content-Type': 'image/png', 'Content-Length': String(bytes.length), 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Disposition': 'inline' },
  })
}
