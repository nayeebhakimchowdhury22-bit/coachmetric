// What an invitation email says and how it looks, as plain data. The email HTML and the Settings preview
// are both built from this, so the preview shows exactly what would be sent. No health data, no client details.

import { brandTheme, DEFAULT_BRAND, readable } from '../app/brand.ts'

// logo: the address of the coach's logo (absolute in emails), shown only in the branded style.
export type InviteLook = { business: string; theme?: 'brand' | 'plain'; brand?: string | null; replyTo?: boolean; logo?: string | null }

export type InviteModel = {
  subject: string
  name: string
  header: { bg: string; ink: string } | null
  logo: string | null
  intro: string
  button: { label: string; bg: string; ink: string }
  notes: string[]
  replyNote: string | null
  kicker: string
  title: string
  preheader: string
  steps: { title: string; text: string }[]
  brand: string
}

export function inviteModel(look: InviteLook): InviteModel {
  const name = look.business.trim().slice(0, 80) || 'Your coach'
  const branded = look.theme !== 'plain'
  const t = brandTheme(branded ? look.brand ?? DEFAULT_BRAND : DEFAULT_BRAND)
  // Email apps mostly show a light page, so the light-mode colours are used.
  const band = readable(t.light.button, ['#ffffff'], '#000000', 5.5).color
  return {
    subject: `${name} invited you to CoachMetric`,
    name,
    header: branded ? { bg: band, ink: '#ffffff' } : null,
    logo: branded && look.logo ? look.logo : null,
    intro: `Join ${name} on CoachMetric for your check-ins and training. Getting set up takes a couple of minutes.`,
    button: { label: 'Accept your invitation', bg: t.light.button, ink: t.light.onButton },
    notes: ['The link works once and expires in 7 days.', "CoachMetric is for adults (18+). If you weren't expecting this, you can ignore this email."],
    replyNote: look.replyTo ? `You can reply to this email to reach ${name}.` : null,
    kicker: 'You’re invited.',
    title: `${name} invited you to CoachMetric`,
    preheader: `Join ${name} for your check-ins and training. Getting set up takes a couple of minutes.`,
    steps: [
      { title: 'Open the link on your phone', text: 'Enter this email address and we’ll send you a code, once. Then choose a password and you’ll stay signed in.' },
      { title: 'Save it to your Home Screen', text: 'It then opens like an app, one tap away whenever it’s time to log.' },
      { title: 'Send your first check-in', text: `${name} tells you when it’s due, and we’ll email you a reminder.` },
    ],
    brand: branded ? look.brand ?? DEFAULT_BRAND : DEFAULT_BRAND,
  }
}
