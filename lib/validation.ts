import { z } from 'zod'

export const NOTICE_VERSION = 'pilot-2026-12'

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter a valid email address.' }))

export const codeSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your email.')

export const nameSchema = z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.')

// Invitation tokens are 64 hex characters, carried in the URL fragment so they never reach server logs.
export const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/)

export function tokenFromHash(hash: string): string | null {
  const t = hash.replace(/^#/, '')
  return tokenSchema.safeParse(t).success ? t : null
}

// Database errors are mapped to plain messages. Unknown errors never leak details.
const known: Record<string, string> = {
  invitation_invalid: 'This invitation link is not valid any more. Ask your coach to send a new one.',
  already_member: "You're already a member of this coaching business.",
  adult_required: 'CoachMetric is for adults only.',
  plan_capacity: 'This coaching plan is full. Your coach needs to free up a place first.',
  approval_invalid: "We couldn't find an approval for this email.",
  forbidden: "You don't have access to do that.",
  name_invalid: 'Enter your name.',
  time_zone_invalid: 'Choose a valid time zone.',
}
export function friendlyError(message: string | undefined): string {
  for (const k of Object.keys(known)) if (message?.includes(k)) return known[k]
  return 'Something went wrong. Please try again.'
}
