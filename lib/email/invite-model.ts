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
    intro: `${name} has invited you to CoachMetric, the app they use for coaching check-ins and training.`,
    button: { label: 'Accept your invitation', bg: t.light.button, ink: t.light.onButton },
    notes: ['The link works once and expires in 7 days. CoachMetric is for adults (18+).', "If you weren't expecting this, you can ignore this email."],
    replyNote: look.replyTo ? `You can reply to this email to reach ${name}.` : null,
  }
}
