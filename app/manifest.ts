import type { MetadataRoute } from 'next'

// Lets people add CoachMetric to their home screen and open it like an app. No offline mode and no
// push: the app still needs a connection, and notifications are waiting for review.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CoachMetric',
    short_name: 'CoachMetric',
    description: 'Weekly check-ins, training and progress with your coach.',
    start_url: '/home',
    scope: '/',
    display: 'standalone',
    background_color: '#f4f7f5',
    theme_color: '#047857',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
