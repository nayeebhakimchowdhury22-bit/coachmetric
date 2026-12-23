import type { Metadata, Viewport } from 'next'
import { connection } from 'next/server'
import { Inter } from 'next/font/google'
import './globals.css'
import './ds.css'
import './look.css'
import './motion.css'
import './exercise.css'
import './programmes.css'
import { cookies } from 'next/headers'
import { NewVersion } from '@/components/NewVersion'

// Inter is the only typeface. Self-hosted at build time (served from our own domain, so the CSP's font-src 'self' holds).
const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' })

export const metadata: Metadata = {
  title: 'CoachMetric',
  robots: { index: false, follow: false },
  icons: { icon: '/favicon.svg', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'CoachMetric', statusBarStyle: 'default' },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: [{ media: '(prefers-color-scheme: light)', color: '#fafafa' }, { media: '(prefers-color-scheme: dark)', color: '#09090b' }] }

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render every page per request so each one carries that request's CSP nonce.
  await connection()
  // Light, dark or follow the device (the default). Chosen in the account menu; read here so the first paint is right.
  const theme = (await cookies()).get('cm-theme')?.value
  const scheme = theme === 'light' || theme === 'dark' ? theme : undefined
  return (
    <html lang="en-GB" className={sans.variable} style={scheme ? { colorScheme: scheme } : undefined} data-theme={scheme}>
      <body>{children}<NewVersion build={process.env.APP_BUILD ?? ''} /></body>
    </html>
  )
}
