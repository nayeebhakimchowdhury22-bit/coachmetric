// Details the privacy notice and terms depend on. Anything in [square brackets] is a placeholder the founder's
// adviser fills in; while any remain, the pages show a "Draft for review" banner (see components/LegalPage.tsx).
export const CONTACT = 'info@coachmetric.app' // Must be on a domain we own: coachmetric.com is not ours (no mailbox, for sale; found 23 Dec 2026)
// The ICO registration number is left off the public pages on purpose (founder, 23 Dec 2026): people can email for it.
export const LEGAL = {
  entity: 'Choudhury Group Ltd', // trading as CoachMetric; set by the founder 22 Dec 2026
  address: '4 Burdett Road, Croydon, CR0 2HH',
  company: '15612868', // Companies House, England and Wales
  // Date the legal adviser approved the pages (founder confirmed 23 Dec 2026). A [placeholder] here brings the draft banner back.
  updated: '23 December 2026',
}
export const isDraft = () => Object.values(LEGAL).some((v) => v.startsWith('['))
