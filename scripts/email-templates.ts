// Writes the Supabase Auth email templates (sign-in code) in the same look as every other CoachMetric email.
// Run: node scripts/email-templates.ts   then paste each file into Supabase → Authentication → Emails.
import fs from 'node:fs'
import { renderEmail } from '../lib/email/layout.ts'
import { CONTACT } from '../lib/legal.ts'

const code = (subjectLine: string) => renderEmail({
  sender: 'CoachMetric', preheader: `${subjectLine}. It expires in a few minutes.`,
  kicker: '{{ .Token }}', title: 'Your CoachMetric code', intro: 'Type this code into CoachMetric to carry on. It expires in a few minutes and works once.',
  button: { label: 'Open CoachMetric', href: '{{ .SiteURL }}' },
  note: 'Never share this code. CoachMetric will never ask you for it.',
  footer: ['If you didn’t ask for this, you can ignore this email. Someone may have typed your address by mistake.', `Need help? Write to ${CONTACT}.`, 'CoachMetric · check-ins and training for coaches and their clients'],
})
fs.writeFileSync('supabase/templates/magic-link.html', code('Your code to create or reset your password'))
fs.writeFileSync('supabase/templates/confirm-signup.html', code('Your code to finish signing up'))
console.log('wrote supabase/templates/magic-link.html and confirm-signup.html')
