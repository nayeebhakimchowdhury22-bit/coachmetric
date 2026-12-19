import type { Metadata, Viewport } from 'next'
import { connection } from 'next/server'
import { Inter, Plus_Jakarta_Sans } from 'next/font/google'
import './globals.css'

// Self-hosted at build time (served from our own domain, so the CSP's font-src 'self' holds).
const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' })
const display = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-display', weight: ['600', '700', '800'], display: 'swap' })

export const metadata: Metadata = {
  title: 'CoachMetric',
  robots: { index: false, follow: false },
  icons: { icon: '/favicon.svg', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'CoachMetric', statusBarStyle: 'default' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#047857' }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render every page per request so each one carries that request's CSP nonce.
  await connection()
  return (
    <html lang="en-GB" className={`${sans.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  )
}
